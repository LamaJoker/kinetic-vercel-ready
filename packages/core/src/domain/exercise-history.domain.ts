/**
 * Historique d'un exercice pendant la séance (« Précédent », feuille « Historique ») :
 * séries de la dernière fois, meilleure série, charge la plus lourde, meilleur
 * volume et dernières séances. Pur, zéro I/O.
 *
 * Mêmes règles que le reste de l'app : séances triées par date de séance
 * (`startedAt`, une séance passée ajoutée après coup trouve sa place), séance en
 * cours exclue, échauffements exclus des performances (seulement comptés),
 * toutes les entrées d'un exercice dans une séance réunies (superset, exercice
 * ajouté deux fois). Exercices chronométrés : durée / distance au lieu de reps × kg.
 */
import { e1rm } from './progression.domain.js';
import { formatSetsShort, isTimedSet, workSetsOf, sidesOf } from './workout-sets.domain.js';

export interface HistorySet {
  weightKg: number;
  reps: number;
  kind?: string | undefined;
  durationSec?: number | undefined;
  distanceM?: number | undefined;
  /** Note libre de la série (« genou un peu sensible »). */
  note?: string | undefined;
}

/** Note d'une série : numéro parmi les séries de travail (ou parmi les échauffements). */
export interface HistorySetNote {
  setNumber: number;
  text: string;
  /** Note d'un échauffement (numéroté parmi les échauffements). */
  warmup?: true;
}

export interface HistorySession<S extends HistorySet> {
  id: string;
  startedAt: string;
  name?: string;
  templateId?: string | undefined;
  entries: ReadonlyArray<{ exerciseId: string; sets: readonly S[] }>;
}

/** Séance(s) à ignorer : la séance en cours, et/ou tout ce qui commence à partir de `beforeMs`. */
export interface HistoryCut {
  excludeSessionId?: string | null | undefined;
  beforeMs?: number | undefined;
}

export type HistoryTrend = 'up' | 'down' | 'same';

/** Type de séance d'un passage (option `typeOf`) : « Legs B ». */
export interface HistoryTypeRef {
  typeKey?: string;
  typeLabel?: string;
}

/** Séance d'un record (avec l'option `typeOf` seulement). */
interface RecordRef {
  sessionId?: string;
  typeLabel?: string;
}

export interface ExerciseSessionSummary<S extends HistorySet> extends HistoryTypeRef {
  sessionId: string;
  startedAt: string;
  /** Séries de travail, dans l'ordre. */
  sets: S[];
  /** Nombre d'échauffements (exclus de `sets`). */
  warmups: number;
  /** « 80×8 · 80×8 · 82,5×6 ». */
  label: string;
  /** Valeur comparée d'une séance à l'autre : meilleur e1RM (kg), durée (s) / distance (m), ou reps. */
  score: number;
  /** Variation par rapport à la séance précédente de l'exercice (null : la plus ancienne). */
  trend: HistoryTrend | null;
  /** Notes des séries, dans l'ordre (vide sans note). */
  notes: HistorySetNote[];
  /** Travail de la séance : volume (kg × reps) en charge, reps au poids du corps, 0 en chrono. */
  work: number;
}

/** Travail de l'exercice cette semaine (depuis lundi) et la semaine d'avant. */
export interface ExerciseWeekWork {
  unit: 'kg' | 'reps';
  thisWeek: number;
  lastWeek: number;
  /** Séances de chaque semaine. */
  thisCount: number;
  lastCount: number;
}

export interface ExerciseHistory<S extends HistorySet> {
  /** Exercice mesuré en durée / distance (d'après les séries). */
  timed: boolean;
  /** Séances où l'exercice a été fait. */
  count: number;
  /**
   * Meilleure série : e1RM le plus haut ; chronométré : plus longue distance, sinon
   * durée ; poids du corps (jamais chargé) : le plus de reps.
   */
  best: ({ set: S; e1rmKg: number; startedAt: string } & RecordRef) | null;
  /** Charge la plus lourde (série de travail chargée). */
  heaviest: ({ set: S; startedAt: string } & RecordRef) | null;
  /** Meilleur tonnage sur une séance (séries en reps × kg seulement). */
  bestVolume: ({ volumeKg: number; startedAt: string } & RecordRef) | null;
  /** Dernières séances, de la plus récente à la plus ancienne. */
  recent: ExerciseSessionSummary<S>[];
  /** Unité de `work` : kg (volume), reps (poids du corps) ; null en chrono. */
  workUnit: 'kg' | 'reps' | null;
  /** Cette semaine contre la semaine d'avant (null en chrono ou sans séance sur les deux). */
  week: ExerciseWeekWork | null;
}

interface Performed<S extends HistorySet> {
  sessionId: string;
  startedAt: string;
  ms: number;
  sets: S[];
  warmups: number;
  notes: HistorySetNote[];
  type?: { typeKey: string; typeLabel: string };
}

