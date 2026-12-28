/**
 * Records page — vue agrégée de tous les records personnels (meilleur e1RM par
 * exercice). Source de vérité = sessions enregistrées + détection PR via
 * analytics domain.
 */
import { loc } from '../lib/num';
import { readDevice, writeDevice } from '../lib/device-store';
import {
  frDate,
  STORAGE_KEYS,
  detectPRs,
  wilks2020,
  ipfGoodlift,
  dotsScore,
  tierFromIpfGl,
  type AnalyticsSet,
  type StrengthSex,
  type StrengthTier,
  loadSetsOf,
  timedRecords,
  exerciseMeasure,
  formatDuration,
  formatDistance,
  currentBodyweightKg,
  templateExerciseIds,
  templateSections,
  hasTemplateSplit,
  hiddenExercisesHint,
  effectiveTemplateScope,
  parseTemplateScope,
  type ExerciseSection,
  type TemplateScope,
  type SessionType,
  sessionTypeMap,
} from '@kinetic/core';
import { getDeps } from '../deps';
import type { Exercise, WorkoutSession } from '../lib/training/types';
import { loadExercises, loadSessions, loadTemplates } from '../lib/training/storage';
import { notify } from '../lib/notify';

const RECENT_DAYS = 7;

/** Records e1RM affichés d'abord ; tous à la demande. */
const FIRST_RECORDS = 10;
/** « Voir les N records » : gardé le temps de la visite (« Retour » retrouve sa place). */
let expanded = false;

/**
 * Exemple montré tant qu'il n'y a pas de record : chiffres inventés, dits comme tels. La charge
 * max estimée est celle que Kinetic calculerait (tests/unit/first-days-examples.test.ts).
 */
export const EXAMPLE_RECORDS = [
  { id: 'sq', name: 'Squat barre', set: '80 kg × 6', when: 'hier', e1rm: 96, pct: 100 },
  { id: 'hipthrust', name: 'Hip thrust', set: '70 kg × 9', when: 'il y a 3 j', e1rm: 91, pct: 95 },
  { id: 'row', name: 'Rowing barre', set: '50 kg × 9', when: 'il y a 5 j', e1rm: 65, pct: 68 },
] as const;

const byExerciseId = (r: { exerciseId: string }): string => r.exerciseId;

/** Filtre « Mes modèles / Tous » mémorisé sur l'appareil (localStorage, non synchronisé). */
function readSavedScope(): TemplateScope | null {
  return parseTemplateScope(readDevice(STORAGE_KEYS.EXERCISE_SCOPE));
}

/** Record d'un exercice chronométré : meilleure durée, ou plus longue distance. */
interface TimedDisplayRecord {
  exerciseId: string;
  exerciseName: string;
  /** « 2:15 », « 400 m ». */
  main: string;
  /** « Plus longue distance · 1:45 · Push A · il y a 3 j ». */
  detail: string;
  achievedAt: string;
  /** Lien vers la séance du record (vide : séance inconnue). */
  href: string;
}

/** Lien vers une séance de l'historique : « /seances?seance=<id> ». */
function sessionHref(id: string | undefined): string {
  return id ? `/seances?seance=${encodeURIComponent(id)}` : '';
}

/** « Push A · il y a 3 j » : séance du record et date. */
function whereLabel(
  types: ReadonlyMap<string, SessionType>,
  id: string | undefined,
  date: string,
): string {
  const type = id ? types.get(id)?.label : '';
  return type ? `${type} · ${date}` : date;
}

interface DisplayRecord {
  exerciseId: string;
  exerciseName: string;
  weightKg: number;
  weightLabel: string;
  reps: number;
  e1rmKg: number;
  achievedAt: string;
  isRecent: boolean;
  /** « Push A · il y a 3 j ». */
  dateLabel: string;
  href: string;
}

/** « hier », « il y a 3 j » : jours CALENDAIRES, comme la feuille Historique et Séances. */
function formatDateLabel(iso: string, now: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '—';
  const day = (ms: number): number => {
    const d = new Date(ms);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  };
  const days = Math.round((day(now) - day(t)) / 86_400_000);
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return 'hier';
  if (days < 7) return `il y a ${days} j`;
  try {
    return frDate(new Date(t), { day: '2-digit', month: 'short' });
  } catch {
    return iso.slice(0, 10);
  }
}

function formatWeight(weightKg: number): string {
  return weightKg === 0 ? 'PC' : `${loc(Math.round(weightKg * 100) / 100)} kg`;
}

const TIER_LABELS_FR: Record<StrengthTier, string> = {
  beginner: 'Débutant',
  novice: 'Novice',
  intermediate: 'Intermédiaire',
  advanced: 'Avancé',
  elite: 'Élite',
};

