/**
 * « Un côté à la fois » : la version unilatérale d'un exercice (voir workout-sets.domain).
 * Enregistrée avec les exercices perso au premier usage, donc retrouvée partout : choix,
 * modèles, historique, sauvegarde, synchro.
 */
import {
  bothSidesId,
  exerciseMeasure,
  isOneSided,
  otherSidesId,
  type StoragePort,
} from '@kinetic/core';
import { loadCustomExercises, saveCustomExercises } from './storage';
import type { Exercise } from './types';

/** Déjà faits un côté à la fois : rien à choisir. */
const ALREADY = new Set(
  'conccurl kickback sarow lunges rev_lunge bss stepup slrdl cable_glute glute_kick pistol'.split(
    ' ',
  ),
);

/** L'exercice se fait-il au choix d'un côté ou des deux ? (haltères, poulie, machine…) */
export function canChooseSides(exercises: readonly Exercise[], id: string): boolean {
  const ex = exercises.find((e) => e.id === bothSidesId(id));
  if (!ex) return false;
  return (
    isOneSided(id) ||
    (ex.equipment !== 'barbell' &&
      !ALREADY.has(ex.id) &&
      !/unilat|un (bras|côté)|une jambe/i.test(ex.name) &&
      exerciseMeasure(ex) === 'reps')
  );
}

/** L'autre version de l'exercice, enregistrée si besoin. Renvoie la liste à jour. */
export async function switchSides(
  storage: StoragePort,
  exercises: readonly Exercise[],
  id: string,
): Promise<Exercise[]> {
  const target = otherSidesId(id);
  const base = exercises.find((e) => e.id === id);
  if (!base || exercises.some((e) => e.id === target)) return [...exercises];
  const variant: Exercise = {
    ...base,
    id: target,
    name: `${base.name} (unilatéral)`,
    custom: true,
    hidden: false,
  };
  await saveCustomExercises(storage, [...(await loadCustomExercises(storage)), variant]);
  return [...exercises, variant];
}

/**
 * Charge de départ quand on passe à un côté sans aucune série d'avant : la moitié à la
 * poulie ou à la machine, arrondie vers le bas ; aux haltères, elle est déjà par main.
 */
export function firstSideLoad(ex: Exercise | undefined, kg: number): number {
  if (!ex || !(kg > 0) || (ex.equipment !== 'cable' && ex.equipment !== 'machine')) return kg;
  const step = ex.incrementKg > 0 ? ex.incrementKg : 1;
  return Math.max(step, Math.floor(kg / 2 / step) * step);
}