/** Type de séance d'un passage (« Legs B ») : clé et libellé, cf. `sessionType`. */
export type HistoryTypeOf = (session: {
  id: string;
  name?: string;
  templateId?: string | undefined;
  startedAt: string;
}) => { key: string; label: string };

/** Notes des séries (travail numérotées S1, S2… ; échauffements à part). */
function setNotes(all: readonly HistorySet[]): HistorySetNote[] {
  const notes: HistorySetNote[] = [];
  let work = 0;
  let warm = 0;
  for (const set of all) {
    const warmup = set.kind === 'warmup';
    const setNumber = warmup ? ++warm : ++work;
    const text = typeof set.note === 'string' ? set.note.trim() : '';
    if (text) notes.push(warmup ? { setNumber, text, warmup: true } : { setNumber, text });
  }
  return notes;
}

/** Séances où l'exercice a des séries de travail, de la plus récente à la plus ancienne. */
function performedSessions<S extends HistorySet>(
  sessions: ReadonlyArray<HistorySession<S>>,
  exerciseId: string,
  cut: HistoryCut & { typeOf?: HistoryTypeOf | undefined },
): Performed<S>[] {
  const out: Performed<S>[] = [];
  for (const s of sessions) {
    if (cut.excludeSessionId && s.id === cut.excludeSessionId) continue;
    const ms = Date.parse(s.startedAt);
    if (!Number.isFinite(ms)) continue;
    if (cut.beforeMs !== undefined && !(ms < cut.beforeMs)) continue;
    const all: S[] = [];
    for (const e of s.entries) if (e.exerciseId === exerciseId) all.push(...e.sets);
    const sets = workSetsOf(all);
    if (sets.length === 0) continue;
    const t = cut.typeOf?.(s);
    out.push({
      sessionId: s.id,
      startedAt: s.startedAt,
      ms,
      sets,
      warmups: all.length - sets.length,
      notes: setNotes(all),
      ...(t && { type: { typeKey: t.key, typeLabel: t.label } }),
    });
  }
  return out.sort((a, b) => b.ms - a.ms);
}

/**
 * Séries de travail de la DERNIÈRE séance (par date de séance) où l'exercice a
 * été fait, hors séance en cours. Vide sans historique.
 */
export function previousSetsFor<S extends HistorySet>(
  sessions: ReadonlyArray<HistorySession<S>>,
  exerciseId: string,
  cut: HistoryCut = {},
): S[] {
  return performedSessions(sessions, exerciseId, cut)[0]?.sets ?? [];
}

/** Série n (0 = première série de travail) de la dernière fois ; null s'il y en avait moins. */
export function previousSetAt<S>(previous: readonly S[], workIndex: number): S | null {
  return previous[workIndex] ?? null;
}

/**
 * Mesure comparée : `timed` (distance, sinon durée), `load` (e1RM) ou `reps`
 * (exercice au poids du corps, jamais chargé : l'e1RM y vaut toujours 0).
 */
type Measure = 'timed' | 'load' | 'reps';

function setScore(set: HistorySet, measure: Measure): number {
  if (measure === 'timed') {
    return Number(set.distanceM) > 0 ? Number(set.distanceM) : Number(set.durationSec) || 0;
  }
  return measure === 'reps' ? Number(set.reps) || 0 : e1rm(set.weightKg, set.reps);
}

function sessionScore(sets: readonly HistorySet[], measure: Measure): number {
  let best = 0;
  for (const s of sets) best = Math.max(best, setScore(s, measure));
  return best;
}

function volumeOf(sets: readonly HistorySet[], sides: number): number {
  let v = 0;
  for (const s of sets) if (!isTimedSet(s) && s.reps > 0) v += s.weightKg * s.reps;
  return v * sides;
}

/**
 * Travail total de la séance, pour départager deux meilleures séries égales :
 * volume (kg × reps) en charge, reps totales au poids du corps, durée ou distance
 * cumulée en chrono. Ex. 14×15·14×14·14×12 fait plus que 14×15·14×12·14×12.
 */
function sessionWork(sets: readonly HistorySet[], measure: Measure, sides = 1): number {
  if (measure === 'load') return volumeOf(sets, sides);
  let w = 0;
  for (const s of sets) w += setScore(s, measure);
  return w;
}

/** Écart (kg, s ou m) sous lequel deux séances sont jugées égales. */
const SAME_EPS = 0.05;

/** Meilleure série d'abord ; à égalité, le travail total de la séance. */
function trendOf(
  sets: readonly HistorySet[],
  prev: readonly HistorySet[] | undefined,
  measure: Measure,
): HistoryTrend | null {
  if (!prev) return null;
  let diff = sessionScore(sets, measure) - sessionScore(prev, measure);
  if (Math.abs(diff) <= SAME_EPS) diff = sessionWork(sets, measure) - sessionWork(prev, measure);
  return diff > SAME_EPS ? 'up' : diff < -SAME_EPS ? 'down' : 'same';
}

