/**
 * Bilan 16 semaines actionnable (v9.59.0) : « +1 série » pour un muscle sous-entraîné qui
 * ne progresse pas, « variante » pour un exercice qui stagne, appliqués au modèle.
 */
import { describe, expect, it } from 'vitest';
import {
  REVIEW_ACTION_RULES,
  applyReviewAction,
  reviewActions,
  type ExerciseTrend,
  type MuscleReview,
} from '@kinetic/core';
import { buildReviewActions, buildTrainingReview } from '../../apps/web/src/lib/training-review.js';
import type {
  Exercise,
  WorkoutSession,
  WorkoutTemplate,
} from '../../apps/web/src/lib/training/types.js';

const T0 = Date.parse('2026-12-17T12:00:00Z');

const muscles: Record<string, string[]> = {
  bench: ['chest', 'triceps'],
  incline: ['chest', 'shoulders'],
  squat: ['quads', 'glutes'],
  curl: ['biceps'],
};

const tpl = (
  id: string,
  ex: Array<[string, number]>,
): {
  id: string;
  name: string;
  createdAt: string;
  updatedAt?: string;
  exercises: Array<{
    exerciseId: string;
    sets: number;
    targetReps: number;
    targetRpe: number;
    targetWeightKg?: number;
  }>;
} => ({
  id,
  name: id,
  createdAt: '2026-01-01T00:00:00Z',
  exercises: ex.map(([exerciseId, sets]) => ({
    exerciseId,
    sets,
    targetReps: 8,
    targetRpe: 8,
    targetWeightKg: 80,
  })),
});

const stalled = (exerciseId: string) =>
  ({ exerciseId, status: 'stagnation', weeksFlat: 10 }) as ExerciseTrend;
const muscle = (key: string, verdict: MuscleReview['verdict']) =>
  ({ key, label: key, zone: 'low', progressing: 0, flat: 1, verdict, text: '' }) as MuscleReview;

describe('reviewActions', () => {
  it('variante pour un exercice qui stagne, +1 série pour un muscle à « ajouter »', () => {
    const actions = reviewActions({
      review: {
        stalled: [stalled('bench')],
        muscles: [muscle('quads', 'ajouter'), muscle('biceps', 'garder')],
      },
      templates: [tpl('push', [['bench', 3]]), tpl('legs', [['squat', 3]])],
      exerciseMuscles: muscles,
      now: T0,
      variantOf: (id) => (id === 'bench' ? 'incline' : null),
    });
    expect(actions).toEqual([
      {
        kind: 'swap',
        key: 'swap:push:bench',
        templateId: 'push',
        exerciseId: 'bench',
        toExerciseId: 'incline',
      },
      { kind: 'addSet', key: 'add:legs:squat', templateId: 'legs', exerciseId: 'squat', sets: 4 },
    ]);
  });

  it('jamais au-delà du maximum de séries, ni deux actions sur le même exercice', () => {
    const actions = reviewActions({
      review: { stalled: [stalled('bench')], muscles: [muscle('chest', 'ajouter')] },
      templates: [
        tpl('push', [
          ['bench', 3],
          ['incline', REVIEW_ACTION_RULES.maxSets],
        ]),
      ],
      exerciseMuscles: muscles,
      now: T0,
      variantOf: () => 'squat',
    });
    // bench déjà visé par la variante, incline au maximum : pas de « +1 série ».
    expect(actions.map((a) => a.kind)).toEqual(['swap']);
  });

  it('variante déjà dans le modèle, ou aucune variante : rien', () => {
    expect(
      reviewActions({
        review: { stalled: [stalled('bench')], muscles: [] },
        templates: [
          tpl('push', [
            ['bench', 3],
            ['incline', 3],
          ]),
        ],
        exerciseMuscles: muscles,
        now: T0,
        variantOf: () => 'incline',
      }),
    ).toEqual([]);
    expect(
      reviewActions({
        review: { stalled: [stalled('bench')], muscles: [] },
        templates: [tpl('push', [['bench', 3]])],
        exerciseMuscles: muscles,
        now: T0,
        variantOf: () => null,
      }),
    ).toEqual([]);
  });

  it(`au plus ${REVIEW_ACTION_RULES.maxActions} actions`, () => {
    const keys = ['chest', 'quads', 'biceps', 'chest2', 'chest3'];
    const actions = reviewActions({
      review: { stalled: [], muscles: keys.map((k) => muscle(k, 'ajouter')) },
      templates: [
        tpl('a', [
          ['bench', 3],
          ['squat', 3],
          ['curl', 3],
        ]),
      ],
      exerciseMuscles: muscles,
      now: T0,
      variantOf: () => null,
    });
    expect(actions.length).toBeLessThanOrEqual(REVIEW_ACTION_RULES.maxActions);
  });
});

