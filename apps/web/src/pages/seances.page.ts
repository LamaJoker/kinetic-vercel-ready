import { loc } from '../lib/num';
import { plural } from '../lib/plural';
import {
  STORAGE_KEYS,
  MUSCLE_CATEGORIES,
  muscleCategory,
  type MuscleCategory,
  generateWorkout,
  encodeWorkout,
  buildShareUrl,
  suggestSubstitutions,
  getExerciseCues,
  workSetsOf,
  warmupSetsOf,
  isWarmupSet,
  intensityKindOf,
  intensityLabel,
  nextIntensityKind,
  type IntensityKind,
  lastPerformance,
  lastPerformanceIndex,
  type LastAndReference,
  formatSetsShort,
  formatSetShort,
  matchingLastSet,
  warmupRamp,
  validateSetInput,
  updateSessionSet,
  removeSessionSet,
  insertSessionSet,
  forgottenSet,
  retimeSession,
  workAvgRpe,
  toLocalInputValue,
  parseLocalDateTime,
  localDateTime,
  validatePastMove,
  validatePastTiming,
  defaultPastTiming,
  pastSessionEntries,
  buildPastSession,
  upsertSessionByDate,
  exerciseMeasure,
  isTimedSet,
  loadSetsOf,
  parseDuration,
  parseDistance,
  distanceInputValue,
  defaultDistanceUnit,
  formatDuration,
  formatDistance,
  validateTimedSetInput,
  timedSetFields,
  bestTimed,
  isTimedRecord,
  normalizeSupersets,
  supersetBlocks,
  supersetLabel,
  canLinkWithNext,
  linkWithNext,
  unlinkSuperset,
  indexOfExercise,
  supersetNextStep,
  type ExerciseMeasure,
  type SupersetBlock,
  type TimedBest,
  type LastPerformance,
  type WorkoutFocus,
  type SubstitutionResult,
  type ExerciseCues,
  detectPlateau,
  dismissPlateau,
  isPlateauDismissed,
  goalLabel,
  normalizeGoals,
  setMeetsGoal,
  type PlateauDismissals,
  type PlateauReport,
  type StrengthGoal,
  lightenSet,
  referencePerformance,
  gymView as gymViewOf,
  gymSetTitle,
  gymProgressLabel,
  gymLastLabel,
  nextGymExercise,
  parseGymModePref,
  type GymView,
  currentBodyweightKg,
  previousSetsFor,
  previousSetAt,
  exerciseHistory,
  historyDateLabel,
  type ExerciseHistory,
  HISTORY_ALL,
  groupByMonth,
  groupByTemplate,
  newestFirst,
  parseHistoryPrefs,
  sessionType,
  takeFromGroups,
  templateFacets,
  templateProgress,
  templateSummary,
  metricValue,
  type TemplateMetric,
  type TemplatePeriod,
  templateIndex,
  filterByTemplate,
  type HistoryGrouping,
  type SessionType,
  sessionTypeMap,
  HISTORY_FREE,
  resolveSessionFilter,
  seriesByType,
  type TypeSeries,
  parseExerciseSessionPrefs,
  withExerciseSessionPref,
  sessionRefLabel,
  entrySetsOf,
  targetFromLine,
  normalizeTarget,
  applyTargetToTemplate,
  targetSummary,
  type ExerciseTarget,
  planNextLoad,
  planForSetIndex,
  repRangeFor,
  isLowerBodyLift,
  type LoadPlan,
  IN_TEMPLATES_LABEL,
  partitionByTemplates,
  templateExerciseIds,
  healthSessionMetric,
  sessionKcalLabel,
  watchMetricLabel,
  type AdaptationChoix,
  type CoachSession,
  type CoachWhy,
  type Synthese,
} from '@kinetic/core';
import { lineChart } from '../lib/line-chart';
import { UuidGenerator } from '@kinetic/adapters-web';
import { getDeps } from '../deps';
import { openTemplateEditor } from '../lib/training/template-editor-nav';
import type {
  Exercise,
  SetEntry,
  SessionExerciseEntry,
  WorkoutSession,
  WorkoutTemplate,
} from '../lib/training/types';
import {
  loadExercises,
  loadSessions,
  loadTemplates,
  saveSession,
  deleteSession as deleteSessionFromStorage,
  saveTemplates,
} from '../lib/training/storage';
import { estimateE1rmKg } from '../lib/training/rpe';
import { createDerivedCache, localDayKey } from '../lib/derived-cache';
import { rawOf } from '../lib/reactive-raw';
import { notifyWriteFailed } from '../lib/write-errors';
import {
  bestE1rmByExercise,
  mergeTimedBest,
  prSetIndex,
  prWithCurrent,
  timedPrSetIndexes,
} from '../lib/pr-index';
import { estimateStrengthWorkoutCaloriesKcal } from '../lib/training/calories';
import type { UserProfile } from '../lib/user/types';
import { loadUserProfile } from '../lib/user/storage';
import { suggestedRestSec } from '../lib/training/rest-timer';
import { scheduleRestAlert, cancelRestAlert } from '../lib/training/rest-alert';
import { exportAsJson, exportAsCsv } from '../lib/training/export';
import { hapticLight, hapticMedium, hapticSuccess, hapticHeavy } from '../lib/haptics';
import { readDecimal, stepReps, stepRpe, stepWeight } from '../lib/stepper-values';
import {
  celebrate,
  goalCelebration,
  mergeRecordAndGoals,
  recordCelebration,
  type CelebrationDetail,
} from '../lib/celebration';
import { loadTrainingCalendar } from '../lib/lazy-component';
import { prefersReducedMotion } from '../lib/nav-motion';
import { sessionShareSheet } from '../lib/session-share-sheet';
import { exerciseIllustrations } from '../lib/exercise-illustrations';
import type { ContextMenuRequest } from '../lib/context-menu';
import { sessionFromPast, withDuplicatedTemplate } from '../lib/training/duplicate';
import {
  type ActiveSessionSnapshot,
  type ActiveSessionWriter,
  announceActiveSession,
  createActiveSessionWriter,
  isActiveSessionStale,
  loadActiveSession,
  restoreActiveSession,
  snapshotActiveSession,
  summarizeActiveSession,
  writeActiveSession,
  formatActiveAge,
} from '../lib/training/active-session';
import { notify } from '../lib/notify';

type Draft = {
  reps: number;
  weightKg: number;
  rpe: number;
  note: string;
  tempo: string;
  /** Exercice chronométré : durée saisie (« 1:30 ») et distance (dans `draftDistUnit`). */
  duration: string;
  distance: string;
};

// Catégorisation par groupe musculaire : muscleCategory (@kinetic/core, exercise-muscles).

export interface ExerciseGroup {
  category: MuscleCategory;
  exercises: Exercise[];
}

const _idGen = new UuidGenerator();
function newId(): string {
  return _idGen.newId();
}
function nowIso(): string {
  return new Date().toISOString();
}

// ─── Objectifs du coach ──────────────────────────────────────────────────────

type CoachGoal = 'force' | 'hypertrophie' | 'endurance';

interface GoalPreset {
  label: string;
  short: string; // libellé du contrôle segmenté
  emoji: string;
  targetReps: number;
  targetRpe: number;
  rpeZone: string; // description courte de la zone RPE cible
  science: string; // source/référence courte
}

const COACH_GOALS: Record<CoachGoal, GoalPreset> = {
  force: {
    label: 'Force',
    short: 'Force',
    emoji: '',
    targetReps: 4,
    targetRpe: 8.5,
    rpeZone: '3–6 reps @ RPE 8–9',
    science: 'Prilepin (1974) · NSCA Strength Guidelines',
  },
  hypertrophie: {
    label: 'Hypertrophie',
    short: 'Hypertrophie',
    emoji: '',
    targetReps: 9,
    targetRpe: 8,
    rpeZone: '8–12 reps @ RPE 7–9',
    science: 'Schoenfeld (2010) · Helms et al. (2018)',
  },
  endurance: {
    label: 'Endurance musculaire',
    short: 'Endurance',
    emoji: '',
    targetReps: 15,
    targetRpe: 7,
    rpeZone: '15–20 reps @ RPE 6–8',
    science: 'ACSM Position Stand (2009)',
  },
};

function isCoachGoal(value: string | null): value is CoachGoal {
  return value === 'force' || value === 'hypertrophie' || value === 'endurance';
}

/**
 * Lit le coach goal persisté en validant la valeur. Utilisé à l'init du store
 * et factorisable avec setCoachGoal pour garder une seule source de vérité.
 * localStorage peut throw (mode privé iOS, WebView Capacitor restreinte) →
 * try/catch obligatoire avec fallback sur la valeur par défaut.
 */
function _readCoachGoal(): CoachGoal {
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.COACH_GOAL);
    return isCoachGoal(stored) ? stored : 'hypertrophie';
  } catch {
    return 'hypertrophie';
  }
}

/** Choix « Adapter la séance ? » mémorisé pour une séance (coach transversal). */
export interface AdaptChoice {
  sessionId: string;
  choice: AdaptationChoix;
  /** Motif de la proposition : signaux convergents ou forme basse déclarée. */
  from: 'convergence' | 'declaration';
}

const ADAPT_CHOICES: readonly string[] = [
  'normal',
  'garder',
  'moins_une_serie',
  'rpe_moins_1',
  'alleger_10',
];
/** Ancien format « Forme basse » (avant le coach transversal) : Appliquer / Garder. */
const LEGACY_CHOICE: Readonly<Record<string, AdaptationChoix>> = {
  apply: 'alleger_10',
  keep: 'normal',
};

/**
 * Valeur de STORAGE_KEYS.FORM_LIGHTEN relue sans planter : nouveau format, ou ancien
 * `{ sessionId, choice: 'apply' | 'keep' }` (forme basse déclarée : 'apply' → −10 %,
 * 'keep' → séance normale). Null si illisible.
 */
export function parseAdaptChoice(raw: unknown): AdaptChoice | null {
  const v = raw as { sessionId?: unknown; choice?: unknown; from?: unknown } | null;
  if (!v || typeof v !== 'object' || typeof v.sessionId !== 'string') return null;
  const c = String(v.choice);
  const choice = ADAPT_CHOICES.includes(c) ? (c as AdaptationChoix) : LEGACY_CHOICE[c];
  if (!choice) return null;
  return {
    sessionId: v.sessionId,
    choice,
    from: v.from === 'convergence' ? 'convergence' : 'declaration',
  };
}

/** Choix mémorisé sur l'appareil (localStorage indisponible ou illisible : aucun). */
export function readAdaptChoice(): AdaptChoice | null {
  try {
    return parseAdaptChoice(JSON.parse(localStorage.getItem(STORAGE_KEYS.FORM_LIGHTEN) ?? 'null'));
  } catch {
    return null;
  }
}

/** Étiquette du nombre de séries sous le nom de l'exercice (séance adaptée). */
const ADAPT_TAGS: Readonly<Record<AdaptationChoix, string>> = {
  normal: '',
  garder: 'même charge',
  moins_une_serie: 'une série de moins',
  rpe_moins_1: 'RPE −1',
  alleger_10: '−10 %',
};

/** Lot du coach (lib/coach.ts), chargé par import() avec la séance en cours. */
type CoachLib = typeof import('../lib/coach');
type WhyRow = import('../lib/coach').WhyRow;

/** « Mode salle » mémorisé sur l'appareil (localStorage). */
function _readGymMode(): boolean {
  try {
    return parseGymModePref(localStorage.getItem(STORAGE_KEYS.GYM_MODE));
  } catch {
    return false;
  }
}

/** Séances de l'historique rendues d'un coup, puis à chaque arrivée en bas de liste. */
const HISTORY_PAGE = 30;

/** Section de l'historique prête à afficher : « Novembre 2026 » puis « · 12 séances ». */
interface HistorySection {
  key: string;
  label: string;
  meta: string;
  sessions: WorkoutSession[];
}

/**
 * Après l'affichage d'une zone `x-show` (séance en cours, liste de l'historique) :
 * Alpine ne l'affiche qu'à l'image suivante ; masquée, elle ne défilerait pas et
 * refuserait le focus. D'où deux images.
 */
function _afterShow(cb: () => void): void {
  if (typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => requestAnimationFrame(cb));
}

/** Filtre et regroupement de l'historique mémorisés sur l'appareil (localStorage). */
function _readHistoryPrefs(): ReturnType<typeof parseHistoryPrefs> {
  try {
    return parseHistoryPrefs(localStorage.getItem(STORAGE_KEYS.HISTORY_PREFS));
  } catch {
    return parseHistoryPrefs(null);
  }
}

/** Filtre par séance de chaque exercice, mémorisé sur l'appareil (localStorage). */
function _readExSessionPrefs(): Record<string, string> {
  try {
    return parseExerciseSessionPrefs(localStorage.getItem(STORAGE_KEYS.EXERCISE_SESSION_FILTER));
  } catch {
    return {};
  }
}

/** Séance passée réduite à ce que lisent la feuille Historique et la courbe. */
interface ExSession {
  id: string;
  name: string;
  templateId?: string | undefined;
  startedAt: string;
  entries: readonly SessionExerciseEntry[];
}

/** Point de la courbe « Progression & records » : une séance. */
type ProgressPoint = { x: number; y: number; label: string; sessionId: string };

/** Courbes par type de séance : couleur (currentColor) et trait de chaque emplacement. */
const SERIES_CLS = [
  'text-kinetic-neon',
  'text-kinetic-teal',
  'text-kinetic-purple',
  'text-gray-400',
];
const SERIES_DASH = [
  '',
  ' stroke-dasharray="4 3"',
  ' stroke-dasharray="1 3"',
  ' stroke-dasharray="2 2"',
];

/** Feuille « Historique » d'un exercice, prête à afficher. */
interface HistoryView {
  title: string;
  stats: Array<{ label: string; value: string; sub: string }>;
  rows: Array<{
    id: string;
    /** Séance d'origine : « Legs B » (« Libre » sans modèle). */
    type: string;
    date: string;
    sets: string;
    trend: string;
    cls: string;
    /** `img` avec son nom, ou rien (plus ancienne séance : pas de variation). */
    role: 'img' | null;
    aria: string | null;
    /** Notes des séries : « S2 · genou un peu sensible » (« É1 · … » : échauffement). */
    notes: string[];
  }>;
}

function sessionsCacheVersion(sessions: readonly WorkoutSession[]): string {
  const last = sessions.at(-1);
  return `${sessions.length}:${last?.id ?? ''}:${last?.startedAt ?? ''}:${last?.endedAt ?? ''}`;
}

function defaultSessionName(d: Date = new Date()): string {
  const label = d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  return `Séance libre (${label})`;
}

/** Pourcentage borné 0–100 (anneaux de progression). */
export function ringPct(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((part / total) * 100)));
}

/**
 * Tonnage découpé en valeur + unité : 840 → « 840 » kg, 12 400 → « 12,4 » t.
 * `tonnesFrom` : seuil (kg) à partir duquel on passe en tonnes.
 */
export function volumeParts(kg: number, tonnesFrom = 10000): { value: string; unit: 'kg' | 't' } {
  const v = Number.isFinite(kg) ? Math.max(0, kg) : 0;
  if (v >= tonnesFrom) {
    return { value: (v / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 }), unit: 't' };
  }
  return { value: Math.round(v).toLocaleString('fr-FR'), unit: 'kg' };
}

/** Tonnage (Σ charge × reps) d'une liste d'exercices. */
export function entriesTonnageKg(
  entries: ReadonlyArray<{
    sets: ReadonlyArray<{ weightKg: number; reps: number; kind?: string | undefined }>;
  }>,
): number {
  return entries.reduce(
    (acc, e) => acc + workSetsOf(e.sets).reduce((a, s) => a + (s.weightKg || 0) * (s.reps || 0), 0),
    0,
  );
}

/** Séries réordonnées : échauffements d'abord, puis travail ; setIndex renuméroté. */
function orderSets(sets: readonly SetEntry[]): SetEntry[] {
  return [...warmupSetsOf(sets), ...workSetsOf(sets)].map((set, i) => ({ ...set, setIndex: i }));
}

/** Bilan des 7 derniers jours : nombre de séances, minutes, tonnage. */
export function recentStatsOf(
  sessions: ReadonlyArray<WorkoutSession>,
  nowMs: number,
  days = 7,
): { count: number; minutes: number; volume: { value: string; unit: 'kg' | 't' } } {
  const from = nowMs - days * 86_400_000;
  let count = 0;
  let minutes = 0;
  let kg = 0;
  for (const s of sessions) {
    const t = Date.parse(s.startedAt);
    if (!Number.isFinite(t) || t < from || t > nowMs) continue;
    count += 1;
    minutes += Number(s.durationMin) || 0;
    kg += entriesTonnageKg(s.entries);
  }
  return { count, minutes: Math.round(minutes), volume: volumeParts(kg, 1000) };
}

