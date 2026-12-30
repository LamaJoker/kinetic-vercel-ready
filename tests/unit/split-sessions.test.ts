/**
 * « Mon programme » : la séance du jour travaille les muscles du jour. L'ancien bouton « Créer
 * les modèles » cherchait des exercices absents du catalogue et prenait les quatre premiers :
 * des squats pour le dos.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EXERCISE_CATALOG_VERSION,
  PRESET_SPLITS,
  STORAGE_KEYS,
  generateWorkout,
  namedFocus,
  tensionGaps,
  type GeneratorExercise,
} from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs.js';
import {
  isMismatched,
  lineGoal,
  loadSplitSessions,
  prepareSplit,
  toPrepare,
} from '../../apps/web/src/lib/split-sessions.js';
import { DEFAULT_TEMPLATES } from '../../apps/web/src/lib/training/seed.js';
import { loadTemplates } from '../../apps/web/src/lib/training/storage.js';
import type { Exercise, WorkoutTemplate } from '../../apps/web/src/lib/training/types.js';

const CATALOG = JSON.parse(
  readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
) as (GeneratorExercise & Exercise)[];
const muscleOf = new Map(CATALOG.map((e) => [e.id, e.muscles[0]!]));

/** Muscles principaux acceptés pour chaque séance des découpages. */
const LEGS = ['quads', 'glutes', 'hamstrings', 'calves'];
const PUSH = ['chest', 'shoulders', 'triceps'];
const PULL = ['back', 'rear_delts', 'biceps', 'brachialis'];
const MUSCLES: Record<string, string[]> = {
  Poussée: PUSH,
  Tirage: PULL,
  Jambes: LEGS,
  'Haut du corps': [...PUSH, ...PULL],
  'Bas du corps': LEGS,
  'Tout le corps': [...PUSH, ...PULL, ...LEGS],
  Pectoraux: ['chest'],
  Dos: ['back'],
  Épaules: ['shoulders', 'rear_delts'],
  Bras: ['biceps', 'triceps', 'brachialis'],
};
const DAYS = Object.values(PRESET_SPLITS).flatMap((p) =>
  p.schedule.flatMap((d) => (d.restDay ? [] : [d.focus])),
);

const wrong = (name: string, id = name): WorkoutTemplate => ({
  id,
  name,
  createdAt: '2026-12-01T10:00:00.000Z',
  exercises: ['sq', 'fsq', 'box_sq', 'pause_sq'].map((exerciseId, i) => ({
    exerciseId,
    sets: i ? 3 : 4,
    targetReps: 6 + 2 * i,
    targetRpe: 8,
  })),
});

let storage: InMemoryStorage;
beforeEach(async () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  storage = new InMemoryStorage();
  await storage.set(STORAGE_KEYS.TRAINING_EXERCISES, CATALOG);
  await storage.set(STORAGE_KEYS.TRAINING_CATALOG_VERSION, EXERCISE_CATALOG_VERSION);
});

describe('séance composée d’après son nom', () => {
  it('chaque séance de chaque découpage : 4 à 10 exercices, tous sur les muscles du jour', async () => {
    const { compose } = await loadSplitSessions(storage);
    expect(DAYS).toHaveLength(18);
    for (const name of DAYS) {
      const lines = compose(name)!.exercises;
      expect(lines.length, name).toBeGreaterThanOrEqual(4);
      expect(lines.length, name).toBeLessThanOrEqual(10);
      const allowed = MUSCLES[name.replace(/ [ABC]$/, '')]!;
      for (const l of lines)
        expect(allowed, `${name} : ${l.exerciseId}`).toContain(muscleOf.get(l.exerciseId));
      // Rien à compléter : chaque muscle a son étirement et sa contraction.
      expect(tensionGaps(lines, 'hypertrophie', { exercises: CATALOG }), name).toEqual([]);
    }
  });

  it('séances A, B et C du même jour : pas la même liste', async () => {
    const { compose } = await loadSplitSessions(storage);
    const list = (name: string) =>
      compose(name)!
        .exercises.map((e) => e.exerciseId)
        .join();
    for (const base of ['Poussée', 'Tirage', 'Jambes', 'Haut du corps', 'Bas du corps'])
      expect(list(`${base} A`), base).not.toBe(list(`${base} B`));
    expect(new Set(['A', 'B', 'C'].map((x) => list(`Tout le corps ${x}`))).size).toBe(3);
  });

  it('séance B : le deuxième exercice habituel de chaque geste, sinon le même', () => {
    const uses = new Map([
      ['bp', 20],
      ['chest_mach', 9],
      ['ohp', 5],
    ]);
    const list = (variant: number) =>
      generateWorkout({
        goal: 'hypertrophie',
        focus: 'push',
        exercises: CATALOG,
        uses,
        variant,
      }).exercises.map((e) => e.exerciseId);
    expect(list(0).slice(0, 3)).toEqual(['bp', 'fly', 'ohp']);
    expect(list(1).slice(0, 3)).toEqual(['chest_mach', 'pecdeck', 'ohp']);
  });

  it('nom lu sans tenir compte des accents, de la casse ni de la langue', () => {
    expect(namedFocus('Poussée B')).toEqual({ focus: 'push', variant: 1 });
    expect(namedFocus('Push B')).toEqual({ focus: 'push', variant: 1 });
    expect(namedFocus('legs a')).toEqual(namedFocus('Jambes A'));
    expect(namedFocus('Epaules')).toEqual({ focus: 'shoulders', variant: 0 });
    expect(namedFocus('Repos')).toBeNull();
    expect(namedFocus('Cardio B')).toBeNull();
  });
});