/**
 * Bilan de l'exercice pour la feuille « Historique » : records sur tout
 * l'historique (hors séance en cours) et `limit` dernières séances (5 par défaut),
 * chacune avec sa variation par rapport à la séance d'avant (du même type avec `typeOf`).
 * `typeOf` : chaque passage porte son type de séance (`typeKey`, `typeLabel`) et
 * chaque record sa séance (`sessionId`, `typeLabel`) ; sans lui, sortie inchangée.
 */
/** Lundi 00:00 (heure locale) de la semaine de `ms`. */
function mondayOf(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/** Travail cette semaine (lundi → `now`) et la semaine d'avant, ou null. */
function weekWork(
  done: ReadonlyArray<Performed<HistorySet>>,
  measure: Measure,
  now: number,
  sides: number,
): ExerciseWeekWork | null {
  if (measure === 'timed') return null;
  const start = mondayOf(now);
  const prevStart = mondayOf(start - 1);
  const w: ExerciseWeekWork = {
    unit: measure === 'load' ? 'kg' : 'reps',
    thisWeek: 0,
    lastWeek: 0,
    thisCount: 0,
    lastCount: 0,
  };
  for (const p of done) {
    if (p.ms >= start && p.ms <= now) {
      w.thisWeek += sessionWork(p.sets, measure, sides);
      w.thisCount++;
    } else if (p.ms >= prevStart && p.ms < start) {
      w.lastWeek += sessionWork(p.sets, measure, sides);
      w.lastCount++;
    }
  }
  return w.thisCount + w.lastCount > 0 ? w : null;
}

export function exerciseHistory<S extends HistorySet>(
  sessions: ReadonlyArray<HistorySession<S>>,
  exerciseId: string,
  options: HistoryCut & { limit?: number; typeOf?: HistoryTypeOf; now?: number } = {},
): ExerciseHistory<S> {
  const done = performedSessions(sessions, exerciseId, options);
  const ref = (p: Performed<S>): RecordRef =>
    p.type ? { sessionId: p.sessionId, typeLabel: p.type.typeLabel } : {};
  const sides = sidesOf(exerciseId);
  const timed = done.some((p) => p.sets.some(isTimedSet));
  const loaded = done.some((p) => p.sets.some((set) => set.weightKg > 0));
  const measure: Measure = timed ? 'timed' : loaded ? 'load' : 'reps';
  let best: ExerciseHistory<S>['best'] = null;
  let bestScore = 0;
  let heaviest: ExerciseHistory<S>['heaviest'] = null;
  let bestVolume: ExerciseHistory<S>['bestVolume'] = null;
  // Du plus ancien au plus récent : à égalité, la première fois garde le record.
  for (let i = done.length - 1; i >= 0; i--) {
    const p = done[i]!;
    for (const set of p.sets) {
      const score = setScore(set, measure);
      if (score > bestScore) {
        bestScore = score;
        best = { set, e1rmKg: measure === 'load' ? score : 0, startedAt: p.startedAt, ...ref(p) };
      }
      if (set.weightKg > 0 && set.weightKg > (heaviest?.set.weightKg ?? 0)) {
        heaviest = { set, startedAt: p.startedAt, ...ref(p) };
      }
    }
    const volumeKg = volumeOf(p.sets, sides);
    if (volumeKg > (bestVolume?.volumeKg ?? 0)) {
      bestVolume = { volumeKg, startedAt: p.startedAt, ...ref(p) };
    }
  }
  const limit = Math.max(0, Math.floor(options.limit ?? 5));
  const recent = done.slice(0, limit).map((p, i): ExerciseSessionSummary<S> => {
    const score = sessionScore(p.sets, measure);
    // Avec `typeOf` : comparée à la séance d'avant du MÊME type (jamais léger contre lourd).
    const prev = done.slice(i + 1).find((q) => q.type?.typeKey === p.type?.typeKey);
    return {
      sessionId: p.sessionId,
      startedAt: p.startedAt,
      sets: p.sets,
      warmups: p.warmups,
      label: formatSetsShort(p.sets),
      score,
      trend: trendOf(p.sets, prev?.sets, measure),
      notes: p.notes,
      work: measure === 'timed' ? 0 : sessionWork(p.sets, measure, sides),
      ...p.type,
    };
  });
  const workUnit = measure === 'load' ? 'kg' : measure === 'reps' ? 'reps' : null;
  const week = weekWork(done, measure, options.now ?? Date.now(), sides);
  return { timed, count: done.length, best, heaviest, bestVolume, recent, workUnit, week };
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

/**
 * Date courte d'une séance, relative à `now` (heure locale) : « Aujourd'hui »,
 * « Hier », « Il y a 3 j » (moins d'une semaine), sinon « 12 nov. » (« 12 nov. 2025 »
 * une autre année).
 */
export function historyDateLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x: Date): number => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days === 0) return 'Aujourd’hui';
  if (days === 1) return 'Hier';
  if (days > 1 && days < 7) return `Il y a ${days} j`;
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}
