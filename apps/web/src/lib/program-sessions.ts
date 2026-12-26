/**
 * Séances de la semaine du programme publié suivi, prêtes à démarrer : ses mouvements avec leurs
 * charges (program-progress.domain), puis les compléments. Un modèle à soi qui porte le même nom
 * choisit les compléments. Rien n'est enregistré : tout est recalculé à chaque lecture.
 */
import {
  STORAGE_KEYS,
  programWeek,
  sessionNameKey,
  type FollowedProgram,
  type OneRepMaxes,
  type StoragePort,
} from '@kinetic/core';
import { loadSessions, loadTemplates } from './training/storage';
import type { SessionPlan } from './training/types';

export async function programSessions(
  storage: StoragePort,
  now: Date,
  /** Autre programme, ou autre semaine que celle en cours (page Programmes). */
  other?: FollowedProgram,
): Promise<SessionPlan[]> {
  const [active, oneRms, sessions, templates] = await Promise.all([
    storage.get<FollowedProgram>(STORAGE_KEYS.ACTIVE_PROGRAM),
    storage.get<OneRepMaxes>(STORAGE_KEYS.PROGRAM_ONE_RMS),
    loadSessions(storage),
    loadTemplates(storage),
  ]);
  const followed = other ?? active;
  if (!followed) return [];
  return programWeek({ followed, oneRms: oneRms ?? {}, sessions, now }).map((w) => {
    const own = templates.find((t) => sessionNameKey(t.name) === sessionNameKey(w.name));
    const lifts = w.lines.map(({ exerciseId, plan, why, verdict }) => ({
      exerciseId,
      sets: plan.length,
      targetReps: plan[0]!.reps,
      targetRpe: 8,
      plan,
      why,
      verdict,
    }));
    const extras =
      own?.exercises.filter((e) => !lifts.some((l) => l.exerciseId === e.exerciseId)) ??
      w.extras.map(({ exerciseId, sets, reps }) => ({
        exerciseId,
        sets,
        targetReps: reps,
        targetRpe: 8,
      }));
    return {
      id: own?.id ?? w.name,
      name: own?.name ?? w.name,
      createdAt: own?.createdAt ?? now.toISOString(),
      exercises: [...lifts, ...extras],
      program: w.stamp,
      light: w.light,
    };
  });
}
