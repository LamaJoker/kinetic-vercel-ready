/**
 * Coach transversal — croise les charges, les mesures de la montre, le sommeil, le ressenti
 * déclaré et le contexte (nutrition, poids) pour une seule lecture prudente.
 *
 * Sortie : des CONSTATS typés (nature du fait : mesure, déclaration ou interprétation ;
 * source, fiabilité, fenêtre, référence, écart comparé au bruit habituel, confiance) puis
 * une SYNTHÈSE. Une adaptation de séance n'est proposée qu'en cas de CONVERGENCE : la
 * performance (famille à poids 2) et au moins une autre famille (montre, sommeil,
 * ressenti), total des poids d'au moins 4 ; ou, sans séance de référence, trois familles
 * indépendantes. Seule exception : une forme basse que TU as déclarée (« Tu as indiqué… »).
 * Un signal isolé ne propose jamais rien. Données insuffisantes ou contradictoires : on le
 * dit, et on dit ce qui manque.
 *
 * Règles (COACH_RULES, toutes testées) — détails et sources : spécification du coach
 * transversal (Buchheit 2014, Plews 2012-2013, Vesterinen 2016, Craven 2022, Grgic 2020) :
 *   - VFC : ln, moyenne 7 jours (≥ 4 valeurs) vs les 28 jours d'avant (≥ 14 valeurs),
 *     MÊME SOURCE seulement (SDNN d'Apple Santé ≠ rMSSD de Garmin / Health Connect ; un
 *     changement de source fait repartir la référence) ; écart si au-delà de
 *     max(0,5 ET, ln 1,03).
 *   - FC au repos : même fenêtre, hausse d'au moins max(3 bpm, 0,5 ET). Même capteur que la
 *     VFC : les deux ne font qu'une famille (2 seulement si les deux).
 *   - Sommeil : durée totale (jamais les phases), 3 dernières nuits (≥ 2 mesurées) sous 6 h
 *     ou 60 min sous la moyenne des 4 semaines d'avant.
 *   - Performance : charge estimée (e1RM RTS, comme planNextLoad) de la série de tête
 *     ≥ 5 % sous la médiane des 3 à 5 séances d'avant (même type de séance, séances
 *     allégées exclues, 6 semaines), deux fois de suite ou sur 2 exercices.
 *   - Ressenti : check-in ; le sommeil du check-in n'est pas compté si la nuit est mesurée
 *     (ou si ses heures viennent de la montre).
 *   - Contexte (déficit, protéines, perte de poids rapide), Body Battery et stress :
 *     affichés, jamais comptés.
 *
 * `adaptPlan` s'applique PAR-DESSUS `planNextLoad` (inchangé), au choix de l'utilisateur.
 *
 * Pur, déterministe (`now` passé en paramètre), aucune I/O. Lot à la demande
 * (LAZY_CORE_MODULES) : n'importe que des types du lot de l'import Santé.
 */
import { estimatedE1rmFromRpe } from './rpe-chart.domain.js';
import { loadSetsOf } from './exercise-measure.domain.js';
import {
  preferSessionType,
  type LoadPlan,
  type ProgressionSet,
} from './load-progression.domain.js';
import {
  FORM_GOOD_THRESHOLD,
  FORM_LOW_THRESHOLD,
  formScore,
  formScoreWithoutSleep,
  deloadSetCount,
  lightenSetCount,
  lightenWeight,
  localDay,
  normalizeCheckIn,
  type CheckIn,
} from './wellness.domain.js';
import { recentWeeklyTrend } from './body-trend.domain.js';
import type { HealthSource } from './health-import.domain.js';
import {
  ADAPT_DETAIL,
  ADAPT_KEPT,
  ADAPT_REDUCED,
  COURT,
  COACH_FOOTER,
  COACH_LIMITES,
  COACH_PRO_TEXT,
  CONFIANCE_LABELS,
  CT,
  DL,
  ETAT,
  FAMILLE_LABELS,
  FAMILLE_SOURCES,
  FIABILITE_LABELS,
  MANQUE,
  NATURE_LABELS,
  OPTION_TEXTS,
  SOURCE_LABELS,
  SOURCE_NAMES,
  ST,
  WHY,
  exerciseLabel,
  fmt,
  fmtDay,
  fmtMinutes,
  signed,
  type AdaptationChoix,
  type CoachFamille,
  type CoachFiabilite,
  type CoachNature,
  type CoachNiveau,
} from './coach-text.domain.js';

export type {
  AdaptationChoix,
  CoachFamille,
  CoachFiabilite,
  CoachNature,
  CoachNiveau,
} from './coach-text.domain.js';

// ─── Types ───────────────────────────────────────────────────────────────────

export type CoachSource =
  | 'seances'
  | 'checkin'
  | 'pesees'
  | 'nutrition'
  | 'montre:garmin'
  | 'montre:hc'
  | 'montre:sante'
  | 'kinetic';

export type ConstatId =
  | 'perf_baisse'
  | 'perf_hausse'
  | 'rpe_hausse'
  | 'vfc_basse'
  | 'vfc_haute'
  | 'fcr_haute'
  | 'sommeil_court'
  | 'forme_basse_declaree'
  | 'forme_bonne_declaree'
  | 'energie_basse_declaree'
  | 'courbatures_fortes'
  | 'deficit_marque'
  | 'proteines_basses'
  | 'perte_poids_rapide'
  | 'bb_bas'
  | 'stress_haut'
  | 'donnees_insuffisantes'
  | 'sources_heterogenes';

export type CoachConfiance = 'faible' | 'moderee' | 'bonne';

export interface CoachEcart {
  /** Ex. −6,2 (%), +4 (bpm), −75 (min). */
  valeur: number;
  unite: '%' | 'bpm' | 'min' | 'kcal' | 'g/kg' | 'kg/sem' | 'pts';
  /** Seuil de bruit utilisé (même unité, positif). */
  bruit: number;
  /** |valeur| au-delà du bruit dans le sens défavorable. */
  auDela: boolean;
}

export interface DonneeEtiquetee {
  libelle: string;
  valeur: string;
  nature: CoachNature;
  source: CoachSource;
  fiabilite: CoachFiabilite;
}

export interface Constat {
  id: ConstatId;
  famille: CoachFamille;
  /** Nature du FAIT sous-jacent ; le constat lui-même est une interprétation. */
  nature: CoachNature;
  source: CoachSource;
  fiabilite: CoachFiabilite;
  fenetre: { du: string; au: string; n: number };
  reference: { du: string; au: string; n: number; moyenne: number; et: number | null } | null;
  ecart: CoachEcart | null;
  confiance: CoachConfiance;
  /** 0 = contexte / affichage, 1 = faible, 2 = net. */
  poids: 0 | 1 | 2;
  /** perf_* et rpe_hausse : identifiant de l'exercice. */
  exercice?: string;
  texte: string;
  donnees: DonneeEtiquetee[];
}

export interface AdaptationOption {
  choix: AdaptationChoix;
  libelle: string;
  detail: string;
}

export interface Synthese {
  niveau: CoachNiveau;
  /** `declaration` : forme basse déclarée seule (« Tu as indiqué… »). */
  motif: 'convergence' | 'declaration' | null;
  titre: string;
  texte: string;
  /** Triés : poids décroissant, puis famille. */
  constats: Constat[];
  /** Familles à poids d'au moins 1 (hors contexte). */
  familles: CoachFamille[];
  /** Familles évaluées (assez de données pour comparer), même sans signal. */
  evaluees: Record<Exclude<CoachFamille, 'contexte'>, boolean>;
  /** Poids de chaque famille (0 à 2 ; contexte toujours 0). */
  poids: Record<Exclude<CoachFamille, 'contexte'>, number>;
  /** Vide sauf niveau `adaptation`. « Séance normale » toujours présente alors. */
  options: AdaptationOption[];
  /** Ce qui manque pour croiser (niveau `insuffisant`, ou familles non évaluées). */
  manque: string[];
  /** Confiance minimale des constats qui fondent la synthèse (null : aucun). */
  confiance: CoachConfiance | null;
  /** Phrase de persistance (≥ 10 jours sur 14), sinon null. */
  professionnel: string | null;
  limites: readonly string[];
  calculeLe: string;
}

export interface CoachSession {
  sessionId: string;
  startedAt: string;
  typeKey?: string | undefined;
  lightened?: boolean | undefined;
  entries: ReadonlyArray<{ exerciseId: string; sets: ReadonlyArray<ProgressionSet> }>;
}

