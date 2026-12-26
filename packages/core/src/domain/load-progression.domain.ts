/**
 * Montée en charge : LA charge et les reps proposées pour la prochaine séance d'un
 * exercice, avec leur explication (« Pourquoi ce poids ? »). Seule source pour le
 * pré-remplissage de la saisie, le coach et la « Cible » de la page Séances.
 *
 * Double progression dans une fourchette de reps : on ajoute des reps à charge
 * égale jusqu'au haut de la fourchette, puis on monte d'un pas et on repart du bas.
 * Le « Poids visé » d'un modèle n'est qu'un point de départ : ignoré dès que
 * l'historique est plus lourd. Hors décharge, jamais moins de 90 % de la dernière
 * charge de travail. Exercice présent dans plusieurs modèles : historique du modèle
 * en cours dès qu'il en a un (jamais léger contre lourd), sinon toutes les séances.
 * Reprise : 10 jours sans l'exercice → −10 % (28 jours → −15 %), puis retour à la
 * charge d'avant dès la séance de reprise réussie.
 * Réglé sur de vraies séances (v9.65) : entraînement habituel à l'échec (RPE 10 à
 * chaque série) jugé aux reps et aux charges, pas à la RPE ; plage de reps qui suit
 * un passage voulu à plus lourd ; séries lourdes de 3-4 reps en fin d'exercice hors
 * référence ; poulies et machines calées sur les charges déjà notées.
 *
 * Sources : Helms, Morgan, Valdez — Muscle & Strength Pyramid (2019) ;
 * Schoenfeld — Science & Development of Muscle Hypertrophy (2020) ; charte RPE RTS
 * (Tuchscherer) pour l'estimation quand on dépasse nettement la fourchette.
 * Pur, zéro I/O.
 */
import { kindRange, reserveHint, type ExerciseKind } from './effort-guide.domain.js';
import { estimatedE1rmFromRpe, loadForReps } from './rpe-chart.domain.js';
import { loadSetsOf } from './exercise-measure.domain.js';
import { isIntensitySet } from './workout-sets.domain.js';
import { isStackEquipment, snapToUsedLoad, usedLoadsOf } from './used-loads.domain.js';

export interface RepRange {
  min: number;
  max: number;
}

export interface ProgressionSet {
  weightKg: number;
  reps: number;
  rpe?: number | undefined;
  kind?: string | undefined;
}

export interface ProgressionSessionInput {
  sessionId: string;
  startedAt: string;
  name?: string | undefined;
  lightened?: boolean | undefined;
  /** Type de la séance (modèle) : voir `ProgressionContext.typeKey`. */
  typeKey?: string | undefined;
  sets: ReadonlyArray<ProgressionSet>;
}

export interface ProgressionContext {
  /** Séances terminées, la plus récente en dernier, séance en cours EXCLUE. */
  lastSessions: ReadonlyArray<ProgressionSessionInput>;
  range: RepRange;
  /** RPE visée (défaut 8). */
  targetRpe: number;
  equipment: string | undefined;
  /** Pas de charge propre à l'exercice (sinon `defaultIncrementKg`). */
  incrementKg?: number | undefined;
  /** « Poids visé » du modèle : point de départ, ou plancher s'il est plus lourd. */
  plannedWeightKg?: number | undefined;
  /** Exercice au poids du corps sans lest. */
  bodyweight?: boolean | undefined;
  /** Gros mouvement du bas du corps (pas de 5 kg à la barre). */
  lowerBody?: boolean | undefined;
  /**
   * Type de la séance en cours (modèle) : seules ses séances servent de référence
   * quand il en a au moins une (jamais léger contre lourd) ; sinon toutes.
   */
  typeKey?: string | undefined;
  /**
   * Maintenant (ms ou ISO) : active la règle de reprise après une pause. Absent :
   * aucune règle liée au temps écoulé (tests, appels purs).
   */
  now?: number | string | undefined;
  /**
   * Charge maximale disponible (haltères jusqu'à 64 kg, pile de la machine) : jamais
   * proposée au-dessus ; une fois atteinte, on progresse en reps.
   */
  maxKg?: number | undefined;
  /** Type d'exercice : où garder de la marge quand on va toujours à l'échec. */
  kind?: ExerciseKind | undefined;
}

export type LoadAction =
  | 'first'
  | 'planned'
  | 'add_reps'
  | 'add_load'
  | 'jump_load'
  | 'hold'
  | 'deload'
  | 'comeback';

export interface LoadPlan {
  weightKg: number;
  reps: number;
  rpe: number;
  action: LoadAction;
  /** Phrase courte : la règle appliquée. */
  reason: string;
  /** Puces : référence, calcul, poids visé ignoré… */
  details: string[];
  /** « 26 × 17 · 26 × 17 · 26 × 16 (Pull B, 1 déc.) » ; vide sans historique. */
  referenceLabel: string;
  /** Charge de la série de tête de la référence (null sans historique). */
  referenceWeightKg: number | null;
  /** Bas de la fourchette (série du jour ratée : on garde sa charge). */
  minReps: number;
  /** Haut de la fourchette utilisée (affichée par le coach). */
  maxReps: number;
  /** Séries de tête presque toujours à l'échec (RPE 9,5-10). */
  toFailure?: boolean;
  /** Dit pendant la séance : marge conseillée à qui va toujours à l'échec, série au maximum. */
  reserve?: string;
  /** Programme publié, « + » : le plus de répétitions possible. */
  max?: true;
}

