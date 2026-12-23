import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: vi.fn(() => false) } }));
vi.mock('@capacitor/filesystem', () => ({
  Filesystem: { writeFile: vi.fn() },
  Directory: { Documents: 'DOCUMENTS' },
  Encoding: { UTF8: 'utf8' },
}));
vi.mock('@capacitor/share', () => ({ Share: { share: vi.fn() } }));

import type { StoragePort } from '@kinetic/core';
import {
  matchImportedExercise,
  normalizeExerciseName,
  remapImportedExercises,
} from '../../apps/web/src/lib/training/import-match.js';
import { mergeIntoStorage, parseStrongCsv } from '../../apps/web/src/lib/training/import.js';
import { loadExercises, loadSessions } from '../../apps/web/src/lib/training/storage.js';
import type { Exercise, WorkoutSession } from '../../apps/web/src/lib/training/types.js';

const ex = (id: string, name: string): Exercise => ({
  id,
  name,
  muscles: ['chest'],
  equipment: 'barbell',
  incrementKg: 2.5,
});
// Noms tels que l'appareil les affiche (catalogue traduit) + un exercice perso.
const KNOWN = [
  ex('bp', 'Développé couché'),
  ex('dbbp', 'Développé couché haltères'),
  ex('sq', 'Squat barre'),
  ex('lat', 'Tirage vertical'),
  ex('legcurl', 'Leg curl'),
  ex('triext', 'Extension triceps poulie'),
  ex('latraise', 'Élévations latérales'),
  ex('dip', 'Dips'),
  ex('pullup', 'Traction'),
  ex('my_press', 'Presse maison'),
];

describe('normalizeExerciseName', () => {
  it('minuscules, sans accents, tirets en espaces, parenthèses gardées', () => {
    expect(normalizeExerciseName('  Pull-Up (Weighted) ')).toBe('pull up (weighted)');
    expect(normalizeExerciseName('Élévations latérales')).toBe('elevations laterales');
    expect(normalizeExerciseName('Triceps Pushdown (Cable - Straight Bar)')).toBe(
      'triceps pushdown (cable straight bar)',
    );
  });
});

describe('matchImportedExercise', () => {
  it('noms usuels de Strong et Hevy', () => {
    expect(matchImportedExercise('Bench Press (Barbell)', KNOWN)).toBe('bp');
    expect(matchImportedExercise('Bench Press (Dumbbell)', KNOWN)).toBe('dbbp');
    expect(matchImportedExercise('Squat (Barbell)', KNOWN)).toBe('sq');
    expect(matchImportedExercise('Lat Pulldown (Cable)', KNOWN)).toBe('lat');
    expect(matchImportedExercise('Seated Leg Curl (Machine)', KNOWN)).toBe('legcurl');
    expect(matchImportedExercise('Triceps Pushdown (Cable - Straight Bar)', KNOWN)).toBe('triext');
    expect(matchImportedExercise('Lateral Raise (Dumbbell)', KNOWN)).toBe('latraise');
    expect(matchImportedExercise('Pull Up', KNOWN)).toBe('pullup');
    expect(matchImportedExercise('Chest Dip', KNOWN)).toBe('dip');
  });
  it('nom exact : catalogue en anglais ou en français, exercice perso', () => {
    expect(matchImportedExercise('Bench Press', KNOWN)).toBe('bp');
    expect(matchImportedExercise('développé couché', KNOWN)).toBe('bp');
    expect(matchImportedExercise('Presse Maison', KNOWN)).toBe('my_press');
  });
  it('inconnu, ou exercice absent de l’appareil : null', () => {
    expect(matchImportedExercise('Zercher Carry (Barbell)', KNOWN)).toBeNull();
    expect(matchImportedExercise('Deadlift (Barbell)', KNOWN)).toBeNull(); // dl absent
    expect(matchImportedExercise('', KNOWN)).toBeNull();
  });
  it('autre matériel : pas de rattachement au mauvais exercice', () => {
    expect(matchImportedExercise('Bench Press (Smith Machine)', KNOWN)).toBeNull();
  });
});