interface SbdRecords {
  squat: number;
  bench: number;
  deadlift: number;
}

function detectLiftCategory(name: string): keyof SbdRecords | null {
  const n = name.toLowerCase();
  if (/squat/.test(n) && !/front|hack|goblet|split/.test(n)) return 'squat';
  if (/(bench[\s-]?press|developpe[\s-]?couche|d[ée]velopp[ée][\s-]?couch[ée])/.test(n))
    return 'bench';
  if (/(deadlift|souleve[\s-]?de[\s-]?terre|s[ou]l[èe]v[ée][\s-]?de[\s-]?terre)/.test(n))
    return 'deadlift';
  return null;
}

export function records() {
  return {
    loading: true,
    records: [] as DisplayRecord[],
    timedRecords: [] as TimedDisplayRecord[],
    examples: EXAMPLE_RECORDS,
    _onSessionSaved: null as (() => void) | null,
    sort: 'recent' as 'e1rm' | 'recent' | 'name',
    /** Exercices présents dans au moins un modèle de séance. */
    templateIds: new Set<string>(),
    /** Choix mémorisé du filtre (null = jamais choisi : « Mes modèles » par défaut). */
    savedScope: null as TemplateScope | null,

    /** Filtre utile : les records (e1RM et durée/distance) mélangent exercices de mes modèles et autres. */
    get scopeAvailable(): boolean {
      const all: Array<{ exerciseId: string }> = [...this.records, ...this.timedRecords];
      return hasTemplateSplit(all, this.templateIds, byExerciseId);
    },

    /** Sans record e1RM (section masquée), le filtre s'affiche dans « Durée et distance ». */
    get scopeInTimed(): boolean {
      return this.scopeAvailable && this.records.length === 0;
    },

    /** Titre de la liste e1RM : il suit le filtre. */
    get recordsTitle(): string {
      return this.scope === 'templates'
        ? 'Records de mes modèles · e1RM'
        : 'Tous les records · e1RM';
    },

    /** Filtre appliqué (« Tous » quand il n'est pas proposé). */
    get scope(): TemplateScope {
      return effectiveTemplateScope(this.savedScope, this.scopeAvailable);
    },

    scopePressed(scope: TemplateScope): 'true' | 'false' {
      return this.scope === scope ? 'true' : 'false';
    },

    setScope(scope: TemplateScope): void {
      this.savedScope = scope;
      writeDevice(STORAGE_KEYS.EXERCISE_SCOPE, scope);
    },

    /** « Tous les records » : exercices de mes modèles en tête (ou seuls), dans l'ordre du tri. */
    get recordSections(): ExerciseSection<DisplayRecord>[] {
      let left = this._limited ? FIRST_RECORDS : Infinity;
      return this._allSections
        .map((sec) => {
          const items = sec.items.slice(0, left);
          left -= items.length;
          return { ...sec, items };
        })
        .filter((sec) => sec.items.length > 0);
    },

    get _allSections(): ExerciseSection<DisplayRecord>[] {
      return templateSections(this.sortedRecords, this.templateIds, byExerciseId, this.scope);
    },

    /** « Tous » choisi face à « Mes modèles » : tout est montré, « Autres exercices » compris. */
    get _limited(): boolean {
      return !this.showingAll && !(this.scopeAvailable && this.scope === 'all');
    },
    showingAll: expanded,
    showAll(): void {
      expanded = true;
      this.showingAll = true;
    },
    /** « Voir les 20 records » ; vide : tout est déjà affiché. */
    get showAllLabel(): string {
      const total = this._allSections.reduce((n, sec) => n + sec.items.length, 0);
      return this._limited && total > FIRST_RECORDS ? `Voir les ${total} records` : '';
    },

    /** « Durée et distance » : même filtre, mêmes groupes. */
    get timedSections(): ExerciseSection<TimedDisplayRecord>[] {
      return templateSections(this.timedRecords, this.templateIds, byExerciseId, this.scope);
    },

    /** « 2 exercices masqués · Tout afficher » sous la liste e1RM (filtre « Mes modèles »). */
    get hiddenHint(): string {
      return this._hiddenHint(this.records);
    },

    /** Idem pour « Durée et distance » (la section reste visible pour le dire). */
    get timedHiddenHint(): string {
      return this._hiddenHint(this.timedRecords);
    },

    _hiddenHint(list: ReadonlyArray<{ exerciseId: string }>): string {
      if (this.scope !== 'templates') return '';
      return hiddenExercisesHint(list.filter((r) => !this.templateIds.has(r.exerciseId)).length);
    },

    // ─── Strength scores ────────────────────────────────────────
    scoreBodyweightKg: 0,
    scoreSex: 'male' as StrengthSex,
    showScoresEditor: false,

    get topE1rm(): number {
      if (this.records.length === 0) return 0;
      return Math.round(Math.max(...this.records.map((r) => r.e1rmKg)));
    },

    /** Part du record dans le meilleur e1RM (0–100), pour la jauge de la carte. */
    recordBarStyle(r: DisplayRecord): string {
      const top = this.topE1rm;
      const pct = top > 0 ? Math.max(4, Math.min(100, Math.round((r.e1rmKg / top) * 100))) : 0;
      return `width: ${pct}%`;
    },

    get recentCount(): number {
      return this.records.filter((r) => r.isRecent).length;
    },

    get sbdTotalKg(): number {
      const sbd = this._sbdMaxByCategory();
      return Math.round((sbd.squat + sbd.bench + sbd.deadlift) * 10) / 10;
    },

    get sbdBreakdown(): SbdRecords {
      return this._sbdMaxByCategory();
    },

    get wilksScore(): number {
      return wilks2020(this.sbdTotalKg, this.scoreBodyweightKg, this.scoreSex);
    },

    get ipfGlScore(): number {
      return ipfGoodlift(this.sbdTotalKg, this.scoreBodyweightKg, this.scoreSex);
    },

    get dotsScoreValue(): number {
      return dotsScore(this.sbdTotalKg, this.scoreBodyweightKg, this.scoreSex);
    },

    get strengthTierLabel(): string {
      const tier = tierFromIpfGl(this.ipfGlScore);
      return TIER_LABELS_FR[tier];
    },

    get scoresReady(): boolean {
      return (
        this.scoreBodyweightKg > 0 &&
        this.sbdTotalKg > 0 &&
        (this.sbdBreakdown.squat > 0 ||
          this.sbdBreakdown.bench > 0 ||
          this.sbdBreakdown.deadlift > 0)
      );
    },

    _sbdMaxByCategory(): SbdRecords {
      const acc: SbdRecords = { squat: 0, bench: 0, deadlift: 0 };
      for (const r of this.records) {
        const cat = detectLiftCategory(r.exerciseName);
        if (!cat) continue;
        // On utilise l'e1RM comme estimation 1RM raisonnable
        if (r.e1rmKg > acc[cat]) acc[cat] = r.e1rmKg;
      }
      // Arrondi à 0.5 kg pour l'affichage
      return {
        squat: Math.round(acc.squat * 2) / 2,
        bench: Math.round(acc.bench * 2) / 2,
        deadlift: Math.round(acc.deadlift * 2) / 2,
      };
    },

    async setScoreBodyweight(value: string): Promise<void> {
      const num = Number(value);
      if (!Number.isFinite(num) || num < 0) return;
      this.scoreBodyweightKg = num;
      try {
        const deps = await getDeps();
        await deps.storage.set(STORAGE_KEYS.STRENGTH_SCORE_PROFILE, {
          bodyweightKg: num,
          sex: this.scoreSex,
        });
      } catch (err) {
        console.warn('[records] persist score profile failed:', err);
      }
    },

    async setScoreSex(sex: StrengthSex): Promise<void> {
      this.scoreSex = sex;
      try {
        const deps = await getDeps();
        await deps.storage.set(STORAGE_KEYS.STRENGTH_SCORE_PROFILE, {
          bodyweightKg: this.scoreBodyweightKg,
          sex,
        });
      } catch (err) {
        console.warn('[records] persist score profile failed:', err);
      }
    },

    get sortedRecords(): DisplayRecord[] {
      const list = [...this.records];
      if (this.sort === 'e1rm') {
        list.sort((a, b) => b.e1rmKg - a.e1rmKg);
      } else if (this.sort === 'recent') {
        list.sort((a, b) => b.achievedAt.localeCompare(a.achievedAt));
      } else {
        list.sort((a, b) => a.exerciseName.localeCompare(b.exerciseName, 'fr'));
      }
      return list;
    },

    async init(): Promise<void> {
      this.savedScope = readSavedScope();
      // Historique importé depuis cette page (components/import-shortcut.ts).
      this._onSessionSaved = () => void this._load();
      window.addEventListener(STORAGE_KEYS.EVENT_SESSION_SAVED, this._onSessionSaved);
      await this._load();
    },

    destroy(): void {
      if (this._onSessionSaved)
        window.removeEventListener(STORAGE_KEYS.EVENT_SESSION_SAVED, this._onSessionSaved);
    },

    async _load(): Promise<void> {
      try {
        const deps = await getDeps();
        const [sessions, exercises, templates, scoreProfile, bwEntries] = await Promise.all([
          loadSessions(deps.storage),
          loadExercises(deps.storage),
          loadTemplates(deps.storage).catch(() => []),
          deps.storage.get<{ bodyweightKg: number; sex: StrengthSex }>(
            STORAGE_KEYS.STRENGTH_SCORE_PROFILE,
          ),
          deps.storage.get<Array<{ weight: number }>>(STORAGE_KEYS.BODYWEIGHT_ENTRIES),
        ]);
        this.templateIds = templateExerciseIds(templates);
        const types = sessionTypeMap(sessions, templates);
        this.records = this._computeRecords(sessions, exercises, types);
        this.timedRecords = this._computeTimedRecords(sessions, exercises, types);
        if (scoreProfile && typeof scoreProfile === 'object') {
          this.scoreBodyweightKg = Number(scoreProfile.bodyweightKg) || 0;
          this.scoreSex = scoreProfile.sex === 'female' ? 'female' : 'male';
        } else if (Array.isArray(bwEntries) && bwEntries.length > 0) {
          // Fallback : pesée la plus récente (par date) du module bodyweight
          this.scoreBodyweightKg = currentBodyweightKg(bwEntries) ?? 0;
        }
      } catch (err) {
        console.error('[records] init failed:', err);
        notify('error', 'Impossible de charger les records.');
      } finally {
        this.loading = false;
      }
    },

    _computeTimedRecords(
      sessions: readonly WorkoutSession[],
      exercises: readonly Exercise[],
      types: ReadonlyMap<string, SessionType> = new Map(),
    ): TimedDisplayRecord[] {
      const byId = new Map(exercises.map((e) => [e.id, e]));
      const now = Date.now();
      return timedRecords(sessions).map((t): TimedDisplayRecord => {
        const ex = byId.get(t.exerciseId);
        const byDistance =
          t.distanceM > 0 &&
          (exerciseMeasure(ex ?? { id: t.exerciseId }) === 'distance' || !t.durationSec);
        const kg = t.weightKg > 0 ? ` · ${loc(t.weightKg)} kg` : '';
        const at = byDistance ? t.distanceAt : t.durationAt;
        const sid = byDistance ? t.distanceSessionId : t.durationSessionId;
        const where = whereLabel(types, sid, formatDateLabel(at, now));
        return {
          exerciseId: t.exerciseId,
          exerciseName: ex?.name ?? t.exerciseId,
          main: byDistance ? formatDistance(t.distanceM) : formatDuration(t.durationSec),
          detail: byDistance
            ? `Plus longue distance${t.durationSec > 0 ? ` · meilleure durée ${formatDuration(t.durationSec)}` : ''} · ${where}`
            : `Meilleure durée${kg} · ${where}`,
          achievedAt: at,
          href: sessionHref(sid),
        };
      });
    },

    _computeRecords(
      sessions: readonly WorkoutSession[],
      exercises: readonly Exercise[],
      types: ReadonlyMap<string, SessionType> = new Map(),
    ): DisplayRecord[] {
      const nameById = new Map(exercises.map((e) => [e.id, e.name]));
      const musclesById = new Map(exercises.map((e) => [e.id, e.muscles]));

      const sets: AnalyticsSet[] = [];
      for (const s of sessions) {
        for (const entry of s.entries) {
          const muscles = musclesById.get(entry.exerciseId) ?? [];
          // Reps × charge seulement : les séries chronométrées ont leurs propres records.
          for (const set of loadSetsOf(entry.sets)) {
            sets.push({
              sessionId: s.id,
              exerciseId: entry.exerciseId,
              muscles,
              reps: set.reps,
              weightKg: set.weightKg,
              rpe: set.rpe,
              performedAt: set.performedAt,
            });
          }
        }
      }

      // detectPRs renvoie tous les nouveaux records dans l'ordre chronologique ;
      // on ne garde que le DERNIER par exercice (= record actuel).
      const allPrs = detectPRs(sets);
      const latestByExercise = new Map<string, (typeof allPrs)[number]>();
      for (const pr of allPrs) {
        latestByExercise.set(pr.exerciseId, pr);
      }

      const now = Date.now();
      const recentCutoff = now - RECENT_DAYS * 86_400_000;

      return [...latestByExercise.values()].map((pr): DisplayRecord => {
        const achievedAtMs = Date.parse(pr.achievedAt);
        return {
          exerciseId: pr.exerciseId,
          exerciseName: nameById.get(pr.exerciseId) ?? pr.exerciseId,
          weightKg: pr.weightKg,
          weightLabel: formatWeight(pr.weightKg),
          reps: pr.reps,
          e1rmKg: pr.e1rmKg,
          achievedAt: pr.achievedAt,
          isRecent: Number.isFinite(achievedAtMs) && achievedAtMs >= recentCutoff,
          dateLabel: whereLabel(types, pr.sessionId, formatDateLabel(pr.achievedAt, now)),
          href: sessionHref(pr.sessionId),
        };
      });
    },
  };
}
