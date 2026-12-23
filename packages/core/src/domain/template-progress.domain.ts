/**
 * Évolution d'un modèle de séance dans le temps : une valeur par séance pour la
 * force, le volume, les reps et le RPE, le bilan du début à aujourd'hui et le
 * détail par exercice.
 *
 * Force : indice à exercices égaux. Pour chaque exercice, sa meilleure série de
 * la séance (e1RM, ou reps au poids du corps) est rapportée à sa première séance
 * de la période ; la séance vaut la moyenne de ces écarts (0 % à la première).
 * Changer un exercice du modèle ne fait donc ni monter ni chuter la courbe.
 *
 * Échauffements exclus partout. Dégressives et rest-pause : dans le volume et les
 * reps, jamais meilleure série. Séries chronométrées : hors calculs. Pur, zéro I/O.
 */
import { e1rm } from './progression.domain.js';
import { isIntensitySet, isTimedSet, workSetsOf, sidesOf } from './workout-sets.domain.js';

export type TemplateMetric = 'strength' | 'volume' | 'reps' | 'rpe';
export type TemplatePeriod = '3m' | '6m' | '12m' | 'all';

interface TPSet {
  weightKg: number;
  reps: number;
  rpe?: number | undefined;
  kind?: string | undefined;
  durationSec?: number | undefined;
  distanceM?: number | undefined;
}

export interface TemplateProgressSession {
  id: string;
  startedAt: string;
  entries: ReadonlyArray<{ exerciseId: string; sets: readonly TPSet[] }>;
}

export interface TemplatePoint {
  sessionId: string;
  startedAt: string;
  /** Écart moyen de force (%) par rapport à la première séance de chaque exercice. */
  strength: number | null;
  /** Tonnage des séries de travail (kg × reps). */
  volume: number;
  reps: number;
  /** RPE moyen noté (null : aucun). */
  rpe: number | null;
}

/** Travail d'un exercice sur une séance (séries de travail, techniques comprises). */
export interface ExerciseWork {
  /** Tonnage kg × reps (0 au poids du corps). */
  volume: number;
  reps: number;
  /** RPE moyen noté (null : aucun). */
  rpe: number | null;
}

export interface TemplateExerciseTrend {
  exerciseId: string;
  sessions: number;
  first: { weightKg: number; reps: number };
  last: { weightKg: number; reps: number };
  /** Écart de la meilleure série (e1RM, reps au poids du corps), en %. */
  deltaPct: number;
  /** Travail à la première et à la dernière séance de la période (volume, reps, RPE). */
  firstWork: ExerciseWork;
  lastWork: ExerciseWork;
}

/** Évolution d'un exercice pour une mesure : valeurs de début et de fin, écart. */
export interface ExerciseMetricTrend {
  /** 'kg' : tonnage ; 'reps' : reps totales ; 'rpe' : RPE moyen ; 'set' : meilleure série. */
  unit: 'kg' | 'reps' | 'rpe' | 'set';
  from: number;
  to: number;
  /** % (force, volume, reps) ou points (RPE). */
  delta: number;
}

/**
 * Évolution d'un exercice selon la mesure choisie. Volume au poids du corps (0 kg) :
 * reps totales. RPE non noté à un bout : null.
 */
export function exerciseMetricTrend(
  t: TemplateExerciseTrend,
  metric: TemplateMetric,
): ExerciseMetricTrend | null {
  const { firstWork: a, lastWork: b } = t;
  if (metric === 'strength') return { unit: 'set', from: 0, to: 0, delta: t.deltaPct };
  if (metric === 'rpe') {
    if (a.rpe === null || b.rpe === null) return null;
    return { unit: 'rpe', from: a.rpe, to: b.rpe, delta: round1(b.rpe - a.rpe) };
  }
  const loaded = metric === 'volume' && a.volume > 0 && b.volume > 0;
  const [from, to] = loaded ? [a.volume, b.volume] : [a.reps, b.reps];
  if (!(from > 0)) return null;
  return { unit: loaded ? 'kg' : 'reps', from, to, delta: round1(pct(to, from)) };
}

export interface TemplateProgress {
  points: TemplatePoint[];
  exercises: TemplateExerciseTrend[];
}

const DAY = 86_400_000;
const PERIOD_DAYS: Record<TemplatePeriod, number> = { '3m': 91, '6m': 183, '12m': 365, all: 0 };

interface Best {
  weightKg: number;
  reps: number;
  /** e1RM, ou reps au poids du corps. */
  score: number;
}

/** Meilleure série (hors échauffement, technique, chrono) ; null s'il n'y en a pas. */
function bestSet(sets: readonly TPSet[]): Best | null {
  let best: Best | null = null;
  for (const s of workSetsOf(sets)) {
    if (isIntensitySet(s) || isTimedSet(s) || !(s.reps >= 1)) continue;
    const w = Number(s.weightKg) > 0 ? Number(s.weightKg) : 0;
    const score = w > 0 ? e1rm(w, s.reps) : s.reps;
    // Une série chargée passe devant une série au poids du corps.
    if (!best || w > 0 > (best.weightKg > 0) || (w > 0 === best.weightKg > 0 && score > best.score))
      best = { weightKg: w, reps: s.reps, score };
  }
  return best;
}

