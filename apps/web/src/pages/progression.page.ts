import { loc } from '../lib/num';
import {
  buildReviewActions,
  buildTrainingReview,
  exerciseContexts,
  readCoachGoalKey,
  reviewActionDone,
  reviewRows,
  type ReviewActionRow,
  type ReviewRow,
} from '../lib/training-review';
import { muscleFacts, readLifeFacts, type LifeFacts } from '../lib/plateau-facts';
import { readDevice, writeDevice } from '../lib/device-store';
import { createDerivedCache } from '../lib/derived-cache';
import { rawOf } from '../lib/reactive-raw';
import {
  frShortDate,
  sidesOf,
  frDate,
  frNumber,
  STORAGE_KEYS,
  WEEKLY_VOLUME_DAYS,
  buildMuscleMap,
  refineSuggestions,
  regionRhythm,
  weeklyVolumeReport,
  weeklySetsOf,
  decideExercise,
  dismissPlateau,
  isPlateauDismissed,
  suggestSubstitutions,
  type PlateauDismissals,
  type PlateauReport,
  type PlateauSuggestion,
  weeklyVolume,
  perExerciseStats,
  muscleDistribution,
  detectPRs,
  consistencyScore,
  weeksSinceFirst,
  buildWeeklyReview,
  type AnalyticsSet,
  type VolumeBucket,
  type ExerciseStats,
  type MuscleShare,
  type PersonalRecord,
  type WeeklyReview,
  workSetsOf,
  comparePeriods,
  presetRanges,
  normalizeRange,
  formatRange,
  type ComparePreset,
  type DayRange,
  type MetricDelta,
  type PeriodComparison,
  type RowDelta,
  templateExerciseIds,
  templateOptionGroups,
  firstPreferringTemplates,
  type ExerciseSection,
  type SessionType,
  type TypeSeries,
  HISTORY_ALL,
  sessionTypeMap,
  exerciseSessionFacets,
  resolveSessionFilter,
  seriesByType,
  parseExerciseSessionPrefs,
  withExerciseSessionPref,
  filterByTemplate,
  entrySetsOf,
  exerciseHistory,
  historyDateLabel,
  type VolumeZone,
  type WeeklyVolumeReport,
  defaultRecapPeriod,
  recapRange,
  shiftRecapPeriod,
  isoLocalDay,
  muscleOptionLabel,
  recapOf,
  applyReviewAction,
  localIsoDay,
} from '@kinetic/core';
import { getDeps } from '../deps';
import type { Exercise, WorkoutSession, WorkoutTemplate } from '../lib/training/types';
import { loadExercises, loadSessions, loadTemplates, saveTemplates } from '../lib/training/storage';
import { notifyWriteFailed } from '../lib/write-errors';
import { estimateE1rmKg } from '../lib/training/rpe';
import { loadMuscleMap, loadStrengthGoals } from '../lib/lazy-component';
import type { ScrubData } from '../lib/chart-scrub';
import { forceChartGeometry, lineChart } from '../lib/line-chart';
import { notify } from '../lib/notify';

type Tab = 'force' | 'volume' | 'muscles' | 'records' | 'heatmap' | 'compare';

export { forceChartGeometry };

const statId = (st: ExerciseStats): string => st.exerciseId;

/** Point de la courbe e1RM : une séance. */
type ForcePoint = { x: number; y: number; label: string; sessionId: string; typeKey: string };

/**
 * Courbes par type de séance : couleur (currentColor ; pastille de la légende en bg-*,
 * classes déjà émises ailleurs) et trait de chaque emplacement.
 */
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

/**
 * Exemple montré tant qu'aucune séance n'est enregistrée, chiffres inventés et dits comme tels :
 * charge max estimée au développé couché, une valeur par semaine, et muscles d'une semaine de
 * trois séances.
 */
export const EXAMPLE_E1RMS = [64, 65.3, 66.7, 67.5, 68.3, 70, 72.5, 73.3, 76];
const EXAMPLE_MUSCLES = {
  chest: 4,
  quads: 4,
  lats: 3,
  shoulders: 3,
  triceps: 3,
  glutes: 3,
  upper_back: 2,
  biceps: 2,
  hamstrings: 2,
  core: 1,
  calves: 1,
} as const;

/** Filtre par séance de chaque exercice, mémorisé sur l'appareil (partagé avec Séances). */
function readSessionPrefs(): Record<string, string> {
  return parseExerciseSessionPrefs(readDevice(STORAGE_KEYS.EXERCISE_SESSION_FILTER));
}

