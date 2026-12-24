import {
  cameraScanMessage,
  cameraScanSupported,
  scanBarcodeWithCamera,
} from '../lib/barcode-camera';
import Alpine from 'alpinejs';
import { Capacitor } from '@capacitor/core';
import { MACRO_COLORS } from '../lib/palette';
import { hapticLight, hapticSuccess } from '../lib/haptics';
import type { ContextMenuRequest } from '../lib/context-menu';
import { getDeps } from '../deps';
import {
  frNumber,
  appendToMeal,
  clampServingCount,
  copyableMeals,
  defaultServingChoice,
  DEFAULT_NUTRITION_PREFS,
  foodKey,
  favoriteInMeal,
  favoritesUsedIn,
  inferFavoriteMeals,
  isFavorite,
  lastGramsFor,
  MEAL_SLOTS,
  mealPortions,
  mealProteinTarget,
  mealSections,
  mealSlotForHour,
  mealTimingPlan,
  normalizeFavorites,
  nutritionDayBanner,
  nutritionDayBounds,
  nutritionDayFrom,
  nutritionDayLabel,
  nutritionDayStep,
  isPlannedDay,
  normalizeNutritionPrefs,
  normalizeRecents,
  normalizeRecipes,
  portionDetail,
  portionSummary,
  preferServing,
  pushRecent,
  recipePerServing,
  recipeServingPortion,
  recipeTotals,
  removeRecipe,
  matchServing,
  sanitizeFood,
  sanitizeServings,
  plausibleScan,
  scannedServings,
  servingsToGrams,
  servingSummary,
  servingText,
  shiftIsoDate,
  stepServingCount,
  withCatalogServings,
  STORAGE_KEYS,
  dayIntake,
  mealGrams,
  parseMealText,
  searchFoodDb,
  type MealLine,
  SHOWN_RECENT_FOODS,
  unloggableDates,
  withUnloggable,
  formatKcal,
  nutritionWeek,
  toUserMeasurements,
  weightPoints,
  type NutritionWeek,
  type WeekAdvice,
  type WeekRow,
  toggleFavorite,
  type FavoriteFood,
  upsertRecipe,
  validateRecipe,
  type CopyableMeal,
  type FoodPer100,
  type FoodPortion,
  type FoodServing,
  type MealLog,
  type MealSection,
  type MealTiming,
  type NutritionPlan,
  type NutritionPrefs,
  type RecentFood,
  type Recipe,
} from '@kinetic/core';
import { notifyWriteFailed } from '../lib/write-errors';
import { searchFoodsOnline } from '../lib/openfoodfacts';
import { plain } from '../lib/plain';
import { notify } from '../lib/notify';

interface ScannedFoodEntry {
  zeroKcal?: true;
  name: string;
  kcalPer100: number;
  proteinPer100: number;
  carbsPer100: number;
  fatPer100: number;
  /** Poids d'une portion du produit (OpenFoodFacts), s'il est connu. */
  servingSizeG?: number;
}

interface NutritionStoreShape {
  plan: NutritionPlan | null;
  todayLog: MealLog[];
  /** Jour affiché (« AAAA-MM-JJ », '' = aujourd'hui) et son journal. */
  day: string;
  dayLog: MealLog[];
  /** Jour affiché marqué « impossible à noter ». */
  dayUnloggable: boolean;
  setDayUnloggable(off: boolean): Promise<boolean>;
  init(): Promise<void>;
  showDay(date: string): Promise<void>;
  recalculatePlan(): Promise<void>;
  addMealItem(mealName: string, food: unknown, grams: number, date?: string): Promise<boolean>;
  applyDayLog(next: MealLog[], date?: string): Promise<boolean>;
  removeMealItem(mealName: string, idx: number, date?: string): Promise<boolean>;
  scanBarcode(barcode: string): Promise<ScannedFoodEntry | null>;
}

interface LocalFood {
  id: string;
  name: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  category: string;
  /** Portions usuelles `{ label, g }` (foods.fr.json), absentes = en grammes. */
  servings?: unknown;
  /** Anciens noms (« Blanc de poulet » avant « Blanc de poulet cru ») : portions retrouvées. */
  aliases?: unknown;
  /** Mots-clés de recherche (« chocolatine », « mcdo », « resto ») : jamais affichés. */
  keywords?: unknown;
  /** Mots vagues dont c'est l'aliment d'usage (« riz » : riz blanc cuit), dans une phrase. */
  usual?: string[];
  /** Portion d'une de mes recettes : le journal garde le lien. */
  recipeId?: string;
  /** Éditeur de recette : « + 1 tranche » (ou « + 100 g ») à côté du résultat. */
  addHint?: string;
}

/** Barre de macro telle que la renvoie le store (`$store.nutrition.macroBars`). */
interface MacroBarLike {
  key: 'proteinG' | 'carbsG' | 'fatG';
  label: string;
  pct: number;
  over: boolean;
  detail: string;
  consumed: number;
}

/**
 * Couleurs des trois macros (lib/palette.ts, partagées avec le store) :
 * protéines violet, glucides turquoise, lipides ambre. Elles ne suivent pas le
 * thème d'accent, qui colore déjà l'anneau des calories.
 */
export { MACRO_COLORS };

export interface MacroView {
  key: MacroBarLike['key'];
  label: string;
  detail: string;
  over: boolean;
  pct: number;
  /** Style de la barre : largeur en % (lue par les tests e2e) + dégradé. */
  barStyle: string;
  /** Pastille de légende. */
  dotStyle: string;
}

/** 0 → 100, borné, arrondi. */
export function clampPct(value: number, target: number): number {
  if (!(target > 0) || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round((value / target) * 100)));
}

/** Variable CSS d'un anneau `.k-ring-value` (`--p: 0…100`). */
export function ringVar(pct: number): string {
  const p = Number.isFinite(pct) ? Math.max(0, Math.min(100, Math.round(pct))) : 0;
  return `--p: ${p}`;
}

/** Barres de macros prêtes à afficher : couleur, largeur, pastille. */
export function macroViews(bars: readonly MacroBarLike[]): MacroView[] {
  return bars.map((b) => {
    const c = MACRO_COLORS[b.key];
    const pct = Math.max(0, Math.min(100, Math.round(b.pct || 0)));
    // Un minimum visible dès la première bouchée, sinon 0 %.
    const width = b.consumed > 0 && pct < 2 ? 2 : pct;
    return {
      key: b.key,
      label: b.label,
      detail: b.detail,
      over: b.over,
      pct,
      barStyle: `width: ${width}%; background-image: linear-gradient(90deg, ${c.from}, ${c.to}); box-shadow: 0 0 12px -2px ${c.glow}`,
      dotStyle: `background-color: ${c.from}`,
    };
  });
}

/** Nombre entier lisible (« 1 850 »), 0 pour une valeur absente ou négative. */
const int = (n: number): string => frNumber(Math.max(0, Math.round(Number.isFinite(n) ? n : 0)));

/** Réglages modifiés entre deux états. */
function changedPrefs(from: NutritionPrefs, to: NutritionPrefs): Partial<NutritionPrefs> {
  const old = new Map<string, unknown>(Object.entries(from));
  return Object.fromEntries(Object.entries(to).filter(([key, value]) => old.get(key) !== value));
}

/**
 * Texte des anneaux du jour pour les lecteurs d'écran (role="img") : chaque anneau avec
 * sa valeur, son objectif et sa part, ex. « Calories : 1 200 sur 2 000 kcal (60 %). ».
 */
export function nutritionRingsAria(
  kcal: number,
  kcalTarget: number,
  bars: readonly { label: string; consumed: number; target?: number }[],
): string {
  const line = (label: string, v: number, t: number, unit: string) =>
    `${label} : ${int(v)} sur ${int(t)} ${unit} (${clampPct(v, t)} %).`;
  return [
    line('Calories', kcal, kcalTarget, 'kcal'),
    ...bars.map((b) => line(b.label, b.consumed, b.target ?? 0, 'g')),
  ].join(' ');
}

/** Message d'un jour encore vide (rien de noté), '' dès le premier aliment. */
export function nutritionEmptyHint(kcal: number, isToday: boolean, isPlanned: boolean): string {
  if (kcal > 0) return '';
  if (isToday)
    return 'Rien de noté aujourd’hui : ajoute ton premier repas, les anneaux se remplissent au fil de la journée.';
  if (isPlanned) return 'Prévois tes repas : ils compteront dans les anneaux de ce jour.';
  return 'Rien de noté ce jour-là : tu peux encore l’ajouter.';
}