export type CoachGoalKey = 'force' | 'hypertrophie' | 'endurance';

const GOAL_RANGES: Record<CoachGoalKey, RepRange> = {
  force: { min: 3, max: 6 },
  hypertrophie: { min: 8, max: 12 },
  endurance: { min: 15, max: 20 },
};

/**
 * Fourchette : reps du modèle + 4, sinon celle de l'objectif du coach (en hypertrophie,
 * celle du type d'exercice s'il est connu).
 */
export function repRangeFor(
  targetReps: number | undefined,
  goal: CoachGoalKey,
  kind?: ExerciseKind,
): RepRange {
  const r = Math.floor(Number(targetReps));
  if (r >= 1) return { min: r, max: r + 4 };
  if (kind && goal === 'hypertrophie') return kindRange(kind);
  return GOAL_RANGES[goal] ?? GOAL_RANGES.hypertrophie;
}

/**
 * Éléments du type `typeKey` s'il y en a au moins un, sinon tous (première fois
 * dans ce modèle, séance libre : `typeKey` absent).
 */
export function preferSessionType<T>(
  items: readonly T[],
  typeKey: string | null | undefined,
  keyOf: (item: T) => string | null | undefined,
): T[] {
  const same = typeKey ? items.filter((x) => keyOf(x) === typeKey) : [];
  return same.length ? same : [...items];
}

/** Squat, soulevé de terre, presse : gros mouvements du bas du corps. */
export function isLowerBodyLift(text: string): boolean {
  return /squat|deadlift|soulev|presse|leg.?press|\bdl\b|\bsq\b/i.test(text);
}

/** Pas de charge par défaut selon le matériel. */
export function defaultIncrementKg(
  equipment: string | undefined,
  weightKg: number,
  lowerBody = false,
): number {
  if (equipment === 'barbell') return lowerBody ? 5 : 2.5;
  if (equipment === 'dumbbell') return weightKg < 10 ? 1 : 2;
  if (equipment === 'kettlebell') return 4;
  return 2.5;
}

const DAY_MS = 86_400_000;
const DELOAD_WINDOW_DAYS = 14;
const BACKOFF_RATIO = 0.85;
const FLOOR_RATIO = 0.9;
const JUMP_CAP = 1.2;
const DELOAD_MIN_RATIO = 0.8;
/** RPE jusqu'à laquelle on monte la charge en haut de fourchette (au moins 9). */
const ADD_LOAD_MAX_RPE = 9;
/** RPE médiane des séries de tête à partir de laquelle on s'entraîne à l'échec par habitude. */
export const FAILURE_HABIT_RPE = 9.5;
/** Séries de tête retenues sous la fourchette : jusqu'à 3 reps sous le bas. */
const HEAD_REPS_SLACK = 3;
/** Plage suivie : charge au moins 10 % au-dessus de la dernière séance dans la fourchette. */
const HEAVIER_SHIFT = 1.1;
/** Séances regardées pour savoir si une charge a déjà été faite dans la fourchette. */
const FOLLOWED_WINDOW = 10;
/** Séries lourdes : charge au moins 15 % au-dessus de la série de tête (ou de la dernière séance dans la fourchette). */
const HEAVY_SHIFT = 1.15;
/** Bas de l'hypertrophie : plage des séries lourdes (6-10 reps). */
export const HEAVY_RANGE: Readonly<RepRange> = { min: 6, max: 10 };
/** Reps minimales d'une série lourde pour s'en servir (une série à 1-2 reps est un test). */
const HEAVY_MIN_REPS = 3;
/** Reprise : à partir de 10 jours sans l'exercice, −10 % ; à partir de 28 jours, −15 %. */
export const COMEBACK_MIN_DAYS = 10;
export const COMEBACK_LONG_DAYS = 28;
/**
 * … et au moins une semaine de plus que l'écart HABITUEL entre deux passages de
 * l'exercice : en rotation sur 6 séances à 4 jours par semaine, revoir le même
 * exercice tous les 10 jours est le rythme normal, pas une pause.
 */
export const COMEBACK_EXTRA_DAYS = 7;

/**
 * Écart habituel (jours, médiane) entre deux passages de l'exercice, sur les
 * 6 derniers écarts ; null sous 2 écarts (pas assez d'historique).
 */
export function usualGapDays(startedAts: readonly string[]): number | null {
  const gaps: number[] = [];
  for (let i = 1; i < startedAts.length; i++) {
    const d = daysBetween(startedAts[i - 1]!, startedAts[i]!);
    if (d !== null) gaps.push(d);
  }
  const last = gaps.slice(-6).sort((a, b) => a - b);
  if (last.length < 2) return null;
  const mid = last.length >> 1;
  return last.length % 2 ? last[mid]! : (last[mid - 1]! + last[mid]!) / 2;
}

/** Écart assez long pour parler de pause, vu le rythme habituel. */
function isPause(days: number | null, usual: number | null): days is number {
  return (
    days !== null &&
    days >= COMEBACK_MIN_DAYS &&
    (usual === null || days >= usual + COMEBACK_EXTRA_DAYS)
  );
}
const MONTHS = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
];

const kg = (v: number): string => String(Math.round(v * 100) / 100).replace('.', ',');
const rpeOf = (s: ProgressionSet): number =>
  Number(s.rpe) > 0 && Number.isFinite(Number(s.rpe)) ? Number(s.rpe) : 8;
