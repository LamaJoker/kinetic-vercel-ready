/** « Un côté à la fois » : variante à part, reps par côté, volume des deux côtés. */
import { describe, expect, it } from 'vitest';
import {
  bothSidesId,
  buildShareCardSummary,
  measureChallenge,
  type ChallengeData,
  type ChallengeDef,
  buildRecap,
  buildWeeklyReview,
  exerciseHistory,
  getExerciseCues,
  isOneSided,
  otherSidesId,
  perExerciseStats,
  sessionTonnageKg,
  sidesOf,
  weeklyVolume,
} from '../../packages/core/src/index';

const at = '2026-12-14T18:00:00.000Z';
const one = otherSidesId('lat');
const session = (exerciseId: string) => ({
  id: `s-${exerciseId}`,
  name: 'Pull',
  startedAt: at,
  endedAt: '2026-12-14T19:00:00.000Z',
  entries: [
    {
      exerciseId,
      sets: [
        { setIndex: 0, reps: 10, weightKg: 5, rpe: 6, performedAt: at, kind: 'warmup' as const },
        { setIndex: 1, reps: 10, weightKg: 20, rpe: 8, performedAt: at },
      ],
    },
  ],
});
const flat = (exerciseId: string) => [
  {
    sessionId: 's',
    exerciseId,
    muscles: ['lats'],
    reps: 10,
    weightKg: 20,
    rpe: 8,
    performedAt: at,
  },
];

describe('un côté à la fois', () => {
  it('aller-retour entre les deux façons de faire', () => {
    expect(isOneSided('lat')).toBe(false);
    expect(isOneSided(one)).toBe(true);
    expect(otherSidesId(one)).toBe('lat');
    expect(bothSidesId(one)).toBe('lat');
    expect(bothSidesId('lat')).toBe('lat');
    expect([sidesOf('lat'), sidesOf(one)]).toEqual([1, 2]);
    // Clé de stockage et de synchro : caractères sûrs.
    expect(one).toMatch(/^[a-zA-Z0-9_-]+$/);
  });
  it('volume : une série d’un côté compte les deux, échauffement exclu, partout pareil', () => {
    for (const [id, kg] of [
      ['lat', 200],
      [one, 400],
    ] as const) {
      expect(sessionTonnageKg(session(id)), id).toBe(kg);
      expect(weeklyVolume(flat(id))[0]!.tonnageKg, id).toBe(kg);
      expect(perExerciseStats(flat(id))[0]!.tonnageKg, id).toBe(kg);
      expect(buildWeeklyReview(flat(id), at).tonnageKg, id).toBe(kg);
      const recap = buildRecap(
        { sessions: [session(id)] },
        { kind: 'year', key: '2026' },
        new Date(at),
      );
      expect(recap.tonnageKg, id).toBe(kg);
      const def = { metric: 'tonnage', period: 'month', periodKey: '2026-12' } as ChallengeDef;
      expect(measureChallenge(def, { sessions: [session(id)] } as unknown as ChallengeData)).toBe(
        kg,
      );
      const card = buildShareCardSummary(session(id), [], () => 'Tirage');
      expect(card.tonnage, id).toEqual({ value: String(kg), unit: 'kg' });
      expect(exerciseHistory([session(id)], id).bestVolume?.volumeKg, id).toBe(kg);
    }
  });
  it('charge et record : ceux d’un côté, jamais doublés ni mêlés aux deux côtés', () => {
    const both = [session('lat'), session(one)];
    expect(exerciseHistory(both, one)).toMatchObject({ count: 1 });
    expect(exerciseHistory(both, one).heaviest?.set.weightKg).toBe(20);
    expect(perExerciseStats(flat(one))[0]!.bestE1rmKg).toBe(
      perExerciseStats(flat('lat'))[0]!.bestE1rmKg,
    );
  });
  it('mêmes consignes que l’exercice de départ', () => {
    expect(getExerciseCues('bp')).not.toBeNull();
    expect(getExerciseCues(otherSidesId('bp'))).toBe(getExerciseCues('bp'));
  });
});