function isoDay(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Adresse de la page pour un jour : `/nutrition` aujourd'hui, sinon `?date=AAAA-MM-JJ`. */
export function nutritionDayPath(day: string, today: string): string {
  return day === today ? '/nutrition' : `/nutrition?date=${day}`;
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function localToFood(f: LocalFood): FoodPer100 {
  const food: FoodPer100 = {
    name: f.name,
    kcalPer100: f.kcal,
    proteinPer100: f.protein,
    carbsPer100: f.carbs,
    fatPer100: f.fat,
  };
  const servings = sanitizeServings(f.servings);
  if (servings.length > 0) food.servings = servings;
  if (f.recipeId) food.recipeId = f.recipeId;
  return food;
}

/** Aliment à moi (récent, favori, recette, produit de marque) sous la forme d'un résultat. */
function foodToLocal(food: FoodPer100): LocalFood {
  const f: LocalFood = {
    id: `own-${foodKey(food)}`,
    name: food.name,
    kcal: food.kcalPer100,
    protein: food.proteinPer100,
    carbs: food.carbsPer100,
    fat: food.fatPer100,
    category: 'own',
    servings: food.servings,
  };
  if (food.recipeId) f.recipeId = food.recipeId;
  return f;
}

/** Champ numérique : vide = 0 (on n'oblige pas à écrire « 0 g de lipides »). */
function amount(v: unknown): number {
  return v === '' || v === null || v === undefined ? 0 : Number(v);
}

const servingsOf = (f: LocalFood | undefined): FoodServing[] | undefined =>
  f && localToFood(f).servings;

/** Résultat de l'éditeur de recette : « + 1 tranche », « + 100 g » sans portion. */
export function ingredientAddHint(f: LocalFood): string {
  const s = localToFood(f).servings?.[0];
  return s ? `+ ${servingText(1, s)}` : '+ 100 g';
}

/**
 * Résultat de la recherche : calories d'une portion usuelle (« 1 part · 168 kcal »), utile
 * pour estimer un repas pris dehors ; sinon pour 100 g.
 */
export function foodResultHint(f: LocalFood): string {
  const s = localToFood(f).servings?.[0];
  if (!s) return `${Math.round(f.kcal)} kcal / 100 g`;
  return `${servingText(1, s)} · ${Math.round((f.kcal * s.g) / 100)} kcal`;
}

/** Bouton −/+ d'une quantité en portions : « Retirer ½ tranche ». */
export function servingStepLabel(direction: number, serving: FoodServing): string {
  return `${direction < 0 ? 'Retirer' : 'Ajouter'} ${servingText(0.5, serving)}`;
}

/** Repas du journal prêt à afficher : anneau violet des protéines, copie d'hier possible. */
export interface MealSectionView extends Omit<MealSection, 'items'> {
  /** `detail` : « 2 tranches · 70 g · P 9 · G 29 · L 2 g ». */
  items: Array<MealSection['items'][number] & { detail: string }>;
  ringStyle: string;
  canCopyYesterday: boolean;
  /** « Protéines : 24 sur 40 g » (lecteurs d'écran). */
  proteinAria: string;
}

export function mealSectionViews(
  log: readonly MealLog[],
  yesterday: readonly MealLog[],
  targetG: number,
): MealSectionView[] {
  const yesterdayMeals = new Set(copyableMeals(yesterday).map((m) => m.mealName));
  return mealSections(log, MEAL_SLOTS, targetG).map((s) => ({
    ...s,
    items: s.items.map((item) => ({
      ...item,
      detail: portionDetail({ food: withDbServings(item.food), grams: item.grams }),
    })),
    ringStyle: ringVar(s.pct),
    canCopyYesterday: yesterdayMeals.has(s.mealName),
    proteinAria: `Protéines : ${Math.round(s.proteinG)} sur ${Math.round(s.targetG)} g`,
  }));
}

interface RecipeDraft {
  id: string;
  name: string;
  servings: number;
  ingredients: FoodPortion[];
  isNew: boolean;
}

/** Une ligne du repas écrit en une phrase : aliment retenu et poids, modifiables. */
interface MealRow extends MealLine<LocalFood> {
  pick: number;
  grams: number;
}

let _foodDb: LocalFood[] | null = null;
/** Portions de la base par nom d'aliment (foodKey) : pour les aliments enregistrés sans. */
const _catalog = new Map<string, FoodServing[]>();

async function loadFoodDb(): Promise<LocalFood[]> {
  if (_foodDb) return _foodDb;
  try {
    const res = await fetch('/foods.fr.json');
    _foodDb = (await res.json()) as LocalFood[];
    for (const f of _foodDb) {
      const food = localToFood(f);
      if (!food.servings) continue;
      _catalog.set(foodKey(food), food.servings);
      // Aliments enregistrés sous un ancien nom : mêmes portions (le nom seul a changé).
      for (const alias of Array.isArray(f.aliases) ? f.aliases : []) {
        if (typeof alias === 'string') _catalog.set(foodKey({ name: alias }), food.servings);
      }
    }
    return _foodDb;
  } catch {
    return [];
  }
}

/** Aliment enregistré avant les portions : portions de la base (si chargée) par son nom. */
function withDbServings(food: FoodPer100): FoodPer100 {
  return withCatalogServings(food, _catalog);
}

/**
 * Focus après l'affichage d'un bloc `x-if` (bascule portions ↔ grammes) : Alpine ne
 * le crée qu'au rendu suivant, d'où deux images.
 */
function focusAfterRender(id: string): void {
  if (typeof requestAnimationFrame !== 'function' || typeof document === 'undefined') return;
  requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(id)?.focus()));
}

type AddTab = 'search' | 'recents' | 'favorites' | 'recipes';
type SheetMode = 'add' | 'recipe' | 'copy';

/** Résultats de recherche montrés d'abord. */
const FOOD_PAGE = 8;

function emptyMeal(mealName: string) {
  return { mealName, name: '', grams: 100, kcal: 0, protein: 0, carbs: 0, fat: 0 };
}