describe('catalogue complet : variantes de Strong et Hevy', () => {
  const catalog = JSON.parse(
    readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
  ) as Exercise[];

  it.each([
    ['Seated Leg Curl (Machine)', 'legcurl_seat'],
    ['Lying Leg Curl (Machine)', 'legcurl_lie'],
    ['Preacher Curl (Barbell)', 'curl_ez_pre'],
    ['Bench Press (Smith Machine)', 'smith_bp'],
    ['Squat (Smith Machine)', 'smith_sq'],
    ['Chin Up (Assisted)', 'pullup_assist'],
    ['Romanian Deadlift (Dumbbell)', 'db_rdl'],
    ['Seated Cable Row - V Grip (Cable)', 'cableRow'],
    ['Iso-Lateral Row (Machine)', 'row_mach'],
    ['Lateral Raise (Machine)', 'latraise_m'],
    ['Triceps Rope Pushdown', 'tri_rope'],
    ['Single Arm Triceps Pushdown (Cable)', 'tri_1'],
    ['Rear Delt Reverse Fly (Machine)', 'rear_mach'],
    ['Shrug (Barbell)', 'shrug_bb'],
    ['Bicep Curl (Barbell)', 'curl_bb'],
    ['EZ Bar Biceps Curl', 'curl_ez'],
    ['Hip Thrust (Machine)', 'hipthrust_m'],
    ['Single Leg Press (Machine)', 'legpress_1'],
    ['Crunch', 'crunch_bw'],
    ['Crunch (Cable)', 'crunch'],
    ['Running', 'run_out'],
    ['Lunge (Dumbbell)', 'front_lunge'],
  ])('%s → %s', (name, id) => {
    expect(matchImportedExercise(name, catalog)).toBe(id);
  });
});

describe('remapImportedExercises', () => {
  const set = (i: number, kg: number) => ({
    setIndex: i,
    reps: 10,
    weightKg: kg,
    rpe: 8,
    performedAt: '2025-12-01T10:00:00.000Z',
  });
  it('rattache, réunit deux noms devenus le même exercice, garde les inconnus', () => {
    const sessions: WorkoutSession[] = [
      {
        id: 's1',
        name: 'Jambes',
        startedAt: '2025-12-01T10:00:00.000Z',
        entries: [
          { exerciseId: 'lying-leg-curl-machine', sets: [set(0, 40), set(1, 40)] },
          { exerciseId: 'seated-leg-curl-machine', sets: [set(0, 35)] },
          { exerciseId: 'sled-thing', sets: [set(0, 80)] },
        ],
      },
    ];
    const created = [
      ex('lying-leg-curl-machine', 'Lying Leg Curl (Machine)'),
      ex('seated-leg-curl-machine', 'Seated Leg Curl (Machine)'),
      ex('sled-thing', 'Sled Thing'),
    ];
    const r = remapImportedExercises(sessions, created, KNOWN);
    expect(r.matched).toBe(2);
    expect(r.created.map((e) => e.id)).toEqual(['sled-thing']);
    const entries = r.sessions[0]!.entries;
    expect(entries.map((e) => e.exerciseId)).toEqual(['legcurl', 'sled-thing']);
    expect(entries[0]!.sets.map((s) => [s.setIndex, s.weightKg])).toEqual([
      [0, 40],
      [1, 40],
      [2, 35],
    ]);
  });
});

function memoryStorage(): StoragePort {
  const data = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => (data.has(key) ? (data.get(key) as T) : null),
    set: async (key: string, value: unknown) => {
      data.set(key, value);
    },
    remove: async (key: string) => {
      data.delete(key);
    },
    clear: async () => {
      data.clear();
    },
    keys: async () => [...data.keys()],
  } as unknown as StoragePort;
}

describe('import Strong : exercices rattachés au catalogue', () => {
  it('Bench Press (Barbell) rejoint le Développé couché ; un inconnu est créé', async () => {
    const storage = memoryStorage();
    const before = await loadExercises(storage);
    expect(before.some((e) => e.id === 'bp')).toBe(true);
    const csv = [
      'Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,Workout Duration,RPE',
      '"2025-12-01 18:32:48","Push","Bench Press (Barbell)",1,80,8,,,"","",1h,8',
      '"2025-12-01 18:32:48","Push","Bench Press (Barbell)",2,80,7,,,"","",1h,9',
      '"2025-12-01 18:32:48","Push","Weird Machine Thing",1,30,12,,,"","",1h,8',
    ].join('\n');
    const { bundle } = parseStrongCsv(csv);
    const report = await mergeIntoStorage(storage, bundle, 'strong-csv');
    expect(report.matchedExercises).toBe(1);
    expect(report.createdExercises).toBe(1);
    const [s] = await loadSessions(storage);
    expect(s!.entries.map((e) => e.exerciseId)).toEqual(['bp', 'weird-machine-thing']);
    const after = await loadExercises(storage);
    expect(after.filter((e) => e.id === 'bp')).toHaveLength(1);
    expect(after.some((e) => e.id === 'bench-press-barbell')).toBe(false);
  });

  it('sauvegarde Kinetic : rien n’est rattaché (identifiants déjà justes)', async () => {
    const storage = memoryStorage();
    const report = await mergeIntoStorage(
      storage,
      { sessions: [], exercises: [], createdExercises: [ex('x-perso', 'Bench Press')] },
      'kinetic-json',
    );
    expect(report.matchedExercises).toBe(0);
    expect(report.createdExercises).toBe(1);
  });
});