const roundStep = (w: number, step: number): number => Math.round(w / step) * step;
const clean = (w: number): number => Math.round(w * 100) / 100;

interface Ref {
  session: ProgressionSessionInput;
  /** Séries de tête (hors back-off), dans l'ordre. */
  top: ProgressionSet[];
  head: ProgressionSet;
}

/**
 * Séries de travail en charge, série de tête et séries hors back-off d'une séance.
 * Dégressives et rest-pause exclues : leurs mini-séries ne disent rien de la
 * fourchette remplie ou non (sinon la charge ne monterait jamais). Reps entières
 * (une demi-rep notée « 10,5 » compte pour 10).
 *
 * Série de tête : la plus lourde parmi celles à 3 reps au plus sous le bas de la
 * fourchette. Deux séries de 3 reps lestées de 40 kg en fin de dips ne sont pas la
 * référence d'une fourchette de 15 (« 112,5 kg × 15 » sinon).
 */
function refOf(session: ProgressionSessionInput, range: RepRange): Ref | null {
  const sets = loadSetsOf(session.sets)
    .filter((s) => Number.isFinite(s.weightKg) && !isIntensitySet(s))
    .map((s) => ({ ...s, reps: Math.floor(s.reps) }));
  if (sets.length === 0) return null;
  const near = sets.filter((s) => s.reps >= range.min - HEAD_REPS_SLACK);
  const pool = near.length ? near : sets;
  let head = pool[0]!;
  for (const s of pool) {
    if (s.weightKg > head.weightKg || (s.weightKg === head.weightKg && s.reps > head.reps))
      head = s;
  }
  const top = sets.filter(
    (s) =>
      s.weightKg <= head.weightKg &&
      (s.weightKg > head.weightKg * BACKOFF_RATIO || head.weightKg <= 0),
  );
  return { session, top, head };
}

/** RPE notée sur la série, sinon undefined (pas de valeur par défaut ici). */
const notedRpe = (s: ProgressionSet): number | undefined =>
  Number(s.rpe) > 0 && Number.isFinite(Number(s.rpe)) ? Number(s.rpe) : undefined;

/**
 * Sous la fourchette avec un effort réel (RPE 9 et plus, ou RPE non notée) : le
 * seul échec qui compte pour une décharge. Sous la fourchette à RPE 7-8 (fourchette
 * du modèle changée, séance volontairement courte) : pas un échec.
 */
function below(ref: Ref, range: RepRange): boolean {
  const r = notedRpe(ref.head);
  return ref.head.reps < range.min && (r === undefined || r >= 9);
}

/**
 * Séance difficile : sous la fourchette (voir `below`), ou RPE 9,5 et plus sans
 * avoir rempli la fourchette — sauf pour qui va à l'échec par habitude (`habit`) :
 * RPE 10 dans la fourchette est alors sa norme, pas un signal.
 */
function failed(ref: Ref, range: RepRange, habit = false): boolean {
  if (ref.head.reps < range.min) return below(ref, range);
  const r = notedRpe(ref.head);
  return !habit && r !== undefined && r >= 9.5 && ref.head.reps < range.max;
}

/**
 * Entraînement à l'échec par habitude : RPE médiane des séries de tête des
 * 6 dernières séances à 9,5 et plus (au moins 2 séances avec RPE notée).
 */
export function trainsToFailure(rpes: ReadonlyArray<number | undefined>): boolean {
  const noted = rpes
    .filter((r): r is number => r !== undefined && r > 0)
    .slice(-6)
    .sort((a, b) => a - b);
  if (noted.length < 2) return false;
  const mid = noted.length >> 1;
  const median = noted.length % 2 ? noted[mid]! : (noted[mid - 1]! + noted[mid]!) / 2;
  return median >= FAILURE_HABIT_RPE;
}

/**
 * Plage de reps réelle quand les 2 dernières séances sont sous la fourchette du
 * modèle avec une charge au moins 10 % plus lourde que toutes celles réussies dans la
 * fourchette récemment : un passage voulu à plus lourd (20 kg × 20 → 64 kg × 10), pas un
 * échec. Pas seulement la dernière : après une séance allégée, revenir à sa charge
 * habituelle n'est pas « passer à plus lourd ». Même largeur, à partir des reps faites. Null : on garde la fourchette.
 */
function followedRange(refs: readonly Ref[], range: RepRange): RepRange | null {
  const last = refs.slice(-2);
  if (last.length < 2 || last.some((r) => r.head.reps >= range.min)) return null;
  const inRange = refs.slice(-FOLLOWED_WINDOW).filter((r) => r.head.reps >= range.min);
  const heaviest = Math.max(0, ...inRange.map((r) => r.head.weightKg));
  if (heaviest <= 0) return null;
  if (last.some((r) => r.head.weightKg < heaviest * HEAVIER_SHIFT)) return null;
  const min = Math.max(1, Math.min(...last.map((r) => r.head.reps)));
  return { min, max: min + (range.max - range.min) };
}

/** Charge estimée en hausse ; effort noté sur une seule des deux séries : charge et reps seules. */
function stronger(a: ProgressionSet, b: ProgressionSet): boolean {
  const both = notedRpe(a) !== undefined && notedRpe(b) !== undefined;
  const e1 = (s: ProgressionSet) => estimatedE1rmFromRpe(s.weightKg, s.reps, both ? rpeOf(s) : 8);
  return e1(a) > e1(b);
}