export interface CoachIntake {
  date: string;
  logged: boolean;
  kcal: number;
  proteinG: number;
}

export interface CoachInput {
  now: Date;
  /** Séances terminées (ordre indifférent), séance en cours exclue. */
  sessions: ReadonlyArray<CoachSession>;
  /** WELLNESS_CHECKINS brut (normalisé ici). */
  checkIns: unknown;
  /** HEALTH_DAYS brut (non fiable : bornes vérifiées ici). */
  healthDays: unknown;
  weights?: ReadonlyArray<{ date: string; weight: number; source?: string | undefined }>;
  /** Journaux des jours récents (dayIntake). */
  intakes?: ReadonlyArray<CoachIntake>;
  /** Maintenance estimée (seulement si estimateMaintenance est `ok`), sinon null. */
  maintenanceKcal?: number | null;
  /** Niveaux des jours précédents (persistance). */
  history?: unknown;
  /** Démo active : ses jours santé (`demo: true`), ignorés sinon, sont lus. */
  demo?: boolean;
  /** Noms affichés des exercices (id → nom). */
  exerciseNames?: Readonly<Record<string, string>>;
}

// ─── Règles ──────────────────────────────────────────────────────────────────

export const COACH_RULES = {
  /** Performance : e1RM de la série de tête ≤ 95 % de la référence. */
  perfDropRatio: 0.95,
  /** Écart habituel pris en compte au plus (exercice très irrégulier). */
  perfNoiseMax: 0.1,
  /** Hausse nette (sert aux contradictions) : ≥ 103 % ou record. */
  perfRiseRatio: 1.03,
  perfRefMin: 3,
  perfRefMax: 5,
  /** Séances prises en compte : 6 semaines. */
  perfMaxAgeDays: 42,
  /** Dernière séance de l'exercice : au plus 14 jours. */
  perfRecentDays: 14,
  /** Hausse ou record « la même semaine ». */
  perfRiseDays: 7,
  rpeRise: 1,
  /** Fenêtre : aujourd'hui et les 6 jours d'avant (J0 à J−6), au moins 4 valeurs. */
  physioWindowDays: 7,
  physioWindowMin: 4,
  /** Référence : les 28 jours juste avant la fenêtre (J−7 à J−34), au moins 14 valeurs. */
  physioRefDays: 28,
  physioRefMin: 14,
  /** ln(1,03) : plus petit changement compté pour la VFC (≈ 3 %). */
  hrvSwcLn: 0.0295588022415444,
  sdFactor: 0.5,
  rhrRiseBpm: 3,
  /** Body Battery / stress : écart minimum affiché (points). */
  scoreDelta: 5,
  /** Nuits J0 à J−2 (jour du réveil), au moins 2 mesurées. */
  sleepNights: 3,
  sleepNightsMin: 2,
  sleepShortMin: 360,
  sleepDropMin: 60,
  /** Référence : les 28 nuits d'avant (J−3 à J−30), même source que la dernière nuit. */
  sleepRefDays: 28,
  sleepRefMin: 14,
  /** Check-in « récent » pour évaluer le ressenti. */
  checkInRecentDays: 3,
  energyLow: 2,
  energyLowCount: 2,
  energyCheckIns: 3,
  energyMaxAgeDays: 7,
  deficitKcal: 500,
  deficitDays: 14,
  deficitMinLogged: 10,
  proteinGPerKg: 1.6,
  proteinDays: 7,
  proteinMinLogged: 5,
  weightMaxAgeDays: 30,
  weightLossPctPerWeek: 1,
  /** Convergence : total des poids des familles. */
  adaptTotalMin: 4,
  proDays: 10,
  proWindowDays: 14,
  proFamilies: 2,
  /** 120 jours : de quoi faire le bilan des conseils (coach-outcomes, 90 jours lus). */
  historyKeepDays: 120,
} as const;

/** Bornes de lecture de HEALTH_DAYS (mêmes valeurs que HEALTH_LIMITS : test d'égalité). */
export const COACH_HEALTH_BOUNDS = {
  hrv: { min: 5, max: 300 },
  rhr: { min: 25, max: 150 },
  sleepMin: { min: 1, max: 1440 },
  score: { min: 0, max: 100 },
} as const;

const DAY_MS = 86_400_000;
type Fam = Exclude<CoachFamille, 'contexte'>;

// ─── Outils ──────────────────────────────────────────────────────────────────

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** Jour local « AAAA-MM-JJ » décalé de `n` jours (calendrier local, sûr au changement d'heure). */
export function shiftLocalDay(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return localDay(new Date(y, m - 1, d + n));
}

const mean = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0) / l.length;
function sd(l: readonly number[]): number {
  if (l.length < 2) return 0;
  const m = mean(l);
  return Math.sqrt(l.reduce((a, v) => a + (v - m) ** 2, 0) / (l.length - 1));
}
function median(l: readonly number[]): number {
  const s = [...l].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? s[h]! : (s[h - 1]! + s[h]!) / 2;
}
const r1 = (n: number): number => Math.round(n * 10) / 10;

const healthSourceOf = (by: unknown): HealthSource =>
  by === 'hc' || by === 'garmin' ? by : 'sante';

/**
 * Source de la VFC d'un jour de HEALTH_DAYS : `hrvBy` (« garmin:52 ») si sa valeur est
 * celle du jour, sinon `by`, sinon Apple Santé (données d'avant). Null sans VFC.
 */
export function hrvSourceOf(rec: unknown): HealthSource | null {
  if (!isObj(rec) || typeof rec.hrv !== 'number' || !Number.isFinite(rec.hrv)) return null;
  const m = /^(sante|hc|garmin):(\d+(?:\.\d+)?)$/.exec(String(rec.hrvBy ?? ''));
  return m && Number(m[2]) === rec.hrv ? (m[1] as HealthSource) : healthSourceOf(rec.by);
}

/** Indice de VFC d'une source : SDNN (Apple Santé, mesures ponctuelles) ou rMSSD. */
export const hrvIndexOf = (source: HealthSource): 'SDNN' | 'rMSSD' =>
  source === 'sante' ? 'SDNN' : 'rMSSD';

const montre = (s: HealthSource): CoachSource => `montre:${s}`;

/** Donnée étiquetée (« Pourquoi ? ») ; interprétation de Kinetic par défaut. */
const dn = (
  libelle: string,
  valeur: string,
  nature: CoachNature = 'interpretation',
  source: CoachSource = 'kinetic',
  fiabilite: CoachFiabilite = 'moyenne',
): DonneeEtiquetee => ({ libelle, valeur, nature, source, fiabilite });

type ConstatInit = Pick<Constat, 'id' | 'famille' | 'nature' | 'source' | 'fenetre' | 'texte'> &
  Partial<Constat>;
/** Constat ; par défaut : fiabilité moyenne, sans référence ni écart, confiance faible, poids 0. */
const mk = (c: ConstatInit): Constat => ({
  fiabilite: 'moyenne',
  reference: null,
  ecart: null,
  confiance: 'faible',
  poids: 0,
  donnees: [],
  ...c,
});

/** Confiance : n large, fiabilité au moins moyenne, écart d'au moins 2 × le bruit. */
function confianceOf(nLarge: boolean, fiab: CoachFiabilite, marge: boolean): CoachConfiance {
  const ok = [nLarge, fiab === 'haute' || fiab === 'moyenne', marge].filter(Boolean).length;
  return ok === 3 ? 'bonne' : ok === 2 ? 'moderee' : 'faible';
}

interface Point {
  day: string;
  v: number;
  src: HealthSource;
}
type HealthField = 'hrv' | 'rhr' | 'sleepMin' | 'bb' | 'stress';
const BOUNDS: Readonly<Record<HealthField, { min: number; max: number }>> = {
  hrv: COACH_HEALTH_BOUNDS.hrv,
  rhr: COACH_HEALTH_BOUNDS.rhr,
  sleepMin: COACH_HEALTH_BOUNDS.sleepMin,
  bb: COACH_HEALTH_BOUNDS.score,
  stress: COACH_HEALTH_BOUNDS.score,
};

/** Valeur bornée d'un jour (jours de démo ignorés), sinon null. */
function dayValue(days: unknown, day: string, field: HealthField): number | null {
  const rec = isObj(days) ? days[day] : undefined;
  const v = isObj(rec) && rec.demo !== true ? rec[field] : undefined;
  const b = BOUNDS[field];
  return typeof v === 'number' && Number.isFinite(v) && v >= b.min && v <= b.max ? v : null;
}