describe('applyReviewAction', () => {
  const templates = [tpl('push', [['bench', 3]]), tpl('legs', [['squat', 3]])];
  const NOW = '2026-12-17T10:00:00.000Z';

  it('+1 série : copie modifiée, original intact, date de modification posée', () => {
    const next = applyReviewAction(
      templates,
      { kind: 'addSet', key: 'k', templateId: 'legs', exerciseId: 'squat', sets: 4 },
      NOW,
    )!;
    expect(next[1]!.exercises[0]!.sets).toBe(4);
    expect(next[1]!.updatedAt).toBe(NOW);
    expect(templates[1]!.exercises[0]!.sets).toBe(3);
    expect(next[0]).toBe(templates[0]);
  });

  it('variante : même consigne, charge visée retirée', () => {
    const next = applyReviewAction(
      templates,
      { kind: 'swap', key: 'k', templateId: 'push', exerciseId: 'bench', toExerciseId: 'incline' },
      NOW,
    )!;
    expect(next[0]!.exercises[0]).toEqual({
      exerciseId: 'incline',
      sets: 3,
      targetReps: 8,
      targetRpe: 8,
    });
  });

  it('déjà fait ou modèle disparu : null', () => {
    expect(
      applyReviewAction(
        templates,
        { kind: 'addSet', key: 'k', templateId: 'legs', exerciseId: 'squat', sets: 3 },
        NOW,
      ),
    ).toBeNull();
    expect(
      applyReviewAction(
        templates,
        { kind: 'addSet', key: 'k', templateId: 'x', exerciseId: 'squat', sets: 4 },
        NOW,
      ),
    ).toBeNull();
    expect(
      applyReviewAction(
        templates,
        { kind: 'swap', key: 'k', templateId: 'push', exerciseId: 'curl', toExerciseId: 'x' },
        NOW,
      ),
    ).toBeNull();
  });
});

describe('buildReviewActions (app)', () => {
  const NOW = Date.parse('2026-12-17T12:00:00Z');
  const WEEK = 7 * 86_400_000;
  const exercises = [
    { id: 'bench', name: 'Développé couché', muscles: ['chest', 'triceps'], equipment: 'barbell' },
    {
      id: 'incline',
      name: 'Développé incliné',
      muscles: ['chest', 'shoulders'],
      equipment: 'barbell',
    },
    { id: 'squat', name: 'Squat', muscles: ['quads', 'glutes'], equipment: 'barbell' },
  ] as unknown as Exercise[];
  const sessions = Array.from({ length: 12 }, (_, i): WorkoutSession => {
    const at = new Date(NOW - (12 - i) * WEEK).toISOString();
    return {
      id: `s${i}`,
      name: 'Push',
      templateId: 'push',
      startedAt: at,
      endedAt: at,
      entries: [
        {
          exerciseId: 'bench',
          sets: [{ setIndex: 0, weightKg: 80, reps: 8, rpe: 8, performedAt: at }],
        },
      ],
    } as WorkoutSession;
  });

  it('exercice qui stagne → bouton « Essayer … à la place de … dans « Push » »', () => {
    const templates = [tpl('push', [['bench', 3]])] as unknown as WorkoutTemplate[];
    templates[0]!.name = 'Push';
    const review = buildTrainingReview({
      sessions,
      exercises,
      templates,
      volume: [],
      goal: 'hypertrophie',
      now: NOW,
    });
    expect(review.stalled.map((t) => t.exerciseId)).toEqual(['bench']);
    const rows = buildReviewActions({ review, sessions, exercises, templates, now: NOW });
    expect(rows.map((r) => r.label)).toEqual([
      'Essayer Développé incliné à la place de Développé couché dans « Push »',
    ]);
  });
});

describe('modèle modifié récemment', () => {
  it(`rien de proposé dessus pendant ${REVIEW_ACTION_RULES.settleDays} jours`, () => {
    const input = (updatedAt: string) => ({
      review: { stalled: [], muscles: [muscle('quads', 'ajouter')] },
      templates: [{ ...tpl('legs', [['squat', 4]]), updatedAt }],
      exerciseMuscles: muscles,
      now: T0,
      variantOf: () => null,
    });
    expect(reviewActions(input('2026-12-10T12:00:00Z'))).toEqual([]);
    expect(reviewActions(input('2026-11-10T12:00:00Z')).map((a) => a.kind)).toEqual(['addSet']);
  });
});

describe('muscle déjà ajusté dans un autre modèle', () => {
  it('+1 série appliquée dans un modèle : pas de nouvelle proposition ailleurs pour ce muscle', () => {
    const actions = reviewActions({
      review: { stalled: [], muscles: [muscle('quads', 'ajouter')] },
      templates: [
        { ...tpl('legsA', [['squat', 4]]), updatedAt: '2026-12-16T12:00:00Z' },
        tpl('legsB', [['squat', 3]]),
      ],
      exerciseMuscles: muscles,
      now: T0,
      variantOf: () => null,
    });
    expect(actions).toEqual([]);
  });
});
