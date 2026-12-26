/**
 * Résumé de fin de séance (Séances › « Séance terminée ») : pour chaque exercice, ce qui a
 * changé depuis la dernière fois et ce que le coach prévoit la prochaine fois. La suite est
 * la décision unique du coach (`decideExercise`), séance du jour comprise : ce qui est
 * annoncé ici est ce que Séances proposera, sauf pause ou signe contraire d'ici là.
 *
 * Pur, déterministe, aucune I/O.
 */
import { headSetOf } from './coach.domain.js';
import { decideExercise, type ExerciseVerdict } from './exercise-decision.domain.js';
import { preferSessionType, type ProgressionContext } from './load-progression.domain.js';

export type WrapTrend = 'mieux' | 'pareil' | 'moins' | 'premier';

export interface WrapInput {
  exerciseId: string;
  /** Contexte de charge, séance du jour comprise (la dernière). */
  ctx: ProgressionContext;
  plateauMuted?: boolean | undefined;
  /** Mouvement d'un programme publié : c'est lui qui décide de la suite (programOutcome). */
  planned?: Pick<WrapRow, 'trend' | 'change' | 'next'> | undefined;
}

export interface WrapRow {
  exerciseId: string;
  trend: WrapTrend;
  /** « +2,5 kg », « +2 reps », « Plus facile »… */
  change: string;
  /** « Prochaine fois : 82,5 kg × 8 ». */
  next: string;
  /** Décision du coach ; absente quand un programme publié décide. */
  verdict?: ExerciseVerdict;
}

export interface SessionWrap {
  title: string;
  rows: WrapRow[];
}

const kg = (v: number): string => String(Math.round(v * 100) / 100).replace('.', ',');
const reps = (n: number): string => `${n} rep${n > 1 ? 's' : ''}`;

type Head = NonNullable<ReturnType<typeof headOf>>;

/** Série la plus lourde ; au poids du corps, celle qui a le plus de reps. */
function headOf(sets: Parameters<typeof headSetOf>[0]) {
  const h = headSetOf(sets);
  if (h) return h;
  const best = [...sets].sort((a, b) => b.reps - a.reps)[0];
  if (!best || !(best.reps > 0)) return null;
  return { weightKg: 0, reps: best.reps, rpe: Number(best.rpe) > 0 ? Number(best.rpe) : 8 };
}

/** Compare deux séries de tête ; une charge plus lourde compte comme un progrès. */
export function compareHeads(now: Head, before: Head | null): Pick<WrapRow, 'trend' | 'change'> {
  if (!before) return { trend: 'premier', change: 'Première fois' };
  const dKg = Math.round((now.weightKg - before.weightKg) * 100) / 100;
  const dReps = now.reps - before.reps;
  if (dKg > 0) return { trend: 'mieux', change: `+${kg(dKg)} kg` };
  if (dKg < 0) return { trend: 'moins', change: `${kg(-dKg)} kg de moins` };
  if (dReps > 0) return { trend: 'mieux', change: `+${reps(dReps)}` };
  if (dReps < 0) return { trend: 'moins', change: `${reps(-dReps)} de moins` };
  if (before.rpe - now.rpe >= 0.5) return { trend: 'mieux', change: 'Plus facile' };
  return { trend: 'pareil', change: 'Comme la dernière fois' };
}

function rowOf(x: WrapInput): WrapRow | null {
  if (x.planned) return { exerciseId: x.exerciseId, ...x.planned };
  const same = preferSessionType(x.ctx.lastSessions, x.ctx.typeKey, (s) => s.typeKey);
  const last = same.at(-1);
  const now = last ? headOf(last.sets) : null;
  if (!now) return null;
  const prev = same.at(-2);
  const d = decideExercise(x.ctx, { plateauMuted: x.plateauMuted });
  const p = d.plan;
  const load = p.weightKg > 0 ? `${kg(p.weightKg)} kg × ${p.reps}` : reps(p.reps);
  const change = last?.lightened
    ? { trend: 'pareil' as const, change: 'Séance allégée' }
    : compareHeads(now, prev ? headOf(prev.sets) : null);
  return {
    exerciseId: x.exerciseId,
    ...change,
    next: `Prochaine fois : ${load}`,
    verdict: d.verdict,
  };
}

function titleOf(rows: readonly WrapRow[]): string {
  const better = rows.filter((r) => r.trend === 'mieux').length;
  if (better === 1 && rows.length === 1) return 'Tu as progressé';
  if (better > 0)
    return better === rows.length && better > 1
      ? 'Tous tes exercices ont progressé'
      : `${better} exercice${better > 1 ? 's' : ''} sur ${rows.length} en progrès`;
  if (rows.every((r) => r.trend === 'premier')) return 'Tes premiers repères sont posés';
  return 'Séance faite, le travail compte';
}

/** Résumé de la séance, progrès d'abord ; null si aucun exercice n'est mesurable en charge. */
export function sessionWrap(list: readonly WrapInput[]): SessionWrap | null {
  const order: Record<WrapTrend, number> = { mieux: 0, premier: 1, pareil: 2, moins: 3 };
  const rows = list
    .flatMap((x) => rowOf(x) ?? [])
    .map((r, i) => ({ r, i }))
    .sort((a, b) => order[a.r.trend] - order[b.r.trend] || a.i - b.i)
    .map(({ r }) => r);
  return rows.length ? { title: titleOf(rows), rows } : null;
}