/** HEALTH_DAYS sans la marque de démo (démo active, références des cartes santé). */
function withoutDemoMarks(days: unknown): unknown {
  if (!isObj(days)) return days;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(days)) out[k] = isObj(v) ? { ...v, demo: false } : v;
  return out;
}

/** Valeurs de `to` à `from` jours avant aujourd'hui, du plus ancien au plus récent. */
function points(
  days: unknown,
  today: string,
  field: HealthField,
  from: number,
  to: number,
): Point[] {
  const out: Point[] = [];
  for (let i = to; i >= from; i--) {
    const day = shiftLocalDay(today, -i);
    const v = dayValue(days, day, field);
    if (v === null) continue;
    const rec = (days as Record<string, unknown>)[day];
    out.push({
      day,
      v,
      src: field === 'hrv' ? hrvSourceOf(rec)! : healthSourceOf((rec as { by?: unknown }).by),
    });
  }
  return out;
}

const span = (l: readonly Point[]) => ({ du: l[0]!.day, au: l.at(-1)!.day, n: l.length });

/**
 * Heures de sommeil par nuit, en moyenne sur 14 jours : montre, sinon check-in. Null sous
 * 4 nuits connues. Le check-in du jour compte (la nuit qui vient de finir).
 */
export function recentSleepHours(healthDays: unknown, checkIns: unknown, now: Date): number | null {
  const today = localDay(now);
  const hours: number[] = [];
  for (let i = 0; i < 14; i++) {
    const day = shiftLocalDay(today, -i);
    const min = dayValue(healthDays, day, 'sleepMin');
    const said = isObj(checkIns) ? normalizeCheckIn(checkIns[day])?.sleepHours : undefined;
    const h = min === null ? said : min / 60;
    if (h !== undefined) hours.push(h);
  }
  return hours.length >= 4 ? hours.reduce((a, b) => a + b, 0) / hours.length : null;
}

interface FamilyResult {
  constats: Constat[];
  poids: number;
  evaluee: boolean;
  manque: string[];
}

// ─── Performance ─────────────────────────────────────────────────────────────

interface ExoPoint {
  sessionId: string;
  day: string;
  ms: number;
  typeKey: string | undefined;
  w: number;
  reps: number;
  rpe: number;
  e1: number;
  /** Même calcul sans l'effort (charge et reps) : sert dès qu'une RPE comparée manque. */
  e1Raw: number;
  /** RPE de la série de tête notée (sinon 8, valeur supposée). */
  rpeKnown: boolean;
  /** RPE variée d'une série à l'autre (indice qu'elle est vraiment saisie). */
  rpeNoted: boolean;
}

/** Série de tête : la plus lourde, puis le plus de reps (comme planNextLoad). */
export function headSetOf(
  sets: ReadonlyArray<ProgressionSet>,
): { weightKg: number; reps: number; rpe: number } | null {
  let head: ProgressionSet | null = null;
  for (const s of loadSetsOf(sets)) {
    if (!(s.weightKg > 0) || !Number.isFinite(s.weightKg)) continue;
    if (!head || s.weightKg > head.weightKg || (s.weightKg === head.weightKg && s.reps > head.reps))
      head = s;
  }
  if (!head) return null;
  const rpe = Number(head.rpe);
  // RPE absente ou invalide : 8, comme planNextLoad (même charge estimée).
  return {
    weightKg: head.weightKg,
    reps: head.reps,
    rpe: rpe > 0 && Number.isFinite(rpe) ? rpe : 8,
  };
}

/** Séries de tête par exercice (séances non allégées des 6 dernières semaines, chronologiques). */
function exercisePoints(input: CoachInput): Map<string, ExoPoint[]> {
  const nowMs = input.now.getTime();
  const byEx = new Map<string, ExoPoint[]>();
  const list = (Array.isArray(input.sessions) ? input.sessions : [])
    .filter((s) => isObj(s) && s.lightened !== true && Array.isArray(s.entries))
    .map((s) => ({ s, ms: Date.parse(String(s.startedAt)) }))
    .filter(({ ms }) => ms <= nowMs && nowMs - ms <= COACH_RULES.perfMaxAgeDays * DAY_MS)
    .sort((a, b) => a.ms - b.ms);
  for (const { s, ms } of list) {
    const setsByEx = new Map<string, ProgressionSet[]>();
    for (const e of s.entries) {
      if (isObj(e) && typeof e.exerciseId === 'string' && Array.isArray(e.sets))
        setsByEx.set(e.exerciseId, [...(setsByEx.get(e.exerciseId) ?? []), ...e.sets]);
    }
    for (const [ex, sets] of setsByEx) {
      const head = headSetOf(sets);
      if (!head) continue;
      const e1 = estimatedE1rmFromRpe(head.weightKg, head.reps, head.rpe);
      const pts = byEx.get(ex) ?? [];
      byEx.set(ex, pts);
      pts.push({
        sessionId: String(s.sessionId),
        day: localDay(new Date(ms)),
        ms,
        typeKey: s.typeKey,
        w: head.weightKg,
        reps: head.reps,
        rpe: head.rpe,
        e1,
        e1Raw: estimatedE1rmFromRpe(head.weightKg, head.reps, 8),
        rpeKnown: loadSetsOf(sets).some(
          (x) => x.weightKg === head.weightKg && x.reps === head.reps && Number(x.rpe) === head.rpe,
        ),
        rpeNoted: new Set(loadSetsOf(sets).map((x) => Number(x.rpe))).size >= 2,
      });
    }
  }
  return byEx;
}

/** Référence d'une séance récente : les 3 à 5 séances d'avant, même type s'il y en a. */
function referenceFor(pool: readonly ExoPoint[], typeKey: string | undefined): ExoPoint[] | null {
  const same = preferSessionType(pool, typeKey, (p) => p.typeKey).slice(-COACH_RULES.perfRefMax);
  return same.length >= COACH_RULES.perfRefMin ? same : null;
}

/**
 * Charges estimées comparables : l'effort ne compte que s'il est noté partout. Arrêter de
 * le noter (ou commencer) ne doit jamais ressembler à une baisse ou à une hausse de force.
 */
function comparable(points: readonly ExoPoint[]): (p: ExoPoint) => number {
  const known = points.every((p) => p.rpeKnown);
  return (p) => (known ? p.e1 : p.e1Raw);
}

/**
 * Baisse comptée : 5 %, ou l'écart habituel de l'exercice s'il est plus grand (un écart
 * type des séances de référence, 10 % au plus). Ce qui est normal pour toi n'alerte pas.
 */
function dropRatio(ref: readonly ExoPoint[], e1Of: (p: ExoPoint) => number): number {
  const v = ref.map(e1Of);
  const noise = sd(v) / median(v);
  return 1 - Math.min(COACH_RULES.perfNoiseMax, Math.max(1 - COACH_RULES.perfDropRatio, noise));
}

interface ExoEval {
  ex: string;
  r1: ExoPoint;
  r2: ExoPoint | null;
  ratio1: number;
  ratio2: number | null;
  /** Seuils de baisse (dernière séance, avant-dernière). */
  drop1: number;
  drop2: number;
  /** Charge estimée comparable (effort compté ou non). */
  e1Of: (p: ExoPoint) => number;
  ref: ExoPoint[];
  record: boolean;
}

