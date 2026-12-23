/** Séance générée : équilibrée, faisable par tous, avec les exercices de l'utilisateur. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  exerciseMoves,
  generateWorkout,
  type GeneratorExercise,
  type WorkoutFocus,
  type WorkoutGoal,
} from '@kinetic/core';

const CATALOG = JSON.parse(
  readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
) as GeneratorExercise[];
const FOCUS: WorkoutFocus[] = ['push', 'pull', 'legs', 'upper', 'lower', 'full'];
const GOALS: WorkoutGoal[] = ['force', 'hypertrophie', 'endurance'];
const make = (
  focus: WorkoutFocus,
  goal: WorkoutGoal = 'hypertrophie',
  uses?: Map<string, number>,
) => generateWorkout({ goal, focus, exercises: CATALOG, ...(uses ? { uses } : {}) });
const ids = (...a: Parameters<typeof make>) => make(...a).exercises.map((e) => e.exerciseId);

describe('generateWorkout', () => {
  it('sans historique : des exercices courants, jamais technique', () => {
    expect(ids('push')).toEqual(['bp', 'db_ohp', 'dbibp', 'latraise', 'tri_rope']);
    expect(ids('pull')).toEqual(['lat', 'cableRow', 'facepull', 'curl', 'hammercurl']);
    expect(ids('legs')).toEqual(['sq', 'rdl', 'bss', 'legcurl', 'calfraise']);
    expect(ids('lower')).toEqual(['legpress', 'hipthrust', 'legext', 'legcurl', 'calfraise']);
    expect(ids('full')).toEqual(['sq', 'bp', 'cableRow', 'rdl', 'db_ohp']);
    expect(ids('upper')).toEqual(['bp', 'cableRow', 'db_ohp', 'lat', 'curl', 'tri_rope']);
  });

  it('jamais deux fois le même exercice, ni plus de deux du même geste', () => {
    for (const focus of FOCUS)
      for (const goal of GOALS) {
        const list = ids(focus, goal);
        expect(new Set(list).size).toBe(list.length);
        const moves = list.map((id) => exerciseMoves(id)[0]!);
        for (const m of moves) expect(moves.filter((x) => x === m).length).toBeLessThanOrEqual(2);
      }
  });

  it('les exercices de l’utilisateur d’abord, le plus fait en premier', () => {
    const uses = new Map([
      ['chest_mach', 12],
      ['dbbp', 3],
      ['pullup', 5],
      ['muscleup', 8],
    ]);
    expect(ids('push', 'hypertrophie', uses)[0]).toBe('chest_mach');
    expect(ids('pull', 'hypertrophie', uses)[0]).toBe('muscleup');
  });

  it('un exercice perso déjà fait prend sa place par son muscle ; masqué, jamais', () => {
    const mine = {
      id: 'custom:x',
      name: 'Presse Panatta',
      muscles: ['chest'],
      equipment: 'machine',
    };
    const run = (hidden: boolean) =>
      generateWorkout({
        goal: 'hypertrophie',
        focus: 'push',
        exercises: [...CATALOG, { ...mine, hidden }],
        uses: new Map([['custom:x', 9]]),
      }).exercises.map((e) => e.exerciseId);
    expect(run(false)[0]).toBe('custom:x');
    expect(run(true)).not.toContain('custom:x');
  });

  it('reps selon l’objectif et le type d’exercice', () => {
    const hyper = make('legs').exercises;
    expect(hyper.map((e) => [e.sets, e.targetReps])).toEqual([
      [3, 8],
      [3, 8],
      [3, 10],
      [3, 13],
      [3, 13],
    ]);
    const force = make('full', 'force').exercises;
    expect(force.slice(0, 2).map((e) => [e.sets, e.targetReps])).toEqual([
      [5, 5],
      [5, 5],
    ]);
    expect(force[2]!.targetReps).toBeGreaterThan(5);
    for (const e of make('legs', 'endurance').exercises) {
      expect(e.targetReps).toBeGreaterThanOrEqual(12);
      expect(e.targetRpe).toBe(7);
    }
  });

  it('catalogue sans rien d’utile : séance vide, pas d’exercice hors sujet', () => {
    const exercises = [{ id: 'sq', name: 'Squat', muscles: ['quads'], equipment: 'barbell' }];
    expect(generateWorkout({ goal: 'force', focus: 'push', exercises }).exercises).toEqual([]);
  });
});
