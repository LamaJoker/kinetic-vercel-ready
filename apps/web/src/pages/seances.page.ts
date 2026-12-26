import { plural } from '../lib/plural';
import {
  frDate,
  frNumber,
  STORAGE_KEYS,
  MUSCLE_CATEGORIES,
  muscleCategory,
  type MuscleCategory,
  exerciseUses,
  generateWorkout,
  encodeWorkout,
  buildShareUrl,
  recentExerciseIds,
  replaceExercise,
  suggestSubstitutions,
  workSetsOf,
  isOneSided,
  otherSidesId,
  intensityLabel,
  type IntensityKind,
  formatDuration,
  formatDistance,
  normalizeSupersets,
  type LastPerformance,
  type WorkoutFocus,
  type SubstitutionResult,
  normalizeGoals,
  type PlateauDismissals,
  type StrengthGoal,
  currentBodyweightKg,
  HISTORY_ALL,
  type TemplateMetric,
  type TemplatePeriod,
  type HistoryGrouping,
  type SessionType,
  targetFromLine,
  type PlateauFacts,
  type ExerciseDecision,
  type SessionWrap,
  IN_TEMPLATES_LABEL,
  partitionByTemplates,
  templateExerciseIds,
  healthSessionMetric,
  sessionKcalLabel,
  watchMetricLabel,
  type CoachWhy,
  type Synthese,
  type DeloadState,
} from '@kinetic/core';
import { getDeps } from '../deps';
import { openTemplateEditor } from '../lib/training/template-editor-nav';
import type {
  Exercise,
  SetEntry,
  SessionExerciseEntry,
  SessionPlan,
  WorkoutSession,
  WorkoutTemplate,
} from '../lib/training/types';
import {
  loadExercises,
  loadSessions,
  loadTemplates,
  saveSession,
  saveTemplates,
} from '../lib/training/storage';
import { canChooseSides, firstSideLoad, switchSides } from '../lib/training/one-side';
import { plain } from '../lib/plain';
import { estimateE1rmKg } from '../lib/training/rpe';
import { createDerivedCache, localDayKey } from '../lib/derived-cache';
import { rawOf } from '../lib/reactive-raw';
import { notifyWriteFailed } from '../lib/write-errors';
import { bestE1rmByExercise, prSetIndex, prWithCurrent } from '../lib/pr-index';
import { estimateStrengthWorkoutCaloriesKcal } from '../lib/training/calories';
import type { UserProfile } from '../lib/user/types';
import { loadUserProfile } from '../lib/user/storage';
import { cancelRestAlert } from '../lib/training/rest-alert';
import { hapticMedium, hapticSuccess } from '../lib/haptics';
import { onNewDay } from '../lib/new-day';
import { afterShow, glideTo } from '../lib/scroll-guard';
import { sessionShareSheet } from '../lib/session-share-sheet';
import { hasIllustration } from '../lib/exercise-drawings';
import {
  type ActiveSessionSnapshot,
  type ActiveSessionWriter,
  announceActiveSession,
  ACTIVE_SESSION_EVENTS,
  createActiveSessionWriter,
  isActiveSessionStale,
  loadActiveSession,
  restoreActiveSession,
  sessionSpan,
  snapshotActiveSession,
  summarizeActiveSession,
  writeActiveSession,
  formatActiveAge,
} from '../lib/training/active-session';
import { notify } from '../lib/notify';
import { freeSafeSpace, isQuotaError, spaceLines, spaceReport } from '../lib/storage-space';
import { coachAdaptSlice } from './seances/coach-adapt';
import { contextMenuSlice } from './seances/context-menu';
import { draftSteppersSlice } from './seances/draft-steppers';
import { exerciseHistorySlice } from './seances/exercise-history';
import { gymModeSlice } from './seances/gym-mode';
import { historySlice, initialHistoryShown } from './seances/history';
import { lastTimeSlice } from './seances/last-time';
import { loadPlanSlice, normalizeLoadCaps } from './seances/load-plan';
import { measureTimerSlice } from './seances/measure-timer';
import { pastSessionsSlice, type Undo } from './seances/past-sessions';
import { progressSlice } from './seances/progress';
import { targetsSlice } from './seances/targets';
import { initialToday, todaySlice } from './seances/today';
import { warmupSlice } from './seances/warmup';

