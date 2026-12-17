import { describe, it, expect } from 'vitest';
import {
  exerciseMetricTrend,
  templateProgress,
  templateSummary,
  metricValue,
  type TemplateProgressSession,
} from '@kinetic/core';

const NOW = Date.parse('2026-12-14T12:00:00Z');
const DAY = 86_400_000;

type S = { weightKg: number; reps: number; rpe?: number; kind?: string; durationSec?: number };
const sess = (
  id: string,
  daysAgo: number,
  entries: Record<string, S[]>,
): TemplateProgressSession => ({
  id,
  startedAt: new Date(NOW - daysAgo * DAY).toISOString(),
  entries: Object.entries(entries).map(([exerciseId, sets]) => ({ exerciseId, sets })),
});

describe('templateProgress', () => {
  it('une valeur par séance, de la plus ancienne à la plus récente', () => {
    const { points } = templateProgress(
      [
        sess('b', 7, { bench: [{ weightKg: 62.5, reps: 8, rpe: 8 }] }),
        sess('a', 14, { bench: [{ weightKg: 60, reps: 8, rpe: 9 }] }),
      ],
      'all',
      NOW,
    );
    expect(points.map((p) => p.sessionId)).toEqual(['a', 'b']);
    expect(points[0]).toMatchObject({ strength: 0, volume: 480, reps: 8, rpe: 9 });
    // e1RM 62,5 × (1 + 8/30) vs 60 × (1 + 8/30) : +4,2 %
    expect(points[1]).toMatchObject({ strength: 4.2, volume: 500, reps: 8, rpe: 8 });
  });

  it('force à exercices égaux : un exercice ajouté ne fausse pas la courbe', () => {
    const { points } = templateProgress(
      [
        sess('a', 14, { bench: [{ weightKg: 100, reps: 5 }] }),
        sess('b', 7, {
          bench: [{ weightKg: 100, reps: 5 }],
          curl: [{ weightKg: 15, reps: 10 }], // nouveau : référence, pas d'écart
        }),
        sess('c', 1, {
          bench: [{ weightKg: 105, reps: 5 }], // +5 %
          curl: [{ weightKg: 15, reps: 10 }], // 0 %
        }),
      ],
      'all',
      NOW,
    );
    expect(points.map((p) => p.strength)).toEqual([0, 0, 2.5]);
  });

  it('échauffements, chrono, dégressives : hors meilleure série ; volume et reps du travail', () => {
    const { points } = templateProgress(
      [
        sess('a', 7, {
          bench: [
            { weightKg: 40, reps: 10, kind: 'warmup' },
            { weightKg: 80, reps: 8, rpe: 8 },
            { weightKg: 60, reps: 12, kind: 'drop', rpe: 10 },
          ],
          plank: [{ weightKg: 0, reps: 0, durationSec: 60 }],
        }),
      ],
      'all',
      NOW,
    );
    expect(points[0]).toMatchObject({ volume: 80 * 8 + 60 * 12, reps: 20, rpe: 9 });
  });

  it('poids du corps : la force suit les reps de la meilleure série', () => {
    const { points, exercises } = templateProgress(
      [
        sess('a', 14, { pullup: [{ weightKg: 0, reps: 8 }] }),
        sess('b', 7, { pullup: [{ weightKg: 0, reps: 10 }] }),
      ],
      'all',
      NOW,
    );
    expect(points[1]!.strength).toBe(25);
    expect(points[1]!.volume).toBe(0);
    expect(metricValue(points[1]!, 'volume')).toBeNull();
    expect(exercises[0]).toMatchObject({
      exerciseId: 'pullup',
      first: { weightKg: 0, reps: 8 },
      last: { weightKg: 0, reps: 10 },
      deltaPct: 25,
    });
  });

  it('passer du poids du corps au lest : pas d’écart inventé', () => {
    const { points } = templateProgress(
      [
        sess('a', 14, { dips: [{ weightKg: 0, reps: 15 }] }),
        sess('b', 7, { dips: [{ weightKg: 10, reps: 8 }] }),
      ],
      'all',
      NOW,
    );
    expect(points[1]!.strength).toBeNull();
  });

  it('période : la référence est la première séance de la période', () => {
    const all = [
      sess('old', 200, { bench: [{ weightKg: 50, reps: 8 }] }),
      sess('a', 60, { bench: [{ weightKg: 80, reps: 8 }] }),
      sess('b', 5, { bench: [{ weightKg: 84, reps: 8 }] }),
    ];
    expect(templateProgress(all, 'all', NOW).points.at(-1)!.strength).toBe(68);
    const recent = templateProgress(all, '3m', NOW).points;
    expect(recent.map((p) => p.sessionId)).toEqual(['a', 'b']);
    expect(recent.at(-1)!.strength).toBe(5);
    // Séance « dans le futur » (horloge décalée) ignorée.
    expect(templateProgress([sess('f', -2, { bench: [] })], 'all', NOW).points).toEqual([]);
  });

  it('exercices : seulement ceux faits au moins deux fois, les plus suivis d’abord', () => {
    const { exercises } = templateProgress(
      [
        sess('a', 21, { bench: [{ weightKg: 60, reps: 8 }], fly: [{ weightKg: 10, reps: 12 }] }),
        sess('b', 14, { bench: [{ weightKg: 62.5, reps: 8 }] }),
        sess('c', 7, { bench: [{ weightKg: 65, reps: 8 }], fly: [{ weightKg: 12, reps: 12 }] }),
        sess('d', 1, { row: [{ weightKg: 50, reps: 10 }] }),
      ],
      'all',
      NOW,
    );
    expect(exercises.map((e) => e.exerciseId)).toEqual(['bench', 'fly']);
    expect(exercises[0]).toMatchObject({ sessions: 3, deltaPct: 8.3 });
    expect(exercises[1]!.deltaPct).toBe(20);
  });
});