export function constatsPerformance(input: CoachInput): FamilyResult {
  const nowMs = input.now.getTime();
  const name = (id: string) => exerciseLabel(input.exerciseNames?.[id], id);
  const R = COACH_RULES;
  const evals: ExoEval[] = [];
  const constats: Constat[] = [];
  let rpeHit: Constat | null = null;
  for (const [ex, pts] of exercisePoints(input)) {
    const r1 = pts.at(-1)!;
    if (pts.length <= R.perfRefMin || nowMs - r1.ms > R.perfRecentDays * DAY_MS) continue;
    const r2 = pts.length >= R.perfRefMin + 2 ? pts.at(-2)! : null;
    // Référence : séances d'avant les deux dernières (d'avant la dernière s'il n'y en a pas assez).
    const pool = pts.slice(0, r2 ? -2 : -1);
    const ref = referenceFor(pool, r1.typeKey);
    if (!ref) continue;
    const ref2 = r2 && referenceFor(pool, r2.typeKey);
    const before = pts.slice(0, -1);
    const e1Of = comparable([...ref, r1]);
    const e1Of2 = ref2 ? comparable([...ref2, r2]) : e1Of;
    const e1All = comparable(pts);
    evals.push({
      ex,
      r1,
      r2,
      ratio1: e1Of(r1) / median(ref.map(e1Of)),
      ratio2: r2 && ref2 ? e1Of2(r2) / median(ref2.map(e1Of2)) : null,
      drop1: dropRatio(ref, e1Of),
      drop2: ref2 ? dropRatio(ref2, e1Of2) : R.perfDropRatio,
      e1Of,
      ref,
      record: e1All(r1) > Math.max(...before.map(e1All)),
    });
    // Même charge, au moins autant de reps, RPE plus haute d'au moins 1, deux fois de suite
    // (RPE variée dans la séance : indice qu'elle est vraiment saisie).
    const p = r2 && [...pool].reverse().find((x) => x.w === r1.w);
    if (
      !rpeHit &&
      p &&
      r2 &&
      r1.rpeNoted &&
      r2.rpeNoted &&
      r2.w === r1.w &&
      Math.min(r1.reps, r2.reps) >= p.reps &&
      Math.min(r1.rpe, r2.rpe) >= p.rpe + R.rpeRise
    ) {
      rpeHit = mk({
        id: 'rpe_hausse',
        famille: 'performance',
        nature: 'declaration',
        source: 'seances',
        fenetre: { du: r2.day, au: r1.day, n: 2 },
        reference: { du: p.day, au: p.day, n: 1, moyenne: p.rpe, et: null },
        ecart: {
          valeur: Math.min(r1.rpe, r2.rpe) - p.rpe,
          unite: 'pts',
          bruit: R.rpeRise,
          auDela: true,
        },
        poids: 1,
        exercice: ex,
        texte: CT.rpeHausse(name(ex)),
        donnees: [
          dn(
            DL.seriesNotees(name(ex)),
            `${fmt(r1.w, 1)} kg à RPE ${fmt(p.rpe, 1)}, puis ${fmt(r2.rpe, 1)} et ${fmt(r1.rpe, 1)}`,
            'declaration',
            'seances',
          ),
        ],
      });
    }
  }
  if (!evals.length) return { constats, poids: 0, evaluee: false, manque: [MANQUE.performance] };

  const perf = (e: ExoEval, poids: 0 | 1 | 2, texte: string, n: number): Constat => {
    const refE1 = median(e.ref.map(e.e1Of));
    const pct = (e.ratio1 - 1) * 100;
    return mk({
      id: poids ? 'perf_baisse' : 'perf_hausse',
      famille: 'performance',
      nature: 'declaration',
      source: 'seances',
      fenetre: { du: n === 2 ? e.r2!.day : e.r1.day, au: e.r1.day, n },
      reference: {
        du: e.ref[0]!.day,
        au: e.ref.at(-1)!.day,
        n: e.ref.length,
        moyenne: r1(refE1),
        et: null,
      },
      ecart: {
        valeur: r1(pct),
        unite: '%',
        bruit: poids ? r1((1 - e.drop1) * 100) : 3,
        auDela: poids > 0,
      },
      confiance: confianceOf(e.ref.length >= 5, 'moyenne', Math.abs(pct) >= 10),
      poids,
      exercice: e.ex,
      texte,
      donnees: [
        dn(
          DL.seriesNotees(name(e.ex)),
          `${fmt(e.r1.w, 1)} kg × ${e.r1.reps} à RPE ${fmt(e.r1.rpe, 1)} (${fmtDay(e.r1.day)})`,
          'declaration',
          'seances',
          e.r1.rpeNoted ? 'moyenne' : 'basse',
        ),
        dn(
          DL.e1rmDernieres(name(e.ex)),
          `${fmt(e.e1Of(e.r1), 1)} kg${n === 2 ? ` · ${fmt(e.e1Of(e.r2!), 1)} kg` : ''}`,
        ),
        dn(DL.e1rmReference(name(e.ex), e.ref.length), `${fmt(refE1, 1)} kg (${signed(pct, 1)} %)`),
      ],
    });
  };

  const byRatio = (a: ExoEval, b: ExoEval) => a.ratio1 - b.ratio1;
  const once = evals.filter((e) => e.ratio1 <= e.drop1).sort(byRatio);
  const twice = once.filter((e) => e.ratio2 !== null && e.ratio2 <= e.drop2);
  const lastMs = Math.max(...evals.map((e) => e.r1.ms));
  const inLast = once.filter((e) => e.r1.ms === lastMs);
  let poids = 0;
  if (twice.length) {
    const e = twice[0]!;
    constats.push(perf(e, 2, CT.perfBaisseDeux(name(e.ex), (1 - e.ratio1) * 100), 2));
    poids = 2;
  } else if (inLast.length >= 2) {
    const c = perf(inLast[0]!, 2, CT.perfBaisseExercices(inLast.length), 1);
    for (const e of inLast.slice(1))
      c.donnees.push(
        dn(
          DL.e1rmDernieres(name(e.ex)),
          `${fmt(e.e1Of(e.r1), 1)} kg (${signed((e.ratio1 - 1) * 100, 1)} %)`,
        ),
      );
    constats.push(c);
    poids = 2;
  } else if (once.length) {
    const e = once[0]!;
    constats.push(perf(e, 1, CT.perfBaisseUne(name(e.ex), (1 - e.ratio1) * 100), 1));
    poids = 1;
  }
  if (rpeHit) {
    constats.push(rpeHit);
    poids = Math.max(poids, 1);
  }
  // Hausse ou record la même semaine : sert aux contradictions, jamais compté.
  const up = evals
    .filter(
      (e) =>
        nowMs - e.r1.ms <= R.perfRiseDays * DAY_MS && (e.ratio1 >= R.perfRiseRatio || e.record),
    )
    .sort(byRatio)
    .at(-1);
  if (up)
    constats.push(
      perf(
        up,
        0,
        up.ratio1 >= R.perfRiseRatio
          ? CT.perfHausse(name(up.ex), (up.ratio1 - 1) * 100)
          : CT.perfRecord(name(up.ex)),
        1,
      ),
    );
  return { constats, poids, evaluee: true, manque: [] };
}

// ─── Physiologie (montre) ────────────────────────────────────────────────────

interface Compare {
  cur: HealthSource;
  win: Point[];
  ref: Point[];
  /** Valeurs d'une autre source (jamais comparées). */
  other: Point[];
  m7: number;
  mr: number;
  et: number;
}

/**
 * Fenêtre de 7 jours et référence des 28 jours d'avant, de la MÊME source que la dernière
 * valeur ; `ln` pour la VFC. Null sans valeur sur 7 jours.
 */
function compare(days: unknown, today: string, field: HealthField, ln = false): Compare | null {
  const W = COACH_RULES.physioWindowDays;
  const winAll = points(days, today, field, 0, W - 1);
  const cur = winAll.at(-1)?.src;
  if (!cur) return null;
  const refAll = points(days, today, field, W, W + COACH_RULES.physioRefDays - 1);
  const win = winAll.filter((p) => p.src === cur);
  const ref = refAll.filter((p) => p.src === cur);
  const f = (l: Point[]) => l.map((p) => (ln ? Math.log(p.v) : p.v));
  return {
    cur,
    win,
    ref,
    other: [...refAll, ...winAll].filter((p) => p.src !== cur),
    m7: mean(f(win)),
    mr: ref.length ? mean(f(ref)) : 0,
    et: sd(f(ref)),
  };
}

const enough = (c: Compare): boolean =>
  c.win.length >= COACH_RULES.physioWindowMin && c.ref.length >= COACH_RULES.physioRefMin;

/** Mesure de la montre comparée à elle-même : sens défavorable, bruit minimal, textes. */
interface VitalSpec {
  field: 'hrv' | 'rhr' | 'bb' | 'stress';
  /** Hausse défavorable (FC au repos, stress) ; sinon baisse (VFC, Body Battery). */
  up: boolean;
  /** Plus petit écart compté (même unité que la comparaison : ln pour la VFC). */
  min: number;
  id: ConstatId;
  /** Score de la montre (méthode non publiée) : affiché, jamais compté. */
  score: boolean;
  label: (src: string, index: string) => string;
  text: (diff: number, pct: number, index: string) => string;
  unit: string;
}

