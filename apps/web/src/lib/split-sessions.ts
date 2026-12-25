/**
 * Séances d'un découpage (« Mon programme ») : le modèle qui porte le nom du jour, sinon une
 * séance composée pour ce jour, avec les exercices habituels de l'utilisateur.
 */
import {
  exerciseKind,
  exerciseMeasure,
  exerciseUses,
  generateWorkout,
  muscleOptionLabel,
  namedFocus,
  sessionNameKey,
  targetRpeFor,
  tensionGaps,
  TENSION_LABEL,
  type StoragePort,
} from '@kinetic/core';
import { GOAL_RPE, readCoachGoalKey } from './exercise-contexts';
import { plural } from './plural';
import { loadExercises, loadSessions, loadTemplates, saveTemplates } from './training/storage';
import type { Exercise, TemplateExercise, WorkoutTemplate } from './training/types';

/**
 * Modèle créé par Kinetic 10.11 ou avant, jamais retouché : il prenait quatre exercices sans
 * rapport avec la séance (des squats pour le dos), toujours avec ces séries et ces reps.
 */
export function isMismatched(t: WorkoutTemplate): boolean {
  return (
    t.exercises.length === 4 &&
    t.exercises.every(
      (e, i) =>
        e.sets === (i ? 3 : 4) &&
        e.targetReps === 6 + 2 * i &&
        e.targetRpe === 8 &&
        !e.rpeChosen &&
        e.targetWeightKg === undefined &&
        !e.group,
    )
  );
}

/** « 3×10 reps · RPE 8.5 » : ce que la séance demandera, effort du type d'exercice compris. */
export function lineGoal(line: TemplateExercise, ex: Exercise): string {
  const goal = readCoachGoalKey();
  const chosen = { rpe: line.targetRpe, rpeChosen: line.rpeChosen };
  const rpe = targetRpeFor(chosen, exerciseKind(ex), goal, GOAL_RPE[goal]);
  const work =
    exerciseMeasure(ex) === 'reps'
      ? `${line.sets}×${line.targetReps} reps`
      : plural(line.sets, 'série');
  return `${work} · RPE ${rpe}`;
}

/** « pectoraux en contraction, biceps en étirement » : ce qui manque à une séance, ou rien. */
export function missingTensions(
  lines: readonly TemplateExercise[],
  exercises: readonly Exercise[],
): string {
  return tensionGaps(lines, readCoachGoalKey(), { exercises })
    .map((g) => `${muscleOptionLabel(g.muscle)} ${TENSION_LABEL[g.tension]}`.toLowerCase())
    .join(', ');
}

export interface SplitSessions {
  exercises: readonly Exercise[];
  templates: WorkoutTemplate[];
  /**
   * Séance composée pour ce jour, qui a son nom pour identifiant tant qu'elle n'est pas
   * enregistrée ; null : nom inconnu.
   */
  compose(name: string): WorkoutTemplate | null;
}

export async function loadSplitSessions(storage: StoragePort): Promise<SplitSessions> {
  const [exercises, sessions, templates] = await Promise.all([
    loadExercises(storage),
    loadSessions(storage),
    loadTemplates(storage),
  ]);
  return {
    exercises,
    templates,
    compose(name) {
      const about = namedFocus(name);
      if (!about) return null;
      const goal = readCoachGoalKey();
      const made = generateWorkout({ ...about, goal, exercises, uses: exerciseUses(sessions) });
      return made.exercises.length
        ? { id: name, name, createdAt: new Date().toISOString(), exercises: made.exercises }
        : null;
    },
  };
}

/** Séance d'un jour du programme qui n'a pas encore son modèle. */
export async function composeSession(
  storage: StoragePort,
  name: string,
): Promise<WorkoutTemplate | null> {
  return (await loadSplitSessions(storage)).compose(name);
}

/** Séances du programme sans modèle, ou dont le modèle vient de l'ancienne version. */
export function toPrepare(names: readonly string[], templates: readonly WorkoutTemplate[]) {
  const own = (name: string) =>
    templates.find((t) => sessionNameKey(t.name) === sessionNameKey(name));
  return names.flatMap((name) => {
    const old = own(name);
    return !old || isMismatched(old) ? [{ name, old }] : [];
  });
}

/** Crée ou refait les modèles des séances `names` ; rend ceux qui ont été écrits. */
export async function prepareSplit(
  storage: StoragePort,
  names: readonly string[],
): Promise<WorkoutTemplate[]> {
  const { templates, compose } = await loadSplitSessions(storage);
  const made = toPrepare(names, templates).flatMap(({ name, old }) => {
    const fresh = compose(name);
    if (!fresh) return [];
    // Refait : même modèle, l'historique de ses séances lui reste rattaché.
    return old
      ? { ...old, updatedAt: fresh.createdAt, exercises: fresh.exercises }
      : { ...fresh, id: crypto.randomUUID() };
  });
  if (made.length) {
    const ids = new Map(made.map((t) => [t.id, t]));
    const kept = templates.map((t) => ids.get(t.id) ?? t);
    await saveTemplates(storage, [
      ...kept,
      ...made.filter((t) => !templates.some((k) => k.id === t.id)),
    ]);
  }
  return made;
}
