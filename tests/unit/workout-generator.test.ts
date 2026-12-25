/**
 * Séance générée : pour chaque muscle, un exercice en étirement et un en contraction ; faisable
 * par tous, avec les exercices de l'utilisateur.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  exerciseMoves,
  exerciseTension,
  generateWorkout,
  tensionGaps,
  type GeneratorExercise,
  type Tension,
  type WorkoutFocus,
  type WorkoutGoal,
} from '@kinetic/core';

const CATALOG = JSON.parse(
  readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
) as GeneratorExercise[];
const byId = new Map(CATALOG.map((e) => [e.id, e]));
/** Muscles de chaque séance (muscle principal, clé du catalogue). */
const LEGS = ['quads', 'hamstrings', 'glutes', 'calves'];
const MUSCLES: Record<WorkoutFocus, string[]> = {
  push: ['chest', 'shoulders', 'triceps'],
  pull: ['back', 'rear_delts', 'biceps'],
  legs: LEGS,
  lower: LEGS,
  upper: ['chest', 'back', 'shoulders', 'biceps', 'triceps'],
  full: ['quads', 'back'],
  chest: ['chest'],
  back: ['back'],
  shoulders: ['shoulders', 'rear_delts'],
  arms: ['biceps', 'triceps'],
};
const FOCUS = Object.keys(MUSCLES) as WorkoutFocus[];
const GOALS: WorkoutGoal[] = ['force', 'hypertrophie', 'endurance'];
const make = (
  focus: WorkoutFocus,
  goal: WorkoutGoal = 'hypertrophie',
  uses?: Map<string, number>,
  variant = 0,
) => generateWorkout({ goal, focus, exercises: CATALOG, variant, ...(uses ? { uses } : {}) });
const ids = (...a: Parameters<typeof make>) => make(...a).exercises.map((e) => e.exerciseId);

/** Le muscle a un exercice de cette tension ; squats et fentes étirent aussi les fessiers. */
function has(list: readonly string[], muscle: string, tension: Tension): boolean {
  return list.some((id) => {
    const { muscles } = byId.get(id)!;
    const works =
      muscle === 'glutes' && tension === 'stretch'
        ? muscles.includes('glutes') || muscles.includes('posterior')
        : muscles[0] === muscle;
    return works && exerciseTension({ id }) === tension;
  });
}