const VITALS: readonly VitalSpec[] = [
  {
    field: 'hrv',
    up: false,
    min: COACH_RULES.hrvSwcLn,
    id: 'vfc_basse',
    score: false,
    label: (s, i) => DL.vfcSemaine(i, s),
    text: (_, pct, i) => CT.vfcBasse(pct, i),
    unit: 'ms',
  },
  {
    field: 'rhr',
    up: true,
    min: COACH_RULES.rhrRiseBpm,
    id: 'fcr_haute',
    score: false,
    label: DL.fcrSemaine,
    text: CT.fcrHaute,
    unit: 'bpm',
  },
  {
    field: 'bb',
    up: false,
    min: COACH_RULES.scoreDelta,
    id: 'bb_bas',
    score: true,
    label: () => DL.bb,
    text: CT.bbBas,
    unit: '/100',
  },
  {
    field: 'stress',
    up: true,
    min: COACH_RULES.scoreDelta,
    id: 'stress_haut',
    score: true,
    label: () => DL.stress,
    text: CT.stressHaut,
    unit: '/100',
  },
];

/**
 * Constat d'une mesure de la montre, ou null dans le bruit habituel. VFC : écart
 * strictement au-delà du bruit (poids 1, 2 au-delà d'un écart type) ; dans l'autre sens,
 * constat favorable `vfc_haute` (poids 0). FC au repos : poids 1. Scores : poids 0.
 */
function vitalConstat(v: VitalSpec, c: Compare): Constat | null {
  const isHrv = v.field === 'hrv';
  const bruit = Math.max(v.min, COACH_RULES.sdFactor * c.et);
  const diff = c.m7 - c.mr;
  const adv = v.up ? diff : -diff;
  const high = isHrv && -adv > bruit;
  if (!(isHrv ? adv > bruit : adv >= bruit) && !high) return null;
  const x = (n: number) => (isHrv ? Math.exp(n) : n);
  const pct = (x(diff) - 1) * 100;
  const index = hrvIndexOf(c.cur);
  const src = montre(c.cur);
  const fiabilite: CoachFiabilite = v.score ? 'non_evaluable' : 'moyenne';
  return mk({
    id: high ? 'vfc_haute' : v.id,
    famille: 'physiologie',
    nature: 'mesure',
    source: src,
    fiabilite,
    fenetre: span(c.win),
    reference: { ...span(c.ref), moyenne: r1(x(c.mr)), et: Math.round(c.et * 1000) / 1000 },
    ecart: isHrv
      ? { valeur: r1(pct), unite: '%', bruit: r1((Math.exp(bruit) - 1) * 100), auDela: !high }
      : { valeur: r1(diff), unite: v.score ? 'pts' : 'bpm', bruit: r1(bruit), auDela: true },
    confiance: v.score
      ? 'faible'
      : confianceOf(c.ref.length >= 21 && c.win.length >= 6, 'moyenne', Math.abs(adv) >= 2 * bruit),
    poids: v.score || high ? 0 : isHrv && adv > Math.max(c.et, bruit) ? 2 : 1,
    texte: high ? CT.vfcHaute(pct, index) : v.text(diff, pct, index),
    donnees: [
      dn(
        v.label(SOURCE_NAMES[c.cur], index),
        `${fmt(x(c.m7))} ${v.unit}`,
        'mesure',
        src,
        fiabilite,
      ),
      dn(
        DL.reference(fmtDay(c.ref[0]!.day), fmtDay(c.ref.at(-1)!.day)),
        `${fmt(x(c.mr))} ${v.unit}`,
      ),
    ],
  });
}

/**
 * VFC et FC au repos : même capteur, une seule famille (2 seulement si les deux).
 * Body Battery et stress : affichés, jamais comptés. Pas assez de valeurs de la même
 * source pour la VFC : on le dit (changement de source : la référence repart).
 */
export function constatsPhysiologie(input: CoachInput): FamilyResult {
  const R = COACH_RULES;
  const today = localDay(input.now);
  const constats: Constat[] = [];
  const hit = { hrv: 0, rhr: 0 };
  let evaluee = false;
  for (const v of VITALS) {
    const c = compare(input.healthDays, today, v.field, v.field === 'hrv');
    if (!c || !enough(c)) continue;
    evaluee ||= !v.score;
    const k = vitalConstat(v, c);
    if (!k) continue;
    constats.push(k);
    if (!v.score) hit[v.field as 'hrv' | 'rhr'] = k.poids;
  }
  const h = compare(input.healthDays, today, 'hrv', true);
  if (h && !enough(h)) {
    const other = h.other.at(-1)?.src;
    const switched = !!other && h.ref.length < R.physioRefMin;
    constats.push(
      mk({
        id: switched ? 'sources_heterogenes' : 'donnees_insuffisantes',
        famille: 'physiologie',
        nature: 'mesure',
        source: montre(h.cur),
        fenetre: span(h.win),
        texte: switched
          ? CT.sourcesVfc(SOURCE_NAMES[h.cur], SOURCE_NAMES[other!])
          : CT.vfcPasAssez(h.win.length + h.ref.length, R.physioWindowMin + R.physioRefMin),
      }),
    );
  }
  const manque = evaluee
    ? []
    : [h && h.ref.length >= R.physioRefMin ? MANQUE.vfcSemaine : MANQUE.vfcReference];
  return {
    constats,
    poids: hit.hrv && hit.rhr ? 2 : Math.max(hit.hrv, hit.rhr),
    evaluee,
    manque,
  };
}

// ─── Sommeil ─────────────────────────────────────────────────────────────────

export function constatsSommeil(input: CoachInput): FamilyResult {
  const R = COACH_RULES;
  const today = localDay(input.now);
  const N = R.sleepNights;
  const nights = points(input.healthDays, today, 'sleepMin', 0, N - 1);
  if (nights.length < R.sleepNightsMin)
    return { constats: [], poids: 0, evaluee: false, manque: [MANQUE.sommeil] };
  const cur = nights.at(-1)!.src;
  const ref = points(input.healthDays, today, 'sleepMin', N, N + R.sleepRefDays - 1).filter(
    (p) => p.src === cur,
  );
  const m3 = mean(nights.map((p) => p.v));
  const mr = ref.length >= R.sleepRefMin ? mean(ref.map((p) => p.v)) : null;
  const short = m3 < R.sleepShortMin;
  const shorter = mr !== null && m3 < mr - R.sleepDropMin;
  const poids = short && shorter ? 2 : short || shorter ? 1 : 0;
  const constats = poids
    ? [
        mk({
          id: 'sommeil_court',
          famille: 'sommeil',
          nature: 'mesure',
          source: montre(cur),
          fenetre: span(nights),
          reference:
            mr === null
              ? null
              : { ...span(ref), moyenne: Math.round(mr), et: Math.round(sd(ref.map((p) => p.v))) },
          ecart: {
            valeur: Math.round(m3 - (mr ?? R.sleepShortMin)),
            unite: 'min',
            bruit: mr === null ? 0 : R.sleepDropMin,
            auDela: true,
          },
          confiance: confianceOf(nights.length === N && mr !== null, 'moyenne', poids === 2),
          poids: poids as 1 | 2,
          texte: shorter
            ? CT.sommeilPlusCourt(nights.length, m3, mr! - m3)
            : CT.sommeilCourt(nights.length, m3),
          donnees: [
            dn(
              DL.nuits(nights.length),
              nights.map((p) => fmtMinutes(p.v)).join(' · '),
              'mesure',
              montre(cur),
            ),
            ...(mr === null ? [] : [dn(DL.nuitsReference, fmtMinutes(mr))]),
          ],
        }),
      ]
    : [];
  return { constats, poids, evaluee: true, manque: [] };
}

// ─── Ressenti (déclaré) ──────────────────────────────────────────────────────

/**
 * Score déclaré du check-in : sans le sommeil si la nuit est mesurée ou si les heures
 * viennent de la montre (pas de double comptage avec la famille Sommeil).
 */
export function declaredFormScore(
  c: CheckIn,
  healthDays: unknown,
): { score: number; sansSommeil: boolean } {
  const sansSommeil = c.sleepFrom === 'montre' || dayValue(healthDays, c.date, 'sleepMin') !== null;
  return { score: sansSommeil ? formScoreWithoutSleep(c) : formScore(c), sansSommeil };
}