describe('modèles du programme', () => {
  const names = (split: keyof typeof PRESET_SPLITS) =>
    PRESET_SPLITS[split].schedule.flatMap((d) => (d.restDay ? [] : [d.focus]));

  it('modèles d’origine jamais enregistrés : gardés, les séances déjà là ne sont pas doublées', async () => {
    expect(await prepareSplit(storage, names('ppl'))).toEqual([]); // Poussée A… Jambes B existent
    const made = await prepareSplit(storage, names('upper_lower'));
    expect(made.map((t) => t.name)).toEqual([
      'Bas du corps A',
      'Haut du corps B',
      'Bas du corps B',
    ]);
    const saved = await loadTemplates(storage);
    expect(saved.slice(0, DEFAULT_TEMPLATES.length)).toEqual(DEFAULT_TEMPLATES);
    expect(saved).toHaveLength(DEFAULT_TEMPLATES.length + 3);
    expect(toPrepare(names('upper_lower'), saved)).toEqual([]);
  });

  it('modèles de l’ancienne version : refaits sur place, les autres intacts', async () => {
    const mine: WorkoutTemplate = {
      id: 'perso',
      name: 'Dos et abdos',
      createdAt: '2026-11-01T10:00:00.000Z',
      exercises: [{ exerciseId: 'pullup', sets: 5, targetReps: 5, targetRpe: 9 }],
    };
    const edited = wrong('Bras');
    edited.exercises = [...edited.exercises.slice(0, 3), { ...edited.exercises[3]!, sets: 5 }];
    await storage.set(STORAGE_KEYS.TRAINING_TEMPLATES, [mine, wrong('Dos', 'd'), edited]);
    const made = await prepareSplit(storage, ['Dos', 'Bras']);
    expect(made.map((t) => t.id)).toEqual(['d']);
    const [a, b, c] = await loadTemplates(storage);
    expect(a).toEqual(mine);
    expect(b).toMatchObject({ id: 'd', name: 'Dos', createdAt: '2026-12-01T10:00:00.000Z' });
    expect(b!.exercises.map((e) => e.exerciseId)).toEqual([
      'lat',
      'cableRow',
      'pullover',
      'strpulldown',
    ]);
    expect(b!.updatedAt! > b!.createdAt).toBe(true); // la synchro garde la nouvelle version
    expect(c).toEqual(edited);
  });

  it('seule la signature exacte de l’ancienne version est reconnue', () => {
    expect(isMismatched(wrong('Dos'))).toBe(true);
    for (const t of DEFAULT_TEMPLATES) expect(isMismatched(t), t.name).toBe(false);
    const [first, ...rest] = wrong('Dos').exercises;
    for (const change of [
      { rpeChosen: true },
      { targetWeightKg: 80 },
      { group: 'g' },
      { targetReps: 5 },
    ])
      expect(
        isMismatched({ ...wrong('Dos'), exercises: [{ ...first!, ...change }, ...rest] }),
      ).toBe(false);
    expect(isMismatched({ ...wrong('Dos'), exercises: rest })).toBe(false);
  });

  it('les nouvelles séances ne ressemblent jamais à la signature de l’ancienne version', async () => {
    const { compose } = await loadSplitSessions(storage);
    for (const name of DAYS) expect(isMismatched(compose(name)!), name).toBe(false);
  });
});

describe('objectif affiché', () => {
  const ex = (id: string) => CATALOG.find((e) => e.id === id)!;
  it('effort du type d’exercice, sauf s’il a été choisi', () => {
    expect(
      lineGoal({ exerciseId: 'curl', sets: 3, targetReps: 13, targetRpe: 8 }, ex('curl')),
    ).toBe('3×13 reps · RPE 9');
    expect(
      lineGoal(
        { exerciseId: 'curl', sets: 3, targetReps: 13, targetRpe: 8, rpeChosen: true },
        ex('curl'),
      ),
    ).toBe('3×13 reps · RPE 8');
  });
  it('exercice au temps : le nombre de séries', () => {
    expect(
      lineGoal({ exerciseId: 'plank', sets: 3, targetReps: 8, targetRpe: 8 }, ex('plank')),
    ).toMatch(/^3 séries · RPE /);
  });
});