function label(ref: Ref): string {
  const sets = ref.top.map((s) =>
    s.weightKg > 0 ? `${kg(s.weightKg)} × ${s.reps}` : `${s.reps} reps`,
  );
  const d = new Date(ref.session.startedAt);
  const when = Number.isNaN(d.getTime()) ? '' : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  const meta = [ref.session.name?.trim(), when].filter(Boolean).join(', ');
  return `${sets.join(' · ')}${meta ? ` (${meta})` : ''}`;
}

/** Prochaine charge et reps de l'exercice, règles appliquées dans l'ordre (voir module). */

type PlanBase = Pick<LoadPlan, 'rpe' | 'minReps' | 'maxReps'>;

/** 1. Aucune référence : poids visé du modèle, sinon « première fois ». */
function firstPlan(ctx: ProgressionContext, base: PlanBase, planned: number): LoadPlan {
  if (planned > 0 && !ctx.bodyweight) {
    return {
      ...base,
      weightKg: planned,
      reps: base.minReps,
      action: 'planned',
      reason: 'Poids visé de ton modèle : ajuste-le après ta première série.',
      details: [`Fourchette ${base.minReps}-${base.maxReps} reps.`],
      referenceLabel: '',
      referenceWeightKg: null,
    };
  }
  return {
    ...base,
    weightKg: 0,
    reps: base.minReps,
    action: 'first',
    reason: ctx.bodyweight
      ? 'Première fois : note tes reps, on visera une de plus la prochaine fois.'
      : 'Choisis une charge qui laisse 2-3 reps en réserve',
    details: [],
    referenceLabel: '',
    referenceWeightKg: null,
  };
}

/**
 * 9. Poids du corps : une rep de plus que la dernière fois. Au-delà du haut de la
 * fourchette, les reps en plus deviennent de l'endurance : on propose un lest
 * (ceinture, sac, gilet) ou une variante plus dure.
 */
function bodyweightPlan(
  reps: number,
  range: { min: number; max: number },
  details: string[],
  plan: (weightKg: number, reps: number, action: LoadAction, reason: string) => LoadPlan,
): LoadPlan {
  if (reps >= range.max + 3) {
    details.push(
      `${reps} reps, bien au-delà de ${range.min}-${range.max} : un lest de 2,5 à 5 kg (ceinture, sac) ou une variante plus dure t’y ramène.`,
    );
    return plan(
      0,
      reps + 1,
      'add_reps',
      'Fourchette dépassée : ajoute un lest léger ou une variante plus dure.',
    );
  }
  if (reps >= range.max) {
    details.push(
      `Haut de la fourchette atteint : dès que possible, un lest léger (2,5 kg) et retour à ${range.min} reps.`,
    );
  }
  return plan(0, reps + 1, 'add_reps', 'Poids du corps : une rep de plus que la dernière fois.');
}

/** Fourchette, RPE et poids visé du contexte, nettoyés. */
function baseOf(ctx: ProgressionContext): { range: RepRange; rpe: number; planned: number } {
  const range = {
    min: Math.max(1, Math.floor(ctx.range.min) || 1),
    max: Math.max(1, Math.floor(ctx.range.max) || 1),
  };
  if (range.max < range.min) range.max = range.min;
  const rpe = Number(ctx.targetRpe) > 0 ? Number(ctx.targetRpe) : 8;
  const planned = Number(ctx.plannedWeightKg) > 0 ? Number(ctx.plannedWeightKg) : 0;
  return { range, rpe, planned };
}

/**
 * 0. Références : séances du type en cours s'il en a (sinon toutes), non allégées
 * avec au moins une série de travail en charge (à défaut, les allégées : mieux que rien).
 */
function refsOf(ctx: ProgressionContext, range: RepRange): { all: Ref[]; refs: Ref[] } {
  const all = preferSessionType(
    ctx.lastSessions.map((x) => refOf(x, range)).filter((r): r is Ref => r !== null),
    ctx.typeKey,
    (r) => r.session.typeKey,
  );
  const full = all.filter((r) => r.session.lightened !== true);
  return { all, refs: full.length ? full : all };
}

type PlanFn = (weightKg: number, reps: number, action: LoadAction, reason: string) => LoadPlan;

interface RuleInput {
  ref: Ref;
  prev: Ref | undefined;
  range: RepRange;
  rpe: number;
  refKg: number;
  step: number;
  habit: boolean;
  /** Charge calée sur l'appareil (poulies, machines), avec sa note dans les détails. */
  fit: (w: number) => number;
  details: string[];
  plan: PlanFn;
}