describe('templateSummary', () => {
  const points = [100, 110, 90, 120, 130, 140].map((v, i) => ({
    sessionId: String(i),
    startedAt: new Date(NOW - (10 - i) * DAY).toISOString(),
    strength: v - 100,
    volume: v * 10,
    reps: v,
    rpe: i < 3 ? 8 : 8.5,
  }));

  it('moyenne des 3 dernières contre les 3 premières : % pour volume et reps', () => {
    // (1200 + 1300 + 1400) / (1000 + 1100 + 900) = 1,3
    expect(templateSummary(points, 'volume')).toEqual({ delta: 30, span: 3, count: 6 });
    expect(templateSummary(points, 'reps')!.delta).toBe(30);
  });

  it('force et RPE : écart en points', () => {
    expect(templateSummary(points, 'strength')!.delta).toBe(30);
    expect(templateSummary(points, 'rpe')!.delta).toBe(0.5);
  });

  it('peu de séances : bouts plus courts ; moins de 2 valeurs : null', () => {
    expect(templateSummary(points.slice(0, 3), 'volume')).toEqual({
      delta: -10, // 900 contre 1000
      span: 1,
      count: 3,
    });
    expect(templateSummary(points.slice(0, 1), 'volume')).toBeNull();
    expect(
      templateSummary(
        points.map((p) => ({ ...p, rpe: null })),
        'rpe',
      ),
    ).toBeNull();
  });
});

describe('exerciseMetricTrend : évolution d’un exercice selon la mesure', () => {
  const at = (d: number) => `2026-12-${String(d).padStart(2, '0')}T18:00:00Z`;
  const tp = (sets: Array<[number, number, number?]>[]) =>
    templateProgress(
      sets.map((ss, i) => ({
        id: `s${i}`,
        startedAt: at(1 + i * 7),
        entries: [
          { exerciseId: 'x', sets: ss.map(([weightKg, reps, rpe]) => ({ weightKg, reps, rpe })) },
        ],
      })),
      'all',
      Date.parse('2027-01-31T00:00:00Z'),
    ).exercises[0]!;

  it('volume : tonnage première → dernière séance, même si la charge max ne bouge pas', () => {
    // 14×15·14×12·14×12 → 14×15·14×14·14×12 : meilleure série égale, volume en hausse.
    const t = tp([
      [
        [14, 15],
        [14, 12],
        [14, 12],
      ],
      [
        [14, 15],
        [14, 14],
        [14, 12],
      ],
    ]);
    expect(exerciseMetricTrend(t, 'strength')).toEqual({ unit: 'set', from: 0, to: 0, delta: 0 });
    expect(exerciseMetricTrend(t, 'volume')).toEqual({
      unit: 'kg',
      from: 546,
      to: 574,
      delta: 5.1,
    });
    expect(exerciseMetricTrend(t, 'reps')).toEqual({ unit: 'reps', from: 39, to: 41, delta: 5.1 });
    expect(exerciseMetricTrend(t, 'rpe')).toBeNull(); // RPE non noté
  });

  it('poids du corps : le volume se lit en reps totales ; RPE en points', () => {
    const t = tp([
      [
        [0, 10, 9],
        [0, 8, 9],
      ],
      [
        [0, 12, 8],
        [0, 10, 8],
      ],
    ]);
    expect(exerciseMetricTrend(t, 'volume')).toEqual({
      unit: 'reps',
      from: 18,
      to: 22,
      delta: 22.2,
    });
    expect(exerciseMetricTrend(t, 'rpe')).toEqual({ unit: 'rpe', from: 9, to: 8, delta: -1 });
  });
});
