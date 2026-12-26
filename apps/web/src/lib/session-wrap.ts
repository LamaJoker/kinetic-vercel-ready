/**
 * Résumé de fin de séance (session-wrap.domain) : contextes de charge de l'historique,
 * séance du jour comprise. Chargé par Séances une fois la séance enregistrée.
 */
import {
  exerciseMeasure,
  isPlateauDismissed,
  programOutcome,
  sessionWrap,
  type SessionWrap,
} from '@kinetic/core';
import { exerciseContexts, readCoachGoalKey } from './exercise-contexts';
import type { Exercise, WorkoutSession, WorkoutTemplate } from './training/types';

export function wrapOf(
  session: WorkoutSession,
  data: {
    sessions: readonly WorkoutSession[];
    exercises: readonly Exercise[];
    templates: readonly WorkoutTemplate[];
    loadCaps: Readonly<Record<string, number>>;
    dismissed: Parameters<typeof isPlateauDismissed>[0];
  },
): SessionWrap | null {
  // Une séance passée ajoutée après coup n'est pas la dernière : seulement ce qui la précède.
  const past = data.sessions.filter((s) => s.endedAt && s.startedAt <= session.startedAt);
  const contexts = exerciseContexts(past, data.exercises, data.templates, readCoachGoalKey());
  const byId = new Map(data.exercises.map((e) => [e.id, e]));
  const now = Date.parse(session.endedAt ?? session.startedAt);
  const planned = programOutcome(session, past);
  return sessionWrap(
    session.entries.flatMap(({ exerciseId }) => {
      const ctx = contexts.get(exerciseId);
      const mine = ctx?.lastSessions.at(-1)?.sessionId === session.id;
      if (!ctx || !mine) return [];
      if (exerciseMeasure(byId.get(exerciseId) ?? { id: exerciseId }) !== 'reps') return [];
      return {
        exerciseId,
        planned: planned[exerciseId],
        ctx: { ...ctx, now, maxKg: Number(data.loadCaps[exerciseId]) || undefined },
        plateauMuted: isPlateauDismissed(data.dismissed, exerciseId, now),
      };
    }),
  );
}