/** 3. Décharge : 2 séances d'affilée sous la fourchette, sans hausse d'e1RM, en 14 jours. */
function deloadPlan(c: RuleInput): LoadPlan | null {
  const { ref, prev, range, refKg, step, details, plan } = c;
  if (!prev || !below(ref, range) || !below(prev, range)) return null;
  const gap = Date.parse(ref.session.startedAt) - Date.parse(prev.session.startedAt);
  if (!(gap >= 0 && gap <= DELOAD_WINDOW_DAYS * DAY_MS && !stronger(ref.head, prev.head))) {
    return null;
  }
  let w = roundStep(refKg * 0.9, step);
  if (w >= refKg) w = refKg - step;
  details.push('Reps sous la fourchette deux fois de suite.');
  w = c.fit(w);
  if (w < refKg * DELOAD_MIN_RATIO - 1e-9) {
    // Pas trop gros pour −10 % (kettlebell 8 kg, machine à 10 kg) : même charge.
    details.push(`Un pas de ${kg(step)} kg ferait baisser de plus de 20 % : on garde la charge.`);
    return plan(
      refKg,
      range.min,
      'hold',
      `Deux séances difficiles : même charge, vise ${range.min} reps.`,
    );
  }
  details.push('−10 % pour récupérer, puis tu remonteras.');
  return plan(w, range.min, 'deload', 'Décharge : 2 séances difficiles d’affilée');
}

/**
 * 3 bis. Séries lourdes : la dernière séance a des séries au moins 15 % plus lourdes
 * que la série de tête, trop courtes pour la fourchette (3 reps et plus, sous le bas
 * moins 3) — ou n'a plus QUE ces séries, 15 % au-dessus de la dernière séance dans
 * la fourchette. Montée voulue : on progresse sur cette charge de 6 à 10 reps (bas
 * de l'hypertrophie), puis on ajoute un pas. Null : pas de séries lourdes.
 */
function heavyPlan(c: RuleInput, refs: readonly Ref[]): LoadPlan | null {
  const { ref, range, refKg, step, details, plan } = c;
  if (range.min <= HEAVY_RANGE.max) return null;
  const sets = loadSetsOf(ref.session.sets)
    .filter((s) => Number.isFinite(s.weightKg) && !isIntensitySet(s))
    .map((s) => ({ weightKg: s.weightKg, reps: Math.floor(s.reps) }));
  const heavyKg = Math.max(...sets.map((s) => s.weightKg));
  const reps = Math.max(...sets.filter((s) => s.weightKg === heavyKg).map((s) => s.reps));
  if (reps < HEAVY_MIN_REPS || reps >= range.min - HEAD_REPS_SLACK) return null;
  const inRange = refs.filter((r) => r.head.reps >= range.min).at(-1);
  const base = heavyKg > refKg ? refKg : (inRange?.head.weightKg ?? 0);
  if (!(base > 0) || heavyKg < base * HEAVY_SHIFT - 1e-9) return null;
  details.push(
    `${kg(heavyKg)} kg × ${reps} la dernière fois, bien plus lourd que ta fourchette ${range.min}-${range.max} : on progresse sur cette charge de ${HEAVY_RANGE.min} à ${HEAVY_RANGE.max} reps (bas de l’hypertrophie), puis on ajoute du poids.`,
  );
  const low = { minReps: HEAVY_RANGE.min, maxReps: HEAVY_RANGE.max };
  if (reps >= HEAVY_RANGE.max) {
    const w = c.fit(heavyKg + step);
    return {
      ...plan(
        w,
        HEAVY_RANGE.min,
        'add_load',
        `${HEAVY_RANGE.max} reps à ${kg(heavyKg)} kg : on monte à ${kg(w)} kg.`,
      ),
      ...low,
    };
  }
  const target = Math.max(HEAVY_RANGE.min, reps + 1);
  details.push(`Si tu bloques avant ${target}, garde la charge : une rep de plus par séance.`);
  return {
    ...plan(heavyKg, target, 'add_reps', `Tu es monté à ${kg(heavyKg)} kg : vise ${target} reps.`),
    ...low,
  };
}

