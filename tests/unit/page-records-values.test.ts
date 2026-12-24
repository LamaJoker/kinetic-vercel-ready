/** Records : ce qui est affiché est ce qui a été fait (charge exacte, jour de la séance). */
import { describe, expect, it } from 'vitest';
import { records } from '../../apps/web/src/pages/records.page';
import type { Exercise, WorkoutSession } from '../../apps/web/src/lib/training/types';

const EXERCISES = [
  {
    id: 'bp',
    name: 'Développé couché',
    muscles: ['chest'],
    equipment: 'barbell',
    incrementKg: 2.5,
  },
  { id: 'pullup', name: 'Tractions', muscles: ['back'], equipment: 'bodyweight', incrementKg: 2.5 },
] as Exercise[];

const session = (
  day: string,
  exerciseId: string,
  reps: number,
  weightKg: number,
): WorkoutSession => ({
  id: `s-${day}`,
  name: 'Push A',
  startedAt: `${day}T17:00:00.000Z`,
  endedAt: `${day}T18:00:00.000Z`,
  entries: [
    {
      exerciseId,
      sets: [{ setIndex: 0, reps, weightKg, rpe: 8, performedAt: `${day}T17:10:00.000Z` }],
    },
  ],
});
const labels = (...sessions: WorkoutSession[]) =>
  records()
    ._computeRecords(sessions, EXERCISES)
    .map((r) => r.weightLabel);

describe('Records : charge affichée', () => {
  it('au quart de kilo : 61,25 kg soulevés, 61,25 kg affichés', () => {
    expect(labels(session('2026-12-01', 'bp', 5, 61.25))).toEqual(['61,25 kg']);
    expect(labels(session('2026-12-01', 'bp', 5, 82.5))).toEqual(['82,5 kg']);
    expect(labels(session('2026-12-01', 'bp', 5, 80))).toEqual(['80 kg']);
  });
});
