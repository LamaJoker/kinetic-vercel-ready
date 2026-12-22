/**
 * Pistes de relance tirées de la recherche (v9.99.6) : volume selon les séries déjà faites
 * par le muscle dans la semaine, réserve pour qui va toujours à l'échec.
 */
import { describe, expect, it } from 'vitest';
import {
  buildMuscleMap,
  decideExercise,
  plateauSuggestions,
  weeklySetsOf,
  type PlateauProfile,
} from '@kinetic/core';

const ids = (profile: PlateauProfile, avgRpe: number | null = 7.5) =>
  plateauSuggestions(
    { bestE1rm: 100, topKg: 75, sessions: 5, avgRpe, lastKg: 75 },
    2.5,
    [10, 10, 10],
    { equipment: 'dumbbell', workSets: 3, ...profile },
  ).map((s) => s.id);

describe('volume : seulement là où il manque', () => {
  it('muscle sous 10 séries par semaine : première piste, avec le chiffre', () => {
    expect(ids({ weeklySets: 6 })[0]).toBe('volume');
    const [first] = plateauSuggestions(
      { bestE1rm: 100, topKg: 75, sessions: 5, avgRpe: 7.5, lastKg: 75 },
      2.5,
      [10],
      { equipment: 'dumbbell', workSets: 3, weeklySets: 6 },
    );
    expect(first!.detail).toContain('environ 6 séries par semaine');
    expect(first!.title).toBe('Passe à 4 séries');
  });
  it('10 à 20 : parmi les autres ; 20 et plus : jamais', () => {
    expect(ids({ weeklySets: 14 }).indexOf('volume')).toBeGreaterThan(0);
    expect(ids({ weeklySets: 22 })).not.toContain('volume');
    expect(ids({}).indexOf('volume')).toBeGreaterThan(0);
  });
  it('effort élevé : pas de volume en plus, même sous 10 séries', () => {
    expect(ids({ weeklySets: 6 }, 9)).not.toContain('volume');
  });
});

describe('toujours à l’échec', () => {
  it('une ou deux reps en réserve d’abord ; rien si la fatigue parle déjà', () => {
    expect(ids({ failureHabit: true }, 9.8)[0]).toBe('reserve');
    expect(ids({ failureHabit: true, declining: true }, 9.8)[0]).toBe('deload');
    expect(ids({}, 7.5)).not.toContain('reserve');
  });
  it('la piste arrive jusqu’à la décision de l’exercice', () => {
    const DAY = 86_400_000;
    const now = Date.parse('2026-12-01T10:00:00Z');
    const lastSessions = Array.from({ length: 6 }, (_, i) => ({
      sessionId: `s${i}`,
      startedAt: new Date(now - (6 - i) * 5 * DAY).toISOString(),
      sets: [0, 1, 2].map(() => ({ weightKg: 40, reps: 10, rpe: 10 })),
    }));
    const d = decideExercise({
      lastSessions,
      range: { min: 10, max: 14 },
      targetRpe: 8,
      equipment: 'machine',
      incrementKg: 2.5,
      now,
    });
    expect(d.verdict).toBe('changer');
    expect(d.plateau!.suggestions[0]!.id).toBe('reserve');
  });
});

describe('weeklySetsOf', () => {
  it('séries par semaine du muscle principal, tous exercices ; 0 si inconnu', () => {
    const now = new Date('2026-12-16T12:00:00Z');
    const set = { weightKg: 20, reps: 10 };
    const map = buildMuscleMap({
      sessions: [
        {
          startedAt: '2026-12-14T10:00:00Z',
          entries: [
            { exerciseId: 'curl', sets: [set, set, set, set] },
            { exerciseId: 'row', sets: [set, set, set, set] },
          ],
        },
      ],
      musclesOf: (id) => (id === 'curl' ? ['biceps'] : ['back', 'biceps']),
      days: 14,
      now,
    });
    expect(weeklySetsOf(map, ['biceps'])).toBe(3); // (4 + 4 × ½) / 2 semaines
    expect(weeklySetsOf(map, ['inconnu'])).toBe(0);
  });
});