/** 4-7. Montée en charge (double progression) à partir de la série de tête. */
function progressPlan(c: RuleInput): LoadPlan {
  const { ref, range, rpe, refKg, step, habit, details, plan } = c;
  const { head } = ref;
  if (head.reps >= range.max + 3) {
    // 4. Très au-dessus de la fourchette : charge estimée pour le haut de la fourchette.
    const est = loadForReps(estimatedE1rmFromRpe(refKg, head.reps, rpeOf(head)), range.max, rpe);
    const cap = Math.max(refKg + step, Math.floor((refKg * JUMP_CAP) / step + 1e-9) * step);
    const raw = Math.min(cap, Math.max(refKg + step, roundStep(est, step)));
    const capNote =
      raw > refKg * JUMP_CAP + 1e-9 ? `au moins un pas de ${kg(step)} kg` : '+20 % au plus';
    details.push(
      `${head.reps} reps, c’est bien au-dessus de ${range.min}-${range.max} : charge estimée pour ${range.max} reps à RPE ${kg(rpe)} (${capNote}).`,
    );
    const w = c.fit(raw);
    return plan(
      w,
      range.max,
      'jump_load',
      `Tu dépasses nettement la fourchette : on monte à ${kg(w)} kg.`,
    );
  }
  const topRpe = Math.max(...ref.top.map(rpeOf));
  // À l'échec par habitude : la série de tête au haut de la fourchette suffit (les
  // suivantes, à RPE 10 elles aussi, perdent toujours des reps).
  const filled = habit ? head.reps >= range.max : ref.top.every((s) => s.reps >= range.max);
  if (filled && (habit || topRpe <= Math.max(rpe + 0.5, ADD_LOAD_MAX_RPE))) {
    // 5. Haut de la fourchette rempli (RPE 9 et moins, ou cible + 0,5) : +1 pas, retour en bas.
    details.push(
      habit
        ? `Série de tête à ${head.reps} reps : +${kg(step)} kg, on repart à ${range.min}.`
        : `Toutes tes séries à ${range.max} reps ou plus : +${kg(step)} kg, on repart à ${range.min}.`,
    );
    const w = c.fit(refKg + step);
    return plan(
      w,
      range.min,
      'add_load',
      `Fourchette ${range.min}-${range.max} remplie : on ajoute ${kg(w - refKg)} kg.`,
    );
  }
  if (filled) {
    // 5 bis. Haut de la fourchette mais RPE 9,5 et plus : même charge, mêmes reps.
    details.push(
      `Haut de la fourchette ${range.min}-${range.max} atteint, mais à RPE ${kg(topRpe)} : on consolide avant d’ajouter du poids.`,
    );
    return plan(refKg, head.reps, 'hold', `Même charge, refais ${head.reps} reps plus facilement.`);
  }
  if (failed(ref, range, habit)) {
    // 7. Échec isolé : même charge, on consolide.
    const reps = Math.max(range.min, Math.min(head.reps, range.max));
    details.push(`Fourchette ${range.min}-${range.max} reps.`);
    return plan(refKg, reps, 'hold', `Séance difficile : même charge, vise ${reps} reps.`);
  }
  if (head.reps < range.min) {
    // 6 bis. Sous la fourchette sans effort maximal (RPE notée sous 9) : fourchette changée
    // ou séance courte. Même charge, deux reps de plus au plus vers le bas de la fourchette.
    const reps = Math.min(range.min, head.reps + 2);
    details.push(
      reps < range.min
        ? `Dernière fois ${head.reps} reps à RPE ${kg(rpeOf(head))} : deux de plus pour te rapprocher de ta fourchette ${range.min}-${range.max}.`
        : `Dernière fois ${head.reps} reps à RPE ${kg(rpeOf(head))} : on vise le bas de ta fourchette ${range.min}-${range.max}.`,
    );
    return plan(refKg, reps, 'add_reps', `Même charge, vise ${reps} reps.`);
  }
  // 6. Dans la fourchette : une rep de plus à charge égale (jamais moins que la
  // série de tête de la dernière fois).
  const reps = Math.max(head.reps, Math.min(head.reps + 1, range.max));
  details.push(
    `Double progression : une rep de plus jusqu’à ${range.max}, puis on monte la charge.`,
  );
  return plan(refKg, reps, 'add_reps', `Même charge, vise ${reps} reps.`);
}

/** Notes communes : poids visé ignoré, plage réelle suivie, échec habituel. */
function contextNotes(
  details: string[],
  o: {
    planned: number;
    refKg: number;
    headReps: number;
    model: RepRange;
    followed: RepRange | null;
    habit: boolean;
  },
): void {
  // 2. Poids visé plus léger que l'historique : ignoré, et on le dit.
  if (o.planned > 0 && o.planned < o.refKg) {
    details.push(
      `Ton modèle visait ${kg(o.planned)} kg, mais tu as fait ${kg(o.refKg)} kg × ${o.headReps} la dernière fois : on part de ton historique.`,
    );
  }
  if (o.followed) {
    details.push(
      `Tes deux dernières séances sont plus lourdes, à ${o.followed.min} reps environ, sous les ${o.model.min}-${o.model.max} de ton modèle : on suit ta plage réelle (${o.followed.min}-${o.followed.max}). Change les reps visées du modèle si c’est voulu.`,
    );
  }
  if (o.habit) {
    details.push(
      'Tu vas souvent jusqu’à l’échec (RPE 9,5-10) : le coach suit tes reps et tes charges plutôt que la RPE.',
    );
  }
}

/**
 * Charge maximale disponible : jamais au-dessus. Déjà faite à cette charge : on
 * progresse en reps (une de plus que le meilleur à cette charge), puis tempo, pause
 * ou série de plus. Pas encore faite : on monte jusqu'à elle, pas plus.
 */
export function capToMaxKg(
  p: LoadPlan,
  maxKg: number | undefined,
  lastSessions: ReadonlyArray<ProgressionSessionInput>,
): LoadPlan {
  const max = Number(maxKg);
  if (!(max > 0) || p.weightKg <= max + 1e-9) return p;
  const details = [...p.details];
  let best = 0;
  for (const x of [...lastSessions].reverse()) {
    const reps = loadSetsOf(x.sets)
      .filter((s) => s.weightKg >= max - 1e-9 && !isIntensitySet(s))
      .map((s) => Math.floor(s.reps));
    if (reps.length) {
      best = Math.max(...reps);
      break;
    }
  }
  if (best > 0) {
    const reps = best + 1;
    details.push(
      `${kg(max)} kg, c’est ta charge max : on progresse en reps. Ensuite, descente lente (3 s), une seconde de pause en bas ou une série de plus.`,
    );
    return {
      ...p,
      weightKg: max,
      reps,
      action: 'add_reps',
      reason: `Charge max (${kg(max)} kg) : vise ${reps} reps.`,
      details,
      maxReps: Math.max(p.maxReps, reps),
    };
  }
  details.push(`Tu n’as pas plus lourd que ${kg(max)} kg : on s’arrête à ta charge max.`);
  return {
    ...p,
    weightKg: max,
    action: p.action === 'jump_load' ? 'add_load' : p.action,
    reason: `On monte à ${kg(max)} kg, ta charge max.`,
    details,
  };
}