import {
  type Draft,
  type ExerciseGroup,
  newId,
  nowIso,
  COACH_GOALS,
  _readCoachGoal,
  type AdaptChoice,
  readAdaptChoice,
  type CoachLib,
  type WhyRow,
  _readGymMode,
  _userMovedOn,
  _readHistoryPrefs,
  _readExSessionPrefs,
  type HistoryView,
  defaultSessionName,
  ringPct,
  volumeParts,
  entriesTonnageKg,
  recentStatsOf,
  readDeloadStored,
} from './seances/shared';
export {
  parseAdaptChoice,
  readAdaptChoice,
  ringPct,
  volumeParts,
  entriesTonnageKg,
  recentStatsOf,
} from './seances/shared';
export type { ExerciseGroup, AdaptChoice } from './seances/shared';

/** Composant de la page : l’état et le cœur ici, les méthodes par thème dans ./seances/. */
export type SeancesPage = ReturnType<typeof seances>;

/** Rapport vide : quand le stockage ne répond même plus en lecture. */
const EMPTY_SPACE = {
  usedBytes: null,
  quotaBytes: null,
  percent: null,
  photoCount: 0,
  photoBytes: null,
};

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
    // Méthodes par thème (./seances/*.ts) ; l'état reste ci-dessous.
    ...coachAdaptSlice(),
    ...contextMenuSlice(),
    ...draftSteppersSlice(),
    ...exerciseHistorySlice(records),
    ...gymModeSlice(),
    ...historySlice(records),
    ...lastTimeSlice(records),
    ...loadPlanSlice(),
    ...measureTimerSlice(records),
    ...pastSessionsSlice(),
    ...progressSlice(records),
    ...targetsSlice(),
    ...todaySlice(),
    ...warmupSlice(),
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
    /** Aperçu d'un modèle : charges que le coach proposera (feuille, load-plan.ts). */
    previewId: null as string | null,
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
    /** Sommeil, poids, séries du muscle : vérifiés avant de proposer une piste. */
    _plateauFacts: null as ((exerciseId: string) => PlateauFacts) | null,
    /** Charge max disponible par exercice (kg, 0 = aucune) : plafond du coach. */
    loadCaps: {} as Record<string, number>,
    /** Objectifs de force (célébrés à la série qui les remplit). */
    _strengthGoals: [] as StrengthGoal[],

    nowMs: Date.now(),
    /** Minute en cours : pour ce qui n'a pas à être refait à chaque seconde (bilan des 7 jours). */
    nowMin: Math.floor(Date.now() / 60_000),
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
    /** Charge et reps tapées mais pas validées, par série : retrouvées en y revenant. */
    _draftTyped: {} as Record<string, { weightKg: number; reps: number }>,
    /** Lecture du coach transversal (null : pas de séance en cours, ou pas encore lue). */
    coach: null as Synthese | null,
    _coachLib: null as CoachLib | null,
    /** Jour et version des séances de la dernière lecture (une lecture par changement). */
    _coachKey: '',
    /** Choix « Adapter la séance ? » de la séance en cours (mémorisé sur l'appareil). */
    _adapt: null as AdaptChoice | null,
    /** Semaine allégée mémorisée sur l'appareil (deload.domain). */
    _deloadStored: readDeloadStored(),
    _deloadCache: null as { key: string; state: DeloadState } | null,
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
    /** Stockage plein (F9q) : encart avec ce qui occupe l'appareil ; null = masqué. */
    space: null as { lines: string[]; done: string; busy: boolean } | null,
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
      /** RPE affichée à l'ouverture : inchangée, elle suit toujours le type d'exercice. */
      rpeShown: number;
      keep: boolean;
    } | null,
    /** Charge × reps pré-remplies (« 80:8 », au départ celles de `draft`) : seules remplacées d'office. */
    _draftFill: '40:8',

    /** Ouvre/ferme le panneau de consignes d'un exercice. */
    toggleCues(exerciseId: string): void {
      this.cuesFor = this.cuesFor === exerciseId ? null : exerciseId;
    },

    /** Fiche « Comment exécuter » (components/exercise-guide) : tout le catalogue en a une. */
    hasGuide(exerciseId: string): boolean {
      return hasIllustration(exerciseId);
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
      this.substitutionResults = suggestSubstitutions({
        target,
        candidates: this.exercises,
        exclude: this.currentEntries.map((e) => e.exerciseId),
        done: recentExerciseIds(rawOf(this.sessions)),
      });
      this.substitutionFor = exerciseId;
    },

    /** Remplace un exercice ; ses séries déjà faites restent sur lui (replaceExercise). */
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
        entries: replaceExercise(this.currentSession.entries, oldExerciseId, newExerciseId),
      };
      this.setActiveEntry(newExerciseId);
      this.substitutionFor = null;
      this.substitutionResults = [];
      notify('success', `Remplacé par "${replacement.name}".`);
    },
    // ─── Un côté à la fois / les deux ────────────────────────
    canChooseSides(exerciseId: string): boolean {
      return canChooseSides(this.exercises, exerciseId);
    },
    isOneSided(exerciseId: string): boolean {
      return isOneSided(exerciseId);
    },
    repsLabel(exerciseId: string | null | undefined): string {
      return isOneSided(exerciseId ?? '') ? 'Reps par côté' : 'Reps';
    },
    /** Change la façon de faire l'exercice dans cette séance ; les séries notées suivent. */
    async toggleSides(exerciseId: string): Promise<void> {
      const next = otherSidesId(exerciseId);
      if (this.currentEntries.some((e) => e.exerciseId === next)) {
        notify('warning', 'Cet exercice est déjà dans ta séance.');
        return;
      }
      try {
        this.exercises = await switchSides(
          (await getDeps()).storage,
          plain(this.exercises),
          exerciseId,
        );
      } catch {
        notify('error', 'Enregistrement impossible. Réessaie.');
        return;
      }
      if (!this.currentSession) return;
      this.currentSession = {
        ...this.currentSession,
        entries: this.currentSession.entries.map((e) => {
          if (e.exerciseId !== exerciseId) return e;
          const swapped = { ...e, exerciseId: next };
          // Le poids visé valait pour l'autre façon de faire.
          if (e.target) {
            swapped.target = { ...e.target };
            delete swapped.target.weightKg;
          }
          return swapped;
        }),
      };
      // Lue avant : changer d'exercice pré-remplit déjà la saisie.
      const both = Number(this.draft.weightKg);
      this.setActiveEntry(next);
      this._syncDraft();
      // Jamais fait d'un côté : la charge des deux côtés serait bien trop lourde.
      if (isOneSided(next) && !this._draftNow(next)) {
        this.draft.weightKg = firstSideLoad(
          this.exercises.find((e) => e.id === next),
          both,
        );
        this._draftFill = `${this.draft.weightKg}:${this.draft.reps}`;
      }
    },
    // Plans de charge (_planFor) : par exercice, objectif et séance en cours ; vidés
    // quand les séances enregistrées changent (sessionsCacheVersion) ou les types de
    // séance (modèle renommé : nom dans « Dernière fois »).
    _planCache: new Map<string, ExerciseDecision | null>(),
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
      const sessions = rawOf(this.sessions);
      return records.get('recent', [sessions, this.nowMin], () =>
        recentStatsOf(sessions, Date.now()),
      );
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
        const { storage } = deps;
        // Lectures lancées ensemble : l'une après l'autre, la page se redessinait entre chacune.
        const extras = Promise.all([
          loadUserProfile(storage),
          storage.get<Array<{ weight: number }>>(STORAGE_KEYS.BODYWEIGHT_ENTRIES),
          storage.get<{ barKg?: number; enabledPlates?: number[] }>(STORAGE_KEYS.PLATE_PREFS),
          storage.get<PlateauDismissals>(STORAGE_KEYS.PLATEAU_DISMISSED),
          storage.get(STORAGE_KEYS.LOAD_CAPS),
          storage.get(STORAGE_KEYS.STRENGTH_GOALS),
          loadActiveSession(storage),
          this._loadWatchMetrics(),
        ]);
        extras.catch(() => undefined); // attendues après les listes : leur échec ne les vide pas
        [this.exercises, this.templates, this.sessions] = await Promise.all([
          loadExercises(storage),
          loadTemplates(storage),
          loadSessions(storage),
        ]);
        const [profile, weights, plates, dismissed, caps, goals, saved] = await extras;
        this.userProfile = profile;
        // Poids actuel = pesée la plus récente par date (pas la dernière saisie).
        const bwNow = currentBodyweightKg(weights);
        if (bwNow !== null) this.latestBodyweight = bwNow;
        this._plates = plates;
        this.plateauDismissed = dismissed ?? {};
        this.loadCaps = normalizeLoadCaps(caps);
        this._strengthGoals = normalizeGoals(goals);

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
            let updated: WorkoutTemplate[];
            try {
              // Relus avant d'écrire : la liste en mémoire peut ne pas être chargée.
              updated = [...(await loadTemplates(deps.storage)), newTemplate];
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
        if (saved && !this.currentSession) {
          if (isActiveSessionStale(saved, Date.now())) this.resumePrompt = saved;
          else this._applyActiveSnapshot(saved);
        }

        // ── Auto-démarrer depuis le programme du jour ─────────────────────
        // sessionStorage peut throw en mode privé / WebView restreint
        let autoTemplateId: string | null = null;
        let dayChoice: string | null = null;
        try {
          autoTemplateId = sessionStorage.getItem(STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE);
          dayChoice = sessionStorage.getItem(STORAGE_KEYS.DAY_CHOICE);
          if (dayChoice) sessionStorage.removeItem(STORAGE_KEYS.DAY_CHOICE);
          if (autoTemplateId) sessionStorage.removeItem(STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE);
        } catch {
          /* sessionStorage indisponible — on saute silencieusement */
        }

        if (autoTemplateId && this.currentSession) {
          // Une séance est déjà en cours : on ne l'écrase pas.
          notify('info', 'Séance en cours reprise.');
        } else if (autoTemplateId) {
          // Modèle, ou nom d'une séance du programme : la même que la page d'où l'on vient.
          const { sessionById } = await import('../lib/today-session');
          const plan = await sessionById(storage, autoTemplateId);
          if (plan && this._start(plan)) {
            notify('info', `Séance « ${this.currentSession!.name} » prête`);
            if (dayChoice) this.applyDayChoice(dayChoice);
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
          this.nowMin = Math.floor(this.nowMs / 60_000);
        }, 1000) as unknown as number;
      }
      this._watchActiveSession();
      this._observeHistoryEnd();
      // Restée ouverte jusqu'au lendemain : autre séance, autres charges.
      this._stopNewDay = onNewDay(() => void this._loadToday());
      // Page montrée avec la séance du jour : son nom, sur deux lignes, décalait le reste.
      await new Promise<void>((named) => void this._loadToday(named).finally(named));
    },

    /**
     * Enregistre la séance en cours à chaque changement significatif (séries,
     * exercices, repos). Les frappes dans le brouillon ne déclenchent rien.
     */
    _watchActiveSession(): void {
      if (this._activeWriter || typeof window === 'undefined') return;
      this._activeWriter = createActiveSessionWriter(
        async (snap) => {
          const deps = await getDeps();
          await writeActiveSession(deps.storage, snap);
        },
        undefined,
        undefined,
        {
          onFailure: (err, consecutive) => {
            ACTIVE_SESSION_EVENTS.onFailure(err, consecutive);
            if (consecutive === 1 && isQuotaError(err)) void this._openSpace();
          },
          onRecovered: () => {
            ACTIVE_SESSION_EVENTS.onRecovered();
            this.space = null;
          },
        },
      );
      const persist = (): void => this._persistActive();
      this.$watch?.('currentSession', persist);
      this.$watch?.('restEndsAtMs', persist);
      this.$watch?.('activeExerciseId', persist);
      const sync = (): void => this._syncDraft();
      this.$watch?.('currentSession', sync);
      // Séance abandonnée : la « Séance du jour » n'avait pas encore été lue.
      this.$watch?.('currentSession', () => {
        if (!this.currentSession && !this._todayRun) void this._loadToday();
      });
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
      this._stopNewDay?.();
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
      return v ? frNumber(v, { maximumFractionDigits: 1 }) + ' kg' : '';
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

    /** La série en cours battrait le record ; sans record, c'est une première référence. */
    isNewPr(exerciseId: string, weightKg: number, reps: number): boolean {
      if (exerciseId && this.isTimed(exerciseId)) return this.isNewTimedPr(exerciseId);
      if (!exerciseId || !weightKg || !reps) return false;
      // Première séance d'un programme : ses séries montent, aucune ne bat encore un record.
      if (this._entryOf(exerciseId)?.target?.plan && !this._historyPr(exerciseId)) return false;
      const current = estimateE1rmKg(weightKg, reps);
      const best = this.pr(exerciseId);
      return best !== null && current > best;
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
      return rawOf(this.exercises).find((e) => e.id === id)?.name ?? id;
    },

    /** Exercice perso : modifiable (muscles, matériel…) via /exercices?modifier=<id>. */
    isCustomExercise(id: string | null): boolean {
      return !!this.exercises.find((e) => e.id === id)?.custom;
    },

    formatDate(iso: string): string {
      try {
        return frDate(new Date(iso), { day: '2-digit', month: 'short' });
      } catch {
        return iso;
      }
    },

    /**
     * Une séance avec des séries est en cours, ou attend « Reprendre » : une nouvelle ne la
     * remplace jamais (ses séries seraient perdues).
     */
    _sessionKept(): boolean {
      const s = this.currentSession ?? this.resumePrompt?.session;
      const kept = !!s?.entries.some((e) => e.sets.length);
      if (kept) notify('info', "Termine d'abord la séance en cours.");
      return kept;
    },

    startFreeSession(): void {
      if (this._sessionKept()) return;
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
     * Séance générée : tes exercices habituels pour chaque geste, avec séries et reps selon
     * l'objectif du coach.
     */
    startAutoWorkout(focus: WorkoutFocus): void {
      if (this._sessionKept()) return;
      const generated = generateWorkout({
        goal: this.coachGoal,
        focus,
        exercises: this.exercises,
        uses: exerciseUses(this.sessions),
      });
      if (generated.exercises.length === 0) {
        notify('warning', 'Aucun exercice adapté trouvé.');
        return;
      }
      this.currentSession = {
        id: newId(),
        name: generated.name,
        startedAt: nowIso(),
        entries: generated.exercises.map(({ exerciseId, sets, targetReps, targetRpe }) => ({
          exerciseId,
          sets: [],
          target: { sets, reps: targetReps, rpe: targetRpe },
        })),
      };
      this._revealCurrentSession();
      notify('success', `Séance prête : ${generated.exercises.length} exercices`);
    },

    /**
     * Re-démarre la dernière séance terminée : clone ses exercices dans une
     * nouvelle séance. Les séries restent vides (l'utilisateur les remplit en
     * temps réel) — il a juste à pas se reposer la question "quels exos ?".
     */
    quickRestartLast(): void {
      if (this._sessionKept()) return;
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

    /**
     * Faux si rien n'a démarré. `force` : démarrage depuis une feuille (aperçu) dont la
     * fermeture déplace le focus.
     */
    startFromTemplate(templateId: string, force = false): boolean {
      const t = this.templates.find((x) => x.id === templateId);
      return !!t && this._start(t, force);
    },

    /** Modèle, ou séance du programme. Celle d'un découpage sans modèle en crée un. */
    _start(t: SessionPlan, force = false): boolean {
      if (this._sessionKept()) return false;
      const own = this.templates.some((x) => x.id === t.id);
      const made = own || t.program ? null : { ...t, id: newId() };
      if (made) this._keepToday(made);
      this.currentSession = {
        id: newId(),
        name: t.name,
        ...(own ? { templateId: t.id } : made ? { templateId: made.id } : {}),
        ...(t.program ? { program: t.program } : {}),
        // Semaine de récupération du programme : jamais une référence pour la suite.
        ...(t.light ? { lightened: true } : {}),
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
      this._revealCurrentSession(force);
      return true;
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
    _revealCurrentSession(force = false): void {
      this.showTemplates = false;
      this.showAutoGen = false;
      this.pastSheet = null;
      this.confirmDeleteId = null;
      const before = typeof document === 'undefined' ? null : document.activeElement;
      afterShow(() => {
        const title = document.getElementById('seances-current');
        if (!title) return;
        const sheetOpen = document.documentElement?.classList.contains('k-sheet-open') ?? false;
        if (!force && _userMovedOn(before, document.activeElement, sheetOpen)) return;
        glideTo(title);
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

    // ─── Mode salle (grand format, téléphone posé au sol) ───────────
    /** Mémorisé : reste actif d'une séance à l'autre jusqu'à ce qu'on le quitte. */
    gymMode: _readGymMode(),

    /** Séances terminées (hors séance en cours), de la plus ancienne à la plus récente. */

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

    /** Libellé de la bascule : dit clairement ce que sera la prochaine série saisie. */
    get draftWarmupLabel(): string {
      return this.draftWarmup ? 'Saisie : échauffement ✓' : 'Saisir un échauffement';
    },

    get draftIntensityLabel(): string {
      return this.draftIntensity
        ? `Technique : ${intensityLabel(this.draftIntensity).toLowerCase()} ✓`
        : 'Technique';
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
    historyShown: initialHistoryShown(),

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
          this._recheckHistoryEnd();
        },
        { rootMargin: '600px 0px' },
      );
      io.observe(el);
      historyIo = io;
    },

    /**
     * Mesure de nouveau le bas de l'historique. L'observateur ne signale que les CHANGEMENTS :
     * si la liste raccourcit alors que son bas était déjà à l'écran, il se tairait et la suite
     * ne viendrait plus seule. Deux images : le temps qu'Alpine redessine la liste.
     */
    _recheckHistoryEnd(): void {
      const io = historyIo;
      const el = io && document.getElementById('seances-history-more');
      if (!io || !el) return;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (historyIo !== io) return; // page quittée
          io.unobserve(el);
          io.observe(el);
        }),
      );
    },

    /** Historique en liste ou en calendrier du mois (chargé à la demande). */
    historyView: 'list' as 'list' | 'calendar',
    calendarReady: false,
    calendarError: false,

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
    /** Dernière série supprimée ou exercice retiré, pour « Annuler » (toast de la page). */
    undoSet: null as Undo | null,
    _undoTimer: null as ReturnType<typeof setTimeout> | null,
    /** Brouillon de la séance passée en cours de modification. */
    editingSession: null as WorkoutSession | null,
    /** Le brouillon est une séance passée ajoutée (pas encore dans l'historique). */
    editingIsNew: false,
    /** Série touchée dans l'historique : corrigée puis enregistrée aussitôt (v9.76.0). */
    quickSetEdit: false,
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

    // ─── Save ────────────────────────────────────────────────

    // « Séance du jour » et résumé de fin de séance (méthodes : ./seances/today.ts)
    ...initialToday(),
    /** Lectures de cette carte depuis l'ouverture de la page. */
    _todayRun: 0,
    _stopNewDay: null as (() => void) | null,
    wrap: null as SessionWrap | null,
    wrapAll: false,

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
        const { endMs, minutes: durationMin } = sessionSpan(current, Date.now());
        const avgRpe = this.avgRpeOf(current);
        const caloriesKcal = estimateStrengthWorkoutCaloriesKcal({
          durationMin,
          avgRpe,
          profile: this.userProfile,
        });

        const finalized: WorkoutSession = {
          ...current,
          endedAt: new Date(endMs).toISOString(),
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
        const next = [...rawOf(this.sessions), finalized];
        await saveSession(deps.storage, finalized);
        this.sessions = next;
        this.currentSession = null;
        this.templateName = '';
        this.stopRest();
        this.stopwatch = null; // le chronomètre s'arrête avec la séance
        this._persistActive(); // séance sauvegardée : plus rien à reprendre
        this.justSavedSessionId = finalized.id; // carte « Séance terminée » (résumé, partage)
        void this._loadWrap(finalized);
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
        const isQuota = isQuotaError(err);
        if (isQuota) void this._openSpace();
        const message = isQuota
          ? 'Stockage plein : séance pas encore enregistrée. Garde l’app ouverte, libère de l’espace sur le téléphone (photos, apps) puis réessaie.'
          : `Échec de sauvegarde (${name}). Réessaie ou recharge la page.`;
        notify('error', message);
      } finally {
        this.savingSession = false;
      }
    },

    /** Stockage plein : affiche ce qui occupe l'appareil (sans quitter la séance). */
    async _openSpace(): Promise<void> {
      try {
        const deps = await getDeps();
        const lines = spaceLines(await spaceReport(deps.storage));
        this.space = { lines, done: this.space?.done ?? '', busy: false };
      } catch {
        this.space = { lines: spaceLines(EMPTY_SPACE), done: '', busy: false };
      }
    },

    /** « Nettoyer sans risque » : anciennes données journalières, puis nouvel essai. */
    async freeSpace(): Promise<void> {
      if (!this.space || this.space.busy) return;
      this.space = { ...this.space, busy: true };
      let done: string;
      try {
        const deps = await getDeps();
        const removed = await freeSafeSpace(deps.storage);
        done =
          removed > 0
            ? `${removed} ancienne${removed > 1 ? 's' : ''} donnée${removed > 1 ? 's' : ''} retirée${removed > 1 ? 's' : ''}. Réessaie d’enregistrer.`
            : 'Rien à retirer sans risque : libère de l’espace sur le téléphone.';
      } catch {
        done = 'Nettoyage impossible pour l’instant.';
      }
      if (!this.space) return;
      this.space = { ...this.space, done, busy: false };
      this._persistActive();
    },

    closeSpace(): void {
      this.space = null;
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
            ...(e.target?.rpeChosen ? { rpeChosen: true } : {}),
            ...(e.target?.weightKg !== undefined ? { targetWeightKg: e.target.weightKg } : {}),
            ...(e.group ? { group: e.group } : {}),
          })),
        };
        const next = [...(await loadTemplates(deps.storage)), template];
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
