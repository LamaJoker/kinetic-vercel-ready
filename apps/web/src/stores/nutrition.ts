/**
 * Store Alpine `nutrition` — journal macros du jour + plan cible
 * FIX: FoodEntry défini localement (pas exporté par @kinetic/core)
 *
 * Jour affiché (`day`) : la page Nutrition peut montrer et modifier le journal d'un autre
 * jour (oubli d'hier, repas prévus). `todayLog` reste TOUJOURS le journal d'aujourd'hui ;
 * `dayLog` est celui du jour affiché, et les totaux (`consumed`…) le suivent. Chaque
 * écriture vise un jour explicite (par défaut le jour affiché), jamais « aujourd'hui »
 * en douce.
 */
import {
  frNumber,
  buildNutritionPlan,
  macroProgress,
  STORAGE_KEYS,
  toUserMeasurements,
  localIsoDay,
} from '@kinetic/core';
import type { NutritionPlan } from '@kinetic/core';
import { getDeps } from '../deps';
import { fetchFoodByBarcode, normalizeBarcode } from '../lib/openfoodfacts';
import { MACRO_COLORS } from '../lib/palette';
import { reportWriteFailure } from '../lib/write-errors';
import { notify } from '../lib/notify';
import { setRoutineTask } from '../lib/routine-task';

// FIX: défini ici au lieu d'être importé depuis @kinetic/core
export interface FoodEntry {
  name: string;
  kcalPer100: number;
  proteinPer100: number;
  carbsPer100: number;
  fatPer100: number;
}

export interface LoggedMeal {
  id: string;
  mealName: string;
  items: Array<{ food: FoodEntry; grams: number }>;
  loggedAt: string;
}

export interface MacroBar {
  key: 'proteinG' | 'carbsG' | 'fatG';
  label: string;
  consumed: number;
  target: number;
  /** 0 → 100, pour la largeur de la barre */
  pct: number;
  over: boolean;
  /** « 48 / 170 g » ou « Dépassé de 12 g » */
  detail: string;
  style: { width: string; backgroundColor: string };
}

// Mêmes couleurs que la page Nutrition (lib/palette.ts) : une seule source.
const MACRO_DEFS: Array<{ key: MacroBar['key']; label: string; color: string }> = [
  { key: 'proteinG', label: 'Protéines', color: MACRO_COLORS.proteinG.from },
  { key: 'carbsG', label: 'Glucides', color: MACRO_COLORS.carbsG.from },
  { key: 'fatG', label: 'Lipides', color: MACRO_COLORS.fatG.from },
];

function fmt(n: number): string {
  return frNumber(Math.round(n));
}

export function buildMacroBars(
  consumed: { proteinG: number; carbsG: number; fatG: number },
  targets: { proteinG: number; carbsG: number; fatG: number } | null,
): MacroBar[] {
  return MACRO_DEFS.map(({ key, label, color }) => {
    const value = Math.max(0, consumed[key] || 0);
    const target = Math.max(0, targets?.[key] ?? 0);
    const ratio = target > 0 ? value / target : 0;
    const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    const over = target > 0 && value > target * 1.05;
    return {
      key,
      label,
      consumed: value,
      target,
      pct,
      over,
      detail: over ? `Dépassé de ${fmt(value - target)} g` : `${fmt(value)} / ${fmt(target)} g`,
      // Un minimum visible dès la première bouchée, sinon 0 %.
      style: { width: `${value > 0 && pct < 2 ? 2 : pct}%`, backgroundColor: color },
    };
  });
}

/** Protéines d'un journal, arrondies comme à l'écran (« 164 / 164 g »). */
function proteinOf(log: LoggedMeal[]): number {
  let g = 0;
  for (const meal of log)
    for (const item of meal.items) g += (item.food.proteinPer100 * item.grams) / 100;
  return Math.round(+g.toFixed(1));
}

const KEY_PLAN = STORAGE_KEYS.NUTRITION_PLAN;
const KEY_LOG = (date: string) => STORAGE_KEYS.NUTRITION_LOG(date);
const KEY_UNLOGGABLE = STORAGE_KEYS.NUTRITION_UNLOGGABLE;

/** Marque d'un jour « impossible à noter » (validée ici : le lot Nutrition est à la demande). */
type UnloggableMarks = Record<string, { off: boolean; at: string }>;

function readMarks(raw: unknown): UnloggableMarks {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as UnloggableMarks) : {};
}