export function planNextLoad(ctx: ProgressionContext): LoadPlan {
  const p = capToMaxKg(planUncapped(ctx), ctx.maxKg, ctx.lastSessions);
  // Prévenir avant la stagnation : la marge conseillée est dite avec la charge du jour.
  return p.toFailure && ctx.kind && p.action !== 'deload' && p.action !== 'comeback'
    ? { ...p, reserve: reserveHint(ctx.kind) }
    : p;
}

function planUncapped(ctx: ProgressionContext): LoadPlan {
  const { range: model, rpe, planned } = baseOf(ctx);
  let range = model;
  let { all, refs } = refsOf(ctx, range);
  // Passage voulu à plus lourd, sous la fourchette du modèle : la plage suit les séances.
  const followed = followedRange(refs, range);
  if (followed) {
    range = followed;
    ({ all, refs } = refsOf(ctx, range));
  }
  const ref = refs.at(-1);
  const base = { rpe, minReps: range.min, maxReps: range.max };

  // 1. Aucune référence.
  if (!ref) return firstPlan(ctx, base, planned);

  const { head } = ref;
  const refKg = head.weightKg;
  const refLabel = label(ref);
  const details: string[] = [];
  const habit = trainsToFailure(refs.map((r) => notedRpe(r.head)));
  const plan: PlanFn = (weightKg, reps, action, reason) => ({
    ...base,
    weightKg: clean(weightKg),
    reps: Math.floor(reps),
    action,
    reason,
    details,
    referenceLabel: refLabel,
    referenceWeightKg: refKg,
    ...(habit ? { toFailure: true } : {}),
  });

  // 9. Poids du corps : une rep de plus que la dernière fois, jamais de charge pré-remplie.
  if (refKg <= 0) return bodyweightPlan(head.reps, range, details, plan);

  const step =
    Number(ctx.incrementKg) > 0
      ? Number(ctx.incrementKg)
      : defaultIncrementKg(ctx.equipment, refKg, ctx.lowerBody);
  contextNotes(details, { planned, refKg, headReps: head.reps, model, followed, habit });

  // Poulies, machines : charge calée sur celles déjà notées (plaques de 4-5 kg).
  const loads = stackLoadsOf(ctx);
  const fit = (w: number): number => {
    const snapped = snapToUsedLoad(w, refKg, loads);
    if (snapped !== w) {
      details.push(
        `${kg(snapped)} kg plutôt que ${kg(w)} kg : la charge la plus proche que tu as déjà utilisée sur cet appareil.`,
      );
    }
    return snapped;
  };
  const prev = refs.at(-2);
  const rule: RuleInput = { ref, prev, range, rpe, refKg, step, habit, fit, details, plan };

  // Montée à une charge nettement plus lourde (112,5 kg × 3 aux dips) : on progresse sur
  // cette charge dans le bas de l'hypertrophie, pas « 112,5 kg × 15 ».
  const heavy = heavyPlan(rule, refs);
  if (heavy) return heavy;

  const deload = deloadPlan(rule);
  if (deload) return deload;
  let out = progressPlan(rule);

  // Poids visé plus lourd que la proposition : il sert de plancher.
  // Après une séance difficile (`hold`), la charge ratée ne monte pas : le poids visé attend.
  if (planned > out.weightKg && out.action === 'hold') {
    details.push(
      `Ton modèle vise ${kg(planned)} kg : on y revient dès que ${kg(out.weightKg)} kg passe bien.`,
    );
  } else if (planned > out.weightKg) {
    details.push(`Ton modèle vise ${kg(planned)} kg : on part de là.`);
    out = plan(planned, range.min, 'planned', `Poids visé de ton modèle : ${kg(planned)} kg.`);
  }

  // 8. Garde-fou : jamais sous 90 % de la référence (hors décharge).
  const floor = refKg * FLOOR_RATIO;
  if (out.weightKg < floor) out.weightKg = clean(Math.ceil(floor / step - 1e-9) * step);

  // 10-11. Reprise après une pause (module : comebackPlan).
  return comebackPlan(ctx, { ...rule, all, out }) ?? out;
}

interface ComebackInput extends RuleInput {
  all: Ref[];
  out: LoadPlan;
}

/**
 * Reprise après une pause : la force baisse peu en 2 à 4 semaines, mais tendons et
 * coordination ont besoin d'une séance ou deux. On repart plus léger (règle 10), puis
 * on revient à la charge d'avant dès la séance de reprise réussie (règle 11).
 * Null : aucune des deux ne s'applique.
 */
