/**
 * Contexte de charge de chaque exercice, tiré de l'historique : partagé par Progression
 * (bilan, alertes) et le coach du jour (accueil), pour décider comme Séances.
 */
import {
  HISTORY_FREE,
  STORAGE_KEYS,
  exerciseKind,
  isLowerBodyLift,
  repRangeFor,
  sessionType,
  sessionTypeMap,
  targetFromLine,
  targetRpeFor,
  templateIndex,
  workSetsOf,
  type CoachGoalKey,
  type ExerciseTarget,
  type ExerciseVerdict,
  type ProgressionContext,
  type ProgressionSessionInput,
} from '@kinetic/core';
import type { Exercise, SessionPlan, WorkoutSession, WorkoutTemplate } from './training/types';

/** RPE visée par défaut du réglage du coach de Séances (mêmes valeurs que COACH_GOALS). */
export const GOAL_RPE: Readonly<Record<CoachGoalKey, number>> = {
  force: 8.5,
  hypertrophie: 8,
  endurance: 7,
};

export function readCoachGoalKey(): CoachGoalKey {
  try {
    const v = localStorage.getItem(STORAGE_KEYS.COACH_GOAL);
    return v === 'force' || v === 'endurance' ? v : 'hypertrophie';
  } catch {
    return 'hypertrophie';
  }
}

export type ExerciseContext = Omit<ProgressionContext, 'now'> & {
  typeKey: string | undefined;
  /** Sa dernière séance vient d'un programme publié : c'est lui qui décide de la suite. */
  planned: boolean;
};

/**
 * Contexte de charge de chaque exercice fait, comme Séances : ses séances dans l'ordre, la
 * consigne du modèle de sa dernière séance (sinon la dernière connue, sinon l'objectif
 * réglé), le type de sa dernière séance.
 */
export function exerciseContexts(
  sessions: readonly WorkoutSession[],
  exercises: readonly Exercise[],
  templates: readonly WorkoutTemplate[],
  goal: CoachGoalKey,
): Map<string, ExerciseContext> {
  const types = sessionTypeMap([...sessions], [...templates]);
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const tplById = new Map(templates.map((t) => [t.id, t]));
  const targets = new Map<string, ExerciseTarget>();
  const planned = new Set<string>();
  const lists = new Map<string, ProgressionSessionInput[]>();
  for (const s of [...sessions].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
    const type = types.get(s.id);
    for (const e of s.entries) {
      const sets = workSetsOf(e.sets).filter((x) => x.reps > 0);
      if (!sets.length) continue;
      const list = lists.get(e.exerciseId) ?? [];
      lists.set(e.exerciseId, list);
      if (s.program?.lifts.some((l) => l.exerciseId === e.exerciseId)) planned.add(e.exerciseId);
      else planned.delete(e.exerciseId);
      list.push({
        sessionId: s.id,
        startedAt: s.startedAt,
        typeKey: type?.key,
        lightened: s.lightened,
        sets,
      });
      const line = s.templateId
        ? tplById.get(s.templateId)?.exercises.find((x) => x.exerciseId === e.exerciseId)
        : undefined;
      const target = (line && targetFromLine(line)) ?? e.target;
      if (target) targets.set(e.exerciseId, target);
    }
  }
  return new Map(
    [...lists].map(([id, lastSessions]) => {
      const ex = byId.get(id);
      const t = targets.get(id);
      const kind = exerciseKind({ ...ex, id });
      return [
        id,
        {
          lastSessions,
          planned: planned.has(id),
          typeKey: lastSessions.at(-1)?.typeKey,
          range: repRangeFor(t?.reps, goal, kind),
          targetRpe: targetRpeFor(t, kind, goal, GOAL_RPE[goal]),
          kind,
          plannedWeightKg: t?.weightKg,
          equipment: ex?.equipment,
          incrementKg: ex?.incrementKg,
          bodyweight: ex?.equipment === 'bodyweight',
          lowerBody: isLowerBodyLift(`${id} ${ex?.name ?? ''}`),
        },
      ];
    }),
  );
}

/** Contextes des exercices d'une séance pour la prochaine fois (même type de séance). */
export function templateContexts(
  template: SessionPlan,
  sessions: readonly WorkoutSession[],
  exercises: readonly Exercise[],
  templates: readonly WorkoutTemplate[],
  goal: CoachGoalKey,
): Array<{
  exerciseId: string;
  ctx: Omit<ProgressionContext, 'now'>;
  /** Mouvement d'un programme publié : décidé par lui. */
  verdict: ExerciseVerdict | undefined;
}> {
  const all = exerciseContexts(sessions, exercises, templates, goal);
  // Même type que la séance une fois lancée, qu'elle vienne d'un modèle ou d'un programme.
  const { key } = sessionType(
    { id: '', name: template.name, templateId: template.id, startedAt: '' },
    templateIndex(templates),
  );
  const typeKey = key === HISTORY_FREE ? '' : key;
  const byId = new Map(exercises.map((e) => [e.id, e]));
  return template.exercises.map((line) => {
    const t = targetFromLine(line);
    const ex = byId.get(line.exerciseId);
    const kind = exerciseKind({ ...ex, id: line.exerciseId });
    return {
      exerciseId: line.exerciseId,
      verdict: line.verdict,
      ctx: {
        lastSessions: all.get(line.exerciseId)?.lastSessions ?? [],
        typeKey,
        range: repRangeFor(t?.reps, goal, kind),
        targetRpe: targetRpeFor(t, kind, goal, GOAL_RPE[goal]),
        kind,
        plannedWeightKg: t?.weightKg,
        equipment: ex?.equipment,
        incrementKg: ex?.incrementKg,
        bodyweight: ex?.equipment === 'bodyweight',
        lowerBody: isLowerBodyLift(`${line.exerciseId} ${ex?.name ?? ''}`),
      },
    };
  });
}
