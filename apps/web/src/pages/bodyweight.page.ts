import { writeBodyweight } from '../lib/health';
import { healthShortcutsAvailable } from '../lib/health-shortcut-gate';
import { onNewDay } from '../lib/new-day';
import { localIsoDate } from '../lib/widget';
import { loc } from '../lib/num';
import {
  frDate,
  BODYWEIGHT_MIN_KG,
  MIN_LOG_DATE,
  STORAGE_KEYS,
  bodyFatPctIssue,
  bodyweightIssue,
  goalProgress as computeGoalProgress,
  goalWeightIssue,
  goalWeightValue,
  historyWindow,
  latestByDate,
  localDayDate,
  localIsoDay,
  logDateError,
  periodStartDay,
  placeByDate,
  recentWeeklyTrend,
  sortByDate,
  stepBodyweight,
  type GoalProgress,
} from '@kinetic/core';
import { hapticLight, hapticSuccess } from '../lib/haptics';
import { notifyWriteFailed } from '../lib/write-errors';
import { getDeps } from '../deps';
import { BODY_CHANGED_EVENT } from '../components/body-fat';
import type { ScrubData } from '../lib/chart-scrub';
import { notify } from '../lib/notify';
import { smoothPath } from '../lib/smooth-path';

interface BodyweightEntry {
  date: string;
  weight: number;
  bodyFatPct: number | null;
  note: string | null;
  /** Date de modification (fusion de la synchro : la plus récente l'emporte). */
  updatedAt?: string;
  /**
   * Pesée importée (sans updatedAt) : 'sante' (Apple Santé), 'hc' (Health Connect), 'garmin'.
   * Une modification la rend manuelle.
   */
  source?: string;
  healthAt?: string;
}

const SOURCE_LABELS = { sante: 'Santé', hc: 'Health Connect', garmin: 'Garmin' } as const;

/** Tracé lissé (lib/smooth-path.ts), partagé avec l'historique nutrition. */
export { smoothPath };

/** Affiche le formulaire tout de suite : l'iPhone n'ouvre le clavier que sur un champ visible. */
function showFormNow(): void {
  document.getElementById('bw-form-body')?.style?.removeProperty('display');
}

/** Géométrie de la courbe de poids (viewBox 320 × 168), partagée par le tracé et le parcours au doigt. */
export function bodyweightChartGeometry(
  pts: ReadonlyArray<{ date: string; weight: number }>,
  goalWeight: number | null,
) {
  // Zone de tracé à gauche, graduations à droite (style Santé iOS).
  const W = 320,
    H = 168,
    plotL = 2,
    plotR = 284,
    plotT = 10,
    plotB = 140;
  const weights = pts.map((e) => e.weight);
  let lo = Math.min(...weights);
  let hi = Math.max(...weights);
  const goal = goalWeight && goalWeight > 0 ? goalWeight : null;
  // L'objectif n'étend l'échelle que s'il est proche de la courbe.
  const showGoal = goal !== null && goal >= lo - 3 && goal <= hi + 3;
  if (showGoal && goal !== null) {
    lo = Math.min(lo, goal);
    hi = Math.max(hi, goal);
  }
  lo = Math.floor(lo - 0.5);
  hi = Math.ceil(hi + 0.5);
  if (hi - lo < 2) hi = lo + 2;

  const minX = Date.parse(pts[0]?.date ?? '');
  const maxX = Date.parse(pts.at(-1)?.date ?? '');
  const dx = Math.max(1, maxX - minX);
  const sx = (d: number) => plotL + ((d - minX) / dx) * (plotR - plotL);
  const sy = (y: number) => plotB - ((y - lo) / (hi - lo)) * (plotB - plotT);
  const coords = pts.map((e) => [sx(Date.parse(e.date)), sy(e.weight)] as const);
  return { W, H, plotL, plotR, plotT, plotB, lo, hi, goal, showGoal, sx, sy, coords };
}

const STORAGE_KEY_ENTRIES = STORAGE_KEYS.BODYWEIGHT_ENTRIES;

/**
 * Ajoute le jour à HEALTH_DISMISSED_WEIGHTS (pesée manuelle ou venue de Santé) : l'import
 * suivant ne la recrée pas. Seuls les 35 derniers jours sont gardés (Santé ne renvoie rien
 * de plus ancien). Sans effet bloquant : la suppression reste faite si l'écriture échoue.
 */