describe('generateWorkout', () => {
  it('pour chaque muscle : un exercice en étirement, un en contraction', () => {
    for (const focus of FOCUS)
      for (const goal of GOALS)
        for (const variant of [0, 1, 2]) {
          const list = ids(focus, goal, undefined, variant);
          for (const muscle of MUSCLES[focus])
            for (const tension of ['stretch', 'contraction'] as const)
              expect(has(list, muscle, tension), `${focus} ${variant} : ${muscle}`).toBe(true);
        }
  });

  it('corps entier : quadriceps et dos à chaque fois, les autres muscles d’une séance à l’autre', () => {
    const both = (variant: number, muscle: string) =>
      (['stretch', 'contraction'] as const).every((t) =>
        has(ids('full', 'hypertrophie', undefined, variant), muscle, t),
      );
    expect(['hamstrings', 'chest'].map((m) => both(0, m))).toEqual([true, true]);
    expect(['glutes', 'shoulders'].map((m) => both(1, m))).toEqual([true, true]);
    expect(['hamstrings', 'chest'].map((m) => both(2, m))).toEqual([true, true]);
  });

  it('sans historique : des exercices courants, jamais technique, l’étirement d’abord', () => {
    expect(ids('push').join(' ')).toBe('bp fly db_ohp latraise ohtriext tri_rope');
    expect(ids('pull').join(' ')).toBe('lat cableRow rear_cable facepull inclinecurl curl');
    expect(ids('legs').join(' ')).toBe('sq legext rdl legcurl hipthrust calfraise seatedcalf');
    expect(ids('lower').join(' ')).toBe(
      'legpress legext db_rdl legcurl hipthrust calf_press seatedcalf',
    );
    expect(ids('full').join(' ')).toBe('sq legext rdl legcurl bp fly lat cableRow');
    expect(ids('upper').join(' ')).toBe(
      'bp fly lat cableRow db_ohp latraise inclinecurl curl ohtriext tri_rope',
    );
    expect(ids('chest').join(' ')).toBe('bp fly dbibp lowfly');
    expect(ids('back').join(' ')).toBe('lat cableRow pullover strpulldown');
    expect(ids('shoulders').join(' ')).toBe('db_ohp latraise cableleraise rear_cable facepull');
    expect(ids('arms').join(' ')).toBe('cgbp tri_rope inclinecurl curl ohtriext hammercurl');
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

  it('les exercices de l’utilisateur gardent leur tension : jamais deux fois la même', () => {
    // Ses deux exercices de pectoraux sont des écartés : il manque un développé, pas un écarté.
    const uses = new Map([
      ['pecdeck', 30],
      ['fly', 20],
    ]);
    expect(ids('push', 'hypertrophie', uses).slice(0, 2)).toEqual(['bp', 'pecdeck']);
  });

  it('un exercice perso se range par la tension choisie, sinon par son nom', () => {
    const run = (extra: Partial<GeneratorExercise>) =>
      generateWorkout({
        goal: 'hypertrophie',
        focus: 'chest',
        exercises: [
          ...CATALOG,
          { id: 'custom:y', name: 'Panatta 4', muscles: ['chest'], equipment: 'machine', ...extra },
        ],
        uses: new Map([['custom:y', 9]]),
      }).exercises.map((e) => e.exerciseId);
    expect(run({})).not.toContain('custom:y'); // rien ne dit où il se place
    expect(run({ tension: 'stretch' })[0]).toBe('custom:y');
    expect(run({ tension: 'contraction' })[1]).toBe('custom:y');
    expect(run({ name: 'Écarté Panatta' })[1]).toBe('custom:y');
  });

  it('reps selon l’objectif et le type d’exercice ; deux séries d’isolation si la séance est longue', () => {
    const sized = (...a: Parameters<typeof make>) =>
      make(...a).exercises.map((e) => `${e.exerciseId} ${e.sets}×${e.targetReps}`);
    expect(sized('legs')).toEqual([
      'sq 3×8',
      'legext 2×13',
      'rdl 3×8',
      'legcurl 2×13',
      'hipthrust 3×10',
      'calfraise 2×13',
      'seatedcalf 2×13',
    ]);
    expect(make('push').exercises.map((e) => e.sets)).toEqual([3, 3, 3, 3, 3, 3]);
    // Force : les deux premiers gros mouvements, jamais une isolation.
    expect(sized('full', 'force').filter((x) => x.endsWith('5×5'))).toEqual(['sq 5×5', 'rdl 5×5']);
    expect(sized('push', 'force').filter((x) => x.endsWith('5×5'))).toEqual([
      'bp 5×5',
      'db_ohp 5×5',
    ]);
    for (const e of make('legs', 'endurance').exercises) {
      expect(e.targetReps).toBeGreaterThanOrEqual(12);
      expect(e.targetRpe).toBe(7);
    }
  });

  it('une séance tient en 25 séries', () => {
    for (const focus of FOCUS)
      for (const variant of [0, 1, 2]) {
        const list = make(focus, 'hypertrophie', undefined, variant).exercises;
        expect(list.length, focus).toBeLessThanOrEqual(10);
        expect(
          list.reduce((n, e) => n + e.sets, 0),
          focus,
        ).toBeLessThanOrEqual(25);
      }
  });

  it('catalogue sans rien d’utile : séance vide, pas d’exercice hors sujet', () => {
    const exercises = [{ id: 'sq', name: 'Squat', muscles: ['quads'], equipment: 'barbell' }];
    expect(generateWorkout({ goal: 'force', focus: 'push', exercises }).exercises).toEqual([]);
  });
});

describe('tensionGaps', () => {
  const lines = (list: string) => list.split(' ').map((exerciseId) => ({ exerciseId }));
  const gaps = (list: string, extra: GeneratorExercise[] = [], uses?: Map<string, number>) =>
    tensionGaps(lines(list), 'hypertrophie', { exercises: [...CATALOG, ...extra], uses }).map(
      (g) => `${g.muscle} ${g.tension} ${g.line.exerciseId} après ${g.after}`,
    );

  it('dit ce qui manque à chaque muscle, à placer après son dernier exercice', () => {
    expect(gaps('bp ohp dip')).toEqual([
      'chest contraction fly après dip',
      'shoulders contraction latraise après ohp',
    ]);
    expect(gaps('curl hammercurl')).toEqual(['biceps stretch inclinecurl après hammercurl']);
  });

  it('rien à ajouter à une séance créée par l’app, une fois complétée ou à vide', () => {
    for (const focus of FOCUS)
      for (const variant of [0, 1, 2])
        expect(gaps(ids(focus, 'hypertrophie', undefined, variant).join(' ')), focus).toEqual([]);
    expect(gaps('bp ohp dip fly latraise')).toEqual([]);
    expect(tensionGaps([], 'force', { exercises: CATALOG })).toEqual([]);
  });

  it('squat et soulevé roumain étirent aussi les fessiers', () => {
    expect(gaps('sq legext hipthrust')).toEqual([]);
    expect(gaps('legext hipthrust')).toEqual([
      'quads stretch sq après legext',
      'glutes stretch bss après hipthrust',
    ]);
  });

  it('l’exercice habituel de l’utilisateur est proposé en premier', () => {
    expect(gaps('bp', [], new Map([['pecdeck', 4]]))).toEqual([
      'chest contraction pecdeck après bp',
    ]);
  });

  it('un exercice sans tension connue : rien n’est dit de son muscle', () => {
    const own = { id: 'custom:z', name: 'Panatta 4', muscles: ['chest'], equipment: 'machine' };
    expect(gaps('bp custom:z', [own])).toEqual([]);
    expect(gaps('bp custom:z', [{ ...own, tension: 'stretch' }])).toEqual([
      'chest contraction fly après custom:z',
    ]);
  });
});