export function seances() {
  /**
   * Records de l'historique (PERF-06), hors état réactif : une passe sur les séances
   * BRUTES (sans proxy Alpine) quand `sessions` est remplacé, au lieu d'une par série
   * affichée. La séance en cours, lue à travers le proxy (réactive), est combinée à la
   * volée.
   */
  const records = createDerivedCache();
  /** Bas de l'historique : affiche les séances suivantes en approchant (rendu progressif). */
  let historyIo: IntersectionObserver | null = null;
  return {
    // « Partager en image » (fin de séance, historique) : lib/session-share-sheet.ts
    ...sessionShareSheet(),
    // Schémas d'exercices (consignes, choix d'exercice) : lib/exercise-illustrations.ts
    ...exerciseIllustrations(),
    loading: false,
    exercises: [] as Exercise[],
    templates: [] as WorkoutTemplate[],
    sessions: [] as WorkoutSession[],
    /**
     * Mesures de la montre par séance (Apple Santé, HEALTH_SESSION_METRICS), telles que
     * stockées : une Map (une clé « __proto__ » synchronisée reste une clé ordinaire), lue
     * bornée à l'affichage (healthSessionMetric).
     */
    watchMetrics: new Map<string, unknown>(),
    _onHealthImported: null as (() => void) | null,
    userProfile: null as UserProfile | null,
    latestBodyweight: null as number | null,

    coachGoal: _readCoachGoal(),
    coachGoals: COACH_GOALS,

    showTemplates: false,
    selectedExerciseId: '',
    showProgress: true,
    progressExerciseId: '',
    progressMetric: 'e1rm' as 'e1rm' | 'weight' | 'volume',
    showRestPresets: false,

    currentSession: null as WorkoutSession | null,
    templateName: '',

    draft: {
      reps: 8,
      weightKg: 40,
      rpe: 8,
      note: '',
      tempo: '',
      duration: '',
      distance: '',
    } as Draft,
    showSetExtras: false,

    // ─── Exercices chronométrés / distance ─────────────────────────
    /** Unité du champ distance de la saisie. */
    draftDistUnit: 'm' as 'm' | 'km',
    /** Chronomètre de la série en cours (heure de départ absolue). */
    stopwatch: null as { exerciseId: string; startMs: number } | null,
    /** Menu « ⋯ » ouvert (superset) : id de l'exercice. */
    menuFor: null as string | null,
    /** Alerte de plateau dépliée (pistes) pour cet exercice. */
    plateauOpenFor: null as string | null,
    plateauDismissed: {} as PlateauDismissals,
    _plateauCache: new Map<string, PlateauReport | null>(),
    _plateauCacheVersion: '',
    /** Objectifs de force (célébrés à la série qui les remplit). */
    _strengthGoals: [] as StrengthGoal[],

    nowMs: Date.now(),
    tickHandle: null as number | null,
    restEndsAtMs: 0,
    restPresetSec: 90,
    /** Durée totale du repos en cours (s), pour l'anneau. Suit les +15 s. */
    restTotalSec: 90,
    fullscreenRest: false,
    _restNotifTimer: null as ReturnType<typeof setTimeout> | null,
    _restAlertTimer: null as ReturnType<typeof setTimeout> | null,

    // ─── Saisie : la dernière fois, échauffement ─────────────────────────
    /** Prochaine série saisie en échauffement (pas de repos auto, ni record). */
    draftWarmup: false,
    /** Technique de la prochaine série (dégressive, rest-pause) ; null : série normale. */
    draftIntensity: null as IntensityKind | null,
    /** Exercice + nombre de séries de travail pour lequel le brouillon a été pré-rempli. */
    _draftKey: '',
    /** Lecture du coach transversal (null : pas de séance en cours, ou pas encore lue). */
    coach: null as Synthese | null,
    _coachLib: null as CoachLib | null,
    /** Jour et version des séances de la dernière lecture (une lecture par changement). */
    _coachKey: '',
    /** Choix « Adapter la séance ? » de la séance en cours (mémorisé sur l'appareil). */
    _adapt: null as AdaptChoice | null,
    /** Feuille « Pourquoi ? » ouverte. */
    whyOpen: false,
    _lastCache: new Map<string, LastPerformance<SetEntry> | null>(),
    _lastCacheVersion: '',
    /** Réglages du calculateur de disques (barre, disques disponibles). */
    _plates: null as { barKg?: number; enabledPlates?: number[] } | null,

    // ─── Séance en cours persistée (lib/training/active-session.ts) ─────
    /** Séance enregistrée de plus de 12 h : on demande avant de la reprendre. */
    resumePrompt: null as ActiveSessionSnapshot | null,
    confirmAbandon: false,
    _activeWriter: null as ActiveSessionWriter | null,
    /** Coupé au démontage : stopRest() du destroy ne doit pas effacer le repos enregistré. */
    _persistOff: false,
    /** Page quittée (destroy) : la fin d'un init() encore en cours ne doit plus rien brancher. */
    _destroyed: false,
    _onHide: null as (() => void) | null,
    // Alpine attache $watch dynamiquement — typage minimal
    $watch: undefined as ((path: string, cb: () => void) => void) | undefined,

    // ─── Consignes d'exécution ───────────────────────────────
    cuesFor: null as string | null,
    /** Feuille « Historique » ouverte : id de l'exercice. */
    exHistoryFor: null as string | null,
    /** Filtre par séance choisi dans la feuille (null : type de la séance en cours, sinon mémorisé). */
    exHistoryFilter: null as string | null,
    /** Filtre par séance mémorisé de chaque exercice (feuille, courbe, /progression). */
    exSessionPrefs: _readExSessionPrefs(),
    /** Feuille « Objectif » ouverte (champs numériques ; poids vide = aucun objectif). */
    targetForm: null as {
      exerciseId: string;
      sets: number | '';
      reps: number | '';
      weightKg: number | '';
      rpe: number | '';
      keep: boolean;
    } | null,
    /** Charge × reps pré-remplies (« 80:8 ») : un objectif changé ne remplace que ça. */
    _draftFill: '',

    /** Ouvre/ferme le panneau de consignes d'un exercice. */
    toggleCues(exerciseId: string): void {
      this.cuesFor = this.cuesFor === exerciseId ? null : exerciseId;
    },

    /** Consignes de forme d'un exercice (null si non documenté). */
    cues(exerciseId: string): ExerciseCues | null {
      return getExerciseCues(exerciseId);
    },

    // ─── Substitution ────────────────────────────────────────
    substitutionFor: null as string | null,
    substitutionResults: [] as SubstitutionResult[],

    /** Ouvre/ferme le panneau de substitution pour un exercice. */
    openSubstitution(exerciseId: string): void {
      if (this.substitutionFor === exerciseId) {
        this.substitutionFor = null;
        return;
      }
      const target = this.exercises.find((e) => e.id === exerciseId);
      if (!target) return;
      const candidates = this.exercises.map((ex) => ({
        id: ex.id,
        name: ex.name,
        muscles: ex.muscles,
        equipment: ex.equipment ? [ex.equipment] : [],
      }));
      this.substitutionResults = suggestSubstitutions({
        target: {
          id: target.id,
          name: target.name,
          muscles: target.muscles,
          equipment: target.equipment ? [target.equipment] : [],
        },
        candidates,
        limit: 3,
      });
      this.substitutionFor = exerciseId;
    },

    /** Remplace un exo dans la séance courante en gardant les sets déjà faits. */
    applySubstitution(oldExerciseId: string, newExerciseId: string): void {
      if (!this.currentSession) return;
      const replacement = this.exercises.find((e) => e.id === newExerciseId);
      if (!replacement) return;
      // Évite les doublons : si l'exo cible est déjà dans la séance, fusion
      const alreadyHasNew = this.currentSession.entries.some((e) => e.exerciseId === newExerciseId);
      if (alreadyHasNew) {
        notify('warning', 'Cet exercice est déjà dans ta séance.');
        return;
      }
      this.currentSession = {
        ...this.currentSession,
        entries: this.currentSession.entries.map((e) =>
          e.exerciseId === oldExerciseId ? { ...e, exerciseId: newExerciseId } : e,
        ),
      };
      if (this.activeExerciseId === oldExerciseId) this.setActiveEntry(newExerciseId);
      this.substitutionFor = null;
      this.substitutionResults = [];
      notify('success', `Remplacé par "${replacement.name}".`);
    },
    // Plans de charge (_planFor) : par exercice, objectif et séance en cours ; vidés
    // quand les séances enregistrées changent (sessionsCacheVersion) ou les types de
    // séance (modèle renommé : nom dans « Dernière fois »).
    _planCache: new Map<string, LoadPlan | null>(),
    _suggestionCacheVersion: '',
    _planTypes: null as Map<string, SessionType> | null,
    _exercisesByGroupCache: null as ExerciseGroup[] | null,
    _exercisesByGroupVersion: -1,
    restPresets: [
      { label: '1 min', sec: 60 },
      { label: '90 s', sec: 90 },
      { label: '2 min', sec: 120 },
      { label: '3 min', sec: 180 },
      { label: '5 min', sec: 300 },
    ],

    get currentEntries(): SessionExerciseEntry[] {
      return (this.currentSession?.entries ?? []) as SessionExerciseEntry[];
    },

    // ─── Exercice actif (saisie ouverte sur un seul exercice à la fois) ──────
    activeExerciseId: null as string | null,
    _activeSessionId: null as string | null,

    /** Ouvre la saisie sur un exercice de la séance en cours. */
    setActiveEntry(exerciseId: string): void {
      if (exerciseId !== this.activeExerciseId) this.draftIntensity = null;
      this.activeExerciseId = exerciseId;
      this._activeSessionId = this.currentSession?.id ?? null;
    },

    /**
     * Vrai si la saisie est ouverte sur cet exercice. Sans choix explicite
     * (ou si l'exercice choisi n'est plus dans la séance) : le premier exercice
     * sans série, à défaut le dernier.
     */
    isActiveEntry(exerciseId: string): boolean {
      const entries = this.currentEntries;
      if (!entries.length) return false;
      const chosen = this.activeExerciseId;
      if (
        chosen &&
        this._activeSessionId === this.currentSession?.id &&
        entries.some((e) => e.exerciseId === chosen)
      ) {
        return chosen === exerciseId;
      }
      const fallback = entries.find((e) => workSetsOf(e.sets).length === 0) ?? entries.at(-1);
      return fallback?.exerciseId === exerciseId;
    },

    /** Nombre total de séries de la séance en cours. */
    sessionSetCount(): number {
      return this.currentEntries.reduce((n, e) => n + workSetsOf(e.sets).length, 0);
    },

    /** Tonnage de la séance en cours, valeur et unité séparées (grand chiffre). */
    sessionVolumeParts(): { value: string; unit: 'kg' | 't' } {
      return volumeParts(entriesTonnageKg(this.currentEntries));
    },

    /** Exercices entamés (au moins une série) dans la séance en cours. */
    sessionStartedCount(): number {
      return this.currentEntries.filter((e) => workSetsOf(e.sets).length > 0).length;
    },

    /** Anneau de la séance : part des exercices entamés (style CSP « --p: N »). */
    sessionRingStyle(): string {
      return `--p: ${ringPct(this.sessionStartedCount(), this.currentEntries.length)}`;
    },

    /** Bilan des 7 derniers jours pour la carte héros de l'écran. */
    recentStats(): { count: number; minutes: number; volume: { value: string; unit: 'kg' | 't' } } {
      return recentStatsOf(this.sessions, this.nowMs);
    },

    /** Tonnage d'une séance de l'historique, valeur et unité séparées. */
    sessionTonnage(session: WorkoutSession): { value: string; unit: 'kg' | 't' } {
      return volumeParts(entriesTonnageKg(session.entries), 1000);
    },

    /** Exercices regroupés par groupe musculaire, dans l'ordre MUSCLE_CATEGORIES. */
    get exercisesByGroup(): ExerciseGroup[] {
      if (
        this._exercisesByGroupCache !== null &&
        this._exercisesByGroupVersion === this.exercises.length
      ) {
        return this._exercisesByGroupCache;
      }
      const map = new Map<MuscleCategory, Exercise[]>();
      for (const cat of MUSCLE_CATEGORIES) map.set(cat, []);
      for (const ex of this.exercises) {
        if (ex.hidden) continue; // exercice perso masqué : gardé pour l'historique seulement
        const cat = muscleCategory(ex.muscles, ex.custom);
        map.get(cat)!.push(ex);
      }
      const result = MUSCLE_CATEGORIES.filter((cat) => map.get(cat)!.length > 0).map((cat) => ({
        category: cat,
        exercises: map.get(cat)!,
      }));
      this._exercisesByGroupCache = result;
      this._exercisesByGroupVersion = this.exercises.length;
      return result;
    },

    /**
     * Choix « Progression & records » : les exercices de mes modèles de séance en tête
     * (groupe « Dans mes modèles », trié A–Z faute d'intitulé musculaire), puis les autres
     * par groupe musculaire. Sans modèle, ou si tous les exercices y sont : les groupes
     * musculaires seuls, comme avant. Un exercice peut changer de groupe quand les modèles
     * changent : l'<option> porte `:selected` pour que le choix reste affiché.
     */
    get progressExerciseGroups(): Array<{ category: string; exercises: Exercise[] }> {
      const groups = this.exercisesByGroup;
      const ids = templateExerciseIds(this.templates);
      const all = groups.flatMap((g) => g.exercises);
      const { inTemplates, others } = partitionByTemplates(all, ids, (ex) => ex.id);
      if (inTemplates.length === 0 || others.length === 0) return groups;
      return [
        {
          category: IN_TEMPLATES_LABEL,
          exercises: inTemplates.sort((a, b) => a.name.localeCompare(b.name, 'fr')),
        },
        ...groups
          .map((g) => ({
            category: g.category,
            exercises: g.exercises.filter((ex) => !ids.has(ex.id)),
          }))
          .filter((g) => g.exercises.length > 0),
      ];
    },

    async init(): Promise<void> {
      this.loading = true;
      const prefs = _readHistoryPrefs();
      this.historyFilter = prefs.filter;
      this.historyGroup = prefs.group;
      try {
        const deps = await getDeps();
        this.exercises = await loadExercises(deps.storage);
        this.templates = await loadTemplates(deps.storage);
        this.sessions = await loadSessions(deps.storage);
        this.userProfile = await loadUserProfile(deps.storage);
        await this._loadWatchMetrics();

        // Charger le dernier poids corporel
        const bwEntries = await deps.storage.get<Array<{ weight: number }>>(
          STORAGE_KEYS.BODYWEIGHT_ENTRIES,
        );
        // Poids actuel = pesée la plus récente par date (pas la dernière saisie).
        const bwNow = currentBodyweightKg(bwEntries);
        if (bwNow !== null) this.latestBodyweight = bwNow;
        this._plates = await deps.storage.get<{ barKg?: number; enabledPlates?: number[] }>(
          STORAGE_KEYS.PLATE_PREFS,
        );

        this.plateauDismissed =
          (await deps.storage.get<PlateauDismissals>(STORAGE_KEYS.PLATEAU_DISMISSED)) ?? {};
        this._strengthGoals = normalizeGoals(await deps.storage.get(STORAGE_KEYS.STRENGTH_GOALS));

        this._adapt = readAdaptChoice();

        // ── Import partagé en attente (depuis ?import=… au boot) ─────────
        try {
          const pending = sessionStorage.getItem(STORAGE_KEYS.PENDING_SHARED_IMPORT);
          if (pending) {
            sessionStorage.removeItem(STORAGE_KEYS.PENDING_SHARED_IMPORT);
            const workout = JSON.parse(pending) as {
              name: string;
              exercises: Array<{
                exerciseId: string;
                sets: number;
                targetReps: number;
                targetRpe: number;
              }>;
            };
            // Crée un template à partir du payload partagé
            const newTemplate = {
              id: newId(),
              name: `${workout.name} (partagé)`,
              createdAt: nowIso(),
              exercises: workout.exercises,
            };
            const updated = [...this.templates, newTemplate];
            try {
              await saveTemplates(deps.storage, updated);
            } catch (err) {
              notifyWriteFailed('le modèle partagé', err);
              throw err;
            }
            this.templates = updated;
            notify('success', `Modèle "${workout.name}" importé depuis le lien partagé.`);
          }
        } catch (err) {
          console.warn('[seances] shared import handling failed:', err);
        }

        // ── Reprise de la séance en cours (changement d'onglet, rechargement,
        // app fermée par l'OS) : automatique sous 12 h, sinon on demande.
        const saved = await loadActiveSession(deps.storage);
        if (saved && !this.currentSession) {
          if (isActiveSessionStale(saved, Date.now())) this.resumePrompt = saved;
          else this._applyActiveSnapshot(saved);
        }

        // ── Auto-démarrer depuis le programme du jour ─────────────────────
        // sessionStorage peut throw en mode privé / WebView restreint
        let autoTemplateId: string | null = null;
        try {
          autoTemplateId = sessionStorage.getItem(STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE);
          if (autoTemplateId) sessionStorage.removeItem(STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE);
        } catch {
          /* sessionStorage indisponible — on saute silencieusement */
        }

        if (autoTemplateId && this.currentSession) {
          // Une séance est déjà en cours : on ne l'écrase pas.
          notify('info', 'Séance en cours reprise.');
        } else if (autoTemplateId) {
          const t = this.templates.find((x) => x.id === autoTemplateId);
          if (t) {
            this.startFromTemplate(t.id);
            notify('info', `Séance « ${t.name} » prête`);
          }
        }
        this._openLinkedSession();
      } catch (err) {
        console.error('[seances] init failed:', err);
      } finally {
        this.loading = false;
      }
      // Page quittée pendant le chargement : ni minuteur (il tournerait sans fin), ni
      // $watch posés sur un composant détruit (« Undefined variable: currentSession »).
      if (this._destroyed) return;

      if (this.tickHandle === null && typeof window !== 'undefined') {
        this.tickHandle = window.setInterval(() => {
          this.nowMs = Date.now();
        }, 1000) as unknown as number;
      }
      this._watchActiveSession();
      this._observeHistoryEnd();
    },

    /**
     * Enregistre la séance en cours à chaque changement significatif (séries,
     * exercices, repos). Les frappes dans le brouillon ne déclenchent rien.
     */
    _watchActiveSession(): void {
      if (this._activeWriter || typeof window === 'undefined') return;
      this._activeWriter = createActiveSessionWriter(async (snap) => {
        const deps = await getDeps();
        await writeActiveSession(deps.storage, snap);
      });
      const persist = (): void => this._persistActive();
      this.$watch?.('currentSession', persist);
      this.$watch?.('restEndsAtMs', persist);
      this.$watch?.('activeExerciseId', persist);
      const sync = (): void => this._syncDraft();
      this.$watch?.('currentSession', sync);
      this.$watch?.('activeExerciseId', sync);
      // Coach transversal : lu quand une séance commence (puis à chaque séance enregistrée).
      const coach = (): void => void this._loadCoach();
      this.$watch?.('currentSession', coach);
      // iOS peut tuer l'app en arrière-plan : on écrit tout de suite en partant.
      // Au retour (déverrouillage, app rouverte), le minuteur figé est recalé.
      this._onHide = () => {
        if (document.visibilityState === 'hidden') void this._activeWriter?.flush();
        else this._resyncRest();
      };
      document.addEventListener('visibilitychange', this._onHide);
      document.addEventListener('resume', this._onHide); // Capacitor : app au premier plan
      window.addEventListener('pagehide', this._onHide);
      // Import Apple Santé pendant que l'écran est ouvert : mesures de la montre relues.
      this._onHealthImported = () => {
        void this._loadWatchMetrics().catch(() => undefined);
        this._coachKey = '';
        coach();
      };
      window.addEventListener(STORAGE_KEYS.EVENT_HEALTH_IMPORTED, this._onHealthImported);
      // La séance reprise (ou démarrée pendant le chargement) est réenregistrée.
      if (this.currentSession) persist();
      sync();
      coach();
    },

    /**
     * Mesures de la montre (import Apple Santé) : séparées de la séance, sans effet sur l'XP,
     * les records ni le volume. Donnée synchronisée : seuls des nombres bornés sont gardés.
     */
    async _loadWatchMetrics(): Promise<void> {
      const deps = await getDeps();
      const raw = await deps.storage.get<Record<string, unknown>>(
        STORAGE_KEYS.HEALTH_SESSION_METRICS,
      );
      this.watchMetrics =
        raw && typeof raw === 'object' && !Array.isArray(raw)
          ? new Map(Object.entries(raw))
          : new Map<string, unknown>();
    },

    /** « 312 kcal » (montre) ou « ~280 kcal » (estimation) dans la ligne de l'historique. */
    sessionKcal(s: WorkoutSession): string {
      return sessionKcalLabel(
        s.caloriesKcal,
        healthSessionMetric(this.watchMetrics.get(s.id), s.startedAt),
      );
    },

    /**
     * « Montre : 312 kcal · FC moy. 128 » (vide sans mesure, ou si la séance a été déplacée
     * depuis l'import : la mesure portait sur l'ancien créneau).
     */
    watchLabel(s: WorkoutSession): string {
      return watchMetricLabel(healthSessionMetric(this.watchMetrics.get(s.id), s.startedAt));
    },

    /** Retour au premier plan : temps restant recalculé, repos fini pendant l'absence → terminé. */
    _resyncRest(): void {
      this.nowMs = Date.now();
      if (this.restEndsAtMs <= 0) return;
      const left = Math.ceil((this.restEndsAtMs - this.nowMs) / 1000);
      if (left <= 0) this.stopRest();
      else this._scheduleRestEndCallback(left, false);
    },

    _persistActive(): void {
      if (this._persistOff || !this._activeWriter) return;
      if (this.currentSession) {
        this.resumePrompt = null;
        this.confirmAbandon = false;
      } else if (this.resumePrompt) {
        return; // séance ancienne en attente de décision : on ne l'efface pas
      }
      const snap = snapshotActiveSession(
        {
          session: this.currentSession,
          restEndsAtMs: this.restEndsAtMs,
          restTotalSec: this.restTotalSec,
          restPresetSec: Number(this.restPresetSec),
          activeExerciseId: this.activeExerciseId,
        },
        Date.now(),
      );
      this._activeWriter.schedule(snap);
      announceActiveSession(summarizeActiveSession(snap));
    },

    /** Réinjecte une séance enregistrée : durée depuis l'heure de début, repos restant recalculé. */
    _applyActiveSnapshot(snap: ActiveSessionSnapshot): void {
      const now = Date.now();
      const state = restoreActiveSession(snap, now);
      this.nowMs = now;
      this.currentSession = state.session;
      this.restPresetSec = state.restPresetSec;
      this.restTotalSec = state.restTotalSec;
      if (state.activeExerciseId) this.setActiveEntry(state.activeExerciseId);
      if (state.restRemainingSec > 0) {
        this.restEndsAtMs = state.restEndsAtMs;
        this.fullscreenRest = true;
        this._scheduleRestEndCallback(state.restRemainingSec);
      } else {
        this.restEndsAtMs = 0;
      }
    },

    /** Âge de la séance ancienne proposée à la reprise (« 13 h »). */
    resumePromptAge(): string {
      return this.resumePrompt
        ? formatActiveAge(this.resumePrompt.session.startedAt, this.nowMs)
        : '';
    },

    resumePromptName(): string {
      return this.resumePrompt?.session.name ?? '';
    },

    /** Reprend la séance ancienne malgré son âge. */
    resumeSavedSession(): void {
      const snap = this.resumePrompt;
      if (!snap) return;
      this.resumePrompt = null;
      this._applyActiveSnapshot(snap);
      this._revealCurrentSession();
    },

    /** Abandonne la séance ancienne enregistrée (rien n'est ajouté à l'historique). */
    discardSavedSession(): void {
      this.resumePrompt = null;
      void cancelRestAlert();
      if (!this.currentSession) {
        this._activeWriter?.schedule(null);
        announceActiveSession(null);
      }
    },

    askAbandon(): void {
      this.confirmAbandon = true;
    },

    cancelAbandon(): void {
      this.confirmAbandon = false;
    },

    /**
     * « Annuler la séance » (séance lancée par erreur) : rien n'est enregistré dans
     * l'historique ni envoyé au cloud. Repos, alerte de fin de repos, chronomètre,
     * séance en cours enregistrée sur l'appareil et bandeau « Séance en cours »
     * (écran allumé compris) sont effacés.
     */
    abandonCurrentSession(): void {
      if (!this.currentSession) return;
      this.stopRest();
      this.stopwatch = null; // le chronomètre ne survit pas à la séance
      this.currentSession = null;
      this.confirmAbandon = false;
      this.templateName = '';
      this.menuFor = null;
      if (this.setEditor?.scope === 'current') this.setEditor = null;
      if (this.undoSet?.scope === 'current') this.undoSet = null;
      this._persistActive(); // efface la séance enregistrée sur l'appareil (jamais synchronisée)
      hapticMedium();
      notify('info', 'Séance annulée : rien n’a été enregistré.');
    },

    /**
     * Tirer pour rafraîchir (lib/native-gestures.ts) : relit exercices, modèles et
     * historique sans toucher à la séance en cours ni aux imports en attente.
     */
    async refresh(): Promise<void> {
      try {
        const deps = await getDeps();
        this.exercises = await loadExercises(deps.storage);
        this.templates = await loadTemplates(deps.storage);
        this.sessions = await loadSessions(deps.storage);
        this.userProfile = await loadUserProfile(deps.storage);
        await this._loadWatchMetrics();
      } catch (err) {
        console.warn('[seances] refresh failed:', err);
      }
    },

    // Alpine calls destroy() automatically via destroyTree() when the router
    // replaces the page. Clears the 1-second ticker and any pending rest timer
    // so they don't accumulate across SPA navigations.
    destroy(): void {
      this._destroyed = true;
      if (this.tickHandle !== null) {
        window.clearInterval(this.tickHandle);
        this.tickHandle = null;
      }
      // La séance reste enregistrée (bandeau « Séance en cours » sur les autres écrans).
      void this._activeWriter?.flush();
      this._persistOff = true;
      if (this._onHide) {
        document.removeEventListener('visibilitychange', this._onHide);
        document.removeEventListener('resume', this._onHide);
        window.removeEventListener('pagehide', this._onHide);
        this._onHide = null;
      }
      if (this._onHealthImported) {
        window.removeEventListener(STORAGE_KEYS.EVENT_HEALTH_IMPORTED, this._onHealthImported);
        this._onHealthImported = null;
      }
      // Minuteurs seulement : le repos reste enregistré et son alerte système
      // programmée sonne même si on a quitté l'écran Séances.
      this._clearRestTimers();
      historyIo?.disconnect();
      historyIo = null;
    },

    // ─── Records (PR) ────────────────────────────────────────

    /**
     * Meilleur e1RM pour un exercice — inclut TOUTES les séries déjà
     * enregistrées (séances passées + séance en cours). Sans ça, faire 5×
     * la même série dans la séance actuelle déclencherait 5× la célébration
     * PR car la séance en cours n'est pas dans `this.sessions`.
     */
    /** Record formaté à la française pour l'en-tête d'exercice (« 154 kg », « 97,5 kg »). */
    prLabel(exerciseId: string): string {
      if (this.isTimed(exerciseId)) {
        const best = this._bestTimed(exerciseId);
        if (!best) return '';
        return best.distanceM > 0 && this.isDistance(exerciseId)
          ? formatDistance(best.distanceM)
          : best.durationSec > 0
            ? formatDuration(best.durationSec)
            : '';
      }
      const v = this.pr(exerciseId);
      return v ? v.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' kg' : '';
    },

    pr(exerciseId: string): number | null {
      // Séries déjà ajoutées à la séance en cours comprises (lues via le proxy : réactif).
      return prWithCurrent(this._historyPr(exerciseId), this.currentSession, exerciseId);
    },

    /** Meilleur e1RM de l'historique seul (séance en cours exclue). */
    _historyPr(exerciseId: string): number | undefined {
      const history = rawOf(this.sessions);
      return records.get('e1rm', [history], () => bestE1rmByExercise(history)).get(exerciseId);
    },

    /** True si la série en cours serait un nouveau PR */
    isNewPr(exerciseId: string, weightKg: number, reps: number): boolean {
      if (exerciseId && this.isTimed(exerciseId)) return this.isNewTimedPr(exerciseId);
      if (!exerciseId || !weightKg || !reps) return false;
      const current = estimateE1rmKg(weightKg, reps);
      const best = this.pr(exerciseId);
      return best === null ? current > 0 : current > best;
    },

    /**
     * Badge PR d'une série de la séance : elle BAT strictement le record de
     * l'historique (une égalité n'en est pas un) et c'est la première à atteindre
     * le nouveau maximum de la séance (retour bêta : « même perf ≠ PR »).
     */
    isSetPr(entry: SessionExerciseEntry, set: SetEntry): boolean {
      return prSetIndex(this._historyPr(entry.exerciseId), entry.sets) === set.setIndex;
    },

    /** e1RM d'une série */
    e1rm(weightKg: number, reps: number): number {
      return estimateE1rmKg(weightKg, reps);
    },

    // ─── Session helpers ─────────────────────────────────────

    exerciseName(id: string): string {
      return this.exercises.find((e) => e.id === id)?.name ?? id;
    },

    /** Exercice perso : modifiable (muscles, matériel…) via /exercices?modifier=<id>. */
    isCustomExercise(id: string | null): boolean {
      return !!this.exercises.find((e) => e.id === id)?.custom;
    },

    formatDate(iso: string): string {
      try {
        return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
      } catch {
        return iso;
      }
    },

    startFreeSession(): void {
      this.currentSession = {
        id: newId(),
        name: defaultSessionName(),
        startedAt: nowIso(),
        entries: [],
      };
      this.selectedExerciseId = '';
      this._revealCurrentSession();
    },

    showAutoGen: false,
    autoGenFocus: 'push' as WorkoutFocus,

    /**
     * Démarre une séance auto-générée pour le focus choisi, en utilisant
     * l'objectif coach courant (force/hypertrophie/endurance).
     */
    startAutoWorkout(focus: WorkoutFocus): void {
      const generated = generateWorkout({
        goal: this.coachGoal,
        focus,
        exercises: this.exercises.map((ex) => ({
          id: ex.id,
          name: ex.name,
          muscles: ex.muscles,
          equipment: ex.equipment,
        })),
      });
      if (generated.exercises.length === 0) {
        notify(
          'warning',
          'Aucun exercice adapté trouvé pour ce focus. Ajoute-en dans ton catalogue.',
        );
        return;
      }
      this.currentSession = {
        id: newId(),
        name: generated.name,
        startedAt: nowIso(),
        entries: generated.exercises.map((ex) => ({ exerciseId: ex.exerciseId, sets: [] })),
      };
      this._revealCurrentSession();
      notify('success', `Séance auto-générée : ${generated.exercises.length} exercices`);
    },

    /**
     * Re-démarre la dernière séance terminée : clone ses exercices dans une
     * nouvelle séance. Les séries restent vides (l'utilisateur les remplit en
     * temps réel) — il a juste à pas se reposer la question "quels exos ?".
     */
    quickRestartLast(): void {
      const lastFinished = [...this.sessions]
        .filter((s) => s.endedAt)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
      if (!lastFinished) {
        notify('info', 'Aucune séance précédente à reprendre.');
        return;
      }
      this.currentSession = this._withTargets({
        id: newId(),
        name: `${lastFinished.name} (reprise)`,
        // Même modèle : la séance reste rangée avec lui dans l'historique.
        ...(lastFinished.templateId ? { templateId: lastFinished.templateId } : {}),
        startedAt: nowIso(),
        entries: normalizeSupersets(
          lastFinished.entries.map((e) => ({
            exerciseId: e.exerciseId,
            sets: [],
            ...(e.group ? { group: e.group } : {}),
          })),
        ),
      });
      this._revealCurrentSession();
      notify(
        'success',
        `Reprise : ${plural(lastFinished.entries.length, 'exercice chargé', 'exercices chargés')}.`,
      );
    },

    get hasFinishedSession(): boolean {
      return this.sessions.some((s) => s.endedAt);
    },

    /**
     * Partage un template via URL. On utilise targetReps/Rpe=8 comme défaut
     * si non renseigné — l'app destinataire les recevra et pourra les ajuster.
     */
    async shareTemplate(templateId: string): Promise<void> {
      const t = this.templates.find((x) => x.id === templateId);
      if (!t) return;
      const token = encodeWorkout({
        name: t.name,
        exercises: t.exercises.map((ex) => ({
          exerciseId: ex.exerciseId,
          sets: ex.sets,
          targetReps: ex.targetReps,
          targetRpe: ex.targetRpe,
          ...(ex.targetWeightKg !== undefined ? { targetWeightKg: ex.targetWeightKg } : {}),
        })),
      });
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const url = buildShareUrl(origin, token);

      // Tentative API Web Share native, fallback clipboard
      try {
        const nav = navigator as Navigator & {
          share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
        };
        if (typeof nav.share === 'function') {
          await nav.share({ title: `Séance Kinetic — ${t.name}`, url });
          return;
        }
      } catch {
        /* L'utilisateur a annulé OU pas supporté → fallback clipboard */
      }
      try {
        await navigator.clipboard.writeText(url);
        notify('success', 'Lien copié dans le presse-papier ✓');
      } catch {
        notify('info', `Lien : ${url.slice(0, 60)}…`);
      }
    },

    startFromTemplate(templateId: string): void {
      const t = this.templates.find((x) => x.id === templateId);
      if (!t) return;
      this.currentSession = {
        id: newId(),
        name: t.name,
        templateId: t.id,
        startedAt: nowIso(),
        entries: normalizeSupersets(
          t.exercises.map((ex) => ({
            exerciseId: ex.exerciseId,
            sets: [],
            ...(ex.group ? { group: ex.group } : {}),
            target: targetFromLine(ex),
          })),
        ),
      };
      this._revealCurrentSession();
    },

    /** Objectifs du modèle d'origine (séance relancée / dupliquée) sur les exercices sans objectif. */
    _withTargets(session: WorkoutSession): WorkoutSession {
      const tpl = this.templates.find((t) => t.id === session.templateId);
      if (!tpl) return session;
      return {
        ...session,
        entries: session.entries.map((e) => {
          const line = tpl.exercises.find((l) => l.exerciseId === e.exerciseId);
          return line && !e.target ? { ...e, target: targetFromLine(line) } : e;
        }),
      };
    },

    /**
     * Séance démarrée (modèle, reprise, libre, générée, relancée) : feuilles et
     * panneaux fermés, écran ramené sur la séance en cours et ses exercices, titre
     * focalisé (lecteurs d'écran). Défilement immédiat sous mouvement réduit.
     */
    _revealCurrentSession(): void {
      this.showTemplates = false;
      this.showAutoGen = false;
      this.pastSheet = null;
      this.confirmDeleteId = null;
      _afterShow(() => {
        const title = document.getElementById('seances-current');
        if (!title) return;
        title.scrollIntoView({
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
          block: 'start',
        });
        title.focus({ preventScroll: true });
      });
    },

    // Le build CSP d'Alpine refuse plusieurs instructions dans un @click.
    toggleTemplates(): void {
      this.showTemplates = !this.showTemplates;
      this.showAutoGen = false;
    },
    toggleAutoGen(): void {
      this.showAutoGen = !this.showAutoGen;
      this.showTemplates = false;
    },

    /** Éditeur de modèle (page /modele) : modèle existant ou vide. */
    editTemplate(templateId: string): void {
      openTemplateEditor(templateId);
    },
    newTemplate(): void {
      openTemplateEditor();
    },

    async deleteTemplate(templateId: string): Promise<void> {
      const previous = this.templates;
      this.templates = previous.filter((t) => t.id !== templateId);
      try {
        const deps = await getDeps();
        await saveTemplates(deps.storage, this.templates);
      } catch (err) {
        // Mise à jour optimiste annulée : le modèle réapparaît, avec un message (QA-08).
        this.templates = previous;
        notifyWriteFailed('la suppression du modèle', err);
      }
    },

    // ─── Menus contextuels (appui long, lib/context-menu.ts) ────────────────

    /** Séance de l'historique : Dupliquer / Partager en image / Supprimer. */
    sessionMenu(menu: ContextMenuRequest, id: string): void {
      menu.show([
        { label: 'Dupliquer', icon: 'copy', run: () => this.duplicateSession(id) },
        { label: 'Partager en image', icon: 'share', run: () => this.openShareCard(id) },
        {
          label: 'Supprimer',
          icon: 'trash',
          danger: true,
          confirm: 'Supprimer la séance',
          run: () => this.deleteSession(id),
        },
      ]);
    },

    /** Modèle : Modifier / Dupliquer / Supprimer. */
    templateMenu(menu: ContextMenuRequest, id: string): void {
      menu.show([
        { label: 'Modifier', icon: 'edit', run: () => this.editTemplate(id) },
        { label: 'Dupliquer', icon: 'copy', run: () => this.duplicateTemplate(id) },
        { label: 'Évolution', icon: 'chart', run: () => this.showTemplateProgress(id) },
        {
          label: 'Supprimer',
          icon: 'trash',
          danger: true,
          confirm: 'Supprimer le modèle',
          run: () => this.deleteTemplate(id),
        },
      ]);
    },

    /** Relance une séance passée (mêmes exercices, séries vides). */
    duplicateSession(id: string): void {
      const past = this.sessions.find((s) => s.id === id);
      if (!past) return;
      if (this.currentSession) {
        notify('info', "Termine d'abord la séance en cours.");
        return;
      }
      this.currentSession = this._withTargets(sessionFromPast(past, newId(), nowIso()));
      this.expandedSessionId = null;
      this._revealCurrentSession();
      notify(
        'success',
        `Séance dupliquée : ${plural(past.entries.length, 'exercice chargé', 'exercices chargés')}.`,
      );
    },

    async duplicateTemplate(id: string): Promise<void> {
      const previous = this.templates;
      this.templates = withDuplicatedTemplate(previous, id, newId(), nowIso());
      try {
        const deps = await getDeps();
        await saveTemplates(deps.storage, this.templates);
      } catch (err) {
        this.templates = previous;
        notifyWriteFailed('le modèle dupliqué', err);
      }
    },

    elapsedSec(): number {
      if (!this.currentSession) return 0;
      const start = Date.parse(this.currentSession.startedAt);
      return Number.isFinite(start) ? Math.max(0, Math.floor((this.nowMs - start) / 1000)) : 0;
    },

    elapsedLabel(): string {
      const sec = this.elapsedSec();
      return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    },

    restRemainingSec(): number {
      return this.restEndsAtMs
        ? Math.max(0, Math.ceil((this.restEndsAtMs - this.nowMs) / 1000))
        : 0;
    },

    restLabel(): string {
      const sec = this.restRemainingSec();
      if (!sec) return '';
      return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    },

    /** Résumé d'une ligne du conseil : « 62,5 kg × 9 · RPE 8 » (visible replié). */
    coachSummary(exerciseId: string): string {
      const a = this.coachAdvice(exerciseId) as
        | { weightKg?: number; reps?: number; rpe?: number }
        | null
        | undefined;
      if (!a || !a.weightKg || !a.reps) return 'Voir le conseil';
      const kg = a.weightKg.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
      return `${kg} kg × ${a.reps}${a.rpe ? ` · RPE ${a.rpe}` : ''}`;
    },

    /** Anneau du repos : part restante, se vide jusqu'à zéro (style CSP « --p: N »). */
    restRingStyle(): string {
      return `--p: ${ringPct(this.restRemainingSec(), Math.max(1, this.restTotalSec))}`;
    },

    /** Dernières secondes du repos : l'anneau et le chiffre passent en couleur d'alerte. */
    restEnding(): boolean {
      return this.restRemainingSec() <= 5;
    },

    /** `quiet` : déjà signalé par une vibration (série validée), pas de seconde secousse. */
    startRest(quiet = false): void {
      const sec = Math.max(15, Math.min(600, Math.floor(Number(this.restPresetSec)) || 90));
      this.restPresetSec = sec;
      this.restTotalSec = sec;
      this.restEndsAtMs = this.nowMs + sec * 1000;
      this.fullscreenRest = true;
      if (quiet !== true) hapticMedium();
      this._scheduleRestEndCallback(sec);
    },

    /**
     * (Re)programme le callback de fin de repos. Extrait pour pouvoir
     * être appelé depuis addRestSec() qui modifie restEndsAtMs en cours.
     */
    _scheduleRestEndCallback(sec: number, native = true): void {
      this._clearRestTimers();
      const ms = Math.max(0, sec * 1000);
      // Application : alerte système à l'heure de fin, pour le téléphone verrouillé.
      if (native) void scheduleRestAlert(Date.now() + ms, this._restExerciseName());
      // Au premier plan, l'écran prend le relais : l'alerte système ferait doublon.
      this._restAlertTimer = setTimeout(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          void cancelRestAlert();
        }
      }, ms - 1500);
      const fire = (): void => {
        hapticHeavy();
        this.fullscreenRest = false;
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try {
            new Notification('Repos terminé !', {
              body: 'Prêt pour la série suivante',
              icon: '/icons/icon-96.png',
              tag: 'rest',
            });
          } catch {
            /* noop */
          }
        }
      };
      this._restNotifTimer = setTimeout(fire, ms);
    },

    _clearRestTimers(): void {
      if (this._restNotifTimer) clearTimeout(this._restNotifTimer);
      if (this._restAlertTimer) clearTimeout(this._restAlertTimer);
      this._restNotifTimer = null;
      this._restAlertTimer = null;
    },

    /** Exercice dont la saisie est ouverte (nom affiché dans l'alerte de fin de repos). */
    _restExerciseName(): string {
      const entry = this.currentEntries.find((e) => this.isActiveEntry(e.exerciseId));
      return entry ? this.exerciseName(entry.exerciseId) : '';
    },

    stopRest(): void {
      this.restEndsAtMs = 0;
      this.fullscreenRest = false;
      this._clearRestTimers();
      void cancelRestAlert();
    },

    /** Termine immédiatement le repos (déclenche le retour à l'action). */
    skipRest(): void {
      this.stopRest();
      hapticMedium();
    },

    /** Ajoute (ou retire) des secondes au repos en cours. Borné à [5s, 10min]. */
    addRestSec(delta: number): void {
      if (this.restEndsAtMs <= 0) return;
      const remaining = Math.max(0, Math.ceil((this.restEndsAtMs - this.nowMs) / 1000));
      const next = Math.max(5, Math.min(600, remaining + delta));
      this.restEndsAtMs = this.nowMs + next * 1000;
      if (next > this.restTotalSec) this.restTotalSec = next;
      this._scheduleRestEndCallback(next);
      hapticLight();
    },

    pickRestPreset(sec: number): void {
      this.restPresetSec = sec;
      this.showRestPresets = false;
    },

    /** « Appliquer » : la cible du coach remplit la saisie. */
    applyCoach(exerciseId: string): void {
      const c = this.coachAdvice(exerciseId);
      if (!c) return;
      this.draft.weightKg = c.weightKg;
      this.draft.reps = c.reps;
      this.draft.rpe = c.rpe;
    },

    // ─── Coach transversal : « Adapter la séance ? » ─────────────────────────

    /** Lit la synthèse du coach pour la séance en cours (lot à la demande, une fois par jour et par historique). */
    async _loadCoach(): Promise<void> {
      if (!this.currentSession) return;
      const key = `${localDayKey()}|${sessionsCacheVersion(this.sessions)}`;
      if (key === this._coachKey) return;
      this._coachKey = key;
      try {
        if (!this._coachLib) {
          this._coachLib = await import('../lib/coach');
          // Séance reprise déjà adaptée : le pré-remplissage fait avant le chargement du lot
          // reprend le plan adapté.
          if (this.adaptChoice() !== 'normal') {
            this._draftKey = '';
            this._syncDraft();
          }
        }
        const lib = this._coachLib;
        const deps = await getDeps();
        const names = Object.fromEntries(this.exercises.map((e) => [e.id, e.name]));
        this.coach = await lib.readCoach(deps.storage, new Date(), this._coachSessions(), names);
      } catch (err) {
        this._coachKey = '';
        console.warn('[seances] coach indisponible :', err);
      }
    },

    /** Séances terminées pour le coach (séance en cours exclue), avec leur type (modèle). */
    _coachSessions(): CoachSession[] {
      const types = this._typeMap();
      return this._pastSessionsSorted().map((s) => ({
        sessionId: s.id,
        startedAt: s.startedAt,
        typeKey: types.get(s.id)?.key,
        lightened: s.lightened,
        entries: s.entries,
      }));
    },

    /**
     * Carte « Adapter la séance ? » : séance en cours, synthèse au niveau `adaptation`
     * (signaux convergents ou forme basse déclarée), pas encore de choix pour cette séance.
     * Pour tout le monde (aucun niveau de récompense requis).
     */
    showAdaptOffer(): boolean {
      const s = this.currentSession;
      return !!s && this.coach?.niveau === 'adaptation' && this._adapt?.sessionId !== s.id;
    },

    /** Choix de la séance en cours ('normal' : pas d'adaptation). */
    adaptChoice(): AdaptationChoix {
      const s = this.currentSession;
      return s && this._adapt?.sessionId === s.id ? this._adapt.choice : 'normal';
    },

    /** Séance allégée (−10 %) : marquée `lightened`, jamais référence pour la suite. */
    isLightened(): boolean {
      return this.adaptChoice() === 'alleger_10';
    },

    /** Bouton de la carte : choix mémorisé pour cette séance, la carte se ferme. */
    chooseAdapt(choice: AdaptationChoix): void {
      const s = this.currentSession;
      if (!s || !ADAPT_CHOICES.includes(choice)) return;
      this._adapt = {
        sessionId: s.id,
        choice,
        from: this.coach?.motif === 'convergence' ? 'convergence' : 'declaration',
      };
      try {
        localStorage.setItem(STORAGE_KEYS.FORM_LIGHTEN, JSON.stringify(this._adapt));
      } catch {
        /* choix gardé pour cette visite seulement */
      }
      this._draftKey = '';
      this._syncDraft();
      hapticLight();
      if (choice !== 'normal') notify('success', 'Séance adaptée pour aujourd’hui.');
    },

    openWhy(): void {
      this.whyOpen = true;
    },

    closeWhy(): void {
      this.whyOpen = false;
    },

    /** Contenu de « Pourquoi ? » (null : feuille fermée). */
    get why(): CoachWhy | null {
      const c = this.coach;
      const lib = this._coachLib;
      if (!this.whyOpen || !c || !lib) return null;
      return records.get('why', [rawOf(c)], () => lib.coachWhy(rawOf(c)));
    },

    /** Feuille « Pourquoi ? » en lignes (gabarit commun avec l'accueil et Récupération). */
    get whyRows(): WhyRow[] | null {
      const w = this.why;
      const lib = this._coachLib;
      return w && lib ? records.get('whyRows', [w], () => lib.whyRows(w)) : null;
    },

    /**
     * Séries de travail prévues : l'objectif de la séance (feuille « Objectif »), sinon
     * le modèle, sinon la dernière fois.
     */
    plannedSets(exerciseId: string): number | null {
      const s = this.currentSession;
      const target = s?.entries.find((e) => e.exerciseId === exerciseId)?.target;
      if (target) return target.sets;
      const tpl = s?.templateId ? this.templates.find((t) => t.id === s.templateId) : undefined;
      const fromTpl = tpl?.exercises.find((e) => e.exerciseId === exerciseId)?.sets;
      if (fromTpl && fromTpl > 0) return fromTpl;
      const last = this._refTime(exerciseId)?.sets.length ?? 0;
      return last > 0 ? last : null;
    },

    /** « 1/2 séries · −10 % » sous le nom de l'exercice (séance adaptée), sinon vide. */
    adaptedSetsLabel(entry: SessionExerciseEntry): string {
      const choice = this.adaptChoice();
      if (choice === 'normal') return '';
      const done = this.workSetCount(entry);
      const planned = this.plannedSets(entry.exerciseId);
      const n =
        planned === null ? null : (this._coachLib?.adaptSetCount(planned, choice) ?? planned);
      return `${n === null ? done : `${done}/${n}`} série${(n ?? done) > 1 ? 's' : ''} · ${ADAPT_TAGS[choice]}`;
    },

    // ─── Objectifs de l'exercice (feuille « Objectif ») ──────────────────────

    /** « Objectif 4 × 8 · 80 kg · RPE 8 » sous le nom de l'exercice (vide sans objectif). */
    targetLabel(entry: SessionExerciseEntry): string {
      return targetSummary(entry.target, this.isTimed(entry.exerciseId));
    },

    targetAria(exerciseId: string): string {
      return `Objectif de ${this.exerciseName(exerciseId)}`;
    },

    /** Ouvre la feuille : objectif de la séance, sinon séries prévues et cible du coach. */
    openTarget(exerciseId: string): void {
      const entry = this.currentSession?.entries.find((e) => e.exerciseId === exerciseId);
      if (!entry) return;
      const coach = this.coachAdvice(exerciseId);
      // Reps : bas de la fourchette (pas la proposition du jour, qui décalerait la
      // fourchette si la feuille est enregistrée telle quelle).
      const t: ExerciseTarget = entry.target ?? {
        sets: this.plannedSets(exerciseId) ?? 3,
        reps:
          this._planFor(exerciseId)?.minReps ?? COACH_GOALS[this.coachGoal as CoachGoal].targetReps,
        rpe: coach?.rpe ?? 8,
      };
      this.targetForm = {
        exerciseId,
        sets: t.sets,
        reps: t.reps,
        weightKg: t.weightKg ?? '',
        rpe: t.rpe,
        keep: false,
      };
      hapticLight();
    },

    closeTarget(): void {
      this.targetForm = null;
    },

    targetTitle(): string {
      return this.targetForm ? this.targetAria(this.targetForm.exerciseId) : '';
    },

    /** « Garder pour les prochaines fois » : seulement si la séance vient d'un modèle. */
    targetCanKeep(): boolean {
      const id = this.currentSession?.templateId;
      return !!id && this.templates.some((t) => t.id === id);
    },

    targetKeepHint(): string {
      if (!this.targetCanKeep()) return 'Séance sans modèle : l’objectif vaut pour cette séance.';
      const tpl = this.templates.find((t) => t.id === this.currentSession?.templateId);
      return `Met aussi à jour le modèle « ${tpl?.name ?? ''} ».`;
    },

    /** Repères à côté des champs : conseil du coach et série « Précédent ». */
    targetHint(): string {
      const id = this.targetForm?.exerciseId;
      if (!id) return '';
      const entry = this.currentSession?.entries.find((e) => e.exerciseId === id);
      const coach = this.coachSummary(id);
      const prev = entry ? this.draftPreviousLabel(entry) : '';
      return [
        coach === 'Voir le conseil' ? '' : `Coach : ${coach}`,
        prev ? `Précédent : ${loc(prev)}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    },

    /**
     * Enregistre l'objectif dans la séance (jamais moins de séries que celles déjà
     * faites) et, case cochée, dans le modèle d'origine. La saisie en cours n'est
     * remplacée que si elle n'a pas été touchée depuis le pré-remplissage.
     */
    async saveTarget(): Promise<void> {
      const form = this.targetForm;
      const session = this.currentSession;
      if (!form || !session) return;
      const entry = session.entries.find((e) => e.exerciseId === form.exerciseId);
      if (!entry) return;
      const target = normalizeTarget(form, this.workSetCount(entry));
      this.currentSession = {
        ...session,
        entries: session.entries.map((e) =>
          e.exerciseId === form.exerciseId ? { ...e, target } : e,
        ),
      };
      this.targetForm = null;
      if (`${this.draft.weightKg}:${this.draft.reps}` === this._draftFill) {
        this._draftKey = '';
        this._syncDraft();
      }
      hapticSuccess();
      if (!form.keep || !this.targetCanKeep()) {
        notify('success', 'Objectif mis à jour pour cette séance.');
        return;
      }
      const previous = this.templates;
      this.templates = previous.map((t) =>
        t.id === session.templateId
          ? applyTargetToTemplate(t, form.exerciseId, target, nowIso())
          : t,
      );
      try {
        const deps = await getDeps();
        await saveTemplates(deps.storage, this.templates);
        notify('success', 'Objectif enregistré, modèle mis à jour.');
      } catch (err) {
        this.templates = previous;
        notifyWriteFailed('le modèle', err);
      }
    },

    // ─── Raccourcis +/- sur le draft ───────────────────────────────────────
    bumpReps(delta: number): void {
      this.draft.reps = stepReps(this.draft.reps, delta);
      hapticLight();
    },

    bumpWeight(delta: number): void {
      // Le pas dépend de l'exercice dont la saisie est ouverte
      const entry =
        this.currentEntries.find((e) => this.isActiveEntry(e.exerciseId)) ??
        this.currentSession?.entries[0];
      const ex = entry ? this.exercises.find((e) => e.id === entry.exerciseId) : null;
      // Saisie « 82,5 » ou champ vide acceptés ; pas de 2,5 kg par défaut.
      this.draft.weightKg = stepWeight(this.draft.weightKg, delta, ex?.incrementKg);
      hapticLight();
    },

    bumpRpe(delta: number): void {
      this.draft.rpe = stepRpe(this.draft.rpe, delta);
      hapticLight();
    },

    avgRpeOf(session: WorkoutSession | null): number | null {
      if (!session) return null;
      const rpes: number[] = session.entries.flatMap((e) => workSetsOf(e.sets).map((s) => s.rpe));
      if (!rpes.length) return null;
      return Math.round((rpes.reduce((a, b) => a + b, 0) / rpes.length) * 10) / 10;
    },

    estimateCurrentCalories(): number | null {
      if (!this.currentSession) return null;
      return estimateStrengthWorkoutCaloriesKcal({
        durationMin: this.elapsedSec() / 60,
        avgRpe: this.avgRpeOf(this.currentSession),
        profile: this.userProfile,
      });
    },

    addExerciseToSession(): void {
      if (!this.currentSession || !this.selectedExerciseId) return;
      if (this.currentSession.entries.some((e) => e.exerciseId === this.selectedExerciseId)) return;
      this.currentSession = {
        ...this.currentSession,
        entries: [
          ...this.currentSession.entries,
          { exerciseId: this.selectedExerciseId, sets: [] },
        ],
      };
      this.setActiveEntry(this.selectedExerciseId);
      this.selectedExerciseId = '';
    },

    removeExercise(exerciseId: string): void {
      if (!this.currentSession) return;
      this.currentSession = {
        ...this.currentSession,
        entries: normalizeSupersets(
          this.currentSession.entries.filter((e) => e.exerciseId !== exerciseId),
        ),
      };
      if (this.stopwatch?.exerciseId === exerciseId) this.stopwatch = null;
      if (this.menuFor === exerciseId) this.menuFor = null;
    },

    addSet(exerciseId: string): void {
      if (!this.currentSession) return;
      if (this.isTimed(exerciseId)) {
        this._addTimedSet(exerciseId);
        return;
      }
      // Virgule décimale acceptée (« 82,5 ») ; charge vide = 0 kg.
      const reps = readDecimal(this.draft.reps);
      const weightKg = readDecimal(this.draft.weightKg, 0);
      const rpe = readDecimal(this.draft.rpe);
      if (!Number.isFinite(reps) || reps <= 0) {
        notify('warning', 'Reps invalides (min 1).');
        return;
      }
      if (!Number.isFinite(weightKg) || weightKg < 0) {
        notify('warning', 'Charge invalide (≥ 0 kg).');
        return;
      }
      if (!Number.isFinite(rpe) || rpe < 6 || rpe > 10) {
        notify('warning', 'RPE invalide (6–10).');
        return;
      }

      const entry = this.currentSession.entries.find((e) => e.exerciseId === exerciseId);
      if (!entry) return;
      const warmup = this.draftWarmup === true;
      const intensity = warmup ? null : this.draftIntensity;

      // ── Détecter PR AVANT d'ajouter la série (jamais sur un échauffement ni une
      // mini-série dégressive / rest-pause) ──
      const isPr = !warmup && !intensity && this.isNewPr(exerciseId, weightKg, reps);
      // Pas de célébration plein écran pour la toute première série d'un
      // exercice : ce n'est pas un record battu, juste une première référence.
      const hadRecord = this.pr(exerciseId) !== null;

      const note = (this.draft.note ?? '').toString().trim().slice(0, 200);
      this.currentSession = {
        ...this.currentSession,
        entries: this.currentSession.entries.map((e) => {
          if (e.exerciseId !== exerciseId) return e;
          return {
            ...e,
            sets: orderSets([
              ...e.sets,
              {
                setIndex: e.sets.length,
                reps,
                weightKg,
                rpe,
                performedAt: nowIso(),
                ...(note ? { note } : {}),
                ...(warmup ? { kind: 'warmup' as const } : intensity ? { kind: intensity } : {}),
              },
            ]),
          };
        }),
      };
      // Vide la note après ajout (le tempo reste pour les sets suivants)
      this.draft.note = '';
      // La saisie reste ouverte sur l'exercice qu'on vient de travailler
      this.setActiveEntry(exerciseId);
      if (warmup) {
        hapticLight(); // échauffement : ni célébration ni repos automatique
        return;
      }
      if (intensity) {
        // Dégressive / rest-pause : on enchaîne, pas de repos automatique.
        hapticSuccess();
        return;
      }

      // Carte flottante de la coquille (lib/celebration.ts) : ne bloque pas la saisie
      // et vibre elle-même (impact fort, une fois). Record et objectif remplis par la
      // même série : une seule carte.
      const cards = mergeRecordAndGoals(
        isPr && hadRecord ? recordCelebration(this.exerciseName(exerciseId), weightKg, reps) : null,
        this._checkGoals(exerciseId, weightKg, reps),
      );
      if (cards.length > 0) cards.forEach(celebrate);
      else hapticSuccess(); // série validée
      this._afterWorkSet(exerciseId);
    },

    /**
     * Après une série de travail : dans un superset, la saisie passe au membre
     * suivant sans repos ; le repos (durée selon le RPE) ne se lance qu'à la fin
     * du tour, la saisie revenant au premier exercice du superset.
     */
    _afterWorkSet(exerciseId: string): void {
      const step = supersetNextStep(this.currentEntries, exerciseId);
      if (step.nextExerciseId) this.setActiveEntry(step.nextExerciseId);
      if (!step.rest) return;
      this.restPresetSec = this.smartRestSec();
      this.startRest(true);
    },

    /** Série chronométrée ou de distance : durée (m:ss), distance, charge facultative. */
    _addTimedSet(exerciseId: string): void {
      if (!this.currentSession) return;
      const measure = this.measureOf(exerciseId);
      if (this.stopwatch?.exerciseId === exerciseId) this.stopStopwatch();
      const input = {
        durationSec: parseDuration(this.draft.duration),
        distanceM:
          measure === 'distance' ? parseDistance(this.draft.distance, this.draftDistUnit) : 0,
        weightKg: readDecimal(this.draft.weightKg, 0) || 0,
        rpe: readDecimal(this.draft.rpe, 0),
      };
      const error = validateTimedSetInput(input, measure);
      if (error) {
        notify('warning', error);
        return;
      }
      const warmup = this.draftWarmup === true;
      const previous = warmup ? null : this._bestTimed(exerciseId);
      const note = (this.draft.note ?? '').toString().trim().slice(0, 200);
      const set: SetEntry = {
        setIndex: 0,
        ...timedSetFields(input),
        performedAt: nowIso(),
        ...(note ? { note } : {}),
        ...(warmup ? { kind: 'warmup' as const } : {}),
      };
      this._updateSets(exerciseId, (sets) => [...sets, set]);
      this.draft.note = '';
      this.setActiveEntry(exerciseId);
      if (warmup) {
        hapticLight();
        return;
      }
      if (isTimedRecord(set, previous)) {
        celebrate({
          kind: 'record',
          title: 'Nouveau record !',
          subtitle: `${this.exerciseName(exerciseId)} ${formatSetShort(set)}`,
        });
      } else {
        hapticSuccess();
      }
      this._afterWorkSet(exerciseId);
    },

    // ─── Mesure d'un exercice ────────────────────────────────

    /** Reps × charge, durée ou distance (enregistrée, sinon déduite du catalogue / du nom). */
    measureOf(exerciseId: string): ExerciseMeasure {
      return exerciseMeasure(this.exercises.find((e) => e.id === exerciseId) ?? { id: exerciseId });
    },

    isTimed(exerciseId: string): boolean {
      return this.measureOf(exerciseId) !== 'reps';
    },

    isDistance(exerciseId: string): boolean {
      return this.measureOf(exerciseId) === 'distance';
    },

    /** Records chronométrés (séances passées + séance en cours). */
    _bestTimed(exerciseId: string): TimedBest | null {
      const past = this._pastTimed(exerciseId);
      const current = this.currentSession ? bestTimed([this.currentSession], exerciseId) : null;
      return mergeTimedBest(past, current);
    },

    /** Comme `isSetPr`, pour la durée (ou la distance) d'une série chronométrée. */
    isTimedSetPr(entry: SessionExerciseEntry, set: SetEntry): boolean {
      const r = timedPrSetIndexes(this._pastTimed(entry.exerciseId), entry.sets);
      return r.duration === set.setIndex || r.distance === set.setIndex;
    },

    /** Records chronométrés de l'historique seul. */
    _pastTimed(exerciseId: string): TimedBest | null {
      const history = rawOf(this.sessions);
      return records.get(`timed:${exerciseId}`, [history], () => bestTimed(history, exerciseId));
    },

    /** La durée (ou distance) saisie battrait le record. */
    isNewTimedPr(exerciseId: string): boolean {
      if (this.draftWarmup) return false;
      const dist =
        this.measureOf(exerciseId) === 'distance'
          ? parseDistance(this.draft.distance, this.draftDistUnit)
          : 0;
      return isTimedRecord(
        { durationSec: parseDuration(this.draft.duration) || 0, distanceM: dist || 0 },
        this._bestTimed(exerciseId),
      );
    },

    /** « 1:30 », « 400 m en 1:45 » : valeur principale d'une série chronométrée. */
    timedMain(set: SetEntry): string {
      const dist = Number(set.distanceM) > 0 ? formatDistance(Number(set.distanceM)) : '';
      const dur = Number(set.durationSec) > 0 ? formatDuration(Number(set.durationSec)) : '';
      return dist && dur ? `${dist} en ${dur}` : dist || dur;
    },

    /** « 20 kg » (lesté) ou « — » au poids du corps. */
    timedLoad(set: SetEntry): string {
      const kg = Number(set.weightKg) || 0;
      return kg > 0 ? `${kg.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} kg` : '—';
    },

    isTimedEntrySet(set: SetEntry): boolean {
      return isTimedSet(set);
    },

    // ─── Chronomètre intégré ────────────────────────────────

    stopwatchRunning(exerciseId: string): boolean {
      return this.stopwatch?.exerciseId === exerciseId;
    },

    /** Temps écoulé du chronomètre (« 0:42 »), suit le tic de la page. */
    stopwatchLabel(): string {
      if (!this.stopwatch) return '';
      return formatDuration(Math.max(0, Math.floor((this.nowMs - this.stopwatch.startMs) / 1000)));
    },

    /** « Démarrer » / « Arrêter » : à l'arrêt, la durée mesurée remplit la saisie. */
    toggleStopwatch(exerciseId: string): void {
      if (this.stopwatch?.exerciseId === exerciseId) {
        this.stopStopwatch();
        return;
      }
      const now = Date.now();
      this.nowMs = now;
      this.stopwatch = { exerciseId, startMs: now };
      hapticMedium();
    },

    stopStopwatch(): void {
      const sw = this.stopwatch;
      if (!sw) return;
      const sec = Math.max(1, Math.round((Date.now() - sw.startMs) / 1000));
      this.stopwatch = null;
      this.draft.duration = formatDuration(sec);
      hapticMedium();
    },

    /** ±5 s / ±15 s sur la durée saisie. */
    bumpDuration(delta: number): void {
      const cur = parseDuration(this.draft.duration);
      const next = Math.max(0, (Number.isFinite(cur) ? cur : 0) + delta);
      this.draft.duration = next > 0 ? formatDuration(next) : '';
      hapticLight();
    },

    /** Change l'unité du champ distance en convertissant la valeur saisie. */
    setDistUnit(unit: 'm' | 'km'): void {
      if (unit === this.draftDistUnit) return;
      const m = parseDistance(this.draft.distance, this.draftDistUnit);
      this.draftDistUnit = unit;
      this.draft.distance = Number.isFinite(m) && m > 0 ? distanceInputValue(m, unit) : '';
    },

    distUnitIs(unit: 'm' | 'km'): boolean {
      return this.draftDistUnit === unit;
    },

    // ─── Supersets ───────────────────────────────────────────

    /** Exercices de la séance en blocs : un superset = un cadre, un exercice seul = un bloc. */
    entryBlocks(): SupersetBlock<SessionExerciseEntry>[] {
      return supersetBlocks(this.currentEntries);
    },

    /** Clé stable d'un bloc pour x-for. */
    blockKey(block: SupersetBlock<SessionExerciseEntry>): string {
      return block.group ? `g:${block.group}` : `e:${block.items[0]?.exerciseId ?? ''}`;
    },

    /** « A1 », « A2 »… (vide hors superset). */
    supersetTag(exerciseId: string): string {
      return supersetLabel(this.currentEntries, exerciseId);
    },

    toggleMenu(exerciseId: string): void {
      this.menuFor = this.menuFor === exerciseId ? null : exerciseId;
    },

    closeMenu(): void {
      this.menuFor = null;
    },

    // ─── Mode salle (grand format, téléphone posé au sol) ───────────
    /** Mémorisé : reste actif d'une séance à l'autre jusqu'à ce qu'on le quitte. */
    gymMode: _readGymMode(),

    /** Le mode salle s'affiche (seulement pendant une séance en cours). */
    gymOn(): boolean {
      return this.gymMode && !!this.currentSession;
    },

    setGymMode(on: boolean): void {
      this.gymMode = on;
      this.menuFor = null;
      try {
        localStorage.setItem(STORAGE_KEYS.GYM_MODE, on ? '1' : '0');
      } catch {
        /* localStorage indisponible : le mode vaut pour cette visite */
      }
      hapticMedium();
    },

    enterGymMode(): void {
      this.setGymMode(true);
    },

    exitGymMode(): void {
      this.setGymMode(false);
    },

    /** Exercice ouvert à la saisie (celui du mode salle). */
    gymEntry(): SessionExerciseEntry | null {
      return this.currentEntries.find((e) => this.isActiveEntry(e.exerciseId)) ?? null;
    },

    gymExerciseId(): string {
      return this.gymEntry()?.exerciseId ?? '';
    },

    gymExerciseName(): string {
      const id = this.gymExerciseId();
      return id ? this.exerciseName(id) : '';
    },

    /** 'rest' (minuteur géant), 'reps', 'time', 'distance' ou 'empty'. */
    gymView(): GymView {
      const id = this.gymExerciseId();
      return gymViewOf({
        hasEntry: !!id,
        restRemainingSec: this.restRemainingSec(),
        measure: id ? this.measureOf(id) : 'reps',
      });
    },

    gymIs(view: GymView): boolean {
      return this.gymView() === view;
    },

    /** Saisie chronométrée (durée ou distance). */
    gymTimed(): boolean {
      const v = this.gymView();
      return v === 'time' || v === 'distance';
    },

    /** « Série 3 · A1 », « Échauffement 1 ». */
    gymSetTitle(): string {
      const entry = this.gymEntry();
      return entry
        ? gymSetTitle(entry.sets, this.draftWarmup === true, this.supersetTag(entry.exerciseId))
        : '';
    },

    /** « Exercice 2/5 ». */
    gymProgress(): string {
      return gymProgressLabel(this.currentEntries, this.gymExerciseId() || null);
    },

    /** « Dernière : 80 kg × 8 » (vide avant la première série). */
    gymLastLabel(): string {
      return gymLastLabel(this.gymEntry()?.sets ?? []);
    },

    /** Durée affichée en grand : chronomètre en marche, sinon la durée saisie. */
    gymDurationLabel(): string {
      const id = this.gymExerciseId();
      if (id && this.stopwatchRunning(id)) return this.stopwatchLabel();
      return this.draft.duration || '0:00';
    },

    gymStopwatchRunning(): boolean {
      const id = this.gymExerciseId();
      return !!id && this.stopwatchRunning(id);
    },

    gymToggleStopwatch(): void {
      const id = this.gymExerciseId();
      if (id) this.toggleStopwatch(id);
    },

    /** « Valider la série » : même chemin que « + Série » (records, repos, supersets). */
    gymValidate(): void {
      const id = this.gymExerciseId();
      if (id) this.addSet(id);
    },

    gymHasNext(): boolean {
      return nextGymExercise(this.currentEntries, this.gymExerciseId() || null) !== null;
    },

    /** « Exercice suivant » : le prochain sans série, sinon le suivant dans l'ordre. */
    gymNext(): void {
      const next = nextGymExercise(this.currentEntries, this.gymExerciseId() || null);
      if (!next) return;
      this.setActiveEntry(next);
      hapticLight();
    },

    _entryIndex(exerciseId: string): number {
      return indexOfExercise(this.currentEntries, exerciseId);
    },

    canLinkNext(exerciseId: string): boolean {
      return canLinkWithNext(this.currentEntries, this._entryIndex(exerciseId));
    },

    canLinkPrev(exerciseId: string): boolean {
      const i = this._entryIndex(exerciseId);
      return i > 0 && canLinkWithNext(this.currentEntries, i - 1);
    },

    /** « Lier en superset avec Tractions » (exercice suivant). */
    linkNextLabel(exerciseId: string): string {
      const next = this.currentEntries[this._entryIndex(exerciseId) + 1];
      return next ? `Lier en superset avec ${this.exerciseName(next.exerciseId)}` : '';
    },

    linkPrevLabel(exerciseId: string): string {
      const i = this._entryIndex(exerciseId);
      const prev = i > 0 ? this.currentEntries[i - 1] : undefined;
      return prev ? `Lier en superset avec ${this.exerciseName(prev.exerciseId)}` : '';
    },

    _setEntries(entries: SessionExerciseEntry[]): void {
      if (!this.currentSession) return;
      this.currentSession = { ...this.currentSession, entries };
    },

    linkNext(exerciseId: string): void {
      this._setEntries(linkWithNext(this.currentEntries, this._entryIndex(exerciseId)));
      this.menuFor = null;
      hapticLight();
    },

    linkPrev(exerciseId: string): void {
      this._setEntries(linkWithNext(this.currentEntries, this._entryIndex(exerciseId) - 1));
      this.menuFor = null;
      hapticLight();
    },

    unlink(exerciseId: string): void {
      this._setEntries(unlinkSuperset(this.currentEntries, this._entryIndex(exerciseId)));
      this.menuFor = null;
      hapticLight();
    },

    /** Séances terminées (hors séance en cours), de la plus ancienne à la plus récente. */
    _pastSessionsSorted(): WorkoutSession[] {
      const id = this.currentSession?.id;
      return this.sessions
        .filter((s) => s.id !== id)
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    },

    /** Type de la séance en cours pour le plan de charge ('' : séance libre ou aucune). */
    _planTypeKey(): string {
      const key = this.currentSession ? this._typeOf(this.currentSession).key : '';
      return key === HISTORY_FREE ? '' : key;
    },

    /**
     * Plan de charge de l'exercice (seule source du pré-remplissage, du coach et de la
     * « Cible ») : séances terminées, fourchette du modèle ou de l'objectif du coach,
     * poids visé comme point de départ. Null : exercice chronométré.
     */
    _planFor(exerciseId: string): LoadPlan | null {
      if (!exerciseId || this.isTimed(exerciseId)) return null;
      const version = sessionsCacheVersion(this.sessions);
      const types = this._typeMap();
      if (this._suggestionCacheVersion !== version || rawOf(this._planTypes) !== types) {
        this._planCache = new Map();
        this._suggestionCacheVersion = version;
        this._planTypes = types;
      }
      const entry = this.currentEntries.find((e) => e.exerciseId === exerciseId);
      const t = entry?.target;
      const key = `${exerciseId}|${this.currentSession?.id}|${this.coachGoal}|${t?.reps}|${t?.rpe}|${t?.weightKg}`;
      if (this._planCache.has(key)) return this._planCache.get(key) ?? null;
      const ex = this.exercises.find((e) => e.id === exerciseId);
      // Nom ACTUEL du modèle (comme l'historique) ; type : référence du même modèle.
      const lastSessions = this._pastSessionsSorted().flatMap((s) => {
        const sets = s.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets);
        const type = types.get(s.id);
        return sets.length
          ? [
              {
                sessionId: s.id,
                startedAt: s.startedAt,
                name: type?.label ?? s.name,
                typeKey: type?.key,
                lightened: s.lightened,
                sets,
              },
            ]
          : [];
      });
      const preset = COACH_GOALS[this.coachGoal as CoachGoal];
      const plan = planNextLoad({
        lastSessions,
        range: repRangeFor(t?.reps, this.coachGoal as CoachGoal),
        targetRpe: t?.rpe ?? preset.targetRpe,
        equipment: ex?.equipment,
        incrementKg: ex?.incrementKg,
        plannedWeightKg: t?.weightKg,
        bodyweight: ex?.equipment === 'bodyweight',
        lowerBody: isLowerBodyLift(`${exerciseId} ${ex?.name ?? ''}`),
        typeKey: this._planTypeKey(),
        // Reprise après une pause : mesurée au début de la séance en cours (stable).
        now: this.currentSession?.startedAt ?? Date.now(),
      });
      this._planCache.set(key, plan);
      return plan;
    },

    /**
     * Plan du jour : celui de planNextLoad, adapté PAR-DESSUS au choix « Adapter la
     * séance ? » (adaptPlan : même charge, RPE −1, −10 %…). Null : exercice chronométré.
     */
    _adaptedPlan(exerciseId: string): LoadPlan | null {
      const plan = this._planFor(exerciseId);
      const choice = this.adaptChoice();
      const lib = this._coachLib;
      if (!plan || choice === 'normal' || !lib) return plan;
      const ref = lib.headSetOf(this._refTime(exerciseId)?.sets ?? []);
      return lib.adaptPlan(plan, choice, {
        incrementKg: this.exercises.find((e) => e.id === exerciseId)?.incrementKg ?? 2.5,
        referenceReps: ref?.weightKg === plan.referenceWeightKg ? ref?.reps : undefined,
      });
    },

    /**
     * Charge et reps proposées pour la prochaine série de travail (plan adapté).
     * Null sans référence ni poids visé : rien à proposer.
     */
    _planNow(exerciseId: string): { weightKg: number; reps: number; rpe: number } | null {
      const plan = this._adaptedPlan(exerciseId);
      if (!plan || plan.action === 'first') return null;
      const entry = this.currentEntries.find((e) => e.exerciseId === exerciseId);
      const today = loadSetsOf(entry?.sets ?? []);
      // Adapté AVANT de reprendre la charge d'une série du jour : jamais deux fois −10 %.
      const next = planForSetIndex(plan, today, today.length);
      return { weightKg: next.weightKg, reps: next.reps, rpe: plan.rpe };
    },

    /** Ligne « Proposé : … · Pourquoi ? » : exercice en charge avec référence ou poids visé. */
    hasPlan(exerciseId: string): boolean {
      return (this._planNow(exerciseId)?.weightKg ?? 0) > 0;
    },

    /** « 30 kg × 12 » (vide sans proposition). */
    planLabel(exerciseId: string): string {
      const p = this._planNow(exerciseId);
      return p ? `${loc(p.weightKg)} kg × ${p.reps}` : '';
    },

    /** « Cible : 30 kg × 12 @ RPE 8 » (encart avancé). */
    planTarget(exerciseId: string): string {
      const p = this._planNow(exerciseId);
      return p ? `Cible : ${loc(p.weightKg)} kg × ${p.reps} @ RPE ${loc(p.rpe)}` : '';
    },

    planReason(exerciseId: string): string {
      return this._planFor(exerciseId)?.reason ?? '';
    },

    planDetails(exerciseId: string): string[] {
      const plan = this._adaptedPlan(exerciseId);
      const details = [...(plan?.details ?? [])];
      const now = this._planNow(exerciseId);
      if (plan && now && now.weightKg !== plan.weightKg)
        details.push(`Série précédente du jour : on garde sa charge (${loc(now.weightKg)} kg).`);
      return details;
    },

    /** « Dernière fois : 26 × 17 · 26 × 17 (Pull B, 1 déc.) » (vide sans historique). */
    planRef(exerciseId: string): string {
      const ref = this._planFor(exerciseId)?.referenceLabel;
      return ref ? `Dernière fois : ${ref}` : '';
    },

    // ─── Objectifs de force et plateaux ──────────────────────

    /** Série de travail qui remplit un objectif : marqué atteint ; renvoie ses cartes de célébration. */
    _checkGoals(exerciseId: string, weightKg: number, reps: number): CelebrationDetail[] {
      const met = this._strengthGoals.filter(
        (g) => !g.achievedAt && g.exerciseId === exerciseId && setMeetsGoal(g, { weightKg, reps }),
      );
      if (met.length === 0) return [];
      const at = nowIso();
      this._strengthGoals = this._strengthGoals.map((g) =>
        met.includes(g) ? { ...g, achievedAt: at } : g,
      );
      void getDeps()
        .then((deps) => deps.storage.set(STORAGE_KEYS.STRENGTH_GOALS, this._strengthGoals))
        .catch((err: unknown) => notifyWriteFailed('l’objectif atteint', err));
      return met.map((g) => goalCelebration(goalLabel(g, this.exerciseName(exerciseId))));
    },

    /** Plateau sur l'exercice (séances terminées), null si aucun, masqué ou chronométré. */
    plateauFor(exerciseId: string): PlateauReport | null {
      if (!exerciseId || this.isTimed(exerciseId)) return null;
      if (isPlateauDismissed(this.plateauDismissed, exerciseId, Date.now())) return null;
      const version = sessionsCacheVersion(this.sessions);
      if (this._plateauCacheVersion !== version) {
        this._plateauCache = new Map();
        this._plateauCacheVersion = version;
      }
      if (!this._plateauCache.has(exerciseId)) {
        const ex = this.exercises.find((e) => e.id === exerciseId);
        const incrementKg = ex?.incrementKg;
        this._plateauCache.set(
          exerciseId,
          detectPlateau(this.sessions, exerciseId, {
            now: Date.now(),
            ...(incrementKg ? { incrementKg } : {}),
            equipment: ex?.equipment,
            lowerBody: isLowerBodyLift(`${exerciseId} ${ex?.name ?? ''}`),
          }),
        );
      }
      return this._plateauCache.get(exerciseId) ?? null;
    },

    /** « Plateau depuis 4 séances » (vide sans plateau). */
    plateauLabel(exerciseId: string): string {
      const p = this.plateauFor(exerciseId);
      return p ? `Plateau depuis ${p.sessions} séances` : '';
    },

    plateauSuggestions(exerciseId: string): PlateauReport['suggestions'] {
      return this.plateauFor(exerciseId)?.suggestions ?? [];
    },

    togglePlateau(exerciseId: string): void {
      this.plateauOpenFor = this.plateauOpenFor === exerciseId ? null : exerciseId;
    },

    async hidePlateau(exerciseId: string): Promise<void> {
      const previous = this.plateauDismissed;
      this.plateauDismissed = dismissPlateau(previous, exerciseId, Date.now());
      this.plateauOpenFor = null;
      hapticLight();
      try {
        const deps = await getDeps();
        await deps.storage.set(STORAGE_KEYS.PLATEAU_DISMISSED, this.plateauDismissed);
      } catch (err) {
        this.plateauDismissed = previous;
        notifyWriteFailed('le masquage de l’alerte', err);
      }
    },

    /** Piste « variante » : ouvre les alternatives (substitution existante). */
    plateauVariants(exerciseId: string): void {
      this.plateauOpenFor = null;
      if (this.substitutionFor !== exerciseId) this.openSubstitution(exerciseId);
    },

    // ─── La dernière fois ────────────────────────────────────

    /** Séries de travail de la dernière séance où l'exercice a été fait (hors séance en cours). */
    lastTime(exerciseId: string): LastPerformance<SetEntry> | null {
      const version = sessionsCacheVersion(this.sessions);
      if (this._lastCacheVersion !== version) {
        this._lastCache = new Map();
        this._lastCacheVersion = version;
      }
      const same = this._sameTemplateLast(exerciseId);
      if (same) return same.last;
      if (!this._lastCache.has(exerciseId)) {
        this._lastCache.set(
          exerciseId,
          lastPerformance(this.sessions, exerciseId, this.currentSession?.id),
        );
      }
      return this._lastCache.get(exerciseId) ?? null;
    },

    /**
     * « Dernière fois » dans le MÊME modèle que la séance en cours (retour bêta : le
     * skull crusher du Push ne reprend pas celui d'Épaules-bras). Undefined en séance
     * libre ou si l'exercice n'a jamais été fait dans ce modèle : on reprend alors la
     * dernière fois tout court. Même règle que le plan de charge (preferSessionType).
     * Index de tous les exercices en une passe, recalculé quand l'historique change.
     */
    _sameTemplateLast(exerciseId: string): LastAndReference<SetEntry> | undefined {
      const typeKey = this._planTypeKey();
      if (!typeKey) return undefined;
      const history = rawOf(this.sessions);
      const types = this._typeMap();
      const id = this.currentSession?.id;
      return records
        .get(`same:${typeKey}`, [history, types, id], () =>
          lastPerformanceIndex(history, (s) => s.id !== id && types.get(s.id)?.key === typeKey),
        )
        .get(exerciseId);
    },

    /**
     * « Dernière fois · 40×8 · 42,5×8 » ; faite dans une autre séance :
     * « Dernière fois (Push A, il y a 3 j) · 40×8 » (vide sans historique).
     */
    lastTimeLabel(exerciseId: string): string {
      const last = this.lastTime(exerciseId);
      if (!last) return '';
      const type = this._typeMap().get(last.sessionId);
      const cur = this.currentSession ? this._typeOf(this.currentSession).key : '';
      const where =
        type && cur && type.key !== cur
          ? ` (${type.label}, ${historyDateLabel(last.startedAt).toLocaleLowerCase('fr')})`
          : '';
      return `Dernière fois${where} · ${formatSetsShort(last.sets)}`;
    },

    // ─── Précédent (série n de la dernière fois) et feuille Historique ─────

    /**
     * Séries de travail de la dernière séance de l'exercice (hors séance en cours),
     * calculées une fois par exercice et par historique (séances BRUTES, cf. pr-index).
     */
    _previousSets(exerciseId: string): SetEntry[] {
      const history = rawOf(this.sessions);
      const excludeSessionId = this.currentSession?.id;
      const same = this._sameTemplateLast(exerciseId);
      if (same) return same.last.sets;
      return records.get(`prev:${exerciseId}`, [history, excludeSessionId], () =>
        previousSetsFor(history, exerciseId, { excludeSessionId }),
      );
    },

    /** « 80×8 » : série n (0 = 1re de travail) de la dernière fois ; vide s'il y en avait moins. */
    previousLabel(exerciseId: string, workIndex: number): string {
      const set = previousSetAt(this._previousSets(exerciseId), workIndex);
      return set ? formatSetShort(set) : '';
    },

    /** « Préc. 80×8 » dans la ligne de la série n déjà faite (vide sans précédent). */
    previousHint(exerciseId: string, workIndex: number): string {
      const label = this.previousLabel(exerciseId, workIndex);
      return label ? `Préc. ${label}` : '';
    },

    /** Raccourci « Précédent » de la saisie : série de travail avec un précédent. */
    draftPreviousShown(entry: SessionExerciseEntry): boolean {
      return !this.draftWarmup && this.draftPreviousLabel(entry) !== '';
    },

    /** « Précédent » de la prochaine série de travail. */
    draftPreviousLabel(entry: SessionExerciseEntry): string {
      return this.previousLabel(entry.exerciseId, workSetsOf(entry.sets).length);
    },

    /** Recopie la série correspondante de la dernière fois dans la saisie (sans valider). */
    usePrevious(entry: SessionExerciseEntry): void {
      const n = workSetsOf(entry.sets).length;
      const set = previousSetAt(this._previousSets(entry.exerciseId), n);
      if (!set) return;
      this.draftWarmup = false;
      if (this.isTimed(entry.exerciseId)) this._fillTimedDraft(entry.exerciseId, set);
      else {
        this.draft.weightKg = set.weightKg;
        this.draft.reps = set.reps;
      }
      hapticLight();
    },

    openHistory(exerciseId: string): void {
      this.exHistoryFor = exerciseId;
      this.exHistoryFilter = null;
      hapticLight();
    },

    // ─── Filtre par séance d'un exercice (feuille Historique, courbe) ─────

    /** Type de chaque séance de l'historique (mémoïsé ; nom ACTUEL du modèle). */
    _typeMap(): Map<string, SessionType> {
      const sessions = rawOf(this.sessions);
      const templates = rawOf(this.templates);
      return records.get('types', [sessions, templates], () => sessionTypeMap(sessions, templates));
    },

    /** Type d'une séance (aussi hors historique : séance en cours, séance passée en saisie). */
    _typeOf(session: WorkoutSession): SessionType {
      const templates = rawOf(this.templates);
      return (
        this._typeMap().get(session.id) ??
        sessionType(
          session,
          records.get('history:index', [templates], () => templateIndex(templates)),
        )
      );
    },

    /**
     * Séances passées où l'exercice a des séries de travail (séance en cours exclue) :
     * une seule lecture de l'historique pour les segments, la feuille et la courbe.
     */
    _exSessions(id: string): ExSession[] {
      const sessions = rawOf(this.sessions);
      const exclude = this.currentSession?.id;
      return records.get(`exs:${id}`, [sessions, exclude], () =>
        sessions.flatMap((s): ExSession[] => {
          const entries = s.entries;
          return s.id !== exclude &&
            entries.some((e) => e.exerciseId === id && workSetsOf(e.sets).length > 0)
            ? [
                {
                  id: s.id,
                  name: s.name,
                  templateId: s.templateId,
                  startedAt: s.startedAt,
                  entries,
                },
              ]
            : [];
        }),
      );
    },

    /** Segments « Toutes | Legs A · 12 | Legs B · 8 » de l'exercice. */
    _sessionFacets(id: string): Array<{ key: string; text: string }> {
      const list = this._exSessions(id);
      const templates = rawOf(this.templates);
      return records.get(`facets:${id}`, [list, templates], () => [
        { key: HISTORY_ALL, text: 'Toutes' },
        ...templateFacets(list, templates).map((f) => ({
          key: f.key,
          text: `${f.label} · ${f.count}`,
        })),
      ]);
    },

    /** Mémorise le choix pour cet exercice (partagé avec /progression). */
    _saveExSessionPref(id: string, key: string): void {
      this.exSessionPrefs = withExerciseSessionPref(this.exSessionPrefs, id, key);
      try {
        localStorage.setItem(
          STORAGE_KEYS.EXERCISE_SESSION_FILTER,
          JSON.stringify(this.exSessionPrefs),
        );
      } catch {
        /* stockage indisponible : choix gardé pour cette visite */
      }
    },

    /** Segments de la feuille (seulement si l'exercice a été fait dans 2 types au moins). */
    exSessionFacets(): Array<{ key: string; text: string }> {
      const id = this.exHistoryFor;
      const facets = id ? this._sessionFacets(id) : [];
      return facets.length > 2 ? facets : [];
    },

    /** Filtre de la feuille : choisi, sinon type de la séance en cours, sinon mémorisé. */
    _exHistoryKey(id: string): string {
      const facets = this._sessionFacets(id);
      const cur = this.currentSession ? this._typeOf(this.currentSession).key : '';
      const pick =
        this.exHistoryFilter ??
        (facets.some((f) => f.key === cur) ? cur : (this.exSessionPrefs[id] ?? HISTORY_ALL));
      return resolveSessionFilter(pick, facets);
    },

    exSessionPressed(key: string): string {
      const id = this.exHistoryFor;
      return id && this._exHistoryKey(id) === key ? 'true' : 'false';
    },

    setExSessionFilter(key: string): void {
      const id = this.exHistoryFor;
      if (!id) return;
      hapticLight();
      this.exHistoryFilter = key;
      this._saveExSessionPref(id, key);
    },

    historyAria(exerciseId: string): string {
      return `Historique de ${this.exerciseName(exerciseId)}`;
    },

    exHistoryEmpty(): boolean {
      return (this.exHistory?.rows.length ?? 0) === 0;
    },

    closeHistory(): void {
      this.exHistoryFor = null;
    },

    /** Bilan de l'exercice de la feuille ouverte (mémoïsé, séances brutes). */
    _exHistory(exerciseId: string): ExerciseHistory<SetEntry> {
      const list = this._exSessions(exerciseId);
      const templates = rawOf(this.templates);
      const key = this._exHistoryKey(exerciseId);
      const types = this._typeMap();
      return records.get(`hist:${exerciseId}`, [list, key, types], () =>
        exerciseHistory(filterByTemplate(list, templates, key), exerciseId, {
          limit: 5,
          typeOf: (s) => types.get(s.id)!,
        }),
      );
    },

    /** Contenu formaté de la feuille « Historique » (null : fermée). */
    get exHistory(): HistoryView | null {
      const id = this.exHistoryFor;
      if (!id) return null;
      // Lu par plusieurs liaisons : formaté une fois par exercice et par historique
      // (et par jour : « Aujourd'hui », « Hier » sont relatifs).
      const deps = [
        rawOf(this.sessions),
        this.currentSession?.id,
        rawOf(this.exercises),
        localDayKey(),
        rawOf(this.templates),
        this._exHistoryKey(id),
      ];
      return records.get(`view:${id}`, deps, () => this._exHistoryView(id));
    },

    _exHistoryView(id: string): HistoryView {
      const h = this._exHistory(id);
      const kg = (v: number): string =>
        `${v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} kg`;
      // « Push A · 12 nov. » : séance du record (« · allégée » en Forme basse).
      const ref = (r: { startedAt: string; sessionId?: string; typeLabel?: string }): string =>
        sessionRefLabel(
          { label: r.typeLabel ?? '' },
          r.startedAt,
          undefined,
          rawOf(this.sessions).find((s) => s.id === r.sessionId)?.lightened,
        );
      const stats: Array<{ label: string; value: string; sub: string }> = [];
      if (h.best) {
        const e1 = h.best.e1rmKg > 0 ? `e1RM ${kg(h.best.e1rmKg)} · ` : '';
        stats.push({
          label: 'Meilleure série',
          value: formatSetShort(h.best.set),
          sub: e1 + ref(h.best),
        });
      }
      if (h.heaviest) {
        stats.push({
          label: 'Plus lourd',
          value: kg(h.heaviest.set.weightKg),
          sub: ref(h.heaviest),
        });
      }
      if (h.bestVolume) {
        stats.push({
          label: 'Meilleur volume',
          value: kg(Math.round(h.bestVolume.volumeKg)),
          sub: ref(h.bestVolume),
        });
      }
      const TREND = {
        up: ['↑', 'text-kinetic-neon', 'En hausse'],
        down: ['↓', 'text-kinetic-electric', 'En baisse'],
        same: ['=', 'text-gray-500', 'Stable'],
      } as const;
      const rows = h.recent.map((r) => {
        const [trend, cls, aria] = r.trend ? TREND[r.trend] : ['', '', ''];
        const warm = r.warmups > 0 ? ` · +${plural(r.warmups, 'échauffement')}` : '';
        return {
          id: r.sessionId,
          type: r.typeLabel ?? '',
          date: historyDateLabel(r.startedAt),
          sets: r.label + warm,
          trend,
          cls,
          role: aria ? ('img' as const) : null,
          aria: aria ? `${aria} par rapport à la séance d’avant` : null,
          notes: r.notes.map((n) => `${n.warmup ? 'É' : 'S'}${n.setNumber} · ${n.text}`),
        };
      });
      return { title: `Historique · ${this.exerciseName(id)}`, stats, rows };
    },

    /**
     * Référence des charges : dernière séance NON allégée avec l'exercice (sinon la
     * dernière). Une séance « Forme basse » ne sert jamais de base à la suivante.
     */
    _refTime(exerciseId: string): LastPerformance<SetEntry> | null {
      const same = this._sameTemplateLast(exerciseId);
      if (same) return same.ref ?? same.last;
      this.lastTime(exerciseId); // remet le cache à jour si les séances ont changé
      const key = `ref:${exerciseId}`;
      if (!this._lastCache.has(key)) {
        this._lastCache.set(
          key,
          referencePerformance(this.sessions, exerciseId, this.currentSession?.id),
        );
      }
      return this._lastCache.get(key) ?? null;
    },

    /**
     * Série de la dernière fois qui correspond à la prochaine série de travail, adaptée au
     * choix « Adapter la séance ? » comme le plan (adaptPlan). Séance allégée : la série
     * de référence (non allégée), −10 % — comme le pré-remplissage, « Même chose » ne
     * propose jamais la charge pleine.
     */
    _sameAsLast(entry: SessionExerciseEntry): SetEntry | null {
      const id = entry.exerciseId;
      const n = workSetsOf(entry.sets).length;
      const choice = this.adaptChoice();
      const from = choice === 'alleger_10' ? this._refTime(id) : this.lastTime(id);
      const set = from ? matchingLastSet(from.sets, n) : null;
      if (!set || choice === 'normal') return set;
      const inc = this.exercises.find((e) => e.id === id)?.incrementKg ?? 2.5;
      const plan = this._planFor(id);
      const lib = this._coachLib;
      // Exercice chronométré (pas de plan) : seule la charge est allégée.
      if (!plan || !lib) return choice === 'alleger_10' ? lightenSet(set, inc) : set;
      const p = lib.adaptPlan({ ...plan, weightKg: set.weightKg, reps: set.reps }, choice, {
        incrementKg: inc,
      });
      return { ...set, weightKg: p.weightKg, reps: p.reps };
    },

    /** « 42,5×8 » pour le bouton « Même chose » (vide sans historique). */
    sameAsLastLabel(entry: SessionExerciseEntry): string {
      const set = this._sameAsLast(entry);
      return set ? formatSetShort(set) : '';
    },

    /** Valide en un geste la série correspondante de la dernière fois. */
    repeatLast(entry: SessionExerciseEntry): void {
      const set = this._sameAsLast(entry);
      if (!set) return;
      this.draftWarmup = false;
      this.draft.weightKg = set.weightKg;
      if (this.isTimed(entry.exerciseId)) this._fillTimedDraft(entry.exerciseId, set);
      else this.draft.reps = set.reps;
      this.addSet(entry.exerciseId);
    },

    /**
     * Pré-remplit charge et reps quand on arrive sur une nouvelle série de travail
     * (autre exercice, série validée). Rien sans historique : la saisie précédente reste.
     */
    _syncDraft(): void {
      const entry = this.currentEntries.find((e) => this.isActiveEntry(e.exerciseId));
      if (!entry || this.draftWarmup) return;
      const n = workSetsOf(entry.sets).length;
      const key = `${this.currentSession?.id}:${entry.exerciseId}:${n}`;
      if (key === this._draftKey) return;
      this._draftKey = key;
      if (this.isTimed(entry.exerciseId)) {
        if (this.stopwatch && this.stopwatch.exerciseId !== entry.exerciseId) this.stopwatch = null;
        const last = this._sameAsLast(entry);
        if (last && isTimedSet(last)) this._fillTimedDraft(entry.exerciseId, last);
        else this._fillTimedDraft(entry.exerciseId, null);
        return;
      }
      // Plan de charge (historique, fourchette, poids visé comme point de départ).
      const target = this._planNow(entry.exerciseId);
      if (target) {
        this.draft.weightKg = target.weightKg;
        this.draft.reps = target.reps;
      }
      this._draftFill = `${this.draft.weightKg}:${this.draft.reps}`;
    },

    /** Pré-remplit durée, distance et charge (série de la dernière fois, ou vide). */
    _fillTimedDraft(exerciseId: string, set: SetEntry | null): void {
      const ex = this.exercises.find((e) => e.id === exerciseId) ?? { id: exerciseId };
      const dist = Number(set?.distanceM) || 0;
      this.draftDistUnit = dist >= 1000 ? 'km' : dist > 0 ? 'm' : defaultDistanceUnit(ex);
      this.draft.duration =
        Number(set?.durationSec) > 0 ? formatDuration(Number(set!.durationSec)) : '';
      this.draft.distance = distanceInputValue(dist, this.draftDistUnit);
      this.draft.weightKg = Number(set?.weightKg) || 0;
    },

    // ─── Échauffement ────────────────────────────────────────

    warmupSets(entry: SessionExerciseEntry): SetEntry[] {
      return warmupSetsOf(entry.sets);
    },

    workSets(entry: SessionExerciseEntry): SetEntry[] {
      return workSetsOf(entry.sets);
    },

    workSetCount(entry: SessionExerciseEntry): number {
      return workSetsOf(entry.sets).length;
    },

    /** « #2 » pour une série de travail, « É » pour un échauffement (historique). */
    setTag(entry: SessionExerciseEntry, set: SetEntry): string {
      if (isWarmupSet(set)) return 'É';
      return `#${workSetsOf(entry.sets).filter((s) => s.setIndex <= set.setIndex).length}`;
    },

    /** « Série 3 », ou « Échauffement » quand la prochaine série en est un. */
    draftTitle(entry: SessionExerciseEntry): string {
      if (this.draftWarmup) return 'Échauffement';
      const n = `Série ${workSetsOf(entry.sets).length + 1}`;
      return this.draftIntensity ? `${n} · ${intensityLabel(this.draftIntensity)}` : n;
    },

    /** Bascule la prochaine série entre échauffement et travail. */
    toggleDraftWarmup(): void {
      this.draftWarmup = !this.draftWarmup;
      if (this.draftWarmup) this.draftIntensity = null;
      this._draftKey = '';
      this._syncDraft();
      hapticLight();
    },

    /** Libellé de la bascule : dit clairement ce que sera la prochaine série saisie. */
    get draftWarmupLabel(): string {
      return this.draftWarmup ? 'Saisie : échauffement ✓' : 'Saisir un échauffement';
    },

    /** Technique de la prochaine série : aucune → dégressive → rest-pause → aucune. */
    cycleDraftIntensity(): void {
      this.draftIntensity = nextIntensityKind(this.draftIntensity);
      if (this.draftIntensity) this.draftWarmup = false;
      hapticLight();
    },

    get draftIntensityLabel(): string {
      return this.draftIntensity
        ? `Technique : ${intensityLabel(this.draftIntensity).toLowerCase()} ✓`
        : 'Technique';
    },

    /** « Dégr. » / « RP » à côté d'une série dégressive ou rest-pause (vide sinon). */
    intensityTag(set: SetEntry): string {
      const k = intensityKindOf(set);
      return k === 'drop' ? 'Dégr.' : k === 'rest-pause' ? 'RP' : '';
    },

    /** « Générer la montée » : avant la première série, et pas au poids du corps. */
    canAddWarmup(entry: SessionExerciseEntry): boolean {
      if (entry.sets.length > 0 || this.isTimed(entry.exerciseId)) return false;
      return this.exercises.find((e) => e.id === entry.exerciseId)?.equipment !== 'bodyweight';
    },

    /**
     * Génère l'échauffement pour la charge de travail saisie : barre seule ×10,
     * 40 % ×8, 60 % ×5, 80 % ×3, arrondis aux disques disponibles (calculateur
     * de disques) ; sans barre, au pas de charge de l'exercice.
     */
    addWarmups(exerciseId: string): void {
      if (!this.currentSession) return;
      const ex = this.exercises.find((e) => e.id === exerciseId);
      const ramp = warmupRamp({
        workKg: Number(this.draft.weightKg) || 0,
        barbell: ex?.equipment === 'barbell',
        ...(this._plates?.barKg ? { barKg: this._plates.barKg } : {}),
        ...(this._plates?.enabledPlates?.length ? { plates: this._plates.enabledPlates } : {}),
        ...(ex?.incrementKg ? { incrementKg: ex.incrementKg } : {}),
      });
      if (ramp.length === 0) {
        notify('info', 'Charge trop légère pour un échauffement.');
        return;
      }
      const at = nowIso();
      const warmups: SetEntry[] = ramp.map((w) => ({
        setIndex: 0,
        reps: w.reps,
        weightKg: w.weightKg,
        rpe: 6,
        performedAt: at,
        kind: 'warmup',
      }));
      this._updateSets(exerciseId, (sets) => [...warmups, ...workSetsOf(sets)]);
      hapticLight();
    },

    /** Corrige la charge ou les reps d'un échauffement. */
    editWarmup(
      exerciseId: string,
      setIndex: number,
      field: 'weightKg' | 'reps',
      raw: string,
    ): void {
      const v = Number(raw);
      if (!Number.isFinite(v) || v < 0 || (field === 'reps' && v < 1)) return;
      this._updateSets(exerciseId, (sets) =>
        sets.map((s) =>
          s.setIndex === setIndex && isWarmupSet(s)
            ? { ...s, [field]: field === 'reps' ? Math.round(v) : v }
            : s,
        ),
      );
    },

    removeWarmup(exerciseId: string, setIndex: number): void {
      this._updateSets(exerciseId, (sets) =>
        sets.filter((s) => !(s.setIndex === setIndex && isWarmupSet(s))),
      );
    },

    /** Seul chemin de modification des séries hors saisie : séance remplacée (donc enregistrée). */
    _updateSets(exerciseId: string, fn: (sets: readonly SetEntry[]) => SetEntry[]): void {
      if (!this.currentSession) return;
      this.currentSession = {
        ...this.currentSession,
        entries: this.currentSession.entries.map((e) =>
          e.exerciseId === exerciseId ? { ...e, sets: orderSets(fn(e.sets)) } : e,
        ),
      };
    },

    /** Durée de repos recommandée selon le dernier RPE du draft. */
    smartRestSec(): number {
      return suggestedRestSec(Number(this.draft.rpe) || 8);
    },

    async exportJson(): Promise<void> {
      try {
        await exportAsJson(this.sessions, this.exercises);
      } catch (err) {
        console.error('[seances] exportJson failed:', err);
        notify('error', 'Échec export JSON. Réessaie.');
      }
    },

    async exportCsv(): Promise<void> {
      try {
        await exportAsCsv(this.sessions, this.exercises);
      } catch (err) {
        console.error('[seances] exportCsv failed:', err);
        notify('error', 'Échec export CSV. Réessaie.');
      }
    },

    // ─── Détails / suppression d'une séance ─────────────────────────────────

    expandedSessionId: null as string | null,
    confirmDeleteId: null as string | null,
    deletingSession: false,

    // ─── Historique complet : filtre par modèle, sections par mois ou par modèle ──

    /** Type de séance affiché (`HISTORY_ALL` : toutes), mémorisé sur l'appareil. */
    historyFilter: HISTORY_ALL as string,
    /** Sections de la liste : par mois (« Novembre 2026 ») ou par modèle. */
    historyGroup: 'date' as HistoryGrouping,
    /** Séances rendues (rendu progressif : la suite en approchant du bas). */
    historyShown: HISTORY_PAGE,

    /** Filtres « Tous · 87 », « Push A · 24 »… (modèles présents, par fréquence). */
    historyFacets(): Array<{ key: string; text: string }> {
      const sessions = rawOf(this.sessions);
      const templates = rawOf(this.templates);
      return records.get('history:facets', [sessions, templates], () => [
        { key: HISTORY_ALL, text: `Tous · ${sessions.length}` },
        ...templateFacets(sessions, templates).map((f) => ({
          key: f.key,
          text: `${f.label} · ${f.count}`,
        })),
      ]);
    },

    /** Filtre appliqué : celui mémorisé, ou « Tous » s'il n'a plus de séance. */
    historyFilterKey(): string {
      const key = this.historyFilter;
      return this.historyFacets().some((f) => f.key === key) ? key : HISTORY_ALL;
    },

    historyFilterPressed(key: string): string {
      return this.historyFilterKey() === key ? 'true' : 'false';
    },

    setHistoryFilter(key: string): void {
      if (key === this.historyFilterKey()) return;
      hapticLight();
      this.historyFilter = key;
      this.historyShown = HISTORY_PAGE;
      this._saveHistoryPrefs();
    },

    /** Regroupement choisi (liste) : « Par date » ou « Par modèle ». */
    showHistoryBy(group: HistoryGrouping): void {
      this.historyGroup = group;
      this.historyShown = HISTORY_PAGE;
      this.setHistoryView('list');
      this._saveHistoryPrefs();
    },

    historyByPressed(group: HistoryGrouping): string {
      return this.historyView === 'list' && this.historyGroup === group ? 'true' : 'false';
    },

    _saveHistoryPrefs(): void {
      try {
        localStorage.setItem(
          STORAGE_KEYS.HISTORY_PREFS,
          JSON.stringify({ filter: this.historyFilter, group: this.historyGroup }),
        );
      } catch {
        /* stockage indisponible : choix gardé pour cette visite */
      }
    },

    // ─── Évolution du modèle filtré : force, volume, reps, RPE ──────────────

    tplMetric: 'strength' as TemplateMetric,
    tplPeriod: 'all' as TemplatePeriod,
    tplMetrics: [
      { key: 'strength', label: 'Force' },
      { key: 'volume', label: 'Volume' },
      { key: 'reps', label: 'Reps' },
      { key: 'rpe', label: 'RPE' },
    ] as const,
    tplPeriods: [
      { key: '3m', label: '3 mois' },
      { key: '6m', label: '6 mois' },
      { key: '12m', label: '1 an' },
      { key: 'all', label: 'Tout' },
    ] as const,

    /** Carte affichée quand l'historique est filtré sur un modèle. */
    tplShown(): boolean {
      return this.historyFilterKey() !== HISTORY_ALL;
    },

    _tplData() {
      const list = this.historyFiltered();
      const period = this.tplPeriod;
      return records.get('tpl:progress', [list, period], () => templateProgress(list, period));
    },

    tplTitle(): string {
      const f = this.historyFacets().find((x) => x.key === this.historyFilterKey());
      return f ? `Évolution · ${f.text.replace(/ · \d+$/, '')}` : 'Évolution';
    },

    setTplMetric(key: TemplateMetric): void {
      this.tplMetric = key;
      hapticLight();
    },

    tplMetricPressed(key: string): string {
      return this.tplMetric === key ? 'true' : 'false';
    },

    setTplPeriod(key: TemplatePeriod): void {
      this.tplPeriod = key;
      hapticLight();
    },

    tplPeriodPressed(key: string): string {
      return this.tplPeriod === key ? 'true' : 'false';
    },

    /** « +12 % », « +0,4 » (RPE, points), « — » sous 2 séances. */
    tplHeadline(): string {
      const sum = templateSummary(this._tplData().points, this.tplMetric);
      if (!sum) return '—';
      const v = sum.delta;
      const n = `${v > 0 ? '+' : v < 0 ? '−' : ''}${String(Math.abs(v)).replace('.', ',')}`;
      return this.tplMetric === 'rpe' ? n : `${n} %`;
    },

    /** Couleur du bilan : progrès en vert, recul en rouge (RPE : neutre). */
    tplTrend(): string {
      const sum = templateSummary(this._tplData().points, this.tplMetric);
      if (!sum || this.tplMetric === 'rpe' || Math.abs(sum.delta) < 1) return 'text-gray-400';
      return sum.delta > 0 ? 'text-kinetic-teal' : 'text-kinetic-electric';
    },

    tplNote(): string {
      const sum = templateSummary(this._tplData().points, this.tplMetric);
      if (!sum) return 'Encore une séance de ce modèle sur la période pour voir ton évolution.';
      const what = {
        strength: 'Force estimée (e1RM) à exercices égaux',
        volume: 'Volume (kg × reps)',
        reps: 'Répétitions totales',
        rpe: 'RPE moyen (plus bas à charge égale = plus facile)',
      }[this.tplMetric];
      const span =
        sum.span > 1
          ? `${sum.span} dernières séances vs ${sum.span} premières`
          : 'dernière séance vs première';
      return `${what} : ${span}, sur ${sum.count} séances.`;
    },

    _tplChart() {
      const points = this._tplData().points;
      const metric = this.tplMetric;
      return records.get('tpl:chart', [points, metric], () => {
        const unit = (v: number): string => {
          const n = loc(String(Math.round(v * 10) / 10));
          if (metric === 'strength') return `${v > 0 ? '+' : ''}${n} %`;
          if (metric === 'volume') return `${loc(String(Math.round(v)))} kg`;
          return metric === 'rpe' ? `RPE ${n}` : `${n} reps`;
        };
        const pts = points.flatMap((p) => {
          const y = metricValue(p, metric);
          return y === null
            ? []
            : [
                {
                  x: Date.parse(p.startedAt),
                  y,
                  label: `${this.dateDay(p.startedAt)} ${this.dateMonth(p.startedAt)}`,
                  value: unit(y),
                },
              ];
        });
        const tick = (v: number): string =>
          metric === 'volume' && v >= 1000
            ? `${loc(String(Math.round(v / 100) / 10))} t`
            : loc(String(Math.round(v * 10) / 10));
        return lineChart(pts, tick);
      });
    },

    tplSvg(): string {
      return this._tplChart().svg;
    },

    tplScrub() {
      return this._tplChart().scrub;
    },

    /** « Développé couché · 60 × 8 → 67,5 × 8 · +12 % » (2 séances au moins). */
    tplExercises(): Array<{ id: string; name: string; text: string; cls: string }> {
      const set = (s: { weightKg: number; reps: number }): string =>
        s.weightKg > 0 ? `${loc(String(s.weightKg))} × ${s.reps}` : `${s.reps} reps`;
      return this._tplData().exercises.map((e) => ({
        id: e.exerciseId,
        name: this.exerciseName(e.exerciseId),
        text: `${set(e.first)} → ${set(e.last)} · ${e.deltaPct > 0 ? '+' : e.deltaPct < 0 ? '−' : ''}${loc(String(Math.abs(e.deltaPct)))} %`,
        cls:
          e.deltaPct >= 1
            ? 'text-kinetic-teal'
            : e.deltaPct <= -1
              ? 'text-kinetic-electric'
              : 'text-gray-400',
      }));
    },

    /** Menu d'un modèle › « Évolution » : historique filtré sur lui, carte à l'écran. */
    showTemplateProgress(templateId: string): void {
      this.showTemplates = false;
      this.historyFilter = `t:${templateId}`;
      this.historyShown = HISTORY_PAGE;
      this._saveHistoryPrefs();
      if (!this.tplShown()) {
        notify('info', 'Aucune séance faite avec ce modèle pour l’instant.');
        return;
      }
      _afterShow(() => {
        document.getElementById('template-progress')?.scrollIntoView({
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
          block: 'start',
        });
      });
    },

    /** Séances du filtre, de la plus récente à la plus ancienne (liste et calendrier). */
    historyFiltered(): WorkoutSession[] {
      const sessions = rawOf(this.sessions);
      const templates = rawOf(this.templates);
      const key = this.historyFilterKey();
      return records.get('history:filtered', [sessions, templates, key], () =>
        newestFirst(filterByTemplate(sessions, templates, key)),
      );
    },

    /** Toutes les sections du filtre (non tronquées). */
    _historySections(): HistorySection[] {
      const list = this.historyFiltered();
      const templates = rawOf(this.templates);
      const group = this.historyGroup;
      const today = localDayKey();
      return records.get('history:sections', [list, templates, group, today], () =>
        group === 'template'
          ? groupByTemplate(list, templates).map((g) => ({
              ...g,
              meta: `· ${plural(g.count, 'séance')} · ${historyDateLabel(g.lastAt)}`,
            }))
          : groupByMonth(list).map((g) => ({ ...g, meta: `· ${plural(g.count, 'séance')}` })),
      );
    },

    /**
     * Sections affichées : les `historyShown` premières séances, plus la séance
     * passée en cours de saisie en tête (ouverte en modification).
     */
    historySections(): HistorySection[] {
      const all = this._historySections();
      const draft = this.editingIsNew ? this.editingSession : null;
      return records.get('history:shown', [all, this.historyShown, draft], () => {
        const shown = takeFromGroups(all, this.historyShown);
        return draft
          ? [
              { key: 'draft', label: 'Séance passée', meta: '· À enregistrer', sessions: [draft] },
              ...shown,
            ]
          : shown;
      });
    },

    /** Séances de l'historique (filtre appliqué), séance passée en saisie en tête. */
    visibleSessions(): WorkoutSession[] {
      const list = this.historyFiltered();
      const draft = this.editingIsNew ? this.editingSession : null;
      return draft ? [draft, ...list] : list;
    },

    historyHasMore(): boolean {
      return this.historyFiltered().length > this.historyShown;
    },

    showMoreHistory(): void {
      this.historyShown += HISTORY_PAGE;
    },

    /** Charge la suite de l'historique quand son bas approche de l'écran. */
    _observeHistoryEnd(): void {
      if (historyIo || typeof IntersectionObserver === 'undefined') return;
      const el = document.getElementById('seances-history-more');
      if (!el) return;
      const io = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting) || !this.historyHasMore()) return;
          this.showMoreHistory();
          // Toujours visible après l'ajout (grand écran) : nouvelle mesure.
          requestAnimationFrame(() => {
            io.unobserve(el);
            io.observe(el);
          });
        },
        { rootMargin: '600px 0px' },
      );
      io.observe(el);
      historyIo = io;
    },

    /** Modèle de la séance (« Push A », « Libre »…), pastille de chaque ligne. */
    sessionTypeLabel(session: WorkoutSession): string {
      return this._typeOf(session).label;
    },

    /** Historique vide (aucune séance, aucune séance passée en cours de saisie). */
    historyEmpty(): boolean {
      return this.sessions.length === 0 && !this.editingIsNew;
    },

    historyListShown(): boolean {
      return !this.historyEmpty() && this.historyView === 'list';
    },

    /** Historique en liste ou en calendrier du mois (chargé à la demande). */
    historyView: 'list' as 'list' | 'calendar',
    calendarReady: false,
    calendarError: false,

    setHistoryView(view: 'list' | 'calendar'): void {
      this.historyView = view;
      if (view !== 'calendar' || this.calendarReady) return;
      this.calendarError = false;
      loadTrainingCalendar().then(
        () => {
          this.calendarReady = true;
        },
        (err: unknown) => {
          console.warn('[seances] calendrier indisponible :', err);
          this.calendarError = true;
        },
      );
    },
    historyViewPressed(view: 'list' | 'calendar'): string {
      return this.historyView === view ? 'true' : 'false';
    },
    /** Depuis le calendrier : ouvre la séance dépliée dans la liste. */
    showSessionInList(id: string): void {
      if (this.expandedSessionId !== id) this.toggleSessionDetail(id);
      this._revealHistorySession(id);
    },

    /**
     * Amène une séance de l'historique à l'écran : liste affichée, filtre levé
     * s'il la cache, rendu progressif étendu jusqu'à elle, puis défilement.
     */
    _revealHistorySession(id: string): void {
      if (!this.historyFiltered().some((s) => s.id === id)) {
        this.historyFilter = HISTORY_ALL;
        this._saveHistoryPrefs();
      }
      const rank = this._historySections()
        .flatMap((g) => g.sessions)
        .findIndex((s) => s.id === id);
      if (rank >= this.historyShown) this.historyShown = rank + 1;
      this.historyView = 'list';
      _afterShow(() => {
        document.getElementById(`history-${id}`)?.scrollIntoView({
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
          block: 'start',
        });
      });
    },

    /**
     * Lien direct « /seances?seance=<id> » (Records, Progression) : séance dépliée
     * dans l'historique, puis paramètre retiré de l'adresse. Id inconnu : simple avis.
     */
    _openLinkedSession(): void {
      const id = new URLSearchParams(window.location?.search ?? '').get('seance');
      if (!id) return;
      window.history.replaceState(window.history.state, '', '/seances');
      if (!this.sessions.some((s) => s.id === id)) {
        notify('info', 'Séance introuvable');
        return;
      }
      this.expandedSessionId = id;
      this._revealHistorySession(id);
    },

    /** Bascule l'affichage détaillé d'une séance dans l'historique. */
    toggleSessionDetail(id: string): void {
      // La séance passée en cours de saisie reste ouverte (« Annuler » pour l'abandonner).
      if (this.editingIsNew && this.editingSession?.id === id) return;
      if (this.editingSession) this.cancelEditSession();
      this.expandedSessionId = this.expandedSessionId === id ? null : id;
    },

    /** Demande de confirmation avant suppression. */
    askDeleteSession(id: string): void {
      this.confirmDeleteId = id;
    },

    cancelDelete(): void {
      this.confirmDeleteId = null;
    },

    /** Supprime définitivement une séance et persiste. */
    async deleteSession(id: string): Promise<void> {
      if (this.deletingSession) return;
      this.deletingSession = true;
      try {
        const deps = await getDeps();
        const next = this.sessions.filter((s) => s.id !== id);
        await deleteSessionFromStorage(deps.storage, id);
        // Amis : la séance publiée est retirée (lib/friends/auto-publish.ts).
        window.dispatchEvent(
          new CustomEvent(STORAGE_KEYS.EVENT_SESSION_DELETED, { detail: { id } }),
        );
        this.sessions = next;
        this.confirmDeleteId = null;
        this.expandedSessionId = null;
        notify('success', 'Séance supprimée.');
      } catch (err) {
        console.error('[seances] deleteSession failed:', err);
        notify('error', 'Échec de la suppression.');
      } finally {
        this.deletingSession = false;
      }
    },

    // ─── Corriger / supprimer une série, modifier une séance passée ─────────
    // Séance en cours : la séance est remplacée (donc enregistrée, cf. _watchActiveSession).
    // Séance passée : on modifie un brouillon, enregistré d'un bloc (saveSession → synchro).

    setEditor: null as {
      scope: 'current' | 'history';
      exerciseId: string;
      setIndex: number;
      isNew: boolean;
    } | null,
    setForm: {
      weightKg: '',
      reps: '',
      rpe: '',
      note: '',
      warmup: false,
      intensity: null,
      timed: false,
      distanceOn: false,
      duration: '',
      distance: '',
    } as {
      weightKg: string | number;
      reps: string | number;
      rpe: string | number;
      note: string;
      warmup: boolean;
      /** Dégressive / rest-pause (séries en reps seulement). */
      intensity: IntensityKind | null;
      /** Série chronométrée : durée (m:ss) et distance (« 400 m », « 2,5 km ») au lieu des reps. */
      timed: boolean;
      distanceOn: boolean;
      duration: string;
      distance: string;
    },
    setFormError: '',
    /** Dernière série supprimée, pour « Annuler » (toast de la page). */
    undoSet: null as {
      scope: 'current' | 'history';
      sessionId: string;
      exerciseId: string;
      set: SetEntry;
    } | null,
    _undoTimer: null as ReturnType<typeof setTimeout> | null,
    /** Brouillon de la séance passée en cours de modification. */
    editingSession: null as WorkoutSession | null,
    /** Le brouillon est une séance passée ajoutée (pas encore dans l'historique). */
    editingIsNew: false,
    /** Exercice à ajouter au brouillon. */
    pastExerciseId: '',
    /** Feuille « Ajouter une séance passée ». */
    pastSheet: null as {
      date: string;
      time: string;
      duration: string | number;
      templateId: string;
      error: string;
    } | null,
    editName: '',
    editStart: '',
    savingEdit: false,

    _scopeSession(scope: 'current' | 'history'): WorkoutSession | null {
      return scope === 'current' ? this.currentSession : this.editingSession;
    },

    _setScopeSession(scope: 'current' | 'history', session: WorkoutSession): void {
      if (scope === 'current') this.currentSession = session;
      else this.editingSession = session;
    },

    _openSetEditor(
      scope: 'current' | 'history',
      exerciseId: string,
      setIndex: number,
      isNew = false,
    ): void {
      const entry = this._scopeSession(scope)?.entries.find((e) => e.exerciseId === exerciseId);
      const set = entry?.sets.find((s) => s.setIndex === setIndex);
      if (!set) return;
      // Virgule décimale à la française (« 62,5 ») : la saisie l'accepte aussi.
      const fr = (v: number): string => String(v).replace('.', ',');
      const timed = isTimedSet(set) || this.isTimed(exerciseId);
      this.setForm = {
        weightKg: fr(set.weightKg),
        reps: set.reps,
        rpe: fr(set.rpe),
        note: set.note ?? '',
        warmup: isWarmupSet(set),
        intensity: intensityKindOf(set),
        timed,
        distanceOn: timed && (this.isDistance(exerciseId) || Number(set.distanceM) > 0),
        duration: Number(set.durationSec) > 0 ? formatDuration(Number(set.durationSec)) : '',
        distance: Number(set.distanceM) > 0 ? formatDistance(Number(set.distanceM)) : '',
      };
      this.setFormError = '';
      this.setEditor = { scope, exerciseId, setIndex, isNew };
      hapticLight();
    },

    /** Toucher une série validée de la séance en cours. */
    openSetEditor(exerciseId: string, setIndex: number): void {
      this._openSetEditor('current', exerciseId, setIndex);
    },

    /** Toucher une série d'une séance passée (en mode « Modifier » seulement). */
    openPastSetEditor(sessionId: string, exerciseId: string, setIndex: number): void {
      if (this.editingSession?.id !== sessionId) return;
      this._openSetEditor('history', exerciseId, setIndex);
    },

    setEditorTitle(): string {
      const ed = this.setEditor;
      if (!ed) return '';
      const kind = ed.isNew ? 'Série ajoutée' : 'Modifier la série';
      return `${kind} · ${this.exerciseName(ed.exerciseId)}`;
    },

    setFormWork(): void {
      this.setForm.warmup = false;
    },

    setFormWarmup(): void {
      this.setForm.warmup = true;
    },

    cycleSetFormIntensity(): void {
      this.setForm.intensity = nextIntensityKind(this.setForm.intensity);
    },

    setFormIntensityLabel(): string {
      const k = this.setForm.intensity;
      return k ? `Technique : ${intensityLabel(k).toLowerCase()} ✓` : 'Technique : aucune';
    },

    /** Ferme sans enregistrer (une série oubliée tout juste ajoutée est retirée). */
    closeSetEditor(): void {
      const ed = this.setEditor;
      this.setEditor = null;
      if (!ed?.isNew) return;
      const session = this._scopeSession(ed.scope);
      if (session) {
        this._setScopeSession(ed.scope, removeSessionSet(session, ed.exerciseId, ed.setIndex));
      }
    },

    saveSetEditor(): void {
      const ed = this.setEditor;
      const session = ed ? this._scopeSession(ed.scope) : null;
      if (!ed || !session) return;
      // Champ vide = invalide (Number('') vaudrait 0) ; virgule décimale acceptée.
      const num = (v: string | number): number => {
        const t = String(v ?? '')
          .trim()
          .replace(',', '.');
        return t === '' ? Number.NaN : Number(t);
      };
      const timed = this.setForm.timed === true;
      const input = {
        weightKg:
          timed && String(this.setForm.weightKg).trim() === '' ? 0 : num(this.setForm.weightKg),
        reps: timed ? 0 : num(this.setForm.reps),
        rpe: num(this.setForm.rpe),
        note: String(this.setForm.note ?? ''),
        warmup: this.setForm.warmup === true,
        intensity: timed ? null : this.setForm.intensity,
        ...(timed
          ? {
              durationSec: parseDuration(this.setForm.duration),
              distanceM: this.setForm.distanceOn ? parseDistance(this.setForm.distance, 'm') : 0,
            }
          : {}),
      };
      const error = validateSetInput(input);
      if (error) {
        this.setFormError = error;
        return;
      }
      this._setScopeSession(ed.scope, updateSessionSet(session, ed.exerciseId, ed.setIndex, input));
      this.setEditor = null;
      hapticSuccess();
    },

    deleteEditedSet(): void {
      const ed = this.setEditor;
      const session = ed ? this._scopeSession(ed.scope) : null;
      if (!ed || !session) return;
      const set = session.entries
        .find((e) => e.exerciseId === ed.exerciseId)
        ?.sets.find((s) => s.setIndex === ed.setIndex);
      this._setScopeSession(ed.scope, removeSessionSet(session, ed.exerciseId, ed.setIndex));
      this.setEditor = null;
      hapticMedium();
      if (!set || ed.isNew) return;
      this._offerUndoSet(ed.scope, session.id, ed.exerciseId, set);
    },

    /** « Série supprimée · Annuler » pendant 6 s. */
    _offerUndoSet(
      scope: 'current' | 'history',
      sessionId: string,
      exerciseId: string,
      set: SetEntry,
    ): void {
      this.undoSet = { scope, sessionId, exerciseId, set: { ...set } };
      if (this._undoTimer) clearTimeout(this._undoTimer);
      this._undoTimer = setTimeout(() => {
        this.undoSet = null;
        this._undoTimer = null;
      }, 6000);
    },

    /** Série validée glissée vers la gauche (séance en cours) : supprimée, « Annuler » proposé. */
    swipeDeleteSet(exerciseId: string, setIndex: number): void {
      const session = this.currentSession;
      const set = session?.entries
        .find((e) => e.exerciseId === exerciseId)
        ?.sets.find((x) => x.setIndex === setIndex);
      if (!session || !set) return;
      if (this.setEditor) this.setEditor = null;
      this._setScopeSession('current', removeSessionSet(session, exerciseId, setIndex));
      hapticMedium();
      this._offerUndoSet('current', session.id, exerciseId, set);
    },

    /** « Série supprimée · Annuler » : la série revient à sa place. */
    undoDeleteSet(): void {
      const u = this.undoSet;
      this.undoSet = null;
      if (this._undoTimer) clearTimeout(this._undoTimer);
      this._undoTimer = null;
      const session = u ? this._scopeSession(u.scope) : null;
      if (!u || !session || session.id !== u.sessionId) return;
      if (!session.entries.some((e) => e.exerciseId === u.exerciseId)) return;
      this._setScopeSession(u.scope, insertSessionSet(session, u.exerciseId, u.set));
      hapticLight();
    },

    // ── Séance passée ──

    isEditingSession(id: string): boolean {
      return this.editingSession?.id === id;
    },

    /** Ligne de série de l'historique : atténuée si échauffement, touchable en modification. */
    pastSetClass(sessionId: string, set: SetEntry): string {
      const warm = isWarmupSet(set) ? 'opacity-50 ' : '';
      return this.editingSession?.id === sessionId
        ? `${warm}min-h-10 px-2 -mx-2 bg-kinetic-raised/60 active:bg-kinetic-raised`
        : warm;
    },

    /** Exercices affichés dans le détail : le brouillon si la séance est en modification. */
    detailEntries(session: WorkoutSession): readonly SessionExerciseEntry[] {
      return this.editingSession?.id === session.id ? this.editingSession.entries : session.entries;
    },

    startEditSession(id: string): void {
      const s = this.sessions.find((x) => x.id === id);
      if (!s) return;
      this.editingIsNew = false;
      this.editingSession = JSON.parse(JSON.stringify(s)) as WorkoutSession;
      this.editName = s.name;
      this.editStart = toLocalInputValue(s.startedAt);
      this.confirmDeleteId = null;
      this.expandedSessionId = id;
    },

    cancelEditSession(): void {
      if (this.editingIsNew) this.expandedSessionId = null;
      this.editingIsNew = false;
      this.editingSession = null;
      this.setEditor = null;
      if (this.undoSet?.scope === 'history') this.undoSet = null;
    },

    /** Ajoute une série oubliée (copie de la dernière) et ouvre son édition. */
    addPastSet(exerciseId: string): void {
      const session = this.editingSession;
      const entry = session?.entries.find((e) => e.exerciseId === exerciseId);
      if (!session || !entry) return;
      const set = forgottenSet(entry.sets, session.startedAt);
      this.editingSession = insertSessionSet(session, exerciseId, set as SetEntry);
      this._openSetEditor('history', exerciseId, entry.sets.length, true);
    },

    async saveEditedSession(): Promise<void> {
      const draft = this.editingSession;
      if (!draft || this.savingEdit) return;
      const isNew = this.editingIsNew;
      const warn = (message: string): void => {
        notify('warning', message);
      };
      const entries = normalizeSupersets(draft.entries.filter((e) => e.sets.length > 0));
      if (entries.length === 0) {
        warn(
          isNew
            ? 'Ajoute au moins un exercice et une série.'
            : 'Plus aucune série : supprime plutôt la séance.',
        );
        return;
      }
      let next: WorkoutSession = {
        ...draft,
        name: this.editName.trim().slice(0, 80) || draft.name,
        entries,
      };
      // Date et heure en heure locale : jamais dans le futur ni avant 2000.
      const start = this.editStart ? parseLocalDateTime(this.editStart) : null;
      const moved = !!start && start.getTime() !== Date.parse(draft.startedAt);
      if (this.editStart && !start) {
        warn('Date ou heure invalide.');
        return;
      }
      const timingError =
        start && isNew
          ? validatePastTiming(start, Number(draft.durationMin) || 1, new Date())
          : start && moved
            ? validatePastMove(
                start,
                Date.parse(draft.endedAt ?? '') - Date.parse(draft.startedAt),
                new Date(),
              )
            : null;
      if (timingError) {
        warn(timingError);
        return;
      }
      if (start && moved) next = retimeSession(next, start.toISOString());
      // Champs dérivés stockés : RPE moyen et calories recalculés.
      const avgRpe = workAvgRpe(next);
      const caloriesKcal = estimateStrengthWorkoutCaloriesKcal({
        durationMin: Number(next.durationMin) || 0,
        avgRpe,
        profile: this.userProfile,
      });
      const hadCalories = isNew || next.caloriesKcal != null;
      next = { ...next };
      delete next.avgRpe;
      delete next.caloriesKcal;
      if (avgRpe != null) next.avgRpe = avgRpe;
      if (hadCalories && caloriesKcal != null) next.caloriesKcal = caloriesKcal;
      this.savingEdit = true;
      try {
        const deps = await getDeps();
        await saveSession(deps.storage, next);
        // Insérée (séance passée, id neuf) ou remplacée à sa date : aucune autre séance touchée.
        this.sessions = upsertSessionByDate(this.sessions, next);
        // Caches « la dernière fois » / progression : la séance a pu changer sans changer la longueur.
        this._lastCacheVersion = '';
        this._suggestionCacheVersion = '';
        this.editingSession = null;
        this.editingIsNew = false;
        this.setEditor = null;
        if (this.undoSet?.scope === 'history') this.undoSet = null;
        hapticSuccess();
        // Séance passée enregistrée : suivie jusqu'à sa date (filtre, rendu progressif).
        if (isNew) this._revealHistorySession(next.id);
        notify(
          'success',
          isNew ? `Séance ajoutée au ${this.formatDateLong(next.startedAt)}.` : 'Séance modifiée.',
        );
        // Objectifs (remplacement par id), succès et progression se recalculent.
        window.dispatchEvent(
          new CustomEvent(STORAGE_KEYS.EVENT_SESSION_SAVED, { detail: { session: next } }),
        );
      } catch (err) {
        console.error('[seances] saveEditedSession failed:', err);
        notify('error', 'Échec de l’enregistrement. Réessaie.');
      } finally {
        this.savingEdit = false;
      }
    },

    // ── Ajouter une séance passée ──

    /** Feuille : date (aujourd'hui par défaut), heure de début, durée, modèle ou séance libre. */
    openPastSession(): void {
      const d = defaultPastTiming(new Date());
      this.pastSheet = {
        date: d.date,
        time: d.time,
        duration: d.durationMin,
        templateId: '',
        error: '',
      };
    },

    closePastSession(): void {
      this.pastSheet = null;
    },

    /** Bornes des champs date (« AAAA-MM-JJ ») et date-heure (« …THH:mm »), heure locale. */
    pastMaxDate(): string {
      return toLocalInputValue(new Date().toISOString()).slice(0, 10);
    },
    pastMaxDateTime(): string {
      return toLocalInputValue(new Date().toISOString());
    },

    /**
     * Crée le brouillon (id neuf) et l'ouvre en modification dans l'historique :
     * séries du modèle pré-remplies (charges de la dernière fois avant cette date).
     */
    createPastSession(): void {
      const f = this.pastSheet;
      if (!f) return;
      const start = localDateTime(f.date, f.time);
      const durationMin = Number(f.duration);
      const error = validatePastTiming(start, durationMin, new Date());
      if (error || !start) {
        f.error = error ?? 'Date ou heure invalide.';
        return;
      }
      const t = this.templates.find((x) => x.id === f.templateId);
      const entries = t
        ? normalizeSupersets(
            pastSessionEntries(t.exercises, rawOf(this.sessions), start, durationMin),
          )
        : [];
      const draft: WorkoutSession = buildPastSession({
        id: newId(),
        name: t ? t.name : defaultSessionName(start),
        ...(t ? { templateId: t.id } : {}),
        start,
        durationMin,
        entries,
      });
      this.cancelEditSession();
      this.editingSession = draft;
      this.editingIsNew = true;
      this.editName = draft.name;
      this.editStart = toLocalInputValue(draft.startedAt);
      this.pastExerciseId = '';
      this.confirmDeleteId = null;
      this.historyView = 'list';
      this.expandedSessionId = draft.id;
      this.pastSheet = null;
      hapticLight();
      _afterShow(() => {
        document
          .getElementById(`history-${draft.id}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    },

    /** Ajoute un exercice au brouillon avec une première série à corriger. */
    addPastExercise(): void {
      const session = this.editingSession;
      const id = this.pastExerciseId;
      this.pastExerciseId = '';
      if (!session || !id || session.entries.some((e) => e.exerciseId === id)) return;
      const start = new Date(session.startedAt);
      const [entry] = pastSessionEntries(
        [{ exerciseId: id, sets: 1, targetReps: 8, targetRpe: 8 }],
        rawOf(this.sessions),
        start,
        Number(session.durationMin) || 60,
      );
      if (!entry) return;
      this.editingSession = { ...session, entries: [...session.entries, entry] };
      this._openSetEditor('history', id, 0, true);
    },

    /** Retourne le nom de l'exercice à partir de son id. */
    exerciseNameOf(id: string): string {
      return this.exercises.find((e) => e.id === id)?.name ?? id;
    },

    /** e1RM Epley pour un set donné. */
    setE1rm(weightKg: number, reps: number): number {
      return Math.round(estimateE1rmKg(weightKg, reps) * 10) / 10;
    },

    /** Jour du mois (« 14 ») pour la pastille de date de l'historique. */
    dateDay(iso: string): string {
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? '' : String(d.getDate());
    },

    /** Mois abrégé (« nov. ») pour la pastille de date de l'historique. */
    dateMonth(iso: string): string {
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { month: 'short' });
    },

    /** Date au format long pour l'entête de détail. */
    formatDateLong(iso: string): string {
      try {
        return new Date(iso).toLocaleDateString('fr-FR', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        });
      } catch {
        return iso;
      }
    },

    /** Heure HH:mm. */
    formatTime(iso: string): string {
      try {
        const d = new Date(iso);
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      } catch {
        return '';
      }
    },

    // ─── Coach ────────────────────────────────────────────────────────────

    setCoachGoal(goal: CoachGoal): void {
      if (!isCoachGoal(goal)) return;
      this.coachGoal = goal;
      try {
        localStorage.setItem(STORAGE_KEYS.COACH_GOAL, goal);
      } catch (err) {
        // Quota dépassé / mode privé : on garde le choix en mémoire pour la
        // session, sans bloquer l'UI. Au pire, le goal repasse au défaut au reload.
        console.warn('[seances] setCoachGoal: localStorage unavailable', err);
      }
    },

    /**
     * Retourne un conseil de poids personnalisé selon l'objectif choisi.
     * Bases scientifiques :
     *  - Force       : Prilepin (1974), NSCA — 3–5 reps @ RPE 8–9
     *  - Hypertrophie: Schoenfeld (2010), Helms et al. (2018) — 6–12 reps @ RPE 7–9
     *  - Endurance   : ACSM (2009) — 15+ reps @ RPE 6–8
     */
    coachAdvice(exerciseId: string): {
      weightKg: number;
      reps: number;
      rpe: number;
      message: string;
      goalLabel: string;
      science: string;
    } | null {
      const plan = this._planFor(exerciseId);
      if (!plan) return null;
      const preset = COACH_GOALS[this.coachGoal as CoachGoal];
      const now = this._planNow(exerciseId);
      const base = { goalLabel: preset.label, science: preset.science };

      if (!now) {
        return {
          ...base,
          weightKg: 0,
          reps: plan.reps,
          rpe: plan.rpe,
          message: `Première séance. Commence léger (RPE 6–7) pour trouver ta charge, puis vise ${preset.rpeZone}.`,
        };
      }

      // Message : la valeur réellement proposée (celle du pré-remplissage et d'« Appliquer »).
      const aim = now.weightKg > 0 ? `${loc(now.weightKg)} kg × ${now.reps}` : `${now.reps} reps`;
      // Zone : fourchette réellement utilisée (celle du modèle prime sur l'objectif).
      const fromTemplate =
        (this.currentEntries.find((e) => e.exerciseId === exerciseId)?.target?.reps ?? 0) >= 1;
      const zone = fromTemplate
        ? `fourchette de ton modèle : ${plan.minReps}–${plan.maxReps} reps`
        : preset.rpeZone;
      const lightNote = this.adaptChoice() === 'normal' ? '' : ' Séance adaptée à ta demande.';
      const message = `${plan.reason.replace(/\.?$/, '.')}${lightNote} Vise ${aim} @ RPE ${loc(now.rpe)} (${zone}).`;

      return { ...base, ...now, message };
    },

    // ─── Progression ─────────────────────────────────────────

    /**
     * Segments par séance de la courbe (exercice fait dans 2 types au moins) : types
     * qui ont un point sur la courbe (séances au poids du corps seules exclues).
     */
    progressFacets(): Array<{ key: string; text: string }> {
      const id = this.progressExerciseId;
      const types = this._typeMap();
      const has = new Set(this._progressAll().map((p) => types.get(p.sessionId)?.key));
      const facets = id
        ? this._sessionFacets(id).filter((f) => f.key === HISTORY_ALL || has.has(f.key))
        : [];
      return facets.length > 2 ? facets : [];
    },

    /** Filtre de la courbe : celui mémorisé pour l'exercice, s'il y est encore. */
    progressFilterKey(): string {
      const id = this.progressExerciseId;
      return resolveSessionFilter(this.exSessionPrefs[id] ?? HISTORY_ALL, this.progressFacets());
    },

    progressFilterPressed(key: string): string {
      return this.progressFilterKey() === key ? 'true' : 'false';
    },

    setProgressFilter(key: string): void {
      if (!this.progressFacets().some((f) => f.key === key)) return; // « Autres » : rien
      hapticLight();
      this._saveExSessionPref(this.progressExerciseId, key);
    },

    /** Points de la courbe : le type choisi, ou toutes les séances. */
    progressPoints(): ProgressPoint[] {
      const key = this.progressFilterKey();
      const types = this._typeMap();
      const pts = this._progressAll();
      return key === HISTORY_ALL ? pts : pts.filter((p) => types.get(p.sessionId)?.key === key);
    },

    /** Points de toutes les séances (une passe par exercice, mesure et historique). */
    _progressAll(): ProgressPoint[] {
      const id = this.progressExerciseId;
      if (!id) return [];
      const list = this._exSessions(id);
      return records.get(`prog:${id}`, [list, this.progressMetric, rawOf(this.exercises)], () => {
        const points: ProgressPoint[] = [];
        const timed = this.isTimed(id);
        const byDistance = timed && this.isDistance(id);
        for (const session of list) {
          const found = entrySetsOf(session, id);
          // Exercice chronométré : meilleure durée (ou distance) ; sinon reps × charge seulement.
          const entry = { sets: timed ? workSetsOf(found) : loadSetsOf(found) };
          if (!entry.sets.length) continue;
          let y = 0;
          if (timed) {
            y = Math.max(
              0,
              ...entry.sets.map((s) => Number(byDistance ? s.distanceM : s.durationSec) || 0),
            );
          } else if (this.progressMetric === 'weight') {
            y = Math.max(...entry.sets.map((s) => s.weightKg));
          } else if (this.progressMetric === 'volume') {
            y = entry.sets.reduce((acc, s) => acc + s.weightKg * s.reps, 0);
          } else {
            for (const s of entry.sets) y = Math.max(y, estimateE1rmKg(s.weightKg, s.reps));
          }
          if (y > 0)
            points.push({
              x: Date.parse(session.startedAt),
              y,
              label: this.formatDate(session.startedAt),
              sessionId: session.id,
            });
        }
        return points.sort((a, b) => a.x - b.x);
      });
    },

    /** Courbes : une par type de séance sur « Toutes » (3 + « Autres »), sinon une seule. */
    _progressSeries(): TypeSeries<ProgressPoint>[] {
      const pts = this.progressPoints();
      return this.progressFilterKey() === HISTORY_ALL && this.progressFacets().length
        ? seriesByType(pts, this._typeMap())
        : [{ key: '', label: '', slot: 0, points: pts }];
    },

    /** Légende « ● Legs A ● Legs B » (plusieurs courbes seulement) ; « Autres » inactif. */
    progressLegend(): Array<{ key: string; label: string; dot: string; off: boolean }> {
      const series = this._progressSeries();
      return series.length > 1
        ? series.map((g) => ({
            key: g.key,
            label: g.label,
            dot: SERIES_CLS[g.slot]!.replace('text-', 'bg-'),
            off: g.slot > 2,
          }))
        : [];
    },

    progressMin(): number {
      const pts = this.progressPoints();
      return pts.length ? Math.min(...pts.map((p) => p.y)) : 0;
    },

    progressMax(): number {
      const pts = this.progressPoints();
      return pts.length ? Math.max(...pts.map((p) => p.y)) : 0;
    },

    /** Exercice de la courbe mesuré en durée ou distance (pas de choix e1RM/charge/volume). */
    progressIsTimed(): boolean {
      return !!this.progressExerciseId && this.isTimed(this.progressExerciseId);
    },

    progressRecordTitle(): string {
      if (this.progressIsTimed()) {
        return this.isDistance(this.progressExerciseId) ? 'Record (distance)' : 'Record (durée)';
      }
      if (this.progressMetric === 'volume') return 'Record (volume)';
      return this.progressMetric === 'weight' ? 'Record (charge max)' : 'Record (e1RM)';
    },

    /** Valeur seule (« 62,5 », « 1:30 », « 400 m ») ; l'unité kg est à part. */
    progressValueText(v: number): string {
      if (!this.progressIsTimed()) return (Number(v) || 0).toFixed(1);
      return this.isDistance(this.progressExerciseId) ? formatDistance(v) : formatDuration(v);
    },

    progressUnit(): string {
      return this.progressIsTimed() ? '' : 'kg';
    },

    /** Valeur avec unité : « 62.5 kg », « 1:30 », « 400 m ». */
    progressValueLabel(v: number): string {
      const unit = this.progressUnit();
      return unit ? `${this.progressValueText(v)} ${unit}` : this.progressValueText(v);
    },

    progressLastLabel(): string {
      return this.progressValueLabel(this.progressPoints().at(-1)?.y ?? 0);
    },

    // ─── Affichage des séries chronométrées et supersets (historique) ─────

    /** « Durée », « Distance » ou « kg × reps » (en-tête des séries faites). */
    setsColumnLabel(exerciseId: string): string {
      const m = this.measureOf(exerciseId);
      return m === 'time' ? 'Durée' : m === 'distance' ? 'Distance · durée' : 'kg × reps';
    },

    /** « · Durée » / « · Distance » sous le nom d'un exercice chronométré. */
    measureLabel(exerciseId: string): string {
      const m = this.measureOf(exerciseId);
      return m === 'time' ? ' · Durée' : m === 'distance' ? ' · Distance' : '';
    },

    /** Colonne de droite d'une série : e1RM, ou charge (« 20 », « — ») si chronométrée. */
    setSideValue(set: SetEntry): string {
      if (isTimedSet(set)) {
        const kg = Number(set.weightKg) || 0;
        return kg > 0 ? kg.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : '—';
      }
      return estimateE1rmKg(set.weightKg, set.reps).toFixed(0);
    },

    /** Historique : e1RM (« 85 kg »), ou charge d'une série chronométrée. */
    pastSetSide(set: SetEntry): string {
      if (isTimedSet(set)) return this.timedLoad(set) === '—' ? '' : this.timedLoad(set);
      return `${String(this.setE1rm(set.weightKg, set.reps)).replace('.', ',')} kg`;
    },

    /** « A1 · Développé couché » dans le détail d'une séance passée. */
    historyEntryTitle(session: WorkoutSession, entry: SessionExerciseEntry): string {
      const tag = supersetLabel(session.entries, entry.exerciseId);
      const name = this.exerciseNameOf(entry.exerciseId);
      return tag ? `${tag} · ${name}` : name;
    },

    /** « Superset A » (2 exercices) ou « Circuit A » (3) ; vide pour un exercice seul. */
    supersetTitle(block: SupersetBlock<SessionExerciseEntry>): string {
      if (!block.group) return '';
      return `${block.items.length >= 3 ? 'Circuit' : 'Superset'} ${block.letter}`;
    },

    progressSvg(): string {
      const pts = this.progressPoints();
      if (pts.length < 2) return '';
      // Style « Santé » iOS : courbe à l'accent, record en ambre (comme « Nouveau
      // Record »), quadrillage et libellés en currentColor (gris du conteneur,
      // donc lisibles en mode clair comme en sombre).
      const W = 320,
        H = 160,
        padL = 6,
        padR = 34, // colonne des valeurs à droite
        padT = 10,
        padB = 22; // ligne des dates en bas
      // Palette : courbe à l'accent (corail), record en ambre ; classes
      // Tailwind car x-svg retire les attributs style.
      const LINE_FILL = 'fill-kinetic-neon';
      const RECORD_FILL = 'fill-kinetic-gold';
      const minX = pts[0]!.x,
        maxX = pts.at(-1)!.x;
      const minY = this.progressMin(),
        maxY = this.progressMax();
      const dx = Math.max(1, maxX - minX),
        dy = Math.max(0.1, maxY - minY);
      const plotR = W - padR;
      const plotB = H - padB;
      const sx = (x: number) => padL + ((x - minX) / dx) * (plotR - padL);
      const sy = (y: number) => plotB - ((y - minY) / dy) * (plotB - padT);
      const path = (ps: typeof pts): string =>
        ps
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`)
          .join(' ');
      // « Toutes » : une courbe par type de séance (mêmes axes), sinon une seule.
      const series = this._progressSeries();
      const first = series[0]!.points;
      const area = `${path(first)} L ${sx(first.at(-1)!.x).toFixed(1)} ${plotB} L ${sx(first[0]!.x).toFixed(1)} ${plotB} Z`;
      const lines = series
        .map(
          (g) =>
            `<g class="${SERIES_CLS[g.slot]}"><path d="${path(g.points)}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"${SERIES_DASH[g.slot]}/></g>`,
        )
        .join('');
      const timedProgress = this.isTimed(this.progressExerciseId);
      const distProgress = timedProgress && this.isDistance(this.progressExerciseId);
      const fmt = (v: number) =>
        distProgress
          ? formatDistance(v)
          : timedProgress
            ? formatDuration(v)
            : v.toLocaleString('fr-FR', { maximumFractionDigits: 0 });
      const gridValues = maxY - minY < 0.5 ? [maxY] : [maxY, (maxY + minY) / 2, minY];
      const grid = gridValues
        .map((v) => {
          const y = sy(v).toFixed(1);
          return `<line x1="${padL}" x2="${plotR}" y1="${y}" y2="${y}" stroke="currentColor" stroke-opacity="0.28" stroke-width="1" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"/><text x="${W - 2}" y="${y}" fill="currentColor" font-size="11" text-anchor="end" dominant-baseline="middle">${fmt(v)}</text>`;
        })
        .join('');
      const firstLabel = pts[0]!.label;
      const lastLabel = pts.at(-1)!.label;
      const dates = `<text x="${padL}" y="${H - 4}" fill="currentColor" font-size="11">${firstLabel}</text><text x="${plotR}" y="${H - 4}" fill="currentColor" font-size="11" text-anchor="end">${lastLabel}</text>`;
      // Record : la première fois que le maximum est atteint (une égalité plus tard n'en est pas un).
      const recordAt = pts.findIndex((p) => p.y >= maxY);
      const circles = pts
        .map((p, i) => {
          const isRecord = i === recordAt;
          const value = timedProgress ? fmt(p.y) : p.y.toFixed(1);
          const slot = series.find((g) => g.points.includes(p))?.slot ?? 0;
          return `<circle cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="${isRecord ? 5 : 3}" class="${isRecord ? `${RECORD_FILL} stroke-kinetic-surface` : SERIES_CLS[slot]}"${isRecord ? ' stroke-width="2.5"' : ' fill="currentColor"'}><title>${p.label} : ${value}</title></circle>`;
        })
        .join('');
      const metric = distProgress
        ? 'Distance max'
        : timedProgress
          ? 'Durée max'
          : this.progressMetric === 'weight'
            ? 'Charge max (kg)'
            : this.progressMetric === 'volume'
              ? 'Volume (kg·reps)'
              : 'e1RM (kg)';
      const names = series.length > 1 ? ` : ${series.map((g) => g.label).join(', ')}` : '';
      return `<svg width="100%" viewBox="0 0 ${W} ${H}" role="img" aria-label="${metric}${names}">
        ${grid}
        <path d="${area}" class="${LINE_FILL}" fill-opacity="0.12"/>
        ${lines}
        ${circles}
        ${dates}
      </svg>`;
    },

    // ─── Save ────────────────────────────────────────────────

    /** « Terminer » en cours d'enregistrement : un second appui est ignoré (QA-09). */
    savingSession: false,

    /** Bouton « Terminer » actif : séance avec au moins un exercice, pas déjà en cours d'enregistrement. */
    get canFinishSession(): boolean {
      return !!this.currentSession && this.currentEntries.length > 0 && !this.savingSession;
    },

    /** Carte « S'échauffer » : échauffement suggéré d'après le modèle de la séance en cours
     *  (ses exercices réels sont relus par Mobilité) ; séance libre : « en-cours ». */
    warmupHref(): string {
      const id = this.currentSession?.templateId || 'en-cours';
      return `/mobilite?seance=${encodeURIComponent(id)}`;
    },

    async saveCurrentSession(): Promise<void> {
      // Double appui (téléphone lent) : un seul enregistrement, un seul toast, un seul
      // SESSION_SAVED (défis, objectifs, succès, rappels ne sont pas relancés).
      if (this.savingSession) return;
      const current = this.currentSession;
      if (!current) return;
      this.savingSession = true;
      try {
        const deps = await getDeps();
        const endedAt = nowIso();
        const durationMin = Math.max(
          0,
          Math.round((Date.parse(endedAt) - Date.parse(current.startedAt)) / 60000),
        );
        const avgRpe = this.avgRpeOf(current);
        const caloriesKcal = estimateStrengthWorkoutCaloriesKcal({
          durationMin,
          avgRpe,
          profile: this.userProfile,
        });

        const finalized: WorkoutSession = {
          ...current,
          endedAt,
          durationMin,
          ...(avgRpe != null ? { avgRpe } : {}),
          ...(caloriesKcal != null ? { caloriesKcal } : {}),
          // Séance allégée (−10 %) : marquée, pour que la suivante reparte de la charge pleine.
          ...(this.isLightened() ? { lightened: true } : {}),
          // Choix « Adapter la séance ? » (champ facultatif, absent des séances d'avant).
          ...(this._adapt?.sessionId === current.id ? { adapted: this._adapt.choice } : {}),
        };
        // Persist FIRST so a write failure doesn't leave the UI in an
        // inconsistent state (session shown in history but not on disk).
        const next = [...this.sessions, finalized];
        await saveSession(deps.storage, finalized);
        this.sessions = next;
        this.currentSession = null;
        this.templateName = '';
        this.stopRest();
        this.stopwatch = null; // le chronomètre s'arrête avec la séance
        this._persistActive(); // séance sauvegardée : plus rien à reprendre
        this.justSavedSessionId = finalized.id; // carte « Séance terminée » (partage)
        hapticSuccess(); // séance sauvegardée

        notify(
          'success',
          `Séance sauvegardée — ${durationMin} min${caloriesKcal ? ` · ~${caloriesKcal} kcal` : ''}`,
        );
        window.dispatchEvent(
          new CustomEvent(STORAGE_KEYS.EVENT_SESSION_SAVED, {
            detail: { session: finalized },
          }),
        );
      } catch (err) {
        console.error('[seances] save failed:', err);
        const name = err instanceof Error ? err.name : 'Error';
        const isQuota = /Quota/i.test(name) || /Quota/i.test((err as Error)?.message ?? '');
        const message = isQuota
          ? 'Stockage plein : séance pas encore enregistrée. Garde l’app ouverte, libère de l’espace sur le téléphone (photos, apps) puis réessaie.'
          : `Échec de sauvegarde (${name}). Réessaie ou recharge la page.`;
        notify('error', message);
      } finally {
        this.savingSession = false;
      }
    },

    async saveTemplateFromCurrent(): Promise<void> {
      if (!this.currentSession) return;
      const name = this.templateName.trim();
      if (!name) return;
      try {
        const deps = await getDeps();
        const template: WorkoutTemplate = {
          id: newId(),
          name,
          createdAt: nowIso(),
          exercises: normalizeSupersets(this.currentSession.entries).map((e) => ({
            exerciseId: e.exerciseId,
            sets: Math.max(1, workSetsOf(e.sets).length || e.target?.sets || 3),
            targetReps: e.target?.reps ?? 8,
            targetRpe: e.target?.rpe ?? 8,
            ...(e.target?.weightKg !== undefined ? { targetWeightKg: e.target.weightKg } : {}),
            ...(e.group ? { group: e.group } : {}),
          })),
        };
        const next = [...this.templates, template];
        await saveTemplates(deps.storage, next);
        this.templates = next;
        this.templateName = '';
        notify('success', `Modèle "${name}" créé`);
      } catch (err) {
        console.error('[seances] saveTemplate failed:', err);
        const name = err instanceof Error ? err.name : 'Error';
        const detail = err instanceof Error && err.message ? err.message.slice(0, 120) : '';
        notify(
          'error',
          `Échec création du modèle (${name})${detail ? ` — ${detail}` : ''}. Réessaie.`,
        );
      }
    },
  };
}