const pct = (now: number, ref: number): number => (now / ref - 1) * 100;
const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Séances du modèle (déjà filtrées) dans la période, de la plus ancienne à la plus récente. */
export function templateProgress(
  sessions: readonly TemplateProgressSession[],
  period: TemplatePeriod = 'all',
  now = Date.now(),
): TemplateProgress {
  const days = PERIOD_DAYS[period] ?? 0;
  const from = days ? now - days * DAY : -Infinity;
  const list = sessions
    .filter((s) => {
      const t = Date.parse(s.startedAt);
      return t >= from && t <= now;
    })
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));

  const base = new Map<string, Best>();
  const trends = new Map<string, TemplateExerciseTrend>();
  const points: TemplatePoint[] = [];
  for (const s of list) {
    let volume = 0;
    let reps = 0;
    let rpeSum = 0;
    let rpeN = 0;
    const deltas: number[] = [];
    const bests = new Map<string, Best>();
    const work = new Map<string, { volume: number; reps: number; rpeSum: number; rpeN: number }>();
    for (const e of s.entries) {
      const w = work.get(e.exerciseId) ?? { volume: 0, reps: 0, rpeSum: 0, rpeN: 0 };
      for (const set of workSetsOf(e.sets)) {
        if (isTimedSet(set) || !(set.reps >= 1)) continue;
        const v =
          set.reps * (Number(set.weightKg) > 0 ? Number(set.weightKg) : 0) * sidesOf(e.exerciseId);
        volume += v;
        reps += set.reps;
        w.volume += v;
        w.reps += set.reps;
        const r = Number(set.rpe);
        if (r >= 1 && r <= 10) {
          rpeSum += r;
          rpeN++;
          w.rpeSum += r;
          w.rpeN++;
        }
      }
      work.set(e.exerciseId, w);
      const b = bestSet(e.sets);
      const prev = bests.get(e.exerciseId);
      if (b && (!prev || b.score > prev.score)) bests.set(e.exerciseId, b);
    }
    for (const [id, b] of bests) {
      const w = work.get(id)!;
      const exWork: ExerciseWork = {
        volume: Math.round(w.volume),
        reps: w.reps,
        rpe: w.rpeN ? round1(w.rpeSum / w.rpeN) : null,
      };
      const ref = base.get(id);
      // Comparable seulement à même nature (chargé / poids du corps).
      if (!ref) base.set(id, b);
      else if (ref.weightKg > 0 === b.weightKg > 0 && ref.score > 0)
        deltas.push(pct(b.score, ref.score));
      const t = trends.get(id);
      const delta = ref && ref.weightKg > 0 === b.weightKg > 0 ? pct(b.score, ref.score) : 0;
      if (!t)
        trends.set(id, {
          exerciseId: id,
          sessions: 1,
          first: { weightKg: b.weightKg, reps: b.reps },
          last: { weightKg: b.weightKg, reps: b.reps },
          deltaPct: 0,
          firstWork: exWork,
          lastWork: exWork,
        });
      else {
        t.sessions++;
        t.last = { weightKg: b.weightKg, reps: b.reps };
        t.deltaPct = round1(delta);
        t.lastWork = exWork;
      }
    }
    // Première séance : référence (0 %). Ensuite : moyenne des exercices comparables.
    const first = points.length === 0;
    points.push({
      sessionId: s.id,
      startedAt: s.startedAt,
      strength: first
        ? bests.size
          ? 0
          : null
        : deltas.length
          ? round1(deltas.reduce((a, d) => a + d, 0) / deltas.length)
          : null,
      volume: Math.round(volume),
      reps,
      rpe: rpeN ? round1(rpeSum / rpeN) : null,
    });
  }
  const exercises = [...trends.values()]
    .filter((t) => t.sessions >= 2)
    .sort((a, b) => b.sessions - a.sessions || b.deltaPct - a.deltaPct);
  return { points, exercises };
}

/** Valeur d'une mesure pour une séance (null : rien à tracer). */
export function metricValue(p: TemplatePoint, metric: TemplateMetric): number | null {
  if (metric === 'strength') return p.strength;
  if (metric === 'rpe') return p.rpe;
  if (metric === 'volume') return p.volume > 0 ? p.volume : null;
  return p.reps > 0 ? p.reps : null;
}

export interface TemplateSummary {
  /** Écart entre le début et la fin de la période : % (volume, reps), points (force, RPE). */
  delta: number;
  /** Séances moyennées à chaque bout (1 à 3). */
  span: number;
  /** Séances avec une valeur. */
  count: number;
}

/**
 * Bilan de la mesure : moyenne des 3 dernières séances contre celle des 3
 * premières (moins quand il y en a peu), pour ne pas juger sur une séance.
 * Force : la courbe est déjà un écart, on compare les moyennes en points.
 * null sous 2 séances.
 */
export function templateSummary(
  points: readonly TemplatePoint[],
  metric: TemplateMetric,
): TemplateSummary | null {
  const ys = points.map((p) => metricValue(p, metric)).filter((v): v is number => v !== null);
  if (ys.length < 2) return null;
  const span = Math.max(1, Math.min(3, Math.floor(ys.length / 2)));
  const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  const start = avg(ys.slice(0, span));
  const end = avg(ys.slice(-span));
  const relative = metric === 'volume' || metric === 'reps';
  const delta = relative ? (start > 0 ? pct(end, start) : 0) : end - start;
  return { delta: round1(delta), span, count: ys.length };
}