async function dismissHealthWeight(
  storage: { get<T>(k: string): Promise<T | null>; set<T>(k: string, v: T): Promise<void> },
  date: string,
): Promise<void> {
  try {
    const list = await storage.get<unknown>(STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS);
    const from = new Date();
    from.setDate(from.getDate() - 35);
    const oldest = localIsoDate(from);
    const days = Array.isArray(list)
      ? list.filter((d): d is string => typeof d === 'string' && d >= oldest)
      : [];
    if (!days.includes(date) || days.length !== (list as unknown[]).length)
      await storage.set(
        STORAGE_KEYS.HEALTH_DISMISSED_WEIGHTS,
        [...new Set([...days, date])].sort(),
      );
  } catch (err) {
    console.warn('[bodyweight] jour écarté non enregistré :', err);
  }
}
/** Pesées montrées avant « Tout afficher (N) ». */
export const BW_HISTORY_LIMIT = 10;
/** Libellés des périodes (« Aucune pesée sur 90 j »). */
const PERIOD_LABELS: Record<number, string> = { 30: '30 j', 90: '90 j', 365: '1 an' };

/** Fenêtre de période en jours locaux (domaine, partagée avec Mensurations). */
export { periodStartDay };
const STORAGE_KEY_GOAL = STORAGE_KEYS.BODYWEIGHT_GOAL;