export function progression() {
  /** Plateaux calculés, par exercice, pour un historique donné (hors état réactif). */
  const plateauCache = {
    sessions: null as unknown,
    map: new Map<string, PlateauReport | null>(),
  };
  /**
   * Statistiques dérivées de l'historique (PERF-05), hors état réactif : calculées une
   * fois par historique (nouveau tableau `sessions` / `exercises`) et par jour, au lieu
   * d'une fois par liaison du gabarit (bilan hebdo ×8, volume ×10, muscles ×12…).
   */
  const derived = createDerivedCache();
  return {
    loading: false,
    activeTab: 'force' as Tab,
    sessions: [] as WorkoutSession[],
    exercises: [] as Exercise[],
    selectedExerciseId: '',
    /** Exercices présents dans au moins un modèle de séance (en tête du choix « Exercice »). */
    templateIds: new Set<string>(),
    /** Modèles (noms des séances d'origine). */
    templates: [] as WorkoutTemplate[],
    /** Bilan 16 semaines : dernière action appliquée (texte) et modèles d'avant (annuler). */
    reviewDone: '',
    reviewUndo: null as WorkoutTemplate[] | null,
    /** Filtre par séance mémorisé de chaque exercice. */
    sessionPrefs: readSessionPrefs(),
    /** Carte des muscles chargée (import() au premier affichage de l'onglet). */
    muscleMapReady: false,
    /** Objectif du profil : plage de séries visée par muscle (Volume › Séries par muscle). */
    userGoal: null as string | null,
    /** « Mes objectifs » (composant strengthGoals, chargé à la demande). */
    goalsReady: false,
    /** Alertes de plateau masquées (exercice → fin du masquage). */
    plateauDismissed: {} as PlateauDismissals,
    /** Charges max disponibles (réglées en séance) : exercice → kg. */
    _loadCaps: {} as Record<string, number>,
    /** Sommeil et poids : vérifiés avant de proposer une piste (lib/plateau-facts). */
    _life: {} as LifeFacts,
    _sessionSavedHandler: null as ((e: Event) => void) | null,

    async init(): Promise<void> {
      this.loading = true;
      loadStrengthGoals().then(
        () => {
          this.goalsReady = true;
        },
        (err: unknown) => console.warn('[progression] objectifs indisponibles :', err),
      );
      // Lien direct vers un onglet (« /progression?tab=muscles » depuis l'accueil).
      const tab = new URLSearchParams(window.location?.search ?? '').get('tab');
      if (
        tab === 'force' ||
        tab === 'volume' ||
        tab === 'muscles' ||
        tab === 'records' ||
        tab === 'heatmap' ||
        tab === 'compare'
      ) {
        this.setTab(tab);
      }
      // Invalider le cache et ajouter la session en delta quand une séance est sauvegardée
      this._sessionSavedHandler = (e: Event) => {
        const session = (e as CustomEvent<{ session?: WorkoutSession }>).detail?.session;
        // Sans séance jointe : un import (components/import-shortcut.ts), tout est relu.
        if (!session) return void this._load();
        const idx = this.sessions.findIndex((s) => s.id === session.id);
        this.sessions =
          idx >= 0
            ? this.sessions.map((s, i) => (i === idx ? session : s))
            : [...this.sessions, session];
        // Nouveau tableau `sessions` : statistiques recalculées au prochain accès.
      };
      window.addEventListener(STORAGE_KEYS.EVENT_SESSION_SAVED, this._sessionSavedHandler);
      await this._load();
    },

    async _load(): Promise<void> {
      try {
        const { storage } = await getDeps();
        // Tout est lu avant d'afficher : l'historique montré seul, la page disait un instant
        // « Il faut au moins 2 séances… » avant de choisir l'exercice et de se redessiner.
        const [profile, exercises, templates, sessions] = await Promise.all([
          storage.get<{ goal?: string }>(STORAGE_KEYS.USER_PROFILE).catch(() => null),
          loadExercises(storage),
          loadTemplates(storage).catch(() => []),
          loadSessions(storage),
          this._loadPlateauDismissed().catch((err: unknown) =>
            console.warn('[progression] plateaux : lecture impossible', err),
          ),
        ]);
        this.userGoal = profile?.goal ?? null;
        this.exercises = exercises;
        this.templates = templates;
        this.templateIds = templateExerciseIds(templates);
        this.sessions = sessions;
        // Nouveaux tableaux `sessions` / `exercises` : les statistiques mises en cache
        // au premier rendu (liste vide) sont recalculées (cf. _derive).

        // Courbe par défaut : le premier exercice de mes modèles (sinon le plus fréquent).
        // Garde défensive : un choix déjà valide n'est pas écrasé (aujourd'hui rien ne le
        // fixe avant ce point, la sélection vaut encore '').
        const stats = this._stats();
        if (!stats.some((st) => st.exerciseId === this.selectedExerciseId)) {
          const first = firstPreferringTemplates(stats, this.templateIds, statId);
          if (first) this.selectedExerciseId = first.exerciseId;
        }
      } catch (err) {
        console.error('[progression] init failed:', err);
      } finally {
        this.loading = false;
      }
    },

    destroy(): void {
      if (this._sessionSavedHandler) {
        window.removeEventListener(STORAGE_KEYS.EVENT_SESSION_SAVED, this._sessionSavedHandler);
        this._sessionSavedHandler = null;
      }
      derived.clear();
    },

    // ─── Exemple de la page vide ─────────────────────────────

    exampleChart(): string {
      const weeks = EXAMPLE_E1RMS.length - 1;
      const label = (x: number) => (x === weeks ? 'aujourd’hui' : `il y a ${weeks - x} sem.`);
      return lineChart(
        EXAMPLE_E1RMS.map((y, x) => ({ x, y, label: label(x), value: '' })),
        String,
      ).svg;
    },

    paintExample(box: HTMLElement): void {
      // Fichier absent (hors ligne) : l'exemple se lit sans l'image.
      import('../components/body-figure').then(
        (m) => m.showBody(box, { tones: EXAMPLE_MUSCLES, label: 'Exemple de carte des muscles' }),
        () => undefined,
      );
    },

    setTab(t: Tab): void {
      this.activeTab = t;
      if (t === 'compare') this._loadBodyweight();
      if (t === 'muscles' && !this.muscleMapReady) {
        loadMuscleMap().then(
          () => {
            this.muscleMapReady = true;
          },
          (err: unknown) => console.warn('[progression] carte des muscles indisponible :', err),
        );
      }
    },

    // ─── Projection : sessions → AnalyticsSet[] ──────────────

    /** Nombre de séances sur les N dernières semaines. */
    sessionsInLastWeeks(weeks: number): number {
      const since = Date.now() - weeks * 7 * 86_400_000;
      return rawOf(this.sessions).filter((s) => Date.parse(s.startedAt) >= since).length;
    },

    /**
     * Valeur dérivée mémorisée : recalculée seulement quand l'historique ou le catalogue
     * change (nouveau tableau, comparé brut par identité) ou au changement de jour.
     * Lire `this.sessions` / `this.exercises` ici garde la dépendance réactive d'Alpine :
     * la liaison est réévaluée quand ils sont remplacés.
     */
    _derive<T>(name: string, compute: (sessions: WorkoutSession[], exercises: Exercise[]) => T): T {
      const sessions = rawOf(this.sessions);
      const exercises = rawOf(this.exercises);
      return derived.get(name, [sessions, exercises, localIsoDay()], () =>
        compute(sessions, exercises),
      );
    },

    /** Séries par muscle et par semaine (14 jours) face à la plage visée de l'objectif. */
    get volumeReport(): WeeklyVolumeReport {
      return this._derive(`volume:${this.userGoal ?? ''}`, () =>
        weeklyVolumeReport(this._muscleMap().map, this.userGoal, this._muscleMap().rhythm),
      );
    },

    /**
     * « Bilan 16 semaines » (lib/training-review) : niveau tiré de l'historique, charges
     * proposées rejouées et comparées, stagnations durables, volume × progrès par muscle.
     */
    get reviewRows(): ReviewRow[] {
      return this._review().rows;
    },

    /** Actions du bilan (+1 série, variante) applicables aux modèles en un geste. */
    get reviewActions(): ReviewActionRow[] {
      return this._review().actions;
    },

    _review(): { rows: ReviewRow[]; actions: ReviewActionRow[] } {
      const goal = readCoachGoalKey();
      const sessions = rawOf(this.sessions);
      const exercises = rawOf(this.exercises);
      const templates = rawOf(this.templates);
      return derived.get(
        `review:${this.userGoal ?? ''}:${goal}`,
        [sessions, exercises, templates, localIsoDay()],
        () => {
          const now = Date.now();
          const review = buildTrainingReview({
            sessions,
            exercises,
            templates,
            volume: this.volumeReport.rows,
            goal,
            now,
          });
          const rows = reviewRows(review, new Map(exercises.map((e) => [e.id, e.name])));
          const actions = rows.length
            ? buildReviewActions({ review, sessions, exercises, templates, now })
            : [];
          return { rows, actions };
        },
      );
    },

    /** Applique une action du bilan au modèle (annulable tant que la page est ouverte). */
    async applyReviewAction(row: ReviewActionRow): Promise<void> {
      const before = rawOf(this.templates);
      const next = applyReviewAction(before, row.action, new Date().toISOString());
      if (!next) {
        notify('info', 'Ce modèle a déjà changé : rien à faire.');
        return;
      }
      try {
        const deps = await getDeps();
        await saveTemplates(deps.storage, next);
      } catch (err) {
        notifyWriteFailed('le modèle', err);
        return;
      }
      this.reviewUndo = before;
      this.templates = next;
      this.templateIds = templateExerciseIds(next);
      this.reviewDone = reviewActionDone(row);
    },

    async undoReviewAction(): Promise<void> {
      const before = this.reviewUndo;
      if (!before) return;
      try {
        const deps = await getDeps();
        await saveTemplates(deps.storage, before);
      } catch (err) {
        notifyWriteFailed('le modèle', err);
        return;
      }
      this.templates = before;
      this.templateIds = templateExerciseIds(before);
      this.reviewUndo = null;
      this.reviewDone = '';
    },

    volumeBarClass(zone: VolumeZone): string {
      return zone === 'ok'
        ? 'bg-kinetic-teal'
        : zone === 'high'
          ? 'bg-kinetic-gold'
          : 'bg-kinetic-electric';
    },

    volumeZoneLabel(zone: VolumeZone): string {
      return { none: 'Rien', low: 'En dessous', ok: 'Dans la plage', high: 'Au-dessus' }[zone];
    },

    _analyticsSets(): AnalyticsSet[] {
      return this._derive('sets', (sessions, exercises) => {
        const muscleByEx = new Map<string, readonly string[]>();
        for (const ex of exercises) muscleByEx.set(ex.id, ex.muscles ?? []);
        return sessions.flatMap((sess) =>
          sess.entries.flatMap((e) =>
            workSetsOf(e.sets).map((s) => ({
              sessionId: sess.id,
              exerciseId: e.exerciseId,
              muscles: muscleByEx.get(e.exerciseId) ?? [],
              reps: s.reps,
              weightKg: s.weightKg,
              rpe: s.rpe,
              performedAt: s.performedAt,
            })),
          ),
        );
      });
    },

    _stats(): ExerciseStats[] {
      return this._derive('stats', () => perExerciseStats(this._analyticsSets()));
    },

    // ─── Aides UI ─────────────────────────────────────────────

    exerciseName(id: string): string {
      return rawOf(this.exercises).find((e) => e.id === id)?.name ?? id;
    },

    formatDate(iso: string): string {
      try {
        return frShortDate(new Date(iso));
      } catch {
        return iso;
      }
    },

    formatWeek(iso: string): string {
      // "2026-W17" → "S17"
      const m = iso.match(/-W(\d+)/);
      return m ? `S${m[1]}` : iso;
    },

    formatNumber(n: number, digits = 0): string {
      return frNumber(n, { maximumFractionDigits: digits });
    },

    /** Tonnage compact : en tonnes à partir de 100 000 kg (« 190,9 »), sinon en kg. */
    formatTonnage(kg: number): string {
      return kg >= 100000 ? this.formatNumber(kg / 1000, 1) : this.formatNumber(kg);
    },

    /** Pourcentage signé à la française : vrai signe moins, espace fine insécable avant « % ». */
    formatPct(pct: number): string {
      return (pct > 0 ? '+' : pct < 0 ? '\u2212' : '') + Math.abs(pct) + '\u202F%';
    },

    // ─── Stats globales (header) ─────────────────────────────

    get totalSessions(): number {
      return this.sessions.length;
    },

    get totalSets(): number {
      return this._derive('totalSets', (sessions) =>
        sessions.reduce(
          (acc, s) => acc + s.entries.reduce((a, e) => a + workSetsOf(e.sets).length, 0),
          0,
        ),
      );
    },

    get totalTonnage(): number {
      return this._derive('totalTonnage', (sessions) => {
        let t = 0;
        for (const s of sessions)
          for (const e of s.entries)
            for (const set of workSetsOf(e.sets))
              t += set.reps * set.weightKg * sidesOf(e.exerciseId);
        return Math.round(t);
      });
    },

    get consistency(): number {
      return this._derive('consistency', () => {
        const sets = this._analyticsSets();
        // Moins de 8 semaines d'entraînement : celles d'avant la première séance ne comptent pas.
        return consistencyScore(sets, weeksSinceFirst(sets, 8));
      });
    },

    // ─── Bilan de la semaine ─────────────────────────────────

    get weeklyReview(): WeeklyReview {
      return this._derive('weeklyReview', () => buildWeeklyReview(this._analyticsSets()));
    },

    /** Libellé + emoji de tendance pour la carte bilan hebdo. */
    weeklyTrendLabel(): string {
      const r = this.weeklyReview;
      switch (r.trend) {
        case 'up':
        case 'down':
          return r.tonnageDeltaPct === null
            ? 'En avance vs sem. passée'
            : `${this.formatPct(r.tonnageDeltaPct)} vs même période`;
        case 'first':
          return 'Première semaine de données';
        default:
          return 'Stable vs même période';
      }
    },

    // ─── Onglet FORCE : courbe e1RM par exercice ─────────────

    get exerciseStats(): ExerciseStats[] {
      return this._stats();
    },

    /** Choix « Exercice » : <optgroup> « Dans mes modèles » puis « Autres exercices »… */
    get exerciseGroups(): ExerciseSection<ExerciseStats>[] {
      return templateOptionGroups(this._stats(), this.templateIds, statId).groups;
    },

    /** …ou liste simple (aucun modèle, ou pas de mélange) : comportement d'avant. */
    get exerciseFlat(): ExerciseStats[] {
      return templateOptionGroups(this._stats(), this.templateIds, statId).flat;
    },

    // ─── Séance d'origine : filtre « Toutes | Legs A | Legs B » ────────

    /** Type de chaque séance (nom ACTUEL du modèle), une fois par historique. */
    _typeMap(): Map<string, SessionType> {
      const sessions = rawOf(this.sessions);
      const templates = rawOf(this.templates);
      return derived.get('types', [sessions, templates], () => sessionTypeMap(sessions, templates));
    },

    /**
     * Segments de l'exercice affiché (seulement s'il a été fait dans 2 types au moins) :
     * types qui ont un point sur la courbe e1RM, comptés en points (poids du corps exclu).
     */
    sessionFacets(): Array<{ key: string; text: string; label: string }> {
      const id = this.selectedExerciseId;
      const sessions = rawOf(this.sessions);
      const templates = rawOf(this.templates);
      const facets = derived.get(`facets:${id}`, [sessions, templates], () => {
        const n = new Map<string, number>();
        for (const p of this._forcePointsOf(sessions, id, this._typeMap()))
          n.set(p.typeKey, (n.get(p.typeKey) ?? 0) + 1);
        return exerciseSessionFacets(sessions, templates, id).flatMap((f) =>
          n.has(f.key) ? [{ ...f, count: n.get(f.key)! }] : [],
        );
      });
      if (facets.length < 2) return [];
      return [
        { key: HISTORY_ALL, text: 'Toutes', label: '' },
        ...facets.map((f) => ({ key: f.key, text: `${f.label} · ${f.count}`, label: f.label })),
      ];
    },

    /** Filtre appliqué : celui mémorisé pour l'exercice, s'il y est encore. */
    sessionFilterKey(): string {
      return resolveSessionFilter(
        this.sessionPrefs[this.selectedExerciseId] ?? HISTORY_ALL,
        this.sessionFacets(),
      );
    },

    /** « Legs B » (filtre actif), vide sur « Toutes ». */
    _sessionFilterLabel(): string {
      const key = this.sessionFilterKey();
      return this.sessionFacets().find((f) => f.key === key)?.label ?? '';
    },

    sessionFilterPressed(key: string): string {
      return this.sessionFilterKey() === key ? 'true' : 'false';
    },

    /** Choix d'un segment (ou d'une pastille de la légende), mémorisé pour l'exercice. */
    setSessionFilter(key: string): void {
      if (!this.sessionFacets().some((f) => f.key === key)) return; // « Autres » : rien
      this.sessionPrefs = withExerciseSessionPref(this.sessionPrefs, this.selectedExerciseId, key);
      writeDevice(STORAGE_KEYS.EXERCISE_SESSION_FILTER, JSON.stringify(this.sessionPrefs));
    },

    /** « Charge max estimée · Legs B » (« · Toutes les séances » s'il y a un choix). */
    forceSubtitle(): string {
      const label = this._sessionFilterLabel();
      if (label) return `Charge max estimée · ${label}`;
      return this.sessionFacets().length
        ? 'Charge max estimée · Toutes les séances'
        : 'Charge max estimée (1 rép.)';
    },

    forceEmptyText(): string {
      const label = this._sessionFilterLabel();
      return `Il faut au moins 2 séances avec cet exercice${label ? ` dans ${label}` : ''} pour tracer une courbe.`;
    },

    /** Points de la courbe : le type choisi, ou toutes les séances. */
    forcePoints(): ForcePoint[] {
      const exerciseId = this.selectedExerciseId;
      if (!exerciseId) return [];
      const key = this.sessionFilterKey();
      const types = this._typeMap();
      // Lue 7 fois par rendu (courbe, record, tendance…) : une seule passe par exercice.
      return this._derive(`force:${exerciseId}:${key}`, (sessions) => {
        const pts = this._forcePointsOf(sessions, exerciseId, types);
        return key === HISTORY_ALL ? pts : pts.filter((p) => p.typeKey === key);
      });
    },

    _forcePointsOf(
      sessions: readonly WorkoutSession[],
      exerciseId: string,
      types: ReadonlyMap<string, SessionType> = new Map(),
    ): ForcePoint[] {
      const points: ForcePoint[] = [];
      for (const session of sessions) {
        let best = 0;
        // Toutes les entrées de l'exercice (ajouté deux fois, superset).
        for (const s of workSetsOf(entrySetsOf(session, exerciseId))) {
          const e = estimateE1rmKg(s.weightKg, s.reps);
          if (e > best) best = e;
        }
        if (best > 0)
          points.push({
            x: Date.parse(session.startedAt),
            y: best,
            label: this.formatDate(session.startedAt),
            sessionId: session.id,
            typeKey: types.get(session.id)?.key ?? '',
          });
      }
      return points.sort((a, b) => a.x - b.x);
    },

    /** Courbes : une par type de séance sur « Toutes » (3 + « Autres »), sinon une seule. */
    forceSeries(): TypeSeries<ForcePoint>[] {
      const pts = this.forcePoints();
      if (this.sessionFilterKey() !== HISTORY_ALL || !this.sessionFacets().length) {
        return [{ key: '', label: '', slot: 0, points: pts }];
      }
      return seriesByType(pts, this._typeMap());
    },

    /** Légende « ● Legs A ● Legs B » (plusieurs courbes seulement) ; « Autres » inactif. */
    forceLegend(): Array<{ key: string; label: string; dot: string; off: boolean }> {
      const series = this.forceSeries();
      return series.length > 1
        ? series.map((g) => ({
            key: g.key,
            label: g.label,
            dot: SERIES_CLS[g.slot]!.replace('text-', 'bg-'),
            off: g.slot > 2,
          }))
        : [];
    },

    /** Dernières séances de l'exercice (filtre appliqué), liens vers la séance. */
    forceRecent(): Array<{ id: string; href: string; type: string; date: string; sets: string }> {
      const id = this.selectedExerciseId;
      const key = this.sessionFilterKey();
      const types = this._typeMap();
      return this._derive(`recent:${id}:${key}`, (sessions) =>
        exerciseHistory(filterByTemplate(sessions, rawOf(this.templates), key), id, {
          limit: 3,
          typeOf: (s) => types.get(s.id)!,
        }).recent.map((r) => ({
          id: r.sessionId,
          href: `/seances?seance=${encodeURIComponent(r.sessionId)}`,
          type: r.typeLabel ?? '',
          date: historyDateLabel(r.startedAt),
          sets: r.label,
        })),
      );
    },

    /** Parcours au doigt de la courbe e1RM (directive x-scrub) : un point par séance. */
    forceScrub(): ScrubData | null {
      const pts = this.forcePoints();
      if (pts.length < 2) return null;
      const g = forceChartGeometry(pts);
      // Plusieurs courbes : « 12 nov. · Legs B ».
      const types = this.forceLegend().length ? this._typeMap() : null;
      return {
        w: g.W,
        h: g.H,
        top: g.padT - 4,
        bottom: g.padT + g.plotH,
        points: pts.map((p) => ({
          x: g.sx(p.x),
          y: g.sy(p.y),
          label: types ? `${p.label} · ${types.get(p.sessionId)?.label ?? ''}` : p.label,
          value: `${this.formatNumber(p.y, 1)} kg`,
        })),
      };
    },

    /**
     * Courbe e1RM (style Santé iOS) : trait lissé bleu, aire en fondu, grille
     * horizontale discrète, repère sur la dernière valeur et sur le record.
     * Les gris (grille, légendes) suivent `currentColor` pour le mode clair.
     */
    forceSvg(): string {
      const pts = this.forcePoints();
      if (pts.length < 2) return '';
      // Couleurs du thème : l'accent suit --kinetic-neon (thèmes débloqués,
      // mode clair) via la classe text-kinetic-neon + currentColor, car x-svg
      // retire les attributs style ; le record reste ambre (--k-warning, via
      // la classe text-kinetic-gold posée sur ses propres tracés).
      const LINE = 'currentColor';
      const BEST_CLASS = 'text-kinetic-gold';
      const { W, H, padL, padR, padT, plotH, rawMax, step, minY, maxY, sx, sy, ys } =
        forceChartGeometry(pts);
      const f = (n: number) => n.toFixed(1);

      // Grille + graduations à droite
      let grid = '';
      for (let v = minY; v <= maxY + step / 2; v += step) {
        const y = f(sy(v));
        grid += `<line x1="${padL}" x2="${W - padR}" y1="${y}" y2="${y}" stroke="currentColor" stroke-opacity="0.18" stroke-width="1" vector-effect="non-scaling-stroke"${v > minY ? ' stroke-dasharray="2 3"' : ''}/>`;
        grid += `<text x="${W - padR + 6}" y="${y}" fill="currentColor" font-size="11" dominant-baseline="middle" style="font-variant-numeric:tabular-nums">${this.formatNumber(v, 1)}</text>`;
      }

      // Trait lissé : courbe de Bézier à tangentes horizontales (pas de dépassement)
      const xy = pts.map((p) => [sx(p.x), sy(p.y)] as const);
      const smooth = (ps: readonly ForcePoint[]): string => {
        let d = '';
        ps.forEach((p, i) => {
          const x1 = sx(p.x),
            y1 = sy(p.y);
          if (i === 0) d = `M ${f(x1)} ${f(y1)}`;
          else {
            const x0 = sx(ps[i - 1]!.x),
              y0 = sy(ps[i - 1]!.y);
            const mx = (x0 + x1) / 2;
            d += ` C ${f(mx)} ${f(y0)} ${f(mx)} ${f(y1)} ${f(x1)} ${f(y1)}`;
          }
        });
        return d;
      };
      // Une courbe par type de séance (« Toutes ») ; fondu sous la première seulement.
      const series = this.forceSeries();
      const first = series[0]!.points;
      const base = f(padT + plotH);
      const area = `${smooth(first)} L ${f(sx(first.at(-1)!.x))} ${base} L ${f(sx(first[0]!.x))} ${base} Z`;
      // Points : seulement quand la série est courte, sinon le trait suffit
      const lines = series
        .map(
          (g) =>
            `<g class="${SERIES_CLS[g.slot]}"><path d="${smooth(g.points)}" fill="none" stroke="${LINE}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"${SERIES_DASH[g.slot]}/>${
              pts.length <= 12
                ? g.points
                    .map(
                      (p) =>
                        `<circle cx="${f(sx(p.x))}" cy="${f(sy(p.y))}" r="2.5" fill="${LINE}"><title>${p.label} : ${loc(p.y.toFixed(1))} kg</title></circle>`,
                    )
                    .join('')
                : ''
            }</g>`,
        )
        .join('');

      // Record (jaune) et dernière valeur (halo bleu)
      // Première fois au maximum : une égalité plus tard n'est pas un nouveau record.
      const bestIdx = ys.indexOf(rawMax);
      const lastIdx = pts.length - 1;
      const [bx, by] = xy[bestIdx]!;
      const [lx, ly] = xy[lastIdx]!;
      const best =
        bestIdx !== lastIdx
          ? `<circle cx="${f(bx)}" cy="${f(by)}" r="4.5" class="${BEST_CLASS}" fill="currentColor" stroke="#000" stroke-opacity="0.35" stroke-width="1.5"><title>Record ${pts[bestIdx]!.label} : ${loc(rawMax.toFixed(1))} kg</title></circle>`
          : '';
      const lastSlot = series.find((g) => g.points.includes(pts[lastIdx]!))?.slot ?? 0;
      const lastClass = ` class="${bestIdx === lastIdx ? BEST_CLASS : SERIES_CLS[lastSlot]}"`;
      const lastFill = LINE;
      const last = `<g${lastClass}><line x1="${f(lx)}" x2="${f(lx)}" y1="${f(ly)}" y2="${base}" stroke="${lastFill}" stroke-opacity="0.35" stroke-width="1" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"/><circle cx="${f(lx)}" cy="${f(ly)}" r="9" fill="${lastFill}" fill-opacity="0.2"/><circle cx="${f(lx)}" cy="${f(ly)}" r="4.5" fill="${lastFill}" stroke="#fff" stroke-opacity="0.85" stroke-width="1.5"><title>${pts[lastIdx]!.label} : ${pts[lastIdx]!.y.toFixed(1)} kg</title></circle></g>`;

      // Dates de début et de fin sous l'axe
      const xLabels =
        `<text x="${padL}" y="${H - 4}" fill="currentColor" font-size="11">${pts[0]!.label}</text>` +
        `<text x="${W - padR}" y="${H - 4}" fill="currentColor" font-size="11" text-anchor="end">${pts[lastIdx]!.label}</text>`;

      const names = series.length > 1 ? ` : ${series.map((g) => g.label).join(', ')}` : '';
      return `<svg width="100%" viewBox="0 0 ${W} ${H}" role="img" aria-label="Courbe e1RM${names}">
        <defs>
          <linearGradient id="k-force-fill" class="text-kinetic-neon" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="currentColor" stop-opacity="0.36"/>
            <stop offset="0.7" stop-color="currentColor" stop-opacity="0.06"/>
            <stop offset="1" stop-color="currentColor" stop-opacity="0"/>
          </linearGradient>
        </defs>
        ${grid}
        <path d="${area}" fill="url(#k-force-fill)"/>${lines}
        <g class="text-kinetic-neon">${best}${last}</g>${xLabels}
      </svg>`;
    },

    forceHasData(): boolean {
      return this.forcePoints().length >= 2;
    },

    /** Dernière e1RM de l'exercice sélectionné (0 si aucune). */
    forceLatest(): number {
      const pts = this.forcePoints();
      return pts.length ? pts.at(-1)!.y : 0;
    },

    /** Meilleure e1RM de l'exercice sélectionné (0 si aucune). */
    forceBest(): number {
      const pts = this.forcePoints();
      return pts.length ? Math.max(...pts.map((p) => p.y)) : 0;
    },

    /**
     * Points de l'évolution : sur « Toutes » à plusieurs courbes, ceux du type de la
     * dernière séance (jamais une séance légère comparée à une lourde).
     */
    _trendPoints(): ForcePoint[] {
      const pts = this.forcePoints();
      const key = pts.at(-1)?.typeKey;
      return this.forceLegend().length ? pts.filter((p) => p.typeKey === key) : pts;
    },

    /** Évolution depuis la première séance : « +8 % depuis le 3 mars » (« · Legs B »). */
    forceDeltaLabel(): string {
      const pts = this._trendPoints();
      if (pts.length < 2) return '';
      const first = pts[0]!;
      const last = pts.at(-1)!;
      const pct = Math.round(((last.y - first.y) / first.y) * 100);
      const type = this.forceLegend().length
        ? ` · ${this._typeMap().get(last.sessionId)?.label}`
        : '';
      return `${this.formatPct(pct)} depuis le ${first.label}${type}`;
    },

    /** Sens de l'évolution e1RM : 'up' | 'down' | 'flat'. */
    forceTrend(): 'up' | 'down' | 'flat' {
      const pts = this._trendPoints();
      if (pts.length < 2) return 'flat';
      const d = pts.at(-1)!.y - pts[0]!.y;
      return d > 0.05 ? 'up' : d < -0.05 ? 'down' : 'flat';
    },

    // ─── Plateaux (alerte de stagnation) ─────────────────────

    async _loadPlateauDismissed(): Promise<void> {
      const { storage } = await getDeps();
      const [dismissed, caps, life] = await Promise.all([
        storage.get<PlateauDismissals>(STORAGE_KEYS.PLATEAU_DISMISSED),
        storage.get<Record<string, number>>(STORAGE_KEYS.LOAD_CAPS),
        readLifeFacts(storage, new Date()),
      ]);
      this.plateauDismissed = dismissed ?? {};
      this._loadCaps = caps ?? {};
      this._life = life;
      plateauCache.map.clear();
    },

    /** Contexte de charge par exercice (mêmes règles que Séances), par historique. */
    _loadContexts() {
      const sessions = rawOf(this.sessions);
      const exercises = rawOf(this.exercises);
      const templates = rawOf(this.templates);
      const goal = readCoachGoalKey();
      return derived.get(`contexts:${goal}`, [sessions, exercises, templates], () =>
        exerciseContexts(sessions, exercises, templates, goal),
      );
    },

    /** Séries par semaine (14 jours) du muscle principal de l'exercice : pistes de volume. */
    _weeklySets(exerciseId: string): number | undefined {
      const { map, muscles } = this._muscleMap();
      return weeklySetsOf(map, muscles.get(exerciseId) ?? []) || undefined;
    },
    _muscleMap() {
      return this._derive('muscle-map', (sessions, exercises) => {
        const muscles = new Map(exercises.map((e) => [e.id, e.muscles ?? []]));
        const map = buildMuscleMap({
          sessions,
          musclesOf: (id) => muscles.get(id) ?? [],
          days: WEEKLY_VOLUME_DAYS,
        });
        const rhythm = regionRhythm({
          sessions,
          musclesOf: (id) => muscles.get(id) ?? [],
          days: WEEKLY_VOLUME_DAYS,
        });
        const facts = muscleFacts(sessions, exercises, new Date());
        return { map, muscles, rhythm, facts };
      });
    },

    /** Plateau en cours sur l'exercice (null si aucun ou masqué). Mis en cache par historique. */
    plateau(exerciseId: string): PlateauReport | null {
      const now = Date.now();
      if (!exerciseId || isPlateauDismissed(this.plateauDismissed, exerciseId, now)) return null;
      const cache = plateauCache;
      if (cache.sessions !== this.sessions) {
        cache.sessions = this.sessions;
        cache.map.clear();
      }
      if (!cache.map.has(exerciseId)) {
        // Même décision que Séances : pas d'alerte quand le coach fait monter ou alléger, ni
        // quand un programme publié décide des charges.
        const ctx = this._loadContexts().get(exerciseId);
        const report =
          ctx && !ctx.planned
            ? decideExercise(
                { ...ctx, now, maxKg: Number(this._loadCaps[exerciseId]) || undefined },
                { weeklySets: this._weeklySets(exerciseId) },
              ).plateau
            : null;
        cache.map.set(exerciseId, report && { ...report, exerciseId });
        if (report) {
          const facts = { ...this._life, ...this._muscleMap().facts(exerciseId) };
          const suggestions = refineSuggestions(report, facts).filter(
            (s) => s.id !== 'volume' || !this._volumeTaken(exerciseId),
          );
          cache.map.set(exerciseId, { ...report, exerciseId, suggestions });
        }
      }
      return cache.map.get(exerciseId) ?? null;
    },

    /** Une seule série de plus par muscle : un exercice de la liste la propose déjà. */
    _volumeTaken(exerciseId: string): boolean {
      const { muscles } = this._muscleMap();
      const main = muscles.get(exerciseId)?.[0];
      if (!main) return false;
      return [...plateauCache.map].some(
        ([id, p]) =>
          id !== exerciseId &&
          muscles.get(id)?.[0] === main &&
          p?.suggestions.some((s) => s.id === 'volume'),
      );
    },

    /** Exercices en plateau (liste de l'onglet Force). */
    get plateaus(): PlateauReport[] {
      return this.exerciseStats.flatMap((st) => this.plateau(st.exerciseId) ?? []);
    },

    /** Plateau de l'exercice affiché, en liste (0 ou 1) pour nommer la variable dans x-for. */
    get selectedPlateaus(): PlateauReport[] {
      const p = this.plateau(this.selectedExerciseId);
      return p ? [p] : [];
    },

    get otherPlateaus(): PlateauReport[] {
      return this.plateaus.filter((p) => p.exerciseId !== this.selectedExerciseId);
    },

    plateauTitle(p: PlateauReport): string {
      return `Plateau depuis ${p.sessions} séances`;
    },

    /** « Meilleure série : 47,5 kg × 8, le 3 nov. » */
    plateauSince(p: PlateauReport): string {
      const set = p.topKg > 0 ? `${loc(String(p.topKg))} kg × ${p.topReps}` : `${p.topReps} reps`;
      return `Meilleure série : ${set}, le ${this.formatDate(p.since)}`;
    },

    /** Détail d'une piste ; la variante cite les alternatives du catalogue. */
    suggestionDetail(p: PlateauReport, sg: PlateauSuggestion): string {
      if (sg.id !== 'variant') return sg.detail;
      const target = this.exercises.find((e) => e.id === p.exerciseId);
      if (!target) return sg.detail;
      const alts = suggestSubstitutions({
        target,
        candidates: this.exercises,
        limit: 2,
      });
      return alts.length
        ? `${sg.detail} Par exemple : ${alts.map((a) => a.exercise.name).join(', ')}.`
        : sg.detail;
    },

    selectExercise(id: string): void {
      this.selectedExerciseId = id;
    },

    /** « Masquer pour cet exercice » : quelques semaines. */
    async hidePlateau(exerciseId: string): Promise<void> {
      this.plateauDismissed = dismissPlateau(this.plateauDismissed, exerciseId, Date.now());
      const deps = await getDeps();
      await deps.storage.set(STORAGE_KEYS.PLATEAU_DISMISSED, this.plateauDismissed);
      notify('info', 'Alerte masquée pour 3 semaines sur cet exercice.');
    },

    /** Ouvre la feuille « Nouvel objectif » (composant strengthGoals) pour l'exercice affiché. */
    newGoalForSelected(): void {
      window.dispatchEvent(new CustomEvent('k-goal-new', { detail: this.selectedExerciseId }));
    },

    // ─── Présentation (anneaux, barres, trophées) ────────────

    /** Mois du bilan : le mois écoulé, ou celui en cours pour qui vient de commencer. */
    _recapMonth() {
      const now = new Date();
      const last = defaultRecapPeriod(now);
      const { end } = recapRange(last);
      const before = this.sessions.some((s) => isoLocalDay(s.startedAt) <= end);
      return this.sessions.length && !before ? shiftRecapPeriod(last, 1) : last;
    },
    /** Année du bilan : celle de la dernière séance (le 1er janvier, la nouvelle est vide). */
    _recapYear(): string {
      const today = localIsoDay();
      const last = rawOf(this.sessions).reduce((max, s) => {
        const day = isoLocalDay(s.startedAt);
        return day > max && day <= today ? day : max;
      }, '');
      return (last || today).slice(0, 4);
    },
    /** Entrée permanente du bilan : le mois écoulé et l'année. */
    get recapMonthTitle(): string {
      return `Bilan ${recapOf(this._recapMonth())}`;
    },
    get recapMonthHref(): string {
      return `/bilan?periode=${this._recapMonth().key}`;
    },
    get recapYearTitle(): string {
      return `Bilan ${this._recapYear()}`;
    },
    get recapYearHref(): string {
      return `/bilan?periode=${this._recapYear()}`;
    },

    /** Style de l'anneau de régularité : `--p` borné à 0–100 (build CSP). */
    get consistencyRingStyle(): string {
      const p = Math.max(0, Math.min(100, Math.round(Number(this.consistency) || 0)));
      return `--p: ${p}`;
    },

    /** Barre de tonnage : la semaine en cours en accent plein, les autres atténuées. */
    barClass(i: number): string {
      return i === this.weeklyBuckets.length - 1
        ? 'bg-gradient-to-t from-kinetic-neon/80 to-kinetic-neon'
        : 'bg-kinetic-neon/30';
    },

    // ─── Onglet VOLUME : tonnage hebdo ───────────────────────

    get weeklyBuckets(): VolumeBucket[] {
      // Limite aux 12 dernières semaines pour une lecture mobile claire
      return this._derive('weeklyBuckets', () => weeklyVolume(this._analyticsSets()).slice(-12));
    },

    volumeMax(): number {
      const max = Math.max(0, ...this.weeklyBuckets.map((b) => b.tonnageKg));
      return max || 1;
    },

    barHeightPct(tonnageKg: number): number {
      return Math.min(100, Math.round((tonnageKg / this.volumeMax()) * 100));
    },

    // ─── Onglet MUSCLES : répartition ────────────────────────

    get muscles(): MuscleShare[] {
      return this._derive('muscles', () => muscleDistribution(this._analyticsSets()));
    },

    muscleLabel(m: string): string {
      const label = muscleOptionLabel(m);
      return label !== m ? label : m.charAt(0).toUpperCase() + m.slice(1);
    },

    // ─── Onglet RECORDS : timeline PR ────────────────────────

    /** « 100 kg × 5 · Push A · 12 mars » : record et séance où il a été fait. */
    prDetail(pr: PersonalRecord): string {
      const type = this._typeMap().get(pr.sessionId)?.label;
      return `${pr.weightKg} kg × ${pr.reps} · ${type ? `${type} · ` : ''}${this.formatDate(pr.achievedAt)}`;
    },

    prHref(pr: PersonalRecord): string {
      return `/seances?seance=${encodeURIComponent(pr.sessionId)}`;
    },

    get records(): PersonalRecord[] {
      return this._derive('records', () => [...detectPRs(this._analyticsSets())].reverse());
    },

    // ─── Onglet HEATMAP : activité 20 semaines ───────────────

    /**
     * Retourne une grille de 20 semaines × 7 jours.
     * Chaque cellule : { iso, count, label }
     * count = nombre de séances ce jour-là (0, 1, 2+)
     */
    get heatmapGrid(): Array<Array<{ iso: string; count: number; label: string; dayIdx: number }>> {
      // Compter les séances par date ISO (YYYY-MM-DD)
      const byDate = new Map<string, number>();
      for (const s of rawOf(this.sessions)) {
        // Jour LOCAL : startedAt est en UTC (une séance à 0 h 30 tombait la veille).
        const iso = isoLocalDay(s.startedAt);
        byDate.set(iso, (byDate.get(iso) ?? 0) + 1);
      }

      const WEEKS = 20;
      const today = new Date();
      // Aller au lundi de la semaine en cours
      const dayOfWeek = today.getDay(); // 0=dimanche
      // Reculer jusqu'au dimanche précédent pour avoir des semaines L→D
      const weekStart = new Date(today);
      // On veut que chaque colonne = une semaine (lundi → dimanche)
      // On part du dernier dimanche passé
      const diffToSunday = dayOfWeek; // 0 si dimanche, 1 si lundi…
      weekStart.setDate(today.getDate() - diffToSunday - (WEEKS - 1) * 7);

      const weeks: Array<Array<{ iso: string; count: number; label: string; dayIdx: number }>> = [];
      for (let w = 0; w < WEEKS; w++) {
        const days: Array<{ iso: string; count: number; label: string; dayIdx: number }> = [];
        for (let d = 0; d < 7; d++) {
          const cell = new Date(weekStart);
          cell.setDate(weekStart.getDate() + w * 7 + d);
          // Jour local de la case (toISOString décalait toute la grille d'un jour
          // quand la page était ouverte entre minuit et 1–2 h).
          const iso = localIsoDay(cell);
          const count = byDate.get(iso) ?? 0;
          const isFuture = cell > today;
          days.push({
            iso,
            count: isFuture ? -1 : count,
            label: isFuture
              ? ''
              : frDate(cell, {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                }),
            dayIdx: d,
          });
        }
        weeks.push(days);
      }
      return weeks;
    },

    /** Teinte d'une case : vert système en 3 intensités, gris de remplissage sinon. */
    heatmapColor(count: number): string {
      if (count < 0) return 'bg-kinetic-elevated opacity-40'; // futur
      if (count === 0) return 'bg-kinetic-elevated';
      if (count === 1) return 'bg-kinetic-teal/45';
      if (count === 2) return 'bg-kinetic-teal/75';
      return 'bg-kinetic-teal';
    },

    get longestStreak(): number {
      if (this.sessions.length === 0) return 0;
      const dates = [...new Set(rawOf(this.sessions).map((s) => isoLocalDay(s.startedAt)))]
        .filter(Boolean)
        .sort();
      let best = 1,
        cur = 1;
      for (let i = 1; i < dates.length; i++) {
        const prev = new Date(dates[i - 1]!);
        const curr = new Date(dates[i]!);
        const diff = (curr.getTime() - prev.getTime()) / 86_400_000;
        if (diff === 1) {
          cur++;
          best = Math.max(best, cur);
        } else cur = 1;
      }
      return best;
    },

    get avgSessionsPerWeek(): number {
      if (this.sessions.length < 2) return this.sessions.length;
      const dates = rawOf(this.sessions).map((s) => Date.parse(s.startedAt));
      const span = (Math.max(...dates) - Math.min(...dates)) / (7 * 86_400_000);
      return span < 0.5
        ? this.sessions.length
        : Math.round((this.sessions.length / span) * 10) / 10;
    },

    // ─── Onglet COMPARER : deux périodes ─────────────────────

    cmpPreset: 'month' as ComparePreset,
    /** Plages personnalisées (AAAA-MM-JJ, champs date). */
    cmpAStart: '',
    cmpAEnd: '',
    cmpBStart: '',
    cmpBEnd: '',
    _bodyweight: null as Array<{ date: string; weight: number }> | null,
    _cmpCache: null as { key: string; value: PeriodComparison | null } | null,

    async _loadBodyweight(): Promise<void> {
      if (this._bodyweight) return;
      this._bodyweight = [];
      try {
        const deps = await getDeps();
        const bw = await deps.storage.get<Array<{ date: string; weight: number }>>(
          STORAGE_KEYS.BODYWEIGHT_ENTRIES,
        );
        this._bodyweight = Array.isArray(bw) ? bw : [];
      } catch (err) {
        console.warn('[progression] pesées indisponibles :', err);
      }
    },

    setPreset(p: ComparePreset): void {
      if (p === 'custom' && !this.cmpAStart) {
        // Point de départ : les plages du préréglage en cours, modifiables.
        const r = this.cmpRanges();
        if (r) {
          this.cmpAStart = r.a.start;
          this.cmpAEnd = r.a.end;
          this.cmpBStart = r.b.start;
          this.cmpBEnd = r.b.end;
        }
      }
      this.cmpPreset = p;
    },

    cmpRanges(): { a: DayRange; b: DayRange } | null {
      if (this.cmpPreset !== 'custom') return presetRanges(this.cmpPreset, new Date());
      const a = normalizeRange(this.cmpAStart, this.cmpAEnd);
      const b = normalizeRange(this.cmpBStart, this.cmpBEnd);
      return a && b ? { a, b } : null;
    },

    get comparison(): PeriodComparison | null {
      const r = this.cmpRanges();
      const bw = this._bodyweight ?? [];
      const key = `${r?.a.start}|${r?.a.end}|${r?.b.start}|${r?.b.end}|${this.sessions.length}|${bw.length}`;
      if (this._cmpCache?.key === key) return this._cmpCache.value;
      const value = r
        ? comparePeriods(
            {
              sessions: rawOf(this.sessions),
              musclesByExercise: new Map(rawOf(this.exercises).map((e) => [e.id, e.muscles ?? []])),
              bodyweight: bw,
            },
            r.a,
            r.b,
          )
        : null;
      this._cmpCache = { key, value };
      return value;
    },

    cmpLabel(which: 'a' | 'b'): string {
      const r = this.cmpRanges();
      return r ? formatRange(r[which]) : '';
    },

    /** Valeur d'un indicateur pour la période A ou B (« — » sans donnée). */
    cmpValue(m: MetricDelta, which: 'a' | 'b'): string {
      const v = m[which];
      if (v === null) return '\u2014';
      const text = m.key === 'tonnage' ? this.formatTonnage(v) : this.formatNumber(v, 1);
      const unit = m.key === 'tonnage' && v >= 100000 ? 't' : m.unit;
      return unit ? `${text}\u00A0${unit}` : text;
    },

    /** Écart en % : « +12 % », « nouveau » si la référence est vide, « = » si stable. */
    cmpDelta(m: MetricDelta | RowDelta): string {
      if (m.pct !== null) return this.formatPct(m.pct);
      const a = m.a ?? 0;
      return a > 0 && !m.b ? 'nouveau' : m.trend === 'flat' ? '=' : '\u2014';
    },

    /** Couleur de l'écart : turquoise si mieux, corail si moins bien, gris sinon. */
    cmpToneClass(m: MetricDelta | RowDelta): string {
      const tone =
        'tone' in m ? m.tone : m.trend === 'up' ? 'good' : m.trend === 'down' ? 'bad' : 'neutral';
      return tone === 'good'
        ? 'text-kinetic-teal'
        : tone === 'bad'
          ? 'text-kinetic-neon'
          : 'text-gray-400';
    },

    get avgDurationMin(): number {
      const withDuration = rawOf(this.sessions).filter((s) => s.durationMin);
      if (!withDuration.length) return 0;
      return Math.round(
        withDuration.reduce((a, s) => a + (s.durationMin ?? 0), 0) / withDuration.length,
      );
    },
  };
}