export function nutritionStore() {
  return {
    plan: null as NutritionPlan | null,
    todayLog: [] as LoggedMeal[],
    /** Jour affiché par la page Nutrition (« AAAA-MM-JJ »), '' = aujourd'hui. */
    day: '',
    /** Journal du jour affiché (`day`), tel que chargé ou écrit. */
    _dayLog: [] as LoggedMeal[],
    loading: true,
    _pendingMealNames: [] as string[],
    /** Jours « impossibles à noter » (`kinetic:nutrition:unloggable`), tels que stockés. */
    unloggable: {} as UnloggableMarks,
    /** Jour dont le journal atteignait l'objectif de protéines au dernier calcul ('' : aucun). */
    _proteinDay: '',

    /** Le jour affiché est marqué « impossible à noter » : hors moyennes. */
    get dayUnloggable(): boolean {
      return this.unloggable[this.day || localIsoDay()]?.off === true;
    },

    /**
     * Journal du jour affiché : celui d'aujourd'hui tant qu'aucun jour n'est choisi, sinon
     * TOUJOURS `_dayLog` (même si ce jour est devenu aujourd'hui après minuit : `todayLog`
     * peut alors encore tenir la veille).
     */
    get dayLog(): LoggedMeal[] {
      return this.day ? this._dayLog : this.todayLog;
    },

    get consumed() {
      let kcal = 0,
        proteinG = 0,
        carbsG = 0,
        fatG = 0;
      for (const meal of this.dayLog) {
        for (const item of meal.items) {
          const f = item.grams / 100;
          kcal += item.food.kcalPer100 * f;
          proteinG += item.food.proteinPer100 * f;
          carbsG += item.food.carbsPer100 * f;
          fatG += item.food.fatPer100 * f;
        }
      }
      return {
        kcal: Math.round(kcal),
        proteinG: +proteinG.toFixed(1),
        carbsG: +carbsG.toFixed(1),
        fatG: +fatG.toFixed(1),
      };
    },

    get progress() {
      if (!this.plan?.macros) return null;
      return macroProgress(this.consumed, this.plan.macros);
    },

    /**
     * Barres de macros prêtes à afficher (aucun calcul dans le template :
     * le build CSP d'Alpine n'autorise pas `Math` dans les expressions, ce qui
     * laissait les barres vides).
     */
    get macroBars(): MacroBar[] {
      return buildMacroBars(this.consumed, this.plan?.macros ?? null);
    },

    get remaining() {
      if (!this.plan) return null;
      const c = this.consumed;
      const t = this.plan.macros;
      return {
        kcal: Math.max(0, t.kcal - c.kcal),
        proteinG: Math.max(0, +(t.proteinG - c.proteinG).toFixed(1)),
        carbsG: Math.max(0, +(t.carbsG - c.carbsG).toFixed(1)),
        fatG: Math.max(0, +(t.fatG - c.fatG).toFixed(1)),
      };
    },

    async init(): Promise<void> {
      try {
        const deps = await getDeps();
        const [stored, log, marks] = await Promise.all([
          deps.storage.get<NutritionPlan>(KEY_PLAN),
          deps.storage.get<LoggedMeal[]>(KEY_LOG(localIsoDay())),
          deps.storage.get<unknown>(KEY_UNLOGGABLE),
        ]);
        this.plan = stored;
        this.todayLog = log ?? [];
        this.unloggable = readMarks(marks);
        this._followProtein(false);
      } catch (err) {
        console.error('[nutrition] init failed:', err);
      } finally {
        this.loading = false;
      }
    },

    /** Affiche le journal de `date` (« AAAA-MM-JJ ») ; le dernier jour demandé l'emporte. */
    async showDay(date: string): Promise<void> {
      // Autre jour : rien de l'ancien n'est montré (ni retiré par indice) pendant la lecture.
      if (date !== this.day) this._dayLog = [];
      this.day = date;
      try {
        const log = (await (await getDeps()).storage.get<LoggedMeal[]>(KEY_LOG(date))) ?? [];
        if (this.day !== date) return;
        this._dayLog = log;
        if (date !== localIsoDay()) return;
        this.todayLog = log;
        this._followProtein(false);
      } catch (err) {
        console.error('[nutrition] showDay failed:', err);
      }
    },

    /**
     * Marque (`off` vrai) ou démarque le jour affiché comme « impossible à noter ». La
     * démarque est gardée (`off` faux) : la synchro garde la décision la plus récente.
     */
    async setDayUnloggable(off: boolean): Promise<boolean> {
      const date = this.day || localIsoDay();
      try {
        const deps = await getDeps();
        const stored = readMarks(await deps.storage.get<unknown>(KEY_UNLOGGABLE));
        const next = { ...stored, [date]: { off, at: new Date().toISOString() } };
        await deps.storage.set(KEY_UNLOGGABLE, next);
        this.unloggable = next;
        return true;
      } catch (err) {
        console.error('[nutrition] setDayUnloggable failed:', err);
        notify('error', "Impossible d'enregistrer ce choix. Réessaie.");
        return false;
      }
    },

    /** Journal écrit pour `date` : mis à jour à l'écran s'il est affiché et/ou d'aujourd'hui. */
    _put(date: string, log: LoggedMeal[]): void {
      if (date === this.day) this._dayLog = log;
      if (date !== localIsoDay()) return;
      this.todayLog = log;
      this._followProtein();
    },

    /**
     * « Atteindre ton objectif de protéines » (routine) suit le journal d'aujourd'hui : cochée
     * quand il atteint l'objectif, décochée quand il repasse dessous. Seul ce passage agit : une
     * tâche cochée ou décochée à la main n'est pas contredite au repas suivant. `act` faux :
     * journal seulement lu (repas prévus la veille, autre appareil), rien n'est coché.
     */
    _followProtein(act = true): void {
      const today = localIsoDay();
      const goal = Math.round(this.plan?.macros?.proteinG ?? 0);
      const met = goal > 0 && proteinOf(this.todayLog) >= goal;
      const was = this._proteinDay === today;
      this._proteinDay = met ? today : '';
      if (act && met !== was) void setRoutineTask('protein-target', met);
    },

    /** `opening` : lecture du magasin en cours, faite en même temps que celles du calcul. */
    async recalculatePlan(opening?: Promise<void>): Promise<void> {
      try {
        const deps = await getDeps();
        const [profile, prefs] = await Promise.all([
          deps.storage.get<Record<string, unknown>>(STORAGE_KEYS.USER_PROFILE),
          deps.storage.get<unknown>(STORAGE_KEYS.NUTRITION_PREFS),
          opening,
        ]);
        // Profil incomplet ou hors bornes : pas de plan plutôt qu'un plan faux (NaN).
        const measures = toUserMeasurements(profile);
        if (!measures) return;
        // Maintenance mesurée acceptée (carte « Ton poids ne baisse / monte pas ») : base du plan.
        // Lu sans normalizeNutritionPrefs (lot Nutrition chargé à la demande) : la valeur
        // est validée par buildNutritionPlan (1 200 à 5 000 kcal, sinon formule).
        const calibrated = (prefs as { calibratedKcal?: unknown } | null)?.calibratedKcal;
        const plan = buildNutritionPlan(measures, {
          maintenanceKcal: typeof calibrated === 'number' ? calibrated : null,
        });
        // Rien n'a changé (cas courant) : rien à réécrire, ni à synchroniser, à chaque visite.
        if (JSON.stringify(plan) === JSON.stringify(this.plan)) return;
        this.plan = plan;
        this._followProtein();
        await deps.storage.set(KEY_PLAN, plan);
      } catch (err) {
        console.error('[nutrition] recalculate failed:', err);
        reportWriteFailure('ton plan nutritionnel');
      }
    },

    async addMealItem(
      mealName: string,
      food: FoodEntry,
      grams: number,
      day?: string,
    ): Promise<boolean> {
      const date = day || this.day || localIsoDay();
      if (!Number.isFinite(grams) || grams <= 0) {
        notify('warning', 'Quantité invalide (doit être > 0 g).');
        return false;
      }
      if (this._pendingMealNames.includes(mealName)) return false;
      this._pendingMealNames = [...this._pendingMealNames, mealName];
      try {
        const deps = await getDeps();
        // Lit depuis IDB plutôt que depuis this.todayLog (proxy Alpine) pour
        // éviter le DataCloneError : après le 1er ajout, Alpine réactivifie
        // todayLog et ses sous-objets deviennent des Proxy non-clonables par
        // l'algorithme structured-clone d'IDB. Les données IDB sont toujours
        // des objets JS bruts, sans Proxy.
        const rawLog = (await deps.storage.get<LoggedMeal[]>(KEY_LOG(date))) ?? [];
        const existing = rawLog.find((m) => m.mealName === mealName);
        const nextLog = existing
          ? rawLog.map((m) => (m !== existing ? m : { ...m, items: [...m.items, { food, grams }] }))
          : [
              ...rawLog,
              {
                id: crypto.randomUUID(),
                mealName,
                items: [{ food, grams }],
                loggedAt: new Date().toISOString(),
              },
            ];
        await deps.storage.set(KEY_LOG(date), nextLog);
        // Mutate in-memory only after storage succeeds to keep state consistent
        this._put(date, nextLog);
        return true;
      } catch (err) {
        console.error('[nutrition] addMealItem failed:', err);
        notify('error', "Impossible d'ajouter cet aliment. Réessaie.");
        return false;
      } finally {
        this._pendingMealNames = this._pendingMealNames.filter((n) => n !== mealName);
      }
    },

    /**
     * Remplace le journal de `date`, par défaut le jour affiché (copie de repas, recette,
     * ajout rapide, annulation). `next` doit être fait d'objets bruts (pas de Proxy
     * Alpine) : il part dans IDB.
     */
    async applyDayLog(next: LoggedMeal[], day?: string): Promise<boolean> {
      const date = day || this.day || localIsoDay();
      try {
        const deps = await getDeps();
        const clean = next.filter((m) => m.items.length > 0);
        await deps.storage.set(KEY_LOG(date), clean);
        this._put(date, clean);
        return true;
      } catch (err) {
        console.error('[nutrition] applyDayLog failed:', err);
        notify('error', "Impossible d'enregistrer le journal. Réessaie.");
        return false;
      }
    },

    async removeMealItem(mealName: string, idx: number, day?: string): Promise<boolean> {
      const date = day || this.day || localIsoDay();
      try {
        const deps = await getDeps();
        const rawLog = (await deps.storage.get<LoggedMeal[]>(KEY_LOG(date))) ?? [];
        // Un repas vidé de son dernier aliment disparaît du journal (sinon l'écran
        // garde un titre de repas sans aucune ligne et l'état vide ne revient pas).
        // `idx` : rang à l'écran, où deux repas de même nom (synchro) n'en font qu'un.
        let at = idx;
        const nextLog = rawLog
          .map((m) => {
            if (m.mealName !== mealName) return m;
            const out = at;
            at -= m.items.length;
            return { ...m, items: m.items.filter((_, i) => i !== out) };
          })
          .filter((m) => m.items.length > 0);
        await deps.storage.set(KEY_LOG(date), nextLog);
        // Mutate in-memory only after storage succeeds
        this._put(date, nextLog);
        return true;
      } catch (err) {
        console.error('[nutrition] removeMealItem failed:', err);
        notify('error', 'Impossible de retirer cet aliment. Réessaie.');
        return false;
      }
    },

    /**
     * scanBarcode — cherche un produit par code-barres via OpenFoodFacts et
     * renvoie un FoodEntry prêt à pré-remplir le formulaire (macros /100 g, et
     * poids d'une portion s'il est connu).
     * Renvoie null (+ notification) si code invalide, produit introuvable ou erreur.
     */
    async scanBarcode(
      barcode: string,
    ): Promise<(FoodEntry & { servingSizeG?: number | undefined }) | null> {
      const code = normalizeBarcode(barcode);
      if (code.length < 8) {
        notify('warning', 'Code-barres invalide (8 chiffres minimum).');
        return null;
      }
      const scanned = await fetchFoodByBarcode(code);
      if (!scanned || scanned === 'offline') {
        notify(
          'warning',
          scanned
            ? 'Open Food Facts ne répond pas. Réessaie avec du réseau.'
            : 'Produit introuvable dans OpenFoodFacts.',
        );
        return null;
      }
      return {
        name: scanned.brand ? `${scanned.name} (${scanned.brand})` : scanned.name,
        kcalPer100: scanned.kcalPer100,
        proteinPer100: scanned.proteinPer100,
        carbsPer100: scanned.carbsPer100,
        fatPer100: scanned.fatPer100,
        // Poids d'une portion (proposée par la page Nutrition), absent si inconnu.
        servingSizeG: scanned.servingSizeG,
        ...(scanned.zeroKcal ? { zeroKcal: scanned.zeroKcal } : {}),
      };
    },
  };
}