export function nutrition() {
  return {
    /** Aujourd'hui (jour local), recalculé au passage de minuit. */
    today: isoDay(),
    _onNewDay: null as (() => void) | null,
    showAddForm: false,
    trainingToday: new Date().getDay() !== 0 && new Date().getDay() !== 6,
    newMeal: emptyMeal(mealSlotForHour(new Date().getHours()) as string),
    mealSlots: [...MEAL_SLOTS] as string[],
    /** Choix « Repas par jour » (segments). */
    mealCounts: [3, 4, 5, 6],

    // ── Feuille : ajout (onglets), recette, copie d'un autre jour ─────────────
    sheetMode: 'add' as SheetMode,
    addTab: 'search' as AddTab,

    // ── Recherche d'aliments ──────────────────────────────────────────────────
    foodQuery: '',
    foodResults: [] as LocalFood[],
    /** Résultats montrés (« Voir plus » les augmente). */
    foodLimit: FOOD_PAGE,
    foodHasMore: false,
    /** Une recherche a répondu : « Aucun aliment trouvé » peut s'afficher. */
    foodSearched: false,
    /** Repas écrit en une phrase, à vérifier avant d'ajouter. */
    mealLines: [] as MealRow[],
    mealAdding: false,
    /** Produits de marque (Open Food Facts), à la demande. */
    brandMode: false,
    brandLoading: false,
    /** Saisie manuelle : valeurs pour la quantité mangée, au lieu de pour 100 g. */
    manualTotal: false,
    selectedFood: null as LocalFood | null,
    foodDbReady: false,

    // ── Quantité en portions (« 2 tranches · 70 g ») ─────────────────────────
    /** Portions de l'aliment du formulaire (vide = saisie en grammes seulement). */
    servings: [] as FoodServing[],
    servingIdx: 0,
    servingCount: 1,
    /** L'utilisateur a choisi « En grammes » pour cet aliment. */
    inGrams: false,
    /** Nom de l'aliment à qui appartiennent ces portions (renommé = plus de portion). */
    servingsFor: '',

    // ── Scan code-barres (OpenFoodFacts) ──────────────────────────────────────
    barcode: '',
    cameraScan: cameraScanSupported(),
    scanning: false,

    // ── Bibliothèque : récents, favoris, recettes, réglages ──────────────────
    recents: [] as RecentFood[],
    /** QA-08 : échec d’écriture des « récents » déjà signalé pendant cette visite. */
    _recentsWarned: false,
    favorites: [] as FavoriteFood[],
    /** Onglet Favoris : aussi ceux des autres repas. */
    showAllFavs: false,
    recipes: [] as Recipe[],
    prefs: { ...DEFAULT_NUTRITION_PREFS } as NutritionPrefs,
    /** Aliments, recettes et réglages enregistrés lus : avant, listes vides et valeurs par défaut. */
    _libraryRead: false,
    _libraryLoad: null as Promise<void> | null,
    /** Stagnation du poids face à l'objectif (perte ou prise), null = rien à proposer. */
    week: null as NutritionWeek | null,
    /** Champ « objectif par repas » : '' = automatique. */
    perMealInput: '' as string | number,
    yesterdayLog: [] as MealLog[],
    remindersNative: Capacitor.isNativePlatform(),

    // ── Annuler (ajout rapide, copie, recette) ────────────────────────────────
    undoLog: null as MealLog[] | null,
    /** Jour dont « Annuler » rétablit le journal (pas forcément celui affiché ensuite). */
    undoDay: '',
    undoLabel: '',
    _undoTimer: null as ReturnType<typeof setTimeout> | null,

    // ── Éditeur de recette ────────────────────────────────────────────────────
    recipeDraft: null as RecipeDraft | null,
    recipeQuery: '',
    recipeResults: [] as LocalFood[],
    recipeError: '',
    confirmDeleteRecipe: false,

    // ── Copier un repas d'un autre jour ───────────────────────────────────────
    copyTarget: '',
    copyDate: '',
    copyLog: [] as MealLog[],
    copyMeals: [] as CopyableMeal[],
    copyLoading: false,

    // ── Jour affiché : aujourd'hui, un jour passé (oubli) ou à venir (prévu) ──
    /** Jour affiché (« AAAA-MM-JJ ») : celui du store, aujourd'hui par défaut. */
    get shownDay(): string {
      const store = Alpine.store('nutrition') as NutritionStoreShape | undefined;
      return store?.day || this.today;
    },

    get isToday(): boolean {
      return this.shownDay === this.today;
    },

    get isPlanned(): boolean {
      return isPlannedDay(this.shownDay, this.today);
    },

    /** « Aujourd'hui », « Hier », « Demain », « lun. 30 nov. » */
    get dayTitle(): string {
      return nutritionDayLabel(this.shownDay, this.today);
    },

    /** Lu par les lecteurs d'écran à chaque changement de jour. */
    get dayAnnounce(): string {
      return this.isPlanned ? `${this.dayTitle}, repas prévus` : `Journal : ${this.dayTitle}`;
    },

    get dayMin(): string {
      return nutritionDayBounds(this.today).min;
    },

    get dayMax(): string {
      return nutritionDayBounds(this.today).max;
    },

    get prevDisabled(): boolean {
      return nutritionDayStep(this.shownDay, -1, this.today) === null;
    },

    get nextDisabled(): boolean {
      return nutritionDayStep(this.shownDay, 1, this.today) === null;
    },

    get dayBannerTitle(): string {
      return nutritionDayBanner(this.shownDay, this.today).title;
    },

    get dayBannerNote(): string {
      return nutritionDayBanner(this.shownDay, this.today).note;
    },

    /** Titre du journal : « Journal du jour », « Journal d'hier », « Repas prévus ». */
    get journalTitle(): string {
      if (this.isToday) return 'Journal du jour';
      if (this.isPlanned) return 'Repas prévus';
      return this.dayTitle === 'Hier' ? "Journal d'hier" : `Journal du ${this.dayTitle}`;
    },

    // ── Journée « impossible à noter » (repas à l'extérieur…) : hors moyennes ──
    get dayUnloggable(): boolean {
      const store = Alpine.store('nutrition') as NutritionStoreShape | undefined;
      return store?.dayUnloggable === true;
    },

    /** Un jour à venir ne se marque pas : il n'entre encore dans aucune moyenne. */
    get canMarkUnloggable(): boolean {
      return !this.isPlanned && !this.dayUnloggable;
    },

    async setUnloggable(off: boolean): Promise<void> {
      const store = Alpine.store('nutrition') as NutritionStoreShape;
      if (!(await store.setDayUnloggable(off))) return;
      notify('info', off ? 'Journée non comptée dans tes moyennes' : 'Journée de nouveau comptée');
      void this.loadStall();
    },

    /** Sous l'anneau : « consommé », ou « prévu » pour un jour à venir. */
    get consumedLabel(): string {
      return this.isPlanned ? 'Prévu' : 'Consommé';
    },

    /** « Copier le repas d'hier » (aujourd'hui), sinon « de la veille » du jour affiché. */
    get copyPrevText(): string {
      return this.isToday ? 'Copier le repas d’hier' : 'Copier le repas de la veille';
    },

    copyPrevAria(mealName: string): string {
      return `${this.copyPrevText} dans ${mealName}`;
    },

    /**
     * Affiche un jour (ramené dans les bornes) : journal, veille pour « Copier », adresse
     * de la page (rechargement et retour gardent le jour).
     */
    async openDay(raw: string): Promise<void> {
      const day = nutritionDayFrom(raw, this.today);
      const store = Alpine.store('nutrition') as NutritionStoreShape;
      this.undoLog = null; // « Annuler » visait le jour quitté
      // La veille de l'ancien jour ne doit pas servir (« Copier ») pendant la lecture.
      if (day !== this.shownDay) this.yesterdayLog = [];
      const shown = store.showDay(day);
      this._syncUrl(day);
      await Promise.all([shown, this._loadEve(day)]);
    },

    shiftDay(step: number): void {
      const next = nutritionDayStep(this.shownDay, step, this.today);
      if (next) void this.openDay(next);
    },

    goToday(): void {
      void this.openDay(this.today);
    },

    /** Sélecteur de date natif : un jour vide (effacé) ne change rien. */
    pickDay(value: string): void {
      if (value) void this.openDay(value);
    },

    /** Ouvre le calendrier natif au toucher du libellé (navigateurs qui le permettent). */
    openPicker(event: Event): void {
      const input = event.target as HTMLInputElement & { showPicker?: () => void };
      try {
        input.showPicker?.();
      } catch {
        /* déjà ouvert, ou geste non reconnu : la saisie clavier reste possible */
      }
    },

    _syncUrl(day: string): void {
      if (typeof window === 'undefined' || !window.history?.replaceState) return;
      if (window.location.pathname !== '/nutrition') return;
      const path = nutritionDayPath(day, this.today);
      if (window.location.pathname + window.location.search !== path)
        window.history.replaceState(window.history.state, '', path);
    },

    /** Journal de la veille du jour affiché (« Copier le repas d'hier / de la veille »). */
    async _loadEve(day: string): Promise<void> {
      try {
        const { storage } = await getDeps();
        const eve = await storage.get<MealLog[]>(STORAGE_KEYS.NUTRITION_LOG(shiftIsoDate(day, -1)));
        if (this.shownDay === day) this.yesterdayLog = Array.isArray(eve) ? eve : [];
      } catch (err) {
        console.warn('[nutrition] eve load failed:', err);
      }
    },

    /**
     * Minuit passé, page ouverte : qui suivait aujourd'hui passe au nouveau jour ; un jour
     * choisi exprès reste affiché (son libellé, « Hier », se met à jour tout seul) ; un
     * jour prévu devenu aujourd'hui est relu (journal, veille, adresse sans `?date=`).
     */
    _rollDay(): void {
      const now = isoDay();
      if (now === this.today) return;
      const wasToday = this.isToday;
      this.today = now;
      if (wasToday || this.shownDay === now) void this.openDay(now);
      else this._syncUrl(this.shownDay);
    },

    /** Barres de macros colorées (protéines, glucides, lipides). */
    get macroViews(): MacroView[] {
      const store = Alpine.store('nutrition') as { macroBars?: MacroBarLike[] } | undefined;
      return macroViews(store?.macroBars ?? []);
    },

    /** Anneau des calories (extérieur). */
    get kcalRingStyle(): string {
      const store = Alpine.store('nutrition') as
        | { plan: NutritionPlan | null; consumed?: { kcal: number } }
        | undefined;
      return ringVar(clampPct(store?.consumed?.kcal ?? 0, store?.plan?.macros?.kcal ?? 0));
    },

    /** Anneaux lus par les lecteurs d'écran : valeurs, objectifs et parts en clair. */
    get ringsAria(): string {
      const store = Alpine.store('nutrition') as
        | {
            plan: NutritionPlan | null;
            consumed?: { kcal: number };
            macroBars?: { label: string; consumed: number; target: number }[];
          }
        | undefined;
      return nutritionRingsAria(
        store?.consumed?.kcal ?? 0,
        store?.plan?.macros?.kcal ?? 0,
        store?.macroBars ?? [],
      );
    },

    /** Jour vide : invitation à noter le premier repas (sous les anneaux). */
    get emptyHint(): string {
      const store = Alpine.store('nutrition') as { consumed?: { kcal: number } } | undefined;
      return nutritionEmptyHint(store?.consumed?.kcal ?? 0, this.isToday, this.isPlanned);
    },

    /** Anneaux intérieurs des macros, dans l'ordre protéines, glucides, lipides. */
    macroRingStyle(key: MacroBarLike['key']): string {
      const v = this.macroViews.find((m) => m.key === key);
      return ringVar(v ? v.pct : 0);
    },

    macroRingColor(key: MacroBarLike['key']): string {
      return `color: ${MACRO_COLORS[key].from}`;
    },

    get mealTimings(): MealTiming[] {
      const store = Alpine.store('nutrition') as NutritionStoreShape | undefined;
      const plan = store?.plan;
      if (!plan) return [];
      return mealTimingPlan(plan, this.trainingToday);
    },

    // ── Protéines réparties ───────────────────────────────────────────────────
    get dailyProteinG(): number {
      const store = Alpine.store('nutrition') as NutritionStoreShape | undefined;
      return store?.plan?.macros?.proteinG ?? 0;
    },

    get autoPerMealG(): number {
      return mealProteinTarget(this.dailyProteinG, { ...this.prefs, proteinPerMealG: null });
    },

    get perMealTargetG(): number {
      return mealProteinTarget(this.dailyProteinG, this.prefs);
    },

    get sections(): MealSectionView[] {
      const store = Alpine.store('nutrition') as NutritionStoreShape | undefined;
      void this.foodDbReady; // portions de la base, une fois chargée
      return mealSectionViews(store?.dayLog ?? [], this.yesterdayLog, this.perMealTargetG);
    },

    // ── Listes de la feuille d'ajout ──────────────────────────────────────────
    get recentViews() {
      void this.foodDbReady; // portions de la base, une fois chargée
      return this.recents.slice(0, SHOWN_RECENT_FOODS).map((r, i) => ({
        i,
        key: foodKey(r.food),
        name: r.food.name,
        summary: portionSummary({ food: withDbServings(r.food), grams: r.grams }),
        fav: isFavorite(this.favorites, r.food, this.newMeal.mealName),
      }));
    },

    /** Tous les favoris (éditeur de recette) ; `here` : favori du repas choisi. */
    get favoriteViews() {
      void this.foodDbReady; // portions de la base, une fois chargée
      const meal = this.newMeal.mealName;
      return this.favorites.map((f, i) => {
        const food = withDbServings(f);
        return {
          i,
          key: foodKey(f),
          name: f.name,
          here: favoriteInMeal(f, meal),
          summary: portionSummary({ food, grams: lastGramsFor(this.recents, food) }),
        };
      });
    },

    /** Onglet Favoris : ceux du repas choisi (tous si « Voir les autres »), les siens d'abord. */
    get mealFavoriteViews() {
      const all = this.favoriteViews;
      const here = all.filter((f) => f.here);
      return this.showAllFavs ? [...here, ...all.filter((f) => !f.here)] : here;
    },

    get otherFavoriteCount(): number {
      return this.favorites.filter((f) => !favoriteInMeal(f, this.newMeal.mealName)).length;
    },

    get allFavsLabel(): string {
      const n = this.otherFavoriteCount;
      if (this.showAllFavs) return 'Masquer les favoris des autres repas';
      return n > 1 ? `Voir les ${n} favoris des autres repas` : 'Voir le favori des autres repas';
    },

    get recipeViews() {
      return this.recipes.map((r) => {
        const s = recipePerServing(r);
        return {
          id: r.id,
          name: r.name,
          summary: `1 portion · ${s.grams} g · ${s.kcal} kcal · P ${Math.round(s.proteinG)} g`,
          detail: `${r.servings} portion${r.servings > 1 ? 's' : ''} · ${r.ingredients.length} ingrédient${r.ingredients.length > 1 ? 's' : ''}`,
        };
      });
    },

    /**
     * Portions de l'aliment du formulaire, tant qu'il garde son nom : renommé en
     * saisie manuelle (« Brioche » au lieu de « Pain complet »), ce n'est plus lui.
     */
    get activeServings(): FoodServing[] {
      return this.servings.length > 0 &&
        foodKey({ name: this.newMeal.name }) === foodKey({ name: this.servingsFor })
        ? this.servings
        : [];
    },

    get hasServings(): boolean {
      return this.activeServings.length > 0;
    },

    /** Le formulaire propose la quantité en portions. */
    get portionMode(): boolean {
      return this.hasServings && !this.inGrams;
    },

    get currentServing(): FoodServing | null {
      const servings = this.activeServings;
      return servings[this.servingIdx] ?? servings[0] ?? null;
    },

    /** − à ½, + à 20 : sans effet, signalé aux lecteurs d'écran (le focus reste). */
    get servingDecDisabled(): string {
      return stepServingCount(this.servingCount, -1) === this.servingCount ? 'true' : 'false';
    },

    get servingIncDisabled(): string {
      return stepServingCount(this.servingCount, 1) === this.servingCount ? 'true' : 'false';
    },

    /** En portions, seul le libellé « 2 tranches · 70 g » est annoncé (pas aussi l'aperçu). */
    get previewLive(): string {
      return this.portionMode ? 'off' : 'polite';
    },

    /** « 2 tranches · 70 g » */
    get servingLabel(): string {
      const s = this.currentServing;
      return s ? servingSummary(this.servingCount, s) : '';
    },

    get servingDecLabel(): string {
      const s = this.currentServing;
      return s ? servingStepLabel(-1, s) : '';
    },

    get servingIncLabel(): string {
      const s = this.currentServing;
      return s ? servingStepLabel(1, s) : '';
    },

    /** Choix de la portion (pastilles) quand l'aliment en a plusieurs. */
    get servingChips() {
      return this.activeServings.map((s, i) => ({
        i,
        text: s.label,
        pressed: i === this.servingIdx ? 'true' : 'false',
      }));
    },

    /** Lien « En portions (tranche) » depuis la saisie en grammes. */
    get portionsLinkLabel(): string {
      const s = this.currentServing;
      return s ? `En portions (${s.label})` : '';
    },

    /**
     * Valeurs du formulaire ramenées à 100 g. Calories laissées vides : calculées d'après
     * les protéines, glucides et lipides (4, 4 et 9 kcal par gramme).
     */
    get mealPer100() {
      const m = this.newMeal;
      const k = this.manualTotal && m.grams > 0 ? 100 / m.grams : 1;
      const per = (v: unknown): number => Math.round(amount(v) * k * 100) / 100;
      const [p, c, f] = [per(m.protein), per(m.carbs), per(m.fat)];
      return {
        kcalPer100: per(m.kcal) || Math.round(4 * p + 4 * c + 9 * f),
        proteinPer100: p,
        carbsPer100: c,
        fatPer100: f,
      };
    },

    /** Aperçu : ce que la quantité choisie apporte. */
    get preview() {
      const v = this.mealPer100;
      const k = Number(this.newMeal.grams) / 100 || 0;
      return {
        kcal: Math.round(v.kcalPer100 * k),
        protein: Math.round(v.proteinPer100 * k),
        carbs: Math.round(v.carbsPer100 * k),
        fat: Math.round(v.fatPer100 * k),
      };
    },

    setManualTotal(on: boolean): void {
      this.manualTotal = on;
    },
    /** Champ touché : son contenu est sélectionné, on tape par-dessus le « 0 ». */
    selectField(e: Event): void {
      (e.target as HTMLInputElement).select();
    },

    get currentFood(): FoodPer100 | null {
      return sanitizeFood({
        name: this.newMeal.name,
        ...this.mealPer100,
        servings: plain(preferServing(this.activeServings, this.servingIdx)),
      });
    },

    get currentIsFavorite(): boolean {
      const food = this.currentFood;
      return food ? isFavorite(this.favorites, food, this.newMeal.mealName) : false;
    },

    get sheetTitle(): string {
      if (this.sheetMode === 'recipe')
        return this.recipeDraft?.isNew ? 'Nouvelle recette' : 'Modifier la recette';
      if (this.sheetMode === 'copy') return `Copier dans « ${this.copyTarget} »`;
      // Autre jour que aujourd'hui : rappelé dans le titre de la feuille (pas d'ajout à l'aveugle).
      return this.isToday ? 'Ajouter un aliment' : `Ajouter un aliment · ${this.dayTitle}`;
    },

    get recipeSummary(): string {
      const d = this.recipeDraft;
      if (!d || d.ingredients.length === 0)
        return 'Ajoute des ingrédients pour calculer les macros.';
      const t = recipeTotals(d);
      const s = recipePerServing(d);
      return `Total ${t.grams} g · ${t.kcal} kcal — par portion : ${s.grams} g · ${s.kcal} kcal · P ${Math.round(s.proteinG)} · G ${Math.round(s.carbsG)} · L ${Math.round(s.fatG)} g`;
    },

    get recipeIngredientViews() {
      void this.foodDbReady; // portions de la base, une fois chargée
      return (this.recipeDraft?.ingredients ?? []).map((ing, i) => {
        const food = withDbServings(ing.food);
        const serving = food.servings?.[0];
        return {
          i,
          name: ing.food.name,
          grams: ing.grams,
          summary: portionSummary({ food, grams: ing.grams }),
          hasServing: Boolean(serving),
          decLabel: serving ? servingStepLabel(-1, serving) : '',
          incLabel: serving ? servingStepLabel(1, serving) : '',
        };
      });
    },

    async init(): Promise<void> {
      const store = Alpine.store('nutrition') as NutritionStoreShape;
      await store.init();
      // Jour demandé par lien (« /nutrition?date=AAAA-MM-JJ » depuis l'historique).
      const asked =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location?.search ?? '').get('date')
          : null;
      await this.openDay(asked ?? this.today);
      await store.recalculatePlan();
      await this.loadLibrary();
      await this.loadStall();
      // « Tirer pour rafraîchir » rappelle init() : une seule écoute à la fois.
      if (this._onNewDay && typeof window !== 'undefined')
        window.removeEventListener(STORAGE_KEYS.EVENT_NEW_DAY, this._onNewDay);
      this._onNewDay = () => this._rollDay();
      if (typeof window !== 'undefined')
        window.addEventListener(STORAGE_KEYS.EVENT_NEW_DAY, this._onNewDay);
      // Précharger la DB en arrière-plan pour une recherche instantanée
      void loadFoodDb().then(() => {
        this.foodDbReady = true;
      });
    },

    loadLibrary(): Promise<void> {
      this._libraryLoad ??= this._readLibrary().finally(() => {
        this._libraryLoad = null;
      });
      return this._libraryLoad;
    },

    /**
     * À attendre avant toute écriture : sur un téléphone lent, un geste fait avant la fin de
     * la lecture enregistrait une liste vide (ou les réglages par défaut) par-dessus.
     */
    async _libraryReady(): Promise<void> {
      if (!this._libraryRead) await this.loadLibrary();
      if (!this._libraryRead) throw new Error('données Nutrition illisibles');
    },

    async _readLibrary(): Promise<void> {
      const before = this._libraryRead ? plain(this.prefs) : DEFAULT_NUTRITION_PREFS;
      try {
        const { storage } = await getDeps();
        const [recents, favorites, recipes, prefs] = await Promise.all([
          storage.get<unknown>(STORAGE_KEYS.NUTRITION_RECENTS),
          storage.get<unknown>(STORAGE_KEYS.NUTRITION_FAVORITES),
          storage.get<unknown>(STORAGE_KEYS.NUTRITION_RECIPES),
          storage.get<unknown>(STORAGE_KEYS.NUTRITION_PREFS),
        ]);
        this.recents = normalizeRecents(recents);
        this.favorites = normalizeFavorites(favorites);
        this.recipes = normalizeRecipes(recipes);
        // Réglage touché pendant la lecture (téléphone lent) : il l'emporte sur l'ancien.
        const typing = String(this.perMealInput) !== String(before.proteinPerMealG ?? '');
        this.prefs = normalizeNutritionPrefs({
          ...normalizeNutritionPrefs(prefs),
          ...changedPrefs(before, plain(this.prefs)),
        });
        this._libraryRead = true;
        if (!typing) this.perMealInput = this.prefs.proteinPerMealG ?? '';
      } catch (err) {
        console.error('[nutrition] library load failed:', err);
      }
    },

    // ── Ouverture / fermeture de la feuille ───────────────────────────────────
    openAdd(mealName: string): void {
      this.sheetMode = 'add';
      // Un autre jour : l'heure actuelle ne dit rien du repas à noter, on garde le dernier choisi.
      if (mealName || this.isToday)
        this.newMeal.mealName = mealName || (mealSlotForHour(new Date().getHours()) as string);
      this.addTab = this.recents.length > 0 ? 'recents' : 'search';
      this.showAllFavs = false;
      this.showAddForm = true;
    },

    closeSheet(): void {
      this.showAddForm = false;
      this.confirmDeleteRecipe = false;
    },

    setTab(tab: AddTab): void {
      this.addTab = tab;
    },

    setMeal(mealName: string): void {
      this.newMeal.mealName = mealName;
    },

    destroy(): void {
      if (this._onNewDay && typeof window !== 'undefined')
        window.removeEventListener(STORAGE_KEYS.EVENT_NEW_DAY, this._onNewDay);
      this._onNewDay = null;
      if (this._undoTimer) clearTimeout(this._undoTimer);
    },

    // ── Journal : écriture + annulation ───────────────────────────────────────
    /** Journal brut (sans Proxy Alpine) d'un jour, lu dans le stockage. */
    async _readDayLog(day: string): Promise<MealLog[]> {
      const { storage } = await getDeps();
      return (await storage.get<MealLog[]>(STORAGE_KEYS.NUTRITION_LOG(day))) ?? [];
    },

    /**
     * Ajoute des aliments à un repas du jour AFFICHÉ (ou de `day`, figé par l'appelant),
     * propose « Annuler ».
     */
    async _appendPortions(
      mealName: string,
      portions: FoodPortion[],
      label: string,
      dayArg?: string,
    ): Promise<boolean> {
      if (portions.length === 0) return false;
      const store = Alpine.store('nutrition') as NutritionStoreShape;
      const day = dayArg || this.shownDay; // figé : l'écriture vise le jour vu au moment du geste
      try {
        const before = await this._readDayLog(day);
        const next = appendToMeal(before, mealName, plain(portions), {
          id: newId(),
          at: new Date().toISOString(),
        });
        if (!(await store.applyDayLog(next, day))) return false;
        hapticLight();
        this._afterLogChange(day);
        this._offerUndo(before, label, day);
        void this._favoritesUsedIn(
          mealName,
          portions.map((p) => p.food),
        );
        return true;
      } catch (err) {
        console.error('[nutrition] append failed:', err);
        notify('error', "Impossible d'ajouter. Réessaie.");
        return false;
      }
    },

    /** Retire un aliment du journal ; « Annuler » le remet à sa place. */
    async removeItem(mealName: string, idx: number, dayArg?: string): Promise<void> {
      const store = Alpine.store('nutrition') as NutritionStoreShape;
      const day = dayArg || this.shownDay;
      const before = await this._readDayLog(day);
      const item = mealPortions(before, mealName)[idx];
      if (!item || !(await store.removeMealItem(mealName, idx, day))) return;
      this._afterLogChange(day);
      this._offerUndo(before, `${item.food.name} retiré`, day);
    },

    /** « Annuler » ; hors d'aujourd'hui, le jour visé est dit (« … copié · Hier »). */
    _offerUndo(before: MealLog[], label: string, day: string): void {
      this.undoLog = before;
      this.undoDay = day;
      this.undoLabel =
        day === this.today ? label : `${label} · ${nutritionDayLabel(day, this.today)}`;
      if (this._undoTimer) clearTimeout(this._undoTimer);
      this._undoTimer = setTimeout(() => {
        this.undoLog = null;
      }, 6000);
    },

    async undoLast(): Promise<void> {
      const before = this.undoLog;
      if (!before) return;
      this.undoLog = null;
      if (this._undoTimer) clearTimeout(this._undoTimer);
      const store = Alpine.store('nutrition') as NutritionStoreShape;
      const day = this.undoDay || this.shownDay;
      if (await store.applyDayLog(plain(before), day)) this._afterLogChange(day);
    },

    /**
     * Rappel du soir recalculé (appli installée seulement) : il ne regarde que le journal
     * d'aujourd'hui, inutile après une saisie sur un autre jour.
     */
    _afterLogChange(day?: string): void {
      this.undoLog = null; // l'« Annuler » d'avant effacerait aussi ce changement
      if ((day && day !== isoDay()) || !Capacitor.isNativePlatform()) return;
      void import('../lib/protein-reminder').then((m) => m.syncProteinReminder());
    },

    async _remember(portion: FoodPortion): Promise<void> {
      try {
        await this._libraryReady();
        this.recents = pushRecent(plain(this.recents), plain(portion), new Date().toISOString());
        const { storage } = await getDeps();
        await storage.set(STORAGE_KEYS.NUTRITION_RECENTS, plain(this.recents));
      } catch (err) {
        // QA-08 : signalé une seule fois par visite — l'ajout lui-même a réussi (son toast
        // est déjà affiché), inutile de doubler le message à chaque aliment.
        if (this._recentsWarned) {
          console.warn('[nutrition] recents save failed:', err);
          return;
        }
        this._recentsWarned = true;
        notifyWriteFailed('tes aliments récents', err);
      }
    },

    // ── Ajout ultra-rapide ────────────────────────────────────────────────────
    async quickAddRecent(i: number): Promise<void> {
      const r = this.recents[i];
      if (!r) return;
      const portion = plain({ food: withDbServings(r.food), grams: r.grams });
      if (await this._appendPortions(this.newMeal.mealName, [portion], `${r.food.name} ajouté`))
        await this._remember(portion);
    },

    async quickAddFavorite(i: number): Promise<void> {
      const fav = this.favorites[i];
      if (!fav) return;
      const f = withDbServings(fav);
      const portion = plain({ food: f, grams: lastGramsFor(this.recents, f) });
      if (await this._appendPortions(this.newMeal.mealName, [portion], `${f.name} ajouté`))
        await this._remember(portion);
    },

    async addRecipeServing(id: string): Promise<void> {
      const recipe = this.recipes.find((r) => r.id === id);
      const portion = recipe ? recipeServingPortion(plain(recipe)) : null;
      if (!recipe || !portion) {
        notify('warning', 'Cette recette ne contient aucun ingrédient.');
        return;
      }
      await this._appendPortions(
        this.newMeal.mealName,
        [portion],
        `1 portion de ${recipe.name} ajoutée`,
      );
    },

    /** Ouvre l'aliment dans le formulaire pour choisir une autre quantité. */
    adjustFood(food: FoodPer100, grams: number): void {
      this.selectedFood = null;
      this.newMeal = {
        mealName: this.newMeal.mealName,
        name: food.name,
        grams,
        kcal: food.kcalPer100,
        protein: food.proteinPer100,
        carbs: food.carbsPer100,
        fat: food.fatPer100,
      };
      this.foodQuery = food.name;
      this._closeResults();
      this.addTab = 'search';
      this._setServings(sanitizeServings(withDbServings(food).servings), grams, true);
    },

    adjustRecent(i: number): void {
      const r = this.recents[i];
      if (r) this.adjustFood(r.food, r.grams);
    },

    adjustFavorite(i: number): void {
      const f = this.favorites[i];
      if (f) this.adjustFood(f, lastGramsFor(this.recents, withDbServings(f)));
    },

    // ── Favoris ───────────────────────────────────────────────────────────────
    /** Étoile : épingle ou retire l'aliment des favoris de ce repas (`mealName`). */
    async toggleFav(food: FoodPer100, mealName: string): Promise<void> {
      try {
        await this._libraryReady();
      } catch (err) {
        notifyWriteFailed('tes favoris', err);
        return;
      }
      const wasFav = isFavorite(this.favorites, food, mealName);
      const previous = this.favorites;
      this.favorites = toggleFavorite(plain(this.favorites), plain(food), mealName);
      hapticLight();
      if (!(await this._saveFavorites(previous))) return;
      notify(
        'info',
        wasFav
          ? `${food.name} retiré des favoris · ${mealName}`
          : `${food.name} épinglé en favori · ${mealName}`,
      );
    },

    /** Enregistre les favoris ; échec : `previous` remis et signalé. */
    async _saveFavorites(previous: FavoriteFood[] | null): Promise<boolean> {
      try {
        const { storage } = await getDeps();
        await storage.set(STORAGE_KEYS.NUTRITION_FAVORITES, plain(this.favorites));
        return true;
      } catch (err) {
        if (previous) {
          this.favorites = previous;
          notifyWriteFailed('tes favoris', err);
        } else console.warn('[nutrition] favoris non enregistrés :', err);
        return false;
      }
    },

    /** Favori ajouté à un autre repas : il apparaît désormais aussi dans celui-ci. */
    async _favoritesUsedIn(mealName: string, foods: FoodPer100[]): Promise<void> {
      const next = favoritesUsedIn(plain(this.favorites), plain(foods), mealName);
      if (!next) return;
      this.favorites = next;
      await this._saveFavorites(null);
    },

    toggleRecentFav(i: number): void {
      const r = this.recents[i];
      if (r) void this.toggleFav(r.food, this.newMeal.mealName);
    },

    /** Étoile d'un favori de l'onglet : retiré de ce repas, ou épinglé ici s'il est d'un autre. */
    starFavorite(i: number): void {
      const f = this.favorites[i];
      if (f) void this.toggleFav(f, this.newMeal.mealName);
    },

    toggleCurrentFav(): void {
      const food = this.currentFood;
      if (food) void this.toggleFav(food, this.newMeal.mealName);
    },

    /** Appui long sur un aliment du journal. */
    itemMenu(menu: ContextMenuRequest, mealName: string, idx: number): void {
      const store = Alpine.store('nutrition') as NutritionStoreShape;
      const item = mealPortions(store.dayLog, mealName)[idx];
      const day = this.shownDay;
      if (!item) return;
      const fav = isFavorite(this.favorites, item.food, mealName);
      menu.show([
        {
          label: 'Ajouter encore',
          icon: 'plus',
          run: () => this._appendPortions(mealName, [item], `${item.food.name} ajouté`, day),
        },
        {
          label: fav ? 'Retirer des favoris' : 'Épingler en favori',
          icon: 'plus',
          run: () => this.toggleFav(item.food, mealName),
        },
        {
          label: 'Retirer du repas',
          icon: 'trash',
          danger: true,
          run: () => this.removeItem(mealName, idx, day),
        },
      ]);
    },

    // ── Copier un repas ───────────────────────────────────────────────────────
    async copyYesterday(mealName: string): Promise<void> {
      const portions = mealPortions(plain(this.yesterdayLog), mealName);
      const eve = this.isToday ? "d'hier" : 'de la veille';
      if (portions.length === 0) {
        notify('info', `Aucun repas « ${mealName} » ${this.isToday ? 'hier' : 'la veille'}.`);
        return;
      }
      await this._appendPortions(
        mealName,
        portions,
        `Repas ${eve} copié (${portions.length} aliment${portions.length > 1 ? 's' : ''})`,
      );
    },

    async openCopy(mealName: string): Promise<void> {
      this.sheetMode = 'copy';
      this.copyTarget = mealName;
      this.copyDate = shiftIsoDate(this.shownDay, -1);
      this.showAddForm = true;
      await this.loadCopyDay();
    },

    async loadCopyDay(): Promise<void> {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(this.copyDate)) {
        this.copyMeals = [];
        return;
      }
      // Date tapée au clavier hors des bornes : ramenée à la plus proche, comme le journal.
      this.copyDate = nutritionDayFrom(this.copyDate, this.today);
      this.copyLoading = true;
      try {
        const { storage } = await getDeps();
        const log = (await storage.get<MealLog[]>(STORAGE_KEYS.NUTRITION_LOG(this.copyDate))) ?? [];
        this.copyLog = log;
        this.copyMeals = copyableMeals(log);
      } finally {
        this.copyLoading = false;
      }
    },

    /** Jour source : passé ou prévu (« j'ai mangé ce que j'avais prévu »), dans les bornes. */
    shiftCopyDay(days: number): void {
      const next = nutritionDayStep(this.copyDate, days, this.today);
      if (!next) return;
      this.copyDate = next;
      void this.loadCopyDay();
    },

    get copyDayLabel(): string {
      return nutritionDayLabel(this.copyDate, this.today);
    },

    get copyAtEnd(): boolean {
      return nutritionDayStep(this.copyDate, 1, this.today) === null;
    },

    async copyFrom(mealName: string): Promise<void> {
      const portions = mealPortions(plain(this.copyLog), mealName);
      const ok = await this._appendPortions(
        this.copyTarget,
        portions,
        `${mealName} copié dans ${this.copyTarget}`,
      );
      if (ok) this.closeSheet();
    },

    // ── Recettes ──────────────────────────────────────────────────────────────
    newRecipe(): void {
      this.recipeDraft = { id: newId(), name: '', servings: 2, ingredients: [], isNew: true };
      this._openRecipeEditor();
    },

    editRecipe(id: string): void {
      const r = this.recipes.find((x) => x.id === id);
      if (!r) return;
      this.recipeDraft = { ...plain(r), isNew: false };
      this._openRecipeEditor();
    },

    _openRecipeEditor(): void {
      this.recipeError = '';
      this.recipeQuery = '';
      this.recipeResults = [];
      this.confirmDeleteRecipe = false;
      this.barcode = '';
      this.sheetMode = 'recipe';
      this.showAddForm = true;
    },

    backToAdd(): void {
      this.sheetMode = 'add';
      this.addTab = 'recipes';
      this.recipeDraft = null;
      this.confirmDeleteRecipe = false;
    },

    addIngredient(food: FoodPer100, grams: number): void {
      if (!this.recipeDraft) return;
      const clean = sanitizeFood(plain(food));
      if (!clean) return;
      this.recipeDraft.ingredients = [...this.recipeDraft.ingredients, { food: clean, grams }];
      this.recipeError = '';
      this.recipeQuery = '';
      this.recipeResults = [];
      hapticLight();
    },

    /** Ingrédient de la base : 1 portion s'il en a une (« 1 tranche · 35 g »), sinon 100 g. */
    addIngredientFromSearch(food: LocalFood): void {
      const f = localToFood(food);
      const s = f.servings?.[0];
      this.addIngredient(f, s ? s.g : 100);
    },

    addIngredientFromFavorite(i: number): void {
      const f = this.favorites[i];
      if (f) this.addIngredient(withDbServings(f), lastGramsFor(this.recents, withDbServings(f)));
    },

    addIngredientFromRecent(i: number): void {
      const r = this.recents[i];
      if (r) this.addIngredient(withDbServings(r.food), r.grams);
    },

    setIngredientGrams(i: number, value: string): void {
      const d = this.recipeDraft;
      const grams = Math.round(Number(value) * 10) / 10;
      if (!d || !d.ingredients[i] || !Number.isFinite(grams) || grams <= 0) return;
      d.ingredients = d.ingredients.map((ing, k) => (k === i ? { ...ing, grams } : ing));
    },

    removeIngredient(i: number): void {
      if (!this.recipeDraft) return;
      this.recipeDraft.ingredients = this.recipeDraft.ingredients.filter((_, k) => k !== i);
    },

    async searchRecipeFood(): Promise<void> {
      const q = this.recipeQuery.trim().toLowerCase();
      if (q.length < 2) {
        this.recipeResults = [];
        return;
      }
      const db = await loadFoodDb();
      this.recipeResults = searchFoodDb(
        this._searchable(db).filter((f) => !f.recipeId),
        q,
        6,
      ).map((f) => ({
        ...f,
        addHint: ingredientAddHint(f),
      }));
    },

    async _saveRecipes(): Promise<void> {
      const { storage } = await getDeps();
      await storage.set(STORAGE_KEYS.NUTRITION_RECIPES, plain(this.recipes));
    },

    async saveRecipe(): Promise<void> {
      const d = this.recipeDraft;
      if (!d) return;
      const draft = plain(d);
      const recipe: Recipe = {
        id: draft.id,
        name: draft.name.trim(),
        servings: Math.round(Number(draft.servings)),
        ingredients: draft.ingredients
          .map((i) => ({ food: i.food, grams: Number(i.grams) }))
          .filter((i) => Number.isFinite(i.grams)),
        updatedAt: new Date().toISOString(),
      };
      const error = validateRecipe(recipe);
      if (error) {
        this.recipeError = error;
        return;
      }
      try {
        await this._libraryReady();
        this.recipes = upsertRecipe(plain(this.recipes), recipe);
        await this._saveRecipes();
        hapticSuccess();
        notify(
          'success',
          draft.isNew ? `Recette « ${recipe.name} » créée ✓` : 'Recette mise à jour ✓',
        );
        this.backToAdd();
      } catch (err) {
        console.error('[nutrition] recipe save failed:', err);
        notify('error', "Impossible d'enregistrer la recette. Réessaie.");
      }
    },

    async deleteRecipe(): Promise<void> {
      const d = this.recipeDraft;
      if (!d) return;
      if (!this.confirmDeleteRecipe) {
        this.confirmDeleteRecipe = true;
        return;
      }
      const previous = this.recipes;
      this.recipes = removeRecipe(plain(this.recipes), d.id);
      try {
        await this._saveRecipes();
        notify('info', `Recette « ${d.name} » supprimée`);
      } catch (err) {
        this.recipes = previous; // la recette est toujours enregistrée
        notifyWriteFailed('la suppression de la recette', err);
      }
      this.backToAdd();
    },

    // ── Point de la semaine : calories, protéines, poids et une correction ────
    /** Correction du moment (objectif, vitesse, apports…), une seule à la fois. */
    get stall(): WeekAdvice | null {
      return this.week?.advice ?? null;
    },

    /** Lit 28 jours de repas, les pesées et le profil, puis fait le point. */
    async loadStall(): Promise<void> {
      try {
        const { storage } = await getDeps();
        const today = this.today;
        const days = Array.from({ length: 28 }, (_, i) => shiftIsoDate(today, -(i + 1)));
        const [profile, rawWeights, unloggable, ...logs] = await Promise.all([
          storage.get<unknown>(STORAGE_KEYS.USER_PROFILE),
          storage.get<unknown>(STORAGE_KEYS.BODYWEIGHT_ENTRIES),
          storage.get<unknown>(STORAGE_KEYS.NUTRITION_UNLOGGABLE),
          ...days.map((d) => storage.get<unknown>(STORAGE_KEYS.NUTRITION_LOG(d))),
        ]);
        const store = Alpine.store('nutrition') as NutritionStoreShape;
        // Jours « impossibles à noter » écartés : pas de fausse stagnation.
        const intakes = withUnloggable(
          days.map((d, i) => dayIntake(d, logs[i])),
          unloggableDates(unloggable),
        );
        // Favoris d'avant (sans repas) : repas retrouvés dans ces 28 jours.
        const inferred = inferFavoriteMeals(plain(this.favorites), intakes);
        if (inferred) {
          this.favorites = inferred;
          void this._saveFavorites(null);
        }
        const p = profile as { weightAt?: string; createdAt?: string } | null;
        this.week = nutritionWeek({
          measures: toUserMeasurements(profile),
          intakes,
          weights: weightPoints(rawWeights),
          targetKcal: store.plan?.macros?.kcal,
          today,
          calibratedAt: this.prefs.calibratedAt,
          dismissedAt: this.prefs.stallDismissedAt,
          calibratedKcal: this.prefs.calibratedKcal,
          weightSince: (p?.weightAt ?? p?.createdAt)?.slice(0, 10),
        });
      } catch (err) {
        console.warn('[nutrition] point de la semaine indisponible :', err);
        this.week = null;
      }
    },

    stallTitle(): string {
      return this.stall?.title ?? 'Ta semaine';
    },

    stallText(): string {
      return this.stall?.text ?? this.week?.calm ?? '';
    },

    weekRows(): WeekRow[] {
      return this.week?.rows ?? [];
    },

    stallCanApply(): boolean {
      return this._stallTarget() !== null;
    },

    _stallTarget(): number | null {
      const s = this.stall;
      return s && 'newTargetKcal' in s ? s.newTargetKcal : null;
    },

    stallApplyLabel(): string {
      const kcal = this._stallTarget();
      return kcal === null ? '' : `Passer à ${formatKcal(kcal)} kcal`;
    },

    stallCloseLabel(): string {
      return this.stall ? 'Plus tard' : 'Vu';
    },

    /** Le plan part de la maintenance mesurée (et non de la formule). */
    calibrated(): boolean {
      return this.prefs.calibratedKcal !== null;
    },

    calibratedText(): string {
      const k = this.prefs.calibratedKcal;
      return k === null
        ? ''
        : `Objectif calculé sur ta maintenance mesurée (${formatKcal(k)} kcal).`;
    },

    async _saveCalibration(next: Partial<NutritionPrefs>, failure: string): Promise<boolean> {
      const prefs = normalizeNutritionPrefs({ ...plain(this.prefs), ...next });
      try {
        const { storage } = await getDeps();
        await storage.set(STORAGE_KEYS.NUTRITION_PREFS, prefs);
        this.prefs = prefs;
        return true;
      } catch (err) {
        notifyWriteFailed(failure, err);
        return false;
      }
    },

    /** Poids du profil remis à jour d'après les pesées. */
    async _saveProfileWeight(weightKg: number): Promise<boolean> {
      try {
        const { storage } = await getDeps();
        const profile = await storage.get<Record<string, unknown>>(STORAGE_KEYS.USER_PROFILE);
        if (!profile) return false;
        const updatedAt = new Date().toISOString();
        await storage.set(STORAGE_KEYS.USER_PROFILE, {
          ...profile,
          weightKg,
          weightAt: this.today,
          updatedAt,
        });
        return true;
      } catch (err) {
        notifyWriteFailed('ton nouvel objectif', err);
        return false;
      }
    },

    /** « Passer à … kcal » : poids du profil corrigé, ou maintenance mesurée retenue. */
    async applyStall(): Promise<void> {
      const s = this.stall;
      if (!s || !('newTargetKcal' in s)) return;
      const ok =
        s.kind === 'weight'
          ? await this._saveProfileWeight(s.weightKg)
          : await this._saveCalibration(
              {
                calibratedKcal: s.maintenanceKcal,
                calibratedAt: this.today,
                stallDismissedAt: null,
              },
              'ton nouvel objectif',
            );
      if (!ok) return;
      await (Alpine.store('nutrition') as NutritionStoreShape).recalculatePlan();
      await this.loadStall();
      hapticSuccess();
      const kcal = (Alpine.store('nutrition') as NutritionStoreShape).plan?.macros?.kcal;
      notify(
        'success',
        kcal ? `Nouvel objectif : ${formatKcal(kcal)} kcal par jour.` : 'Objectif mis à jour.',
      );
    },

    /** « Plus tard » : la carte revient dans 7 jours si rien ne change. */
    async dismissStall(): Promise<void> {
      if (await this._saveCalibration({ stallDismissedAt: this.today }, 'ton choix'))
        this.week = null;
    },

    /** Revient à l'objectif calculé par formule (profil). */
    async resetCalibration(): Promise<void> {
      const ok = await this._saveCalibration(
        { calibratedKcal: null, calibratedAt: null },
        'ton objectif',
      );
      if (!ok) return;
      await (Alpine.store('nutrition') as NutritionStoreShape).recalculatePlan();
      hapticLight();
    },

    // ── Réglages des protéines ────────────────────────────────────────────────
    async savePrefs(): Promise<void> {
      const raw = String(this.perMealInput ?? '').trim();
      const perMeal = raw === '' ? null : Number(raw);
      this.prefs = normalizeNutritionPrefs({ ...plain(this.prefs), proteinPerMealG: perMeal });
      try {
        await this._libraryReady();
        this.perMealInput = this.prefs.proteinPerMealG ?? '';
        const { storage } = await getDeps();
        await storage.set(STORAGE_KEYS.NUTRITION_PREFS, plain(this.prefs));
      } catch (err) {
        notifyWriteFailed('tes réglages de protéines', err);
      }
      this._afterLogChange();
    },

    setMealsPerDay(n: number): void {
      this.prefs.mealsPerDay = n;
      void this.savePrefs();
    },

    async toggleProteinReminder(): Promise<void> {
      const on = !this.prefs.proteinReminder;
      if (on && this.remindersNative) {
        const { requestReminderPermission } = await import('../lib/reminders');
        if (!(await requestReminderPermission()))
          notify(
            'warning',
            'Autorise les notifications de Kinetic dans les réglages du téléphone.',
          );
      }
      this.prefs.proteinReminder = on;
      await this.savePrefs();
    },

    // ── Quantité en portions ──────────────────────────────────────────────────
    /**
     * Portions de l'aliment du formulaire. `lastGrams` : dernière quantité connue —
     * proposée si elle tombe sur un nombre de portions, sinon 1 portion ; avec
     * `keepGrams`, une quantité qui ne tombe pas juste reste en grammes.
     */
    _setServings(servings: FoodServing[], lastGrams: number | null, keepGrams = false): void {
      this.manualTotal = false; // aliment choisi ou effacé : valeurs pour 100 g
      this.servings = servings;
      this.servingsFor = this.newMeal.name;
      const exact = lastGrams === null ? null : matchServing(servings, lastGrams);
      const choice = exact ?? defaultServingChoice(servings, null);
      this.servingIdx = choice?.index ?? 0;
      this.servingCount = choice?.count ?? 1;
      this.inGrams = Boolean(choice && keepGrams && !exact);
      if (choice && !this.inGrams) this._syncServingGrams();
    },

    _syncServingGrams(): void {
      const s = this.currentServing;
      if (s) this.newMeal.grams = servingsToGrams(this.servingCount, s);
    },

    stepServing(direction: number): void {
      const next = stepServingCount(this.servingCount, direction);
      if (next === this.servingCount) return; // ½ ou 20 : rien ne change
      this.servingCount = next;
      this._syncServingGrams();
      hapticLight();
    },

    chooseServing(i: number): void {
      if (!this.activeServings[i]) return;
      this.servingIdx = i;
      this._syncServingGrams();
    },

    /** « En grammes » : la quantité actuelle reste, le champ g reprend la main. */
    useGrams(): void {
      this.inGrams = true;
      focusAfterRender('f-nutrition-5');
    },

    /** Retour aux portions : le nombre le plus proche de la quantité en grammes. */
    usePortions(): void {
      const s = this.currentServing;
      if (!s) return;
      this.servingCount = clampServingCount(this.newMeal.grams / s.g);
      this.inGrams = false;
      this._syncServingGrams();
      focusAfterRender('serving-inc');
    },

    /** Ingrédient de recette à portions : −/+ une demi-portion (de sa première portion). */
    stepIngredient(i: number, direction: number): void {
      const ing = this.recipeDraft?.ingredients[i];
      const s = ing ? withDbServings(ing.food).servings?.[0] : undefined;
      if (!ing || !s) return;
      const count = stepServingCount(ing.grams / s.g, direction);
      this.setIngredientGrams(i, String(servingsToGrams(count, s)));
    },

    // ── Recherche (formulaire d'ajout) ────────────────────────────────────────
    /** Mes aliments (récents, favoris, recettes) puis la base, sans doublon. */
    _searchable(db: LocalFood[]): LocalFood[] {
      const mine = [
        ...this.recents.map((r) => r.food),
        ...this.favorites,
        ...this.recipes.flatMap((r) => {
          const portion = recipeServingPortion(plain(r));
          return portion
            ? [{ ...portion.food, servings: [{ label: 'portion', g: portion.grams }] }]
            : [];
        }),
      ];
      const known = new Map<string, LocalFood>();
      const base = new Set(db.map((f) => foodKey(f)));
      for (const f of mine) {
        const key = foodKey(f);
        // Aliment de la base déjà utilisé : la fiche de la base suffit (mêmes valeurs, portions).
        if (!known.has(key) && !base.has(key)) known.set(key, foodToLocal(withDbServings(f)));
      }
      return [...known.values(), ...db];
    },

    // ── Un repas en une phrase : « 2 œufs, 150 g de riz » ─────────────────────
    get hasMealLines(): boolean {
      return this.mealLines.length > 0;
    },
    /** Saisie d'un seul aliment (à la main, quantité) : rien de tout cela sous une phrase. */
    get manualShown(): boolean {
      return !this.selectedFood && !this.hasMealLines;
    },
    get gramsShown(): boolean {
      return !this.portionMode && !this.hasMealLines;
    },
    get mealReady(): MealRow[] {
      return this.mealLines.filter((l) => l.choices.length > 0 && amount(l.grams) > 0);
    },
    get mealLinesLabel(): string {
      const n = this.mealReady.length;
      const kcal = this.mealReady.reduce((sum, l) => sum + this._rowKcal(l), 0);
      return `Ajouter ${n} aliment${n > 1 ? 's' : ''} · ${Math.round(kcal)} kcal`;
    },
    _rowKcal(l: MealRow): number {
      return ((l.choices[l.pick]?.kcal ?? 0) * amount(l.grams)) / 100;
    },
    mealRowHint(l: MealRow): string {
      return l.choices.length
        ? `${Math.round(this._rowKcal(l))} kcal`
        : 'Non trouvé : à ajouter à part';
    },
    mealRowPicked(i: number, value: string): void {
      const l = this.mealLines[i];
      if (!l) return;
      l.pick = Number(value);
      l.grams = mealGrams(plain(l.amount), servingsOf(l.choices[l.pick]));
    },
    removeMealRow(i: number): void {
      this.mealLines = this.mealLines.filter((_, x) => x !== i);
    },
    _readMeal(db: LocalFood[], q: string): MealRow[] {
      const list = this._searchable(db);
      const eaten = new Set(this.recents.map((r) => foodKey(r.food)));
      const lines = parseMealText(
        q,
        (part, exact) => searchFoodDb(list, part, 60, !exact),
        (f) => eaten.has(foodKey(f)),
      );
      return (lines ?? []).map((l) => ({
        ...l,
        pick: 0,
        grams: mealGrams(l.amount, servingsOf(l.choices[0])),
      }));
    },
    async addMealLines(): Promise<void> {
      if (this.mealAdding) return;
      const portions = plain(this.mealReady).map((l) => ({
        food: localToFood(l.choices[l.pick]!),
        grams: amount(l.grams),
      }));
      if (portions.length === 0) return;
      this.mealAdding = true;
      try {
        const label = `${portions.length} aliment${portions.length > 1 ? 's ajoutés' : ' ajouté'}`;
        const { mealName } = this.newMeal;
        if (!(await this._appendPortions(mealName, portions, label))) return;
        for (const p of portions) await this._remember(p);
        this.newMeal = emptyMeal(mealName);
        this.foodQuery = '';
        this._closeResults();
        this.showAddForm = false;
      } finally {
        this.mealAdding = false;
      }
    },

    async searchFood(): Promise<void> {
      this.brandMode = false;
      const q = this.foodQuery.trim();
      if (q.length < 2) {
        this._closeResults();
        return;
      }
      const db = await loadFoodDb();
      if (q !== this.foodQuery.trim()) return; // tapé entre-temps
      // Aliment choisi : son nom est dans le champ, ce n'est pas une phrase.
      this.mealLines = this.selectedFood?.name === q ? [] : this._readMeal(db, q);
      if (this.hasMealLines) {
        this.foodResults = [];
        this.foodHasMore = false;
        this.foodSearched = false;
        return;
      }
      const found = searchFoodDb(this._searchable(db), q, 60);
      this.foodResults = found.slice(0, this.foodLimit);
      this.foodHasMore = found.length > this.foodLimit;
      this.foodSearched = true;
    },
    /** Nouvelle frappe : on repart des premiers résultats. */
    typedFood(): Promise<void> {
      this.foodLimit = FOOD_PAGE;
      return this.searchFood();
    },
    moreFoods(): Promise<void> {
      this.foodLimit += 16;
      return this.searchFood();
    },
    _closeResults(): void {
      this.mealLines = [];
      this.foodResults = [];
      this.foodHasMore = false;
      this.foodSearched = false;
      this.brandMode = false;
      this.foodLimit = FOOD_PAGE;
    },
    get noFood(): boolean {
      return this.foodSearched && this.foodResults.length === 0 && !this.brandLoading;
    },
    get canSearchBrands(): boolean {
      return this.foodSearched && !this.brandMode && this.foodQuery.trim().length > 2;
    },
    get brandLabel(): string {
      return this.brandLoading ? 'Recherche…' : 'Chercher dans les marques';
    },
    get createFoodLabel(): string {
      return `Créer « ${this.foodQuery.trim()} »`;
    },

    /** Produits de marque : le nom tapé part chez Open Food Facts, seulement sur ce bouton. */
    async searchBrands(): Promise<void> {
      if (this.brandLoading) return;
      const q = this.foodQuery.trim();
      this.brandLoading = true;
      try {
        const foods = await searchFoodsOnline(q);
        if (q !== this.foodQuery.trim() || !this.foodSearched) return;
        if (!foods) {
          notify('warning', 'Open Food Facts ne répond pas. Réessaie avec du réseau.');
          return;
        }
        this.brandMode = true;
        this.foodHasMore = false;
        this.foodResults = foods.map((f) => ({
          ...foodToLocal({
            ...f,
            name: f.brand ? `${f.name} (${f.brand})` : f.name,
            servings: scannedServings(f.servingSizeG),
          }),
          id: `off-${f.barcode}`,
        }));
      } finally {
        this.brandLoading = false;
      }
    },

    /** Absent de la base : le nom tapé passe dans la saisie manuelle. */
    createFood(): void {
      const name = this.foodQuery.trim();
      this.selectedFood = null;
      this.newMeal = { ...emptyMeal(this.newMeal.mealName) };
      this.newMeal.name = name.charAt(0).toLocaleUpperCase('fr-FR') + name.slice(1);
      this._setServings([], null);
      this._closeResults();
      focusAfterRender('f-nutrition-1');
    },

    /** « 52 kcal · P 8,9 · G 4,1 · L 0 g / 100 g » */
    foodMacros(f: LocalFood | null): string {
      if (!f) return '';
      const n = (v: number): string => String(Math.round(v * 10) / 10).replace('.', ',');
      return `${Math.round(f.kcal)} kcal · P ${n(f.protein)} · G ${n(f.carbs)} · L ${n(f.fat)} g / 100 g`;
    },

    /** Sous un résultat : « 1 part · 168 kcal » (ou pour 100 g). */
    foodHint(food: LocalFood): string {
      return foodResultHint(food);
    },

    /** Sélectionne un aliment de la base et pré-remplit le formulaire. */
    selectFood(food: LocalFood): void {
      this.selectedFood = food;
      this.newMeal.name = food.name;
      this.newMeal.kcal = food.kcal;
      this.newMeal.protein = food.protein;
      this.newMeal.carbs = food.carbs;
      this.newMeal.fat = food.fat;
      const f = localToFood(food);
      const key = foodKey(f);
      const recent = this.recents.find((r) => foodKey(r.food) === key);
      this.newMeal.grams = recent?.grams ?? 100;
      // Dernière portion choisie (en tête des portions du récent) proposée d'abord.
      const preferred = recent?.food.servings?.[0]?.label;
      const servings = f.servings ?? [];
      const idx = servings.findIndex((s) => s.label === preferred);
      // Une quantité pesée (180 g de riz, enregistrée avec ses portions mais hors
      // portion) reste en grammes. Un récent d'avant les portions (100 g tapés faute
      // de mieux) repart de « 1 tranche ».
      this._setServings(
        idx > 0 ? preferServing(servings, idx) : servings,
        recent?.grams ?? null,
        sanitizeServings(recent?.food.servings).length > 0,
      );
      this.foodQuery = food.name;
      this._closeResults();
    },

    /** Cherche un produit par code-barres (OpenFoodFacts) et pré-remplit le formulaire. */
    async scanWithCamera(): Promise<void> {
      if (this.scanning) return;
      const result = await scanBarcodeWithCamera();
      if (result.status === 'ok') {
        this.barcode = result.code;
        await this.scanProduct();
        return;
      }
      const message = cameraScanMessage(result);
      if (message) notify(result.status === 'denied' ? 'warning' : 'info', message);
    },

    async scanProduct(): Promise<void> {
      const code = this.barcode.trim();
      if (!code || this.scanning) return;
      this.scanning = true;
      try {
        const store = Alpine.store('nutrition') as NutritionStoreShape;
        const food = await store.scanBarcode(code);
        if (!food) return;
        const servings = scannedServings(food.servingSizeG);
        const told = (text: string): void =>
          plausibleScan(food)
            ? notify('success', `${food.name} ${text}`)
            : notify(
                'warning',
                `${food.name} : valeurs absentes ou douteuses sur la fiche, compare avec l’emballage.`,
              );
        // Éditeur de recette : le produit devient un ingrédient (1 portion ou 100 g, à ajuster).
        if (this.sheetMode === 'recipe') {
          this.addIngredient({ ...food, servings }, servings[0]?.g ?? 100);
          this.barcode = '';
          told('ajouté à la recette — ajuste la quantité');
          return;
        }
        this.selectedFood = null;
        this.newMeal.name = food.name;
        this.newMeal.kcal = food.kcalPer100;
        this.newMeal.protein = food.proteinPer100;
        this.newMeal.carbs = food.carbsPer100;
        this.newMeal.fat = food.fatPer100;
        // Dernière quantité de ce produit, sinon sa portion, sinon 100 g (jamais celle
        // de l'aliment précédent).
        const recent = this.recents.find((r) => foodKey(r.food) === foodKey(food));
        this.newMeal.grams = recent?.grams ?? servings[0]?.g ?? 100;
        this._setServings(
          servings,
          recent?.grams ?? null,
          sanitizeServings(recent?.food.servings).length > 0,
        );
        this.foodQuery = food.name;
        this._closeResults();
        told('trouvé — vérifie la quantité ✓');
      } finally {
        this.scanning = false;
      }
    },

    /** Vide la sélection pour permettre la saisie manuelle. */
    clearFoodSelection(): void {
      this.selectedFood = null;
      this.foodQuery = '';
      this.newMeal.name = '';
      // Grammes d'une portion (17,5 g…) : l'aliment suivant repart de 100 g.
      if (this.servings.length > 0) this.newMeal.grams = 100;
      this._setServings([], null);
    },

    async logFood(): Promise<void> {
      const { name, grams, kcal, protein, carbs, fat, mealName } = this.newMeal;
      if (!name || !(grams > 0)) return;
      const macros = [kcal, protein, carbs, fat].map(amount);
      if (macros.some((v) => !Number.isFinite(v) || v < 0)) {
        notify('warning', 'Valeurs invalides (doivent être ≥ 0).');
        return;
      }
      const food: FoodPer100 = { name, ...this.mealPer100 };
      if (this.selectedFood?.recipeId && this.selectedFood.name === name)
        food.recipeId = this.selectedFood.recipeId;
      // Portions gardées avec l'aliment (copie brute pour IndexedDB), la choisie en tête :
      // le journal affiche « 2 tranches · 70 g », les récents la reproposent.
      if (this.hasServings)
        food.servings = plain(preferServing(this.activeServings, this.servingIdx));
      const store = Alpine.store('nutrition') as NutritionStoreShape;
      const day = this.shownDay;
      const added = await store.addMealItem(mealName, food, grams, day);
      if (!added) return;
      await this._remember({ food, grams });
      this._afterLogChange(day);

      // Reset (on garde le repas choisi pour enchaîner)
      this.newMeal = emptyMeal(mealName);
      this.foodQuery = '';
      this.selectedFood = null;
      this._closeResults();
      this.barcode = '';
      this._setServings([], null);
      this.showAddForm = false;

      notify(
        'success',
        day === this.today
          ? `${name} ajouté ✓`
          : `${name} ajouté · ${nutritionDayLabel(day, this.today)} ✓`,
      );
    },
  };
}
