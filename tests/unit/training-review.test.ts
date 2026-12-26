import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildTrainingReview,
  readCoachGoalKey,
  reviewRows,
} from '../../apps/web/src/lib/training-review.js';
import type { Exercise, WorkoutSession } from '../../apps/web/src/lib/training/types.js';

const NOW = Date.parse('2026-12-17T12:00:00Z');

/** Séance en cours : pas encore terminée. */
function ongoing(s: WorkoutSession): WorkoutSession {
  const copy = { ...s };
  delete copy.endedAt;
  return copy;
}
const WEEK = 7 * 86_400_000;

function session(weeksAgo: number, ex: string, kg: number, reps = 8): WorkoutSession {
  const start = new Date(NOW - weeksAgo * WEEK).toISOString();
  return {
    id: `${ex}-${weeksAgo}`,
    name: 'Push',
    startedAt: start,
    endedAt: start,
    entries: [
      {
        exerciseId: ex,
        sets: [
          { setIndex: 0, weightKg: kg / 2, reps: 10, rpe: 5, kind: 'warmup', performedAt: start },
          { setIndex: 1, weightKg: kg, reps, rpe: 8, performedAt: start },
          { setIndex: 2, weightKg: kg, reps, rpe: 8, performedAt: start },
        ],
      },
    ],
  } as WorkoutSession;
}

const exercises = [
  {
    id: 'bench',
    name: 'Développé couché',
    muscles: ['chest', 'triceps'],
    equipment: 'barbell',
    incrementKg: 2.5,
  },
  {
    id: 'squat',
    name: 'Squat',
    muscles: ['quads', 'glutes'],
    equipment: 'barbell',
    incrementKg: 2.5,
  },
] as unknown as Exercise[];

afterEach(() => vi.unstubAllGlobals());

describe('Progression › Bilan 16 semaines', () => {
  const sessions = [
    session(60, 'squat', 60),
    ...Array.from({ length: 12 }, (_, i) => session(12 - i, 'bench', i === 0 ? 80 : 82.5)),
    ...Array.from({ length: 8 }, (_, i) => session(8 - i, 'squat', 100 + i * 2.5)),
    ongoing(session(0.5, 'bench', 90)), // séance en cours : ignorée
  ];

  it('stagnation durable nommée, verdict par muscle, charges proposées comparées', () => {
    const review = buildTrainingReview({
      sessions,
      exercises,
      templates: [],
      volume: [
        { key: 'chest', label: 'Pectoraux', zone: 'ok' },
        { key: 'quads', label: 'Quadriceps', zone: 'ok' },
      ],
      goal: 'hypertrophie',
      now: NOW,
    });
    expect(review.age).toBe('intermediaire');
    expect(review.stalled.map((t) => t.exerciseId)).toEqual(['bench']);
    expect(review.proposals.compared).toBeGreaterThan(10);
    const rows = reviewRows(review, new Map(exercises.map((e) => [e.id, e.name])));
    const text = rows.map((r) => r.t).join('\n');
    expect(text).toMatch(
      /^Intermédiaire · \d+ mois de séances : un exercice « stagne » après 8 semaines/,
    );
    expect(text).toMatch(/Développé couché — Stagne depuis \d+ semaines/);
    expect(text).toContain('Pectoraux : Assez de séries mais pas de progrès');
    expect(text).not.toContain('Quadriceps :');
    expect(text).toMatch(/atteintes ou dépassées/);
    expect(rows.every((r) => typeof r.c === 'string' && r.k)).toBe(true);
  });

  it('charges d’un programme publié : pas de conseil du coach à comparer', () => {
    const lifts = [{ ref: 'bench' as const, role: 0, exerciseId: 'bench', base: 90, oneRm: 100 }];
    const review = buildTrainingReview({
      sessions: sessions.map((s) => ({
        ...s,
        ...(s.entries[0]!.exerciseId === 'bench' && {
          program: { id: '531-bbb', week: 0, session: 2, lifts },
        }),
      })),
      exercises,
      templates: [],
      volume: [],
      goal: 'hypertrophie',
      now: NOW,
    });
    expect(review.proposals.compared).toBeLessThan(10); // le squat seul
    expect(review.proposals.compared).toBeGreaterThan(0);
  });

  it('rien à dire sans séances suivies : pas de carte', () => {
    const review = buildTrainingReview({
      sessions: [session(1, 'bench', 80)],
      exercises,
      templates: [],
      volume: [],
      goal: 'force',
      now: NOW,
    });
    expect(reviewRows(review, new Map())).toEqual([]);
  });

  it('réglage du coach de Séances relu (hypertrophie par défaut)', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'force' });
    expect(readCoachGoalKey()).toBe('force');
    vi.stubGlobal('localStorage', { getItem: () => 'n’importe quoi' });
    expect(readCoachGoalKey()).toBe('hypertrophie');
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('bloqué');
      },
    });
    expect(readCoachGoalKey()).toBe('hypertrophie');
  });

  it('gabarit : une seule boucle, carte sous « Séries par muscle »', () => {
    const html = readFileSync(
      resolve(__dirname, '../../apps/web/src/pages/progression.html'),
      'utf8',
    );
    const muscles = html.indexOf('data-volume-muscles');
    const review = html.indexOf('data-training-review');
    expect(review).toBeGreaterThan(muscles);
    expect(html).toContain('<template x-for="r in reviewRows" :key="r.k">');
  });
});