export function bodyweight() {
  return {
    entries: [] as BodyweightEntry[],
    newWeight: null as number | null,
    newBf: null as number | null,
    newNote: '',
    /** Date de la pesée (jour local), indépendante des valeurs ; aujourd'hui par défaut. */
    newDate: localIsoDate(),
    minDate: MIN_LOG_DATE,
    /** Date d'origine de la pesée en cours de modification (`null` : nouvelle pesée). */
    editingDate: null as string | null,
    /** Saisie ouverte par « + Pesée » ou par le raccourci « Pesée » (?saisie=1). */
    entryOpen: typeof window !== 'undefined' && /[?&]saisie=1/.test(window.location?.search ?? ''),
    /** Pesées relues (avant : ni formulaire vide ni bouton, rien ne saute). */
    entriesRead: false,
    /** Date pour laquelle le remplacement d'une pesée existante attend confirmation. */
    pendingReplaceDate: '',
    /** Annulation possible quelques secondes après une suppression ou un remplacement. */
    undoEntries: null as BodyweightEntry[] | null,
    undoLabel: '',
    _undoTimer: null as ReturnType<typeof setTimeout> | null,
    /** Écoute de l'import Apple Santé (pesées relues). */
    _onHealth: null as (() => void) | null,
    _stopNewDay: null as (() => void) | null,
    goalWeight: null as number | null,
    /** Objectif modifié dans cette visite : seul un objectif modifié bloque ou est enregistré. */
    goalDirty: false,
    /** Valeur d'objectif dont l'erreur est affichée (fixée à la fin de la saisie, pas à chaque frappe). */
    goalChecked: null as number | null,
    /** Jour de la pesée d'où part l'objectif (vide : première pesée). */
    goalSince: '',
    period: 90,
    /** Historique : mode édition (corbeilles visibles) et liste complète. */
    editing: false,
    showAll: false,
    _chartSvgCache: '' as string,
    _chartSvgVersion: '' as string,

    /** Pesées de la période : comparaison de jours LOCAUX (« AAAA-MM-JJ »), pas d'heures UTC. */
    get filteredEntries(): BodyweightEntry[] {
      if (this.period >= 9999) return this.entries;
      const from = periodStartDay(this.period);
      return this.entries.filter((e) => e.date.slice(0, 10) >= from);
    },

    /** Des pesées existent, mais aucune dans la période choisie. */
    get periodEmpty(): boolean {
      return this.entries.length > 0 && this.filteredEntries.length === 0;
    },
    /** « Aucune pesée sur 90 j » */
    get periodEmptyText(): string {
      return `Aucune pesée sur ${PERIOD_LABELS[this.period] ?? `${this.period} j`}`;
    },
    showAllPeriod(): void {
      this.period = 9999;
    },

    /** Historique : les plus récentes d'abord, BW_HISTORY_LIMIT puis « Tout afficher (N) ». */
    get historyRows(): BodyweightEntry[] {
      return historyWindow(this.filteredEntries.slice().reverse(), BW_HISTORY_LIMIT, this.showAll)
        .items;
    },
    get historyHidden(): number {
      return historyWindow(this.filteredEntries, BW_HISTORY_LIMIT, this.showAll).hidden;
    },
    get showAllLabel(): string {
      return `Tout afficher (${this.historyHidden})`;
    },

    /** Poids actuel : la pesée la plus RÉCENTE par date (une saisie passée ne le change pas). */
    get latest(): BodyweightEntry | null {
      return latestByDate(this.entries);
    },

    /** « 15,2 % de masse grasse saisie », ou « (Garmin) » pour une pesée importée. */
    get bodyFatLabel(): string {
      const e = this.latest;
      const pct = loc((e?.bodyFatPct ?? 0).toFixed(1));
      const src = this.sourceBadge(e);
      return `${pct} % de masse grasse ${src ? `(${src})` : 'saisie'}`;
    },
    /** Source d'une pesée importée (« Santé », « Health Connect », « Garmin »), '' si saisie. */
    sourceBadge(e: BodyweightEntry | null | undefined): string {
      const s = e?.source;
      return s === 'sante' || s === 'hc' || s === 'garmin' ? SOURCE_LABELS[s] : '';
    },

    get maxDate(): string {
      return localIsoDate();
    },
    get dateError(): string | null {
      return logDateError(this.newDate, localIsoDate());
    },
    get canSave(): boolean {
      return (
        !!this.newWeight &&
        this.newWeight >= BODYWEIGHT_MIN_KG &&
        !this.weightIssue &&
        !this.bfIssue &&
        !this.dateError &&
        !(this.goalDirty && this.goalIssue)
      );
    },
    /** Poids saisi peu plausible (776 kg : virgule oubliée) : message, sinon chaîne vide. */
    get weightIssue(): string {
      return bodyweightIssue(this.newWeight) ?? '';
    },
    /** % de masse grasse saisi hors de 3–60 % : message, sinon chaîne vide. */
    get bfIssue(): string {
      return bodyFatPctIssue(this.newBf) ?? '';
    },
    /** Placeholder du poids : la dernière pesée (« 77,6 »), sinon un exemple. */
    get weightPlaceholder(): string {
      return loc((this.latest?.weight ?? 75.5).toFixed(1));
    },
    /** − / + par 0,1 kg ; champ vide ou hors bornes : part de la dernière pesée. */
    bumpWeight(dir: number): void {
      this.newWeight = stepBodyweight(this.newWeight, dir, this.latest?.weight ?? null);
      hapticLight();
    },
    /** Formulaire replié tant qu'on ne saisit rien ; sans aucune pesée, il est la page. */
    get formShown(): boolean {
      return (
        this.entryOpen || !!this.editingDate || (this.entriesRead && this.entries.length === 0)
      );
    },
    toggleEntry(): void {
      if (this.entryOpen) this.entryOpen = false;
      else this.startEntry();
    },
    /** « + Pesée » : amène le champ Poids à l'écran et l'active (clavier ouvert dans le même geste). */
    startEntry(): void {
      this.entryOpen = true;
      showFormNow();
      const el = document.getElementById('f-bodyweight-1');
      if (!el) return;
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
      el.focus({ preventScroll: true });
    },
    /**
     * Objectif hors bornes plausibles (ex. 15 kg) : message, sinon chaîne vide.
     * Un objectif déjà enregistré hors bornes est signalé mais ne bloque pas la pesée.
     */
    get goalIssue(): string {
      return goalWeightIssue(this.goalChecked) ?? '';
    },
    /** Frappe dans « Objectif » : une valeur valide efface l'erreur, une invalide attend la fin de saisie. */
    onGoalInput(): void {
      this.goalDirty = true;
      this.goalChecked = goalWeightIssue(this.goalWeight) ? null : this.goalWeight;
    },
    /**
     * Fin de saisie (sortie du champ / validation) : l'erreur éventuelle s'affiche ; un
     * objectif plausible est enregistré tout de suite, sans attendre une pesée ; champ vidé :
     * objectif retiré.
     */
    async onGoalChange(): Promise<void> {
      this.goalChecked = this.goalWeight;
      if (!this.goalDirty || goalWeightIssue(this.goalWeight)) return;
      const goal = goalWeightValue(this.goalWeight);
      try {
        if (goal === null) await (await getDeps()).storage.remove(STORAGE_KEY_GOAL);
        else await this._saveGoal(goal);
      } catch (err) {
        notifyWriteFailed("l'objectif", err);
      }
    },
    /** À rebours du chemin déjà fait (sèche puis prise de masse), l'objectif part du poids actuel. */
    async _saveGoal(goal: number): Promise<void> {
      const { storage } = await getDeps();
      const now = this.latest;
      const from = this._goalStart;
      if (now && from && (goal - now.weight) * (now.weight - from.weight) < 0) {
        await storage.set(STORAGE_KEYS.BODYWEIGHT_GOAL_SINCE, now.date);
        this.goalSince = now.date;
      }
      await storage.set(STORAGE_KEY_GOAL, goal);
    },
    /** Pesée d'où se compte l'avancée vers l'objectif. */
    get _goalStart(): BodyweightEntry | undefined {
      return this.entries.find((e) => e.date >= this.goalSince);
    },
    /** Objectif renseigné ET plausible : seul celui-ci pilote l'anneau, « Encore … » et les couleurs. */
    get hasGoal(): boolean {
      return goalWeightValue(this.goalWeight) !== null && !goalWeightIssue(this.goalWeight);
    },
    /** Pesée existante à la date choisie (hors pesée en cours de modification). */
    get replaceTarget(): BodyweightEntry | null {
      return (
        this.entries.find((e) => e.date === this.newDate && e.date !== this.editingDate) ?? null
      );
    },
    get askReplace(): boolean {
      return !!this.replaceTarget && this.pendingReplaceDate === this.newDate;
    },
    get replaceMessage(): string {
      const t = this.replaceTarget;
      return t
        ? `Une pesée existe déjà le ${this.formatDate(t.date)} (${loc(t.weight.toFixed(1))} kg). La remplacer ? Les autres jours ne changent pas.`
        : '';
    },
    /** Pesée importée (Santé, Health Connect, Garmin) en cours de modification : devient manuelle. */
    get editingFromHealth(): boolean {
      return this.entries.some((e) => e.date === this.editingDate && !!this.sourceBadge(e));
    },
    get formTitle(): string {
      return this.editingDate ? 'Modifier la pesée' : 'Nouvelle pesée';
    },
    get earliest(): BodyweightEntry | null {
      return this.filteredEntries[0] ?? null;
    },

    get minWeight(): number | null {
      const e = this.filteredEntries;
      return e.length ? Math.min(...e.map((x) => x.weight)) : null;
    },
    get maxWeight(): number | null {
      const e = this.filteredEntries;
      return e.length ? Math.max(...e.map((x) => x.weight)) : null;
    },
    get avgWeight(): number | null {
      const e = this.filteredEntries;
      if (!e.length) return null;
      return e.reduce((a, x) => a + x.weight, 0) / e.length;
    },
    get delta(): number | null {
      const e = this.filteredEntries;
      if (e.length < 2) return null;
      return (e.at(-1)?.weight ?? 0) - (e[0]?.weight ?? 0);
    },
    /**
     * Tendance en kg/semaine : pente des moindres carrés des pesées des 14 derniers jours
     * locaux (la même que l'historique nutrition), null sous 3 pesées ou 4 jours couverts.
     */
    get trend7(): number | null {
      return recentWeeklyTrend(this.entries, localIsoDay(new Date()));
    },
    /** « −0,2 kg/sem (−0,3 %) » */
    get trendText(): string {
      const t = this.trend7;
      const w = this.latest?.weight;
      if (t === null || !w) return '';
      return `${this.signed(t)} kg/sem (${this.signed((t / w) * 100)} %)`;
    },
    /** Progression signée vers l'objectif (départ : `_goalStart`), null sans objectif. */
    get _goal(): GoalProgress | null {
      if (!this.hasGoal || !this.goalWeight || !this.latest) return null;
      return computeGoalProgress({
        startKg: this._goalStart?.weight ?? this.latest.weight,
        latestKg: this.latest.weight,
        goalKg: this.goalWeight,
      });
    },
    get goalProgress(): number {
      return this._goal?.pct ?? 0;
    },
    /** « Encore 3,4 kg », « Objectif atteint », « Objectif dépassé de 1,2 kg ». */
    get goalText(): string {
      const g = this._goal;
      if (!g) return '';
      const kg = loc(g.remainingKg.toFixed(1));
      if (!g.reached) return `Encore ${kg} kg`;
      return g.remainingKg > 0.1 ? `Objectif dépassé de ${kg} kg` : 'Objectif atteint';
    },

    /** Anneau de l'objectif : `--p` borné à 0…100. */
    get goalRingStyle(): string {
      const p = Math.max(0, Math.min(100, Math.round(this.goalProgress || 0)));
      return `--p: ${p}`;
    },

    /** Pastille d'évolution : fond teinté de la couleur de la variation. */
    deltaChipClass(d: number | null | undefined): string {
      const tone = this.toneClass(d);
      if (tone === 'text-kinetic-teal') return 'bg-kinetic-teal/15 text-kinetic-teal';
      if (tone === 'text-kinetic-electric') return 'bg-kinetic-electric/15 text-kinetic-electric';
      return 'bg-kinetic-elevated text-gray-400';
    },

    /**
     * BUG FIX #2 — comparaison par date (string), pas par référence objet.
     *
     * L'ancienne implémentation utilisait `reversed.indexOf(entry)` qui compare
     * des références JavaScript. Alpine.js enveloppe les tableaux dans des Proxy —
     * l'objet `entry` du template et l'objet dans `reversed` ne sont PAS la même
     * référence, donc indexOf retournait toujours -1 et le delta était toujours 0.
     *
     * `posFromTop` est le rang d'affichage (index dans `.slice().reverse()`) passé
     * par le template, mais on ne peut pas s'y fier pour retrouver la position dans
     * `filteredEntries` (pagination possible). On recherche donc par `entry.date`
     * qui est unique par jour de saisie.
     */
    entryDelta(entry: BodyweightEntry, _posFromTop: number): number {
      // On travaille sur filteredEntries (ordre chronologique asc) pour trouver
      // l'entrée précédente, indépendamment de l'ordre d'affichage inversé du template.
      const list = this.filteredEntries;
      const idx = list.findIndex((e) => e.date === entry.date);

      // Première entrée de la période ou date introuvable → pas de delta
      if (idx <= 0) return 0;

      return entry.weight - (list[idx - 1]?.weight ?? entry.weight);
    },

    async init(): Promise<void> {
      try {
        const deps = await getDeps();
        const [stored, goal, since] = await Promise.all([
          deps.storage.get(STORAGE_KEY_ENTRIES),
          deps.storage.get(STORAGE_KEY_GOAL),
          deps.storage.get(STORAGE_KEYS.BODYWEIGHT_GOAL_SINCE),
        ]);
        this.entries = Array.isArray(stored) ? sortByDate(stored as BodyweightEntry[]) : [];
        // Objectif déjà retouché pendant la lecture : gardé.
        if (typeof goal === 'number' && !this.goalDirty) this.goalWeight = this.goalChecked = goal;
        if (typeof since === 'string') this.goalSince = since;
        this.entriesRead = true;
        // « Peu plausible : à corriger dans Nouvelle pesée » : le champ est sous les yeux.
        if (this.goalIssue) this.entryOpen = true;
      } catch (err) {
        console.error('[bodyweight] init failed:', err);
      }
      // Import Apple Santé pendant que la page est ouverte : pesées relues, sinon la
      // prochaine saisie réécrirait la liste sans les pesées importées.
      if (this._onHealth)
        window.removeEventListener(STORAGE_KEYS.EVENT_HEALTH_IMPORTED, this._onHealth);
      this._onHealth = () => void this.reloadEntries();
      window.addEventListener(STORAGE_KEYS.EVENT_HEALTH_IMPORTED, this._onHealth);
      // Page restée ouverte jusqu'au lendemain : la pesée du matin ne part pas à la date d'hier.
      this._stopNewDay?.();
      this._stopNewDay = onNewDay((from, to) => {
        if (!this.editingDate && this.newDate === from) this.newDate = to;
      });
    },

    /**
     * À attendre avant d'écrire la liste : après une lecture ratée ou pas encore finie, la
     * liste en mémoire est vide et l'enregistrer effacerait tout l'historique.
     */
    async _entriesReady(): Promise<boolean> {
      if (!this.entriesRead) await this.reloadEntries();
      if (!this.entriesRead) notifyWriteFailed('ta pesée', new Error('pesées illisibles'));
      return this.entriesRead;
    },

    /** Pesées relues du stockage ; l'annulation en attente (liste périmée) est abandonnée. */
    async reloadEntries(): Promise<void> {
      try {
        const deps = await getDeps();
        const stored = await deps.storage.get(STORAGE_KEY_ENTRIES);
        this.entries = Array.isArray(stored) ? sortByDate(stored as BodyweightEntry[]) : [];
        this.undoEntries = null;
        this.entriesRead = true;
      } catch (err) {
        console.warn('[bodyweight] pesées non relues :', err);
      }
    },

    destroy(): void {
      if (this._onHealth)
        window.removeEventListener(STORAGE_KEYS.EVENT_HEALTH_IMPORTED, this._onHealth);
      this._onHealth = null;
      this._stopNewDay?.();
      if (this._undoTimer) clearTimeout(this._undoTimer);
    },

    async addEntry(): Promise<void> {
      // Objectif modifié puis validé au clavier sans sortir du champ : erreur affichée, rien d'enregistré.
      if (this.goalDirty && goalWeightIssue(this.goalWeight)) this.goalChecked = this.goalWeight;
      // Défense : bornes revérifiées même si le bouton a été activé autrement.
      if (!this.canSave || !this.newWeight) return;
      if (bodyweightIssue(+this.newWeight) || bodyFatPctIssue(this.newBf)) return;
      if (!(await this._entriesReady())) return;
      const date = this.newDate;
      // Une pesée existe déjà ce jour-là : confirmation avant de la remplacer.
      if (this.replaceTarget && this.pendingReplaceDate !== date) {
        this.pendingReplaceDate = date;
        hapticLight();
        return;
      }
      const replaced = this.replaceTarget;
      const editing = this.editingDate;
      const before = this.entries;
      const entry: BodyweightEntry = {
        date,
        weight: +this.newWeight,
        bodyFatPct: this.newBf != null ? +this.newBf : null,
        note: this.newNote.trim() || null,
        updatedAt: new Date().toISOString(),
      };
      // Seules la pesée de cette date et celle qu'on modifie sont remplacées.
      const next = placeByDate(before, entry, (e) => e.date === date || e.date === editing);
      try {
        const deps = await getDeps();
        await deps.storage.set(STORAGE_KEY_ENTRIES, next);
        // Pesée déplacée à une autre date : l'ancien jour n'est pas recréé par Santé.
        if (editing && editing !== date) await dismissHealthWeight(deps.storage, editing);
        this.entries = next;
        // Seul un objectif modifié ET plausible est écrit (jamais 15 kg ni -5 kg).
        const goal = goalWeightValue(this.goalWeight);
        if (this.goalDirty && goal !== null && !goalWeightIssue(goal)) {
          await this._saveGoal(goal);
          this.goalDirty = false;
        }
        // Le formulaire ne disparaît pas sous le doigt : plusieurs dates à la suite possibles.
        if (!editing) this.entryOpen = true;
        window.dispatchEvent(new Event(BODY_CHANGED_EVENT));
        // Santé : datée du jour de la pesée (une pesée passée n'y devient pas le poids actuel).
        void writeBodyweight(entry.weight, entry.bodyFatPct, date);
        // iPhone : raccourci « Kinetic Pesée » (option du Profil), chargé à la demande.
        if (healthShortcutsAvailable()) {
          const prev = before.find((e) => e.date === date);
          void import('../lib/health-shortcut')
            .then((m) => m.sendWeightToHealth(entry, date, prev))
            .catch(() => null);
        }
        this._resetForm();
        // Pesée hors de la période affichée : on affiche tout pour la voir dans l'historique.
        if (this.period < 9999 && date < periodStartDay(this.period)) {
          this.period = 9999;
        }
        hapticSuccess();
        const when = date === localIsoDate() ? '' : ` pour le ${this.formatDate(date)}`;
        if (replaced || editing) {
          this._offerUndo(before, `Pesée${when} mise à jour`);
        } else {
          // L'annulation précédente ne doit pas effacer cette nouvelle pesée.
          this.undoEntries = null;
          notify('success', loc(entry.weight.toFixed(1)) + ' kg enregistré' + when);
        }
      } catch (err) {
        notifyWriteFailed('la pesée', err);
      }
    },

    /** Charge une pesée de l'historique dans le formulaire (valeurs et date modifiables). */
    startEdit(entry: BodyweightEntry): void {
      this.editingDate = entry.date;
      this.newDate = entry.date;
      this.newWeight = entry.weight;
      this.newBf = entry.bodyFatPct;
      this.newNote = entry.note ?? '';
      this.pendingReplaceDate = '';
      hapticLight();
      showFormNow();
      document.getElementById('bw-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },

    cancelEdit(): void {
      this._resetForm();
    },

    cancelReplace(): void {
      this.pendingReplaceDate = '';
    },

    _resetForm(): void {
      this.newWeight = null;
      this.newBf = null;
      this.newNote = '';
      this.newDate = localIsoDate();
      this.editingDate = null;
      this.pendingReplaceDate = '';
    },

    async removeEntry(date: string): Promise<void> {
      const before = this.entries;
      const next = before.filter((e) => e.date !== date);
      try {
        const deps = await getDeps();
        await deps.storage.set(STORAGE_KEY_ENTRIES, next);
        // Jour écarté : la pesée ne revient pas au prochain import d'Apple Santé.
        await dismissHealthWeight(deps.storage, date);
        this.entries = next;
        if (this.editingDate === date) this._resetForm();
        window.dispatchEvent(new Event(BODY_CHANGED_EVENT));
        hapticLight();
        this._offerUndo(before, `Pesée du ${this.formatDate(date)} supprimée`);
      } catch (err) {
        console.error('[bodyweight] removeEntry failed:', err);
        notify('error', 'Échec de suppression. Réessaie.');
      }
    },

    _offerUndo(before: BodyweightEntry[], label: string): void {
      this.undoEntries = before;
      this.undoLabel = label;
      if (this._undoTimer) clearTimeout(this._undoTimer);
      this._undoTimer = setTimeout(() => {
        this.undoEntries = null;
      }, 6000);
    },

    async undoLast(): Promise<void> {
      const before = this.undoEntries;
      if (!before) return;
      this.undoEntries = null;
      if (this._undoTimer) clearTimeout(this._undoTimer);
      try {
        const deps = await getDeps();
        await deps.storage.set(STORAGE_KEY_ENTRIES, before);
        this.entries = before;
        window.dispatchEvent(new Event(BODY_CHANGED_EVENT));
      } catch (err) {
        notifyWriteFailed('la pesée', err);
      }
    },

    /** « 2 déc. », avec l'année seulement si ce n'est pas l'année en cours (« 28 nov. 2025 »). */
    formatDate(iso: string): string {
      try {
        const d = localDayDate(iso.slice(0, 10)) ?? new Date(iso);
        return frDate(d, {
          day: 'numeric',
          month: 'short',
          ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' as const } : {}),
        });
      } catch {
        return iso;
      }
    },

    /**
     * Sens « favorable » d'une variation : si un objectif est fixé, on compare
     * à la direction de l'objectif (perte ou prise) ; sinon une baisse est
     * considérée favorable (comportement historique de l'écran).
     */
    _goodWhenDown(): boolean {
      const g = this._goal;
      // Objectif = poids de départ (maintien) : comme sans objectif, une baisse est favorable.
      return g ? g.goodWhenDown || this.goalWeight === (this._goalStart?.weight ?? null) : true;
    },

    /** Classe de couleur d'une variation : vert si favorable, rouge sinon, gris si stable. */
    toneClass(d: number | null | undefined): string {
      if (d === null || d === undefined || Math.abs(d) <= 0.05) return 'text-gray-500';
      const good = d < 0 ? this._goodWhenDown() : !this._goodWhenDown();
      return good ? 'text-kinetic-teal' : 'text-kinetic-electric';
    },

    /** Orientation de la flèche de tendance (flèche → tournée vers le haut ou le bas). */
    arrowClass(d: number | null | undefined): string {
      if (d === null || d === undefined || Math.abs(d) <= 0.05) return '';
      return d > 0 ? '-rotate-45' : 'rotate-45';
    },

    /** Variation signée formatée : « +0,4 », « −0,3 », « 0,0 » (jamais « +0,0 »). */
    signed(d: number | null | undefined): string {
      const v = d ?? 0;
      const abs = Math.abs(v).toFixed(1);
      if (abs === '0.0') return loc(abs);
      return (v > 0 ? '+' : '\u2212') + loc(abs);
    },

    /** Parcours au doigt de la courbe (directive x-scrub) : un point par pesée. */
    chartScrub(): ScrubData | null {
      const pts = this.filteredEntries;
      if (pts.length < 2) return null;
      const g = bodyweightChartGeometry(pts, this.hasGoal ? this.goalWeight : null);
      return {
        w: g.W,
        h: g.H,
        top: g.plotT - 4,
        bottom: g.plotB,
        points: pts.map((e, i) => ({
          x: g.coords[i]![0],
          y: g.coords[i]![1],
          label: this.formatDate(e.date),
          value: `${loc(e.weight.toFixed(1))} kg`,
        })),
      };
    },

    chartSvg(): string {
      const pts = this.filteredEntries;
      if (pts.length < 2) return '';

      // Courbe : `text-kinetic-neon/100` garde le jaune d'accent dans les deux modes
      // (la règle claire de `.text-kinetic-neon` vise le texte, pas les tracés).
      const isLight =
        typeof document !== 'undefined' &&
        document.documentElement.getAttribute('data-mode') === 'light';
      const areaTop = isLight ? '0.2' : '0.3';
      // Chaque pesée compte : une date corrigée au milieu de la série redessine la courbe.
      const version = `${isLight ? 'l' : 'd'}:${this.goalWeight ?? ''}:${pts.map((e) => `${e.date}=${e.weight}`).join()}`;
      if (this._chartSvgVersion === version && this._chartSvgCache) return this._chartSvgCache;

      const { W, H, plotL, plotR, plotB, lo, hi, goal, showGoal, sy, coords } =
        bodyweightChartGeometry(pts, this.hasGoal ? this.goalWeight : null);
      const fmtKg = (v: number) => (Number.isInteger(v) ? String(v) : loc(v.toFixed(1)));

      const linePath = smoothPath(coords);
      const areaPath =
        linePath +
        ` L${coords.at(-1)![0].toFixed(1)} ${plotB} L${coords[0]![0].toFixed(1)} ${plotB} Z`;

      // Grille neutre : 3 graduations (haut, milieu, bas), couleur système.
      const ticks = [hi, (hi + lo) / 2, lo];
      const grid = ticks
        .map((v) => {
          const y = sy(v).toFixed(1);
          return (
            `<line x1="${plotL}" y1="${y}" x2="${plotR}" y2="${y}" class="text-gray-500" stroke="currentColor" stroke-opacity="0.18" stroke-width="1" stroke-dasharray="2 5" stroke-linecap="round"/>` +
            `<text x="${W - 2}" y="${(+y + 4).toFixed(1)}" text-anchor="end" class="text-gray-500" fill="currentColor" font-size="11.5">${fmtKg(v)}</text>`
          );
        })
        .join('');

      let goalLine = '';
      if (showGoal && goal !== null) {
        const gy = sy(goal).toFixed(1);
        goalLine =
          `<line x1="${plotL}" y1="${gy}" x2="${plotR}" y2="${gy}" class="text-kinetic-teal" stroke="currentColor" stroke-width="1.25" stroke-dasharray="3 4" stroke-linecap="round"/>` +
          `<text x="${plotL + 2}" y="${(+gy - 5).toFixed(1)}" class="text-kinetic-teal" fill="currentColor" font-size="11.5" font-weight="600">Objectif ${fmtKg(goal)}</text>`;
      }

      // Points intermédiaires discrets quand la série est courte.
      const dots =
        pts.length <= 20
          ? coords
              .slice(0, -1)
              .map(
                ([x, y]) =>
                  `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.75" class="text-kinetic-neon/100" fill="currentColor" fill-opacity="0.55"/>`,
              )
              .join('')
          : '';

      const [lastX, lastY] = coords.at(-1)!;
      const startLabel = this.formatDate(pts[0]!.date);
      const endLabel = this.formatDate(pts.at(-1)!.date);

      const svg = `<svg width="100%" viewBox="0 0 ${W} ${H}" role="img" aria-label="Courbe de poids, du ${startLabel} au ${endLabel}">
        <defs>
          <linearGradient id="bw-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" class="text-kinetic-neon/100" stop-color="currentColor" stop-opacity="${areaTop}"/>
            <stop offset="0.55" class="text-kinetic-neon/100" stop-color="currentColor" stop-opacity="${(+areaTop / 5).toFixed(2)}"/>
            <stop offset="1" class="text-kinetic-neon/100" stop-color="currentColor" stop-opacity="0"/>
          </linearGradient>
          <linearGradient id="bw-line" gradientUnits="userSpaceOnUse" x1="${plotL}" y1="0" x2="${plotR}" y2="0">
            <stop offset="0" class="text-kinetic-neon/100" stop-color="currentColor" stop-opacity="0.55"/>
            <stop offset="1" class="text-kinetic-neon/100" stop-color="currentColor" stop-opacity="1"/>
          </linearGradient>
        </defs>
        ${grid}
        ${goalLine}
        <path d="${areaPath}" fill="url(#bw-area)"/>
        <path d="${linePath}" fill="none" class="text-kinetic-neon/100" stroke="currentColor" stroke-opacity="${isLight ? '0.12' : '0.22'}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${linePath}" fill="none" stroke="url(#bw-line)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        ${dots}
        <circle cx="${lastX.toFixed(1)}" cy="${lastY.toFixed(1)}" r="8.5" class="text-kinetic-neon/100" fill="currentColor" fill-opacity="0.2"/>
        <circle cx="${lastX.toFixed(1)}" cy="${lastY.toFixed(1)}" r="6" class="text-kinetic-surface" fill="currentColor"/>
        <circle cx="${lastX.toFixed(1)}" cy="${lastY.toFixed(1)}" r="4.25" class="text-kinetic-neon/100" fill="currentColor"/>
        <text x="${plotL}" y="${H - 6}" class="text-gray-500" fill="currentColor" font-size="11.5">${startLabel}</text>
        <text x="${plotR}" y="${H - 6}" text-anchor="end" class="text-gray-500" fill="currentColor" font-size="11.5">${endLabel}</text>
      </svg>`;
      this._chartSvgCache = svg;
      this._chartSvgVersion = version;
      return svg;
    },
  };
}