export function constatsRessenti(input: CoachInput): FamilyResult {
  const R = COACH_RULES;
  const today = localDay(input.now);
  const log = new Map<string, CheckIn>();
  for (const v of isObj(input.checkIns) ? Object.values(input.checkIns) : []) {
    const c = normalizeCheckIn(v);
    if (c) log.set(c.date, c);
  }
  const recent = [...log.values()]
    .filter((c) => c.date <= today && c.date > shiftLocalDay(today, -R.energyMaxAgeDays))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!recent.some((c) => c.date > shiftLocalDay(today, -R.checkInRecentDays)))
    return { constats: [], poids: 0, evaluee: false, manque: [MANQUE.ressenti] };
  const constats: Constat[] = [];
  const decl = (
    id: ConstatId,
    fenetre: Constat['fenetre'],
    poids: 0 | 1 | 2,
    texte: string,
    donnees: DonneeEtiquetee[],
  ) =>
    constats.push(
      mk({
        id,
        famille: 'ressenti',
        nature: 'declaration',
        source: 'checkin',
        fenetre,
        confiance: 'moderee',
        poids,
        texte,
        donnees,
      }),
    );
  const t = log.get(today);
  if (t) {
    const { score, sansSommeil } = declaredFormScore(t, input.healthDays);
    const fen = { du: today, au: today, n: 1 };
    const donnees = [
      dn(
        DL.checkIn,
        `énergie ${t.energy}/5 · courbatures ${SORENESS_TEXT[t.soreness]}`,
        'declaration',
        'checkin',
      ),
      dn(sansSommeil ? DL.scoreSansSommeil : DL.scoreForme, `${score}/100`),
    ];
    if (score < FORM_LOW_THRESHOLD)
      decl('forme_basse_declaree', fen, 2, CT.formeBasse(score), donnees);
    else if (score >= FORM_GOOD_THRESHOLD)
      decl('forme_bonne_declaree', fen, 0, CT.formeBonne(score), donnees);
    if (t.soreness === 'heavy') decl('courbatures_fortes', fen, 1, CT.courbatures(), [donnees[0]!]);
  }
  const last = recent.slice(0, R.energyCheckIns);
  const low = last.filter((c) => c.energy <= R.energyLow).length;
  // Le check-in le plus récent doit lui-même être bas : une énergie notée haute aujourd'hui
  // n'est pas contredite par celle des jours d'avant.
  if (low >= R.energyLowCount && last[0]!.energy <= R.energyLow)
    decl(
      'energie_basse_declaree',
      { du: last.at(-1)!.date, au: last[0]!.date, n: last.length },
      1,
      CT.energieBasse(low, last.length),
      [dn(DL.energie, last.map((c) => `${c.energy}/5`).join(' · '), 'declaration', 'checkin')],
    );
  return {
    constats,
    poids: Math.max(0, ...constats.map((c) => c.poids)),
    evaluee: true,
    manque: [],
  };
}

const SORENESS_TEXT: Readonly<Record<CheckIn['soreness'], string>> = {
  none: 'aucune',
  light: 'légères',
  heavy: 'fortes',
};

// ─── Contexte (jamais compté) ────────────────────────────────────────────────

export function constatsContexte(input: CoachInput): Constat[] {
  const R = COACH_RULES;
  const today = localDay(input.now);
  const out: Constat[] = [];
  const ctx = (c: Omit<ConstatInit, 'famille'>) => out.push(mk({ famille: 'contexte', ...c }));
  const intakes = new Map<string, CoachIntake>();
  for (const i of Array.isArray(input.intakes) ? input.intakes : []) {
    if (isObj(i) && typeof i.date === 'string' && i.logged === true && Number(i.kcal) > 0)
      intakes.set(i.date, i as unknown as CoachIntake);
  }
  // Jours passés seulement (la journée en cours n'est pas finie), du plus récent au plus ancien.
  const loggedOver = (days: number): CoachIntake[] =>
    Array.from({ length: days }, (_, i) => intakes.get(shiftLocalDay(today, -(i + 1)))).filter(
      (x): x is CoachIntake => !!x,
    );
  const fenetre = (l: CoachIntake[]) => ({ du: l.at(-1)!.date, au: l[0]!.date, n: l.length });

  const maint = Number(input.maintenanceKcal);
  const d14 = loggedOver(R.deficitDays);
  if (maint > 0 && d14.length >= R.deficitMinLogged) {
    const avg = mean(d14.map((i) => Number(i.kcal)));
    const deficit = maint - avg;
    if (deficit > R.deficitKcal)
      ctx({
        id: 'deficit_marque',
        nature: 'declaration',
        source: 'nutrition',
        fiabilite: d14.length >= 12 ? 'moyenne' : 'basse',
        fenetre: fenetre(d14),
        ecart: { valeur: -Math.round(deficit), unite: 'kcal', bruit: R.deficitKcal, auDela: true },
        texte: CT.deficit(Math.round(deficit / 50) * 50),
        donnees: [
          dn(DL.apports, `${fmt(avg)} kcal`, 'declaration', 'nutrition'),
          dn(DL.maintenance, `${fmt(maint)} kcal`),
        ],
      });
  }

  // Poids actuel : pesée la plus récente des 30 derniers jours.
  const weights = (Array.isArray(input.weights) ? input.weights : []).filter(
    (w) => !!w && typeof w.date === 'string' && w.date <= today && w.weight > 0 && w.weight < 1000,
  );
  const latest = [...weights].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const bw = latest && latest.date >= shiftLocalDay(today, -R.weightMaxAgeDays) ? latest.weight : 0;

  const d7 = loggedOver(R.proteinDays);
  const g =
    bw && d7.length >= R.proteinMinLogged
      ? mean(d7.map((i) => Number(i.proteinG) || 0)) / bw
      : null;
  // Arrondi comme à l'écran : « autour de 1,6 g, sous le repère de 1,6 g » n'aurait aucun sens.
  if (g !== null && r1(g) < R.proteinGPerKg)
    ctx({
      id: 'proteines_basses',
      nature: 'declaration',
      source: 'nutrition',
      fenetre: fenetre(d7),
      ecart: { valeur: r1(g - R.proteinGPerKg), unite: 'g/kg', bruit: 0, auDela: true },
      texte: CT.proteines(g),
      donnees: [dn(DL.proteines, `${fmt(g, 1)} g/kg`, 'declaration', 'nutrition')],
    });

  const trend = bw ? recentWeeklyTrend(weights, today) : null;
  if (trend !== null && trend < -(R.weightLossPctPerWeek / 100) * bw) {
    const from = shiftLocalDay(today, -13);
    ctx({
      id: 'perte_poids_rapide',
      nature: latest!.source ? 'mesure' : 'declaration',
      source: 'pesees',
      fenetre: { du: from, au: today, n: weights.filter((w) => w.date >= from).length },
      ecart: {
        valeur: r1(trend),
        unite: 'kg/sem',
        bruit: r1((bw * R.weightLossPctPerWeek) / 100),
        auDela: true,
      },
      texte: CT.pertePoids(-trend),
      donnees: [dn(DL.poids, `${signed(trend, 1)} kg/sem`)],
    });
  }
  return out;
}

// ─── Synthèse ────────────────────────────────────────────────────────────────

const NIVEAUX: readonly CoachNiveau[] = [
  'stable',
  'observation',
  'piste',
  'adaptation',
  'contradiction',
  'insuffisant',
];

/** Historique des niveaux (jour → niveau), entrées invalides ignorées. */
function historyMap(raw: unknown): Map<string, CoachNiveau> {
  const out = new Map<string, CoachNiveau>();
  for (const h of Array.isArray(raw) ? raw : []) {
    if (
      isObj(h) &&
      /^\d{4}-\d{2}-\d{2}$/.test(String(h.day)) &&
      NIVEAUX.includes(h.niveau as CoachNiveau)
    )
      out.set(String(h.day), h.niveau as CoachNiveau);
  }
  return out;
}

export interface CoachDay {
  day: string;
  niveau: CoachNiveau;
  /** Date d'écriture (ISO) : la plus récente gagne à la fusion de la synchro. */
  at?: string;
}

/**
 * Ajoute ou remplace le niveau d'un jour (daté `at` s'il est donné) ; garde les `keepDays`
 * derniers jours (persistance). Les dates d'écriture des autres jours sont gardées.
 */
export function recordCoachDay(
  history: unknown,
  day: string,
  niveau: CoachNiveau,
  keepDays: number = COACH_RULES.historyKeepDays,
  at?: string,
): CoachDay[] {
  const m = historyMap(history);
  const ats = new Map<string, string>();
  for (const h of Array.isArray(history) ? history : [])
    if (isObj(h) && typeof h.at === 'string' && m.has(String(h.day))) ats.set(String(h.day), h.at);
  m.set(day, niveau);
  if (at) ats.set(day, at);
  else ats.delete(day);
  return [...m]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(-Math.max(1, keepDays))
    .map(([d, n]) => {
      const a = ats.get(d);
      return a ? { day: d, niveau: n, at: a } : { day: d, niveau: n };
    });
}