function comebackPlan(ctx: ProgressionContext, c: ComebackInput): LoadPlan | null {
  const { all, ref, prev, range, refKg, step, habit, out, details, plan } = c;
  const head = ref.head;
  // 10. Plus léger après 10 jours sans l'exercice.
  const last = all.at(-1) ?? ref;
  const days = daysBetween(last.session.startedAt, ctx.now);
  const usual = usualGapDays(all.map((r) => r.session.startedAt));
  if (isPause(days, usual)) {
    const cut = days >= COMEBACK_LONG_DAYS ? 0.15 : 0.1;
    let raw = roundStep(refKg * (1 - cut), step);
    if (raw >= refKg) raw = refKg - step;
    const w = snapToUsedLoad(raw, refKg, stackLoadsOf(ctx));
    if (w > 0 && w >= refKg * DELOAD_MIN_RATIO - 1e-9 && w < out.weightKg) {
      const reps = Math.max(range.min, Math.min(head.reps, range.max));
      details.length = 0;
      details.push(
        `Dernière fois il y a ${days} jours : −${Math.round(cut * 100)} % pour reprendre en douceur.`,
        'Si ça passe bien, on revient à ta charge d’avant dès la prochaine séance.',
      );
      if (w !== raw) {
        details.push(
          `${kg(w)} kg plutôt que ${kg(raw)} kg : la charge la plus proche que tu as déjà utilisée sur cet appareil.`,
        );
      }
      return plan(w, reps, 'comeback', `Reprise après ${days} jours : on repart à ${kg(w)} kg.`);
    }
  }

  // 11. Séance de reprise réussie : retour direct à la charge d'avant la pause.
  if (prev && out.weightKg < prev.head.weightKg && !failed(ref, range, habit)) {
    const gap = daysBetween(prev.session.startedAt, ref.session.startedAt);
    const sincePrev = daysBetween(ref.session.startedAt, ctx.now);
    const before = all.slice(0, all.indexOf(prev) + 1).map((r) => r.session.startedAt);
    if (
      isPause(gap, usualGapDays(before)) &&
      (sincePrev === null || sincePrev < COMEBACK_MIN_DAYS) &&
      refKg >= prev.head.weightKg * (1 - 0.15) - 1e-9
    ) {
      const back = prev.head.weightKg;
      details.push(
        `Reprise réussie à ${kg(refKg)} kg : retour à ta charge d’avant la pause (${kg(back)} kg).`,
      );
      return plan(back, range.min, 'add_load', `Reprise validée : retour à ${kg(back)} kg.`);
    }
  }
  return null;
}

/** Charges déjà notées sur l'exercice s'il est sur poulie / machine, sinon aucune. */
function stackLoadsOf(ctx: ProgressionContext): number[] {
  return isStackEquipment(ctx.equipment)
    ? usedLoadsOf(ctx.lastSessions.flatMap((x) => loadSetsOf(x.sets)))
    : [];
}

/** Jours entiers entre deux instants (null si l'un est absent ou invalide, ou négatif). */
function daysBetween(from: string, to: number | string | undefined): number | null {
  if (to === undefined) return null;
  const a = Date.parse(from);
  const b = typeof to === 'number' ? to : Date.parse(to);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Math.floor((b - a) / DAY_MS);
}

/**
 * Charge et reps de la n-ième série de travail du jour : le plan, sauf si la série
 * précédente du jour est restée sous la fourchette ou a été faite plus lourde — on
 * garde alors sa charge (jamais de baisse automatique en cours de séance, rien à
 * retaper). Séance allégée : passer le plan déjà allégé, pour ne jamais alléger
 * deux fois la charge reprise de la série du jour.
 */
export function planForSetIndex(
  plan: Pick<LoadPlan, 'weightKg' | 'reps' | 'minReps'>,
  todaySets: ReadonlyArray<{ weightKg: number; reps: number }>,
  index: number,
): { weightKg: number; reps: number } {
  const prev = index > 0 ? todaySets[index - 1] : undefined;
  if (
    prev &&
    prev.weightKg > 0 &&
    plan.weightKg > 0 &&
    (prev.reps < plan.minReps || prev.weightKg > plan.weightKg)
  ) {
    return { weightKg: prev.weightKg, reps: plan.reps };
  }
  return { weightKg: plan.weightKg, reps: plan.reps };
}

/**
 * Première fois sur un exercice, rien à reprendre : charge légère selon le matériel, pour
 * « trouver ta charge » (poids du corps sans lest, barre à vide, petits haltères).
 */
export function firstLoadKg(equipment: string | undefined): number {
  if (equipment === 'bodyweight') return 0;
  if (equipment === 'dumbbell') return 6;
  return equipment === 'barbell' || equipment === 'machine' ? 20 : 10;
}

/** Effort à partir duquel une série est à l'échec : la suivante perd en général une rep. */
const FAILURE_RPE = 9.5;

/**
 * Ce que la saisie propose pour la prochaine série : refaire la série droite précédente
 * du jour (une rep de moins si elle était à l'échec), pour valider en un appui. L'objectif
 * du jour (`planForSetIndex`) reste affiché à côté et guide la première série. Une charge
 * baissée après avoir atteint celle du plan est gardée ; une série plus légère AVANT
 * (montée non marquée) ramène au plan. Mini-séries (dégressive, rest-pause) ignorées.
 * Null : ni plan ni série du jour.
 */
export function nextSetDraft(
  plan: Pick<LoadPlan, 'weightKg' | 'reps' | 'minReps'> | null,
  todaySets: ReadonlyArray<ProgressionSet>,
): { weightKg: number; reps: number } | null {
  const today = todaySets.filter((s) => !s.kind);
  const prev = today[today.length - 1];
  if (!prev) return plan && { weightKg: plan.weightKg, reps: plan.reps };
  const repeat = {
    weightKg: prev.weightKg,
    reps: Math.max(1, prev.reps - (Number(prev.rpe) >= FAILURE_RPE ? 1 : 0)),
  };
  if (!plan || today.some((s) => s.weightKg >= plan.weightKg)) return repeat;
  const next = planForSetIndex(plan, today, today.length);
  return next.weightKg === prev.weightKg ? repeat : next;
}