/** Niveau déjà gardé pour `day` (null : aucun). */
export function coachDayLevel(history: unknown, day: string): CoachNiveau | null {
  return historyMap(history).get(day) ?? null;
}

const CONF_RANK: Readonly<Record<CoachConfiance, number>> = { faible: 0, moderee: 1, bonne: 2 };
const FAMILLES: readonly CoachFamille[] = [
  'performance',
  'physiologie',
  'sommeil',
  'ressenti',
  'contexte',
];
const OPTIONS: readonly AdaptationChoix[] = [
  'garder',
  'moins_une_serie',
  'rpe_moins_1',
  'alleger_10',
  'normal',
];

/** Niveau, motif, titre et texte d'après les poids des familles (ordre de la spécification). */
function decide(
  poids: Record<Fam, number>,
  evaluees: Record<Fam, boolean>,
  has: (id: ConstatId) => boolean,
): { niveau: CoachNiveau; motif: Synthese['motif'] } {
  const fams = (Object.keys(poids) as Fam[]).filter((f) => poids[f] >= 1);
  const total = fams.reduce((s, f) => s + poids[f], 0);
  const perfUp = has('perf_hausse') && poids.performance < 2;
  const contra =
    (perfUp && Math.max(poids.physiologie, poids.sommeil) === 2) ||
    (has('forme_bonne_declaree') &&
      Math.max(poids.physiologie, poids.sommeil, poids.performance) === 2);
  const convergence =
    (poids.performance >= 2 && fams.length >= 2 && total >= COACH_RULES.adaptTotalMin) ||
    (!evaluees.performance && poids.physiologie >= 1 && poids.sommeil >= 1 && poids.ressenti >= 1);
  const low = has('forme_basse_declaree');
  if (!Object.values(evaluees).some(Boolean)) return { niveau: 'insuffisant', motif: null };
  // Ta déclaration est respectée, même si d'autres signaux ne vont pas dans son sens.
  if (contra && !low) return { niveau: 'contradiction', motif: null };
  if (convergence && !contra) return { niveau: 'adaptation', motif: 'convergence' };
  if (low) return { niveau: 'adaptation', motif: 'declaration' };
  return {
    niveau: fams.length >= 2 ? 'piste' : fams.length ? 'observation' : 'stable',
    motif: null,
  };
}

/** Lecture croisée du jour (voir le module). */
export function buildCoach(input: CoachInput): Synthese {
  const now =
    input.now instanceof Date && Number.isFinite(input.now.getTime()) ? input.now : new Date(0);
  const healthDays = input.demo ? withoutDemoMarks(input.healthDays) : input.healthDays;
  const inp: CoachInput = { ...input, now, healthDays };
  const today = localDay(now);
  const fam = {
    performance: constatsPerformance(inp),
    physiologie: constatsPhysiologie(inp),
    sommeil: constatsSommeil(inp),
    ressenti: constatsRessenti(inp),
  };
  const keys = Object.keys(fam) as Fam[];
  const poids = Object.fromEntries(keys.map((f) => [f, fam[f].poids])) as Record<Fam, number>;
  const evaluees = Object.fromEntries(keys.map((f) => [f, fam[f].evaluee])) as Record<Fam, boolean>;
  const ctx = constatsContexte(inp);
  const constats = [...keys.flatMap((f) => fam[f].constats), ...ctx].sort(
    (a, b) => b.poids - a.poids || FAMILLES.indexOf(a.famille) - FAMILLES.indexOf(b.famille),
  );
  const manque = keys.flatMap((f) => fam[f].manque);
  const familles = keys.filter((f) => poids[f] >= 1);
  const counted = constats.filter((c) => c.poids >= 1);
  const has = (id: ConstatId) => constats.some((c) => c.id === id);
  const { niveau, motif } = decide(poids, evaluees, has);
  const said = counted.map((c) => c.texte).join(' ');

  let titre: string;
  let texte: string;
  if (niveau === 'insuffisant') [titre, texte] = [ST.insuffisantTitre, ST.insuffisant(manque)];
  else if (niveau === 'contradiction')
    [titre, texte] = [
      ST.contradictionTitre,
      has('perf_hausse') && has('vfc_basse') ? ST.contradictionVfcPerf : ST.contradiction,
    ];
  else if (motif === 'convergence') {
    const note = poids.performance && ctx.length ? ` ${ST.contexte(ctx.map((c) => c.texte))}` : '';
    [titre, texte] = [ST.adaptationTitre, `${said}${note} ${ST.adaptationFin}`];
  } else if (motif === 'declaration')
    [titre, texte] = [ST.declarationTitre, `${said} ${ST.declaration}`];
  else if (niveau === 'piste') [titre, texte] = [ST.pisteTitre, `${said} ${ST.pisteFin}`];
  else if (niveau === 'observation')
    [titre, texte] = [ST.observationTitre, `${ST.observation} ${said}`];
  else [titre, texte] = [ST.stableTitre, ST.stable];

  // Persistance : adaptation ou piste au moins 10 jours sur 14, 2 familles aujourd'hui.
  let professionnel: string | null = null;
  if (
    (niveau === 'adaptation' || niveau === 'piste') &&
    familles.length >= COACH_RULES.proFamilies
  ) {
    const h = historyMap(input.history);
    h.set(today, niveau);
    let n = 0;
    for (let i = 0; i < COACH_RULES.proWindowDays; i++) {
      const v = h.get(shiftLocalDay(today, -i));
      if (v === 'adaptation' || v === 'piste') n++;
    }
    if (n >= COACH_RULES.proDays) professionnel = COACH_PRO_TEXT;
  }

  return {
    niveau,
    motif,
    titre,
    texte,
    constats,
    familles,
    evaluees,
    poids,
    options:
      niveau === 'adaptation' ? OPTIONS.map((choix) => ({ choix, ...OPTION_TEXTS[choix] })) : [],
    manque,
    confiance: counted.length
      ? counted.reduce<CoachConfiance>(
          (m, c) => (CONF_RANK[c.confiance] < CONF_RANK[m] ? c.confiance : m),
          'bonne',
        )
      : null,
    professionnel,
    limites: COACH_LIMITES,
    calculeLe: now.toISOString(),
  };
}

// ─── Adaptation du plan (au choix, par-dessus planNextLoad) ──────────────────

/**
 * Plan adapté au choix de l'utilisateur ; jamais plus lourd que `plan.weightKg`, jamais
 * une RPE visée plus haute.
 *  - `garder` : pas de charge ni de rep ajoutée par rapport à la dernière séance ;
 *  - `rpe_moins_1` : RPE visée −1 (pas sous 6), une rep de moins (pas sous la fourchette) ;
 *  - `moins_une_serie` : plan inchangé (voir `adaptSetCount`) ;
 *  - `moins_de_series` : semaine allégée, charge gardée sans hausse, séries réduites ;
 *  - `alleger_10` : −10 % au pas de l'exercice (comportement « Forme basse ») ;
 *  - `normal` : le plan tel quel (même objet).
 * La raison dit ce qui change aujourd'hui : « on ajoute 2,5 kg » n'a plus de sens sur une
 * charge allégée. `referenceReps` : reps de la série de tête de la référence (`headSetOf`).
 */
export function adaptPlan(
  plan: LoadPlan,
  choix: AdaptationChoix,
  opts: { incrementKg?: number | undefined; referenceReps?: number | undefined } = {},
): LoadPlan {
  if (!Object.prototype.hasOwnProperty.call(ADAPT_DETAIL, choix)) return plan;
  const out = adapted(plan, choix as keyof typeof ADAPT_DETAIL, opts);
  if (plan.max) {
    delete out.max;
    out.reserve = `Séance adaptée : arrête-toi à ${out.reps} rep${out.reps > 1 ? 's' : ''}, pas de série au maximum.`;
  }
  if (out.weightKg !== plan.weightKg || out.reps !== plan.reps)
    out.reason = `Séance adaptée : ${dose(out)} au lieu de ${dose(plan)}.`;
  return out;
}

/** « 60 kg × 12 », « 10 reps » au poids du corps. */
const dose = (p: LoadPlan): string =>
  p.weightKg > 0 ? `${fmt(p.weightKg, 2)} kg × ${p.reps}` : `${p.reps} reps`;

function adapted(
  plan: LoadPlan,
  choix: keyof typeof ADAPT_DETAIL,
  opts: { incrementKg?: number | undefined; referenceReps?: number | undefined },
): LoadPlan {
  const refReps = Math.floor(Number(opts.referenceReps));
  const ref = plan.referenceWeightKg;
  const reduced = ref !== null && plan.weightKg > 0 && plan.weightKg < ref;
  const detail = (reduced && ADAPT_REDUCED[choix]) || ADAPT_DETAIL[choix];
  const out = { ...plan, details: [...plan.details, detail] };
  if (choix === 'garder' || choix === 'moins_de_series') {
    if (ref !== null && ref > 0 && plan.weightKg > ref) {
      out.weightKg = ref;
      out.reps =
        refReps >= 1
          ? refReps
          : plan.action === 'add_load' || plan.action === 'jump_load'
            ? plan.maxReps
            : plan.reps;
    } else if (plan.action === 'add_reps') {
      out.reps =
        refReps >= 1
          ? Math.min(plan.reps, refReps)
          : Math.max(Math.min(plan.weightKg > 0 ? plan.minReps : 1, plan.reps), plan.reps - 1);
    }
  } else if (choix === 'rpe_moins_1') {
    out.rpe = Math.min(plan.rpe, Math.max(6, plan.rpe - 1));
    out.reps = Math.max(Math.min(plan.minReps, plan.reps), plan.reps - 1);
  } else if (choix === 'alleger_10' && plan.action !== 'first') {
    // Charge déjà réduite (décharge, reprise) : −10 % de la référence, jamais deux fois.
    const base = ref !== null && ref > plan.weightKg ? ref : plan.weightKg;
    out.weightKg = Math.min(plan.weightKg, lightenWeight(base, opts.incrementKg));
    // Pas de charge trop gros pour −10 % : au plus la charge de la dernière fois.
    if (ref !== null && ref > 0) out.weightKg = Math.min(out.weightKg, ref);
    if (out.weightKg > 0 && out.weightKg >= (ref ?? base)) out.details.splice(-1, 1, ADAPT_KEPT);
  }
  return out;
}

/** Séries de travail prévues après adaptation : 40 % de moins en semaine allégée, une de moins pour `moins_une_serie` et `alleger_10`. */
export function adaptSetCount(planned: number, choix: AdaptationChoix): number {
  const n = Math.max(0, Math.round(Number(planned) || 0));
  if (choix === 'moins_de_series') return deloadSetCount(n);
  return choix === 'moins_une_serie' || choix === 'alleger_10' ? lightenSetCount(n) : n;
}

// ─── Feuille « Pourquoi ? » ──────────────────────────────────────────────────

export interface CoachWhyItem {
  key: string;
  /** Famille (« Mesures de la montre »). */
  titre: string;
  texte: string;
  /** « Mesure · montre (Garmin) · fiabilité moyenne · confiance modérée ». */
  tags: string;
  /** Période, référence, écart, puis les données étiquetées. */
  lignes: string[];
}

export interface CoachWhy {
  titre: string;
  texte: string;
  items: CoachWhyItem[];
  /** Ce qui manque, phrase de persistance, limites (sections vides omises). */
  sections: Array<{ titre: string; lignes: readonly string[] }>;
  footer: string;
}

/**
 * Contenu de « Pourquoi ? » : chaque constat avec sa nature, sa source, sa fiabilité, sa
 * fenêtre, sa référence, son écart comparé au bruit habituel et la confiance ; puis ce qui
 * manque, la phrase de persistance, les limites et le pied. Textes fermés (coach-text).
 */
export function coachWhy(s: Synthese): CoachWhy {
  const items = s.constats.map((c, i): CoachWhyItem => {
    const lignes = [WHY.periode(c.fenetre.du, c.fenetre.au, c.fenetre.n)];
    if (c.reference) lignes.push(WHY.reference(c.reference.du, c.reference.au, c.reference.n));
    if (c.ecart) lignes.push(WHY.ecart(c.ecart.valeur, c.ecart.unite, c.ecart.bruit));
    for (const d of c.donnees)
      lignes.push(`${d.libelle} : ${d.valeur} (${NATURE_LABELS[d.nature].toLowerCase()})`);
    return {
      key: `${c.id}-${i}`,
      titre: FAMILLE_LABELS[c.famille],
      texte: c.texte,
      tags: [
        NATURE_LABELS[c.nature],
        SOURCE_LABELS[c.source],
        FIABILITE_LABELS[c.fiabilite],
        CONFIANCE_LABELS[c.confiance],
        ...(c.poids ? [] : [WHY.nonCompte]),
      ].join(' · '),
      lignes,
    };
  });
  const sections = [
    { titre: WHY.manque, lignes: s.manque },
    { titre: WHY.aSavoir, lignes: s.professionnel ? [s.professionnel] : [] },
    { titre: WHY.limites, lignes: s.limites },
  ].filter((x) => x.lignes.length > 0);
  return { titre: s.titre, texte: s.texte, items, sections, footer: COACH_FOOTER };
}

// ─── Accueil et Récupération (lot 3) ─────────────────────────────────────────

/** Phrase courte sous le titre (ligne de l'accueil, carte « Lecture croisée »). */
export function coachCourt(s: Synthese): string {
  return s.niveau === 'insuffisant' ? COURT.insuffisant(s.manque) : COURT[s.niveau];
}

/**
 * Ligne du coach sur l'accueil (v9.52.0, moins d'alertes) : seulement quand elle change
 * quelque chose — séance à adapter, signaux contradictoires, ou signaux qui durent (phrase
 * de persistance). « Rien à signaler », un signal isolé, une piste sans conseil ou des
 * données insuffisantes restent dans Récupération › Lecture croisée et dans Séances.
 */
export function coachOnHome(s: Synthese): boolean {
  return s.niveau === 'adaptation' || s.niveau === 'contradiction' || s.professionnel !== null;
}

/** Ce qui manque, famille par famille (textes de MANQUE). */
const MANQUE_FAMILLE: Readonly<Record<Fam, readonly string[]>> = {
  performance: [MANQUE.performance],
  physiologie: [MANQUE.vfcReference, MANQUE.vfcSemaine, MANQUE.fcr],
  sommeil: [MANQUE.sommeil],
  ressenti: [MANQUE.ressenti],
};

export interface CoachFamilleLigne {
  key: CoachFamille;
  titre: string;
  /** État : constat principal de la famille, zone habituelle, ou ce qui manque. */
  etat: string;
  /** Nature (Mesure / Déclaré / Interprétation), source et fiabilité. */
  tags: string;
}

/**
 * Carte « Lecture croisée » (Récupération) : une ligne par famille, avec son état, la nature
 * du fait, sa source et sa fiabilité. Données de la montre : estimations.
 */
export function coachFamilles(s: Synthese): CoachFamilleLigne[] {
  return FAMILLES.map((f) => {
    const c = s.constats.find((k) => k.famille === f);
    const titre = FAMILLE_LABELS[f];
    if (c) {
      const est = c.nature === 'mesure' && c.source.startsWith('montre') ? ' (estimation)' : '';
      const tags = [
        NATURE_LABELS[c.nature] + est,
        SOURCE_LABELS[c.source],
        FIABILITE_LABELS[c.fiabilite],
        ...(c.poids ? [] : [WHY.nonCompte]),
      ];
      return { key: f, titre, etat: c.texte, tags: tags.join(' · ') };
    }
    const etat =
      f === 'contexte'
        ? ETAT.contexte
        : s.evaluees[f]
          ? ETAT.calme
          : ETAT.manque(s.manque.filter((m) => MANQUE_FAMILLE[f].includes(m)));
    return { key: f, titre, etat, tags: FAMILLE_SOURCES[f] };
  });
}

/**
 * Référence sur 4 semaines d'une mesure de la montre (cartes de Récupération) : moyenne des
 * 28 jours d'avant la fenêtre de 7 jours (comme le coach), au moins 14 valeurs ; pour la VFC,
 * seulement la MÊME source que la dernière valeur (SDNN ≠ rMSSD). Jours de démo lus. Null
 * sans assez de données.
 */
export function healthReference(
  days: unknown,
  field: 'hrv' | 'rhr' | 'bb' | 'stress',
  now: Date,
): { moyenne: number; n: number } | null {
  const R = COACH_RULES;
  const d = withoutDemoMarks(days);
  const today = localDay(now);
  const W = R.physioWindowDays;
  let ref = points(d, today, field, W, W + R.physioRefDays - 1);
  if (field === 'hrv') {
    const cur = points(d, today, field, 0, W - 1).at(-1)?.src ?? ref.at(-1)?.src;
    ref = ref.filter((p) => p.src === cur);
  }
  return ref.length >= R.physioRefMin
    ? { moyenne: r1(mean(ref.map((p) => p.v))), n: ref.length }
    : null;
}
