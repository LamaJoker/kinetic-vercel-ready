import { describe, it, expect, vi } from 'vitest';
import {
  weeklyVolume,
  perExerciseStats,
  muscleDistribution,
  detectPRs,
  consistencyScore,
  weeksSinceFirst,
  toIsoWeek,
  type AnalyticsSet,
} from '@kinetic/core';

function s(
  exerciseId: string,
  muscles: string[],
  reps: number,
  weightKg: number,
  dayOffset: number,
  rpe = 8,
): AnalyticsSet {
  const d = new Date('2025-01-06T12:00:00Z'); // lundi, semaine 2025-W02
  d.setUTCDate(d.getUTCDate() + dayOffset);
  return {
    sessionId: `sess-${dayOffset}`,
    exerciseId,
    muscles,
    reps,
    weightKg,
    rpe,
    performedAt: d.toISOString(),
  };
}

describe('toIsoWeek', () => {
  it('retourne 2025-W02 pour lundi 6 janvier 2025', () => {
    expect(toIsoWeek('2025-01-06T10:00:00Z')).toBe('2025-W02');
  });

  it('retourne 2025-W01 pour jeudi 2 janvier 2025', () => {
    expect(toIsoWeek('2025-01-02T10:00:00Z')).toBe('2025-W01');
  });
});

describe('weeklyVolume', () => {
  it('agrège tonnage, sets et reps par semaine ISO', () => {
    const sets = [
      s('squat', ['jambes'], 5, 100, 0), // W02
      s('squat', ['jambes'], 5, 100, 0), // W02
      s('squat', ['jambes'], 5, 100, 7), // W03
    ];
    const v = weeklyVolume(sets);
    expect(v).toHaveLength(2);
    expect(v[0]!.isoWeek).toBe('2025-W02');
    expect(v[0]!.tonnageKg).toBe(1000);
    expect(v[0]!.totalSets).toBe(2);
    expect(v[0]!.totalReps).toBe(10);
    expect(v[1]!.isoWeek).toBe('2025-W03');
  });

  it('est trié par semaine ascendante', () => {
    const sets = [s('x', ['a'], 1, 1, 14), s('x', ['a'], 1, 1, 0), s('x', ['a'], 1, 1, 7)];
    const v = weeklyVolume(sets);
    expect(v.map((b) => b.isoWeek)).toEqual([...v.map((b) => b.isoWeek)].sort());
  });
});

describe('perExerciseStats', () => {
  it('calcule tonnage et meilleur e1RM', () => {
    const sets = [
      s('bench', ['pecs'], 5, 80, 0),
      s('bench', ['pecs'], 5, 85, 2),
      s('bench', ['pecs'], 3, 90, 4),
    ];
    const [stat] = perExerciseStats(sets);
    expect(stat!.exerciseId).toBe('bench');
    expect(stat!.tonnageKg).toBe(5 * 80 + 5 * 85 + 3 * 90);
    expect(stat!.bestE1rmKg).toBeCloseTo(85 * (1 + 5 / 30));
  });

  it('trie par tonnage décroissant', () => {
    const sets = [s('a', ['x'], 5, 100, 0), s('b', ['x'], 5, 200, 0)];
    const stats = perExerciseStats(sets);
    expect(stats[0]!.exerciseId).toBe('b');
    expect(stats[1]!.exerciseId).toBe('a');
  });
});

describe('muscleDistribution', () => {
  // Règle changée à la demande de l'utilisateur (muscles principal / secondaires) : comme
  // la carte des muscles, 1 série pour le principal, ½ pour chaque secondaire (avant :
  // parts égales, 0,5 / 0,5 pour deux muscles).
  it('compte 1 pour le principal et ½ pour chaque secondaire', () => {
    const sets = [s('bench', ['chest', 'triceps'], 8, 80, 0)];
    const dist = muscleDistribution(sets);
    expect(dist.map((d) => d.muscle)).toEqual(['chest', 'triceps']);
    expect(dist[0]!.sets).toBe(1);
    expect(dist[1]!.sets).toBe(0.5);
    expect(dist[0]!.share).toBeCloseTo(2 / 3);
    expect(dist[1]!.share).toBeCloseTo(1 / 3);
  });

  it('additionne principal et secondaire d’exercices différents, ignore les séries sans muscle', () => {
    const sets = [
      s('bench', ['chest', 'triceps'], 8, 80, 0),
      s('dips', ['triceps', 'chest', 'shoulders'], 10, 0, 0),
      s('x', [], 8, 80, 0),
    ];
    const byMuscle = Object.fromEntries(muscleDistribution(sets).map((d) => [d.muscle, d]));
    expect(byMuscle['chest']!.sets).toBe(1.5);
    expect(byMuscle['triceps']!.sets).toBe(1.5);
    expect(byMuscle['shoulders']!.sets).toBe(0.5);
    expect(byMuscle['chest']!.share).toBeCloseTo(1.5 / 3.5);
  });

  it('retourne un tableau vide sans muscles renseignés', () => {
    const sets = [s('x', [], 8, 80, 0)];
    expect(muscleDistribution(sets)).toEqual([]);
  });
});

describe('detectPRs', () => {
  it('ne remonte que les e1RM strictement croissants', () => {
    const sets = [
      s('squat', ['jambes'], 5, 100, 0), // e1RM ≈ 116.7
      s('squat', ['jambes'], 5, 100, 2), // égal — pas un PR
      s('squat', ['jambes'], 3, 110, 4), // e1RM = 121 → PR
      s('squat', ['jambes'], 5, 100, 6), // redescend — pas un PR
    ];
    const prs = detectPRs(sets);
    expect(prs).toHaveLength(2);
    expect(prs[0]!.weightKg).toBe(100);
    expect(prs[1]!.weightKg).toBe(110);
  });

  it('une montée en charge ne fait qu’un record : la meilleure série de la séance', () => {
    const prs = detectPRs([
      s('squat', ['jambes'], 5, 80, 0),
      s('bench', ['pecs'], 5, 60, 0),
      s('squat', ['jambes'], 5, 90, 0),
      s('squat', ['jambes'], 5, 100, 0),
      s('squat', ['jambes'], 5, 105, 4),
    ]);
    expect(prs.map((p) => [p.exerciseId, p.weightKg, p.sessionId])).toEqual([
      ['squat', 100, 'sess-0'],
      ['bench', 60, 'sess-0'],
      ['squat', 105, 'sess-4'],
    ]);
  });

  it('chaque record porte la séance où il a été fait', () => {
    const prs = detectPRs([s('squat', ['jambes'], 5, 100, 0), s('squat', ['jambes'], 3, 110, 4)]);
    expect(prs.map((p) => p.sessionId)).toEqual(['sess-0', 'sess-4']);
  });
});

describe('weeksSinceFirst (régularité de qui débute)', () => {
  const at = (y: number, m: number, d: number) =>
    ({
      exerciseId: 'bp',
      weightKg: 50,
      reps: 8,
      performedAt: new Date(y, m - 1, d, 12).toISOString(),
      sessionId: 's',
    }) as Parameters<typeof weeksSinceFirst>[0][number];

  it('compte à partir de la première séance, 8 semaines au plus', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 3, 12) }); // dimanche
    try {
      const first = [at(2026, 12, 28)];
      expect(weeksSinceFirst(first, 8)).toBe(1);
      expect(consistencyScore(first, weeksSinceFirst(first, 8))).toBe(100); // et non 13 %
      expect(weeksSinceFirst([at(2027, 1, 2), at(2026, 12, 20)], 8)).toBe(3);
      expect(weeksSinceFirst([at(2025, 1, 2)], 8)).toBe(8);
      expect(weeksSinceFirst([], 8)).toBe(8);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('consistencyScore', () => {
  /** Creates a set with performedAt set to `weeksAgo` weeks before now. */
  function recentSet(weeksAgo: number): AnalyticsSet {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - weeksAgo * 7);
    return {
      sessionId: `recent-${weeksAgo}`,
      exerciseId: 'bench',
      muscles: ['pecs'],
      reps: 5,
      weightKg: 80,
      rpe: 8,
      performedAt: d.toISOString(),
    };
  }

  it('returns 0 for empty set array', () => {
    expect(consistencyScore([], 4)).toBe(0);
  });

  it('returns 0 when weeks parameter is 0', () => {
    expect(consistencyScore([recentSet(0)], 0)).toBe(0);
  });

  it('returns 0 when weeks parameter is negative', () => {
    expect(consistencyScore([recentSet(0)], -1)).toBe(0);
  });

  it('returns 100 when every week in the window has at least one set', () => {
    const sets = [0, 1, 2, 3].map(recentSet);
    expect(consistencyScore(sets, 4)).toBe(100);
  });

  it('returns 50 when half the window weeks have activity', () => {
    // Activity only in weeks 0 and 2 (not 1 or 3)
    const sets = [recentSet(0), recentSet(2)];
    expect(consistencyScore(sets, 4)).toBe(50);
  });

  it('returns 0 when all activity is older than the window', () => {
    // All sets are 5+ weeks ago but window is only 4 weeks
    const sets = [recentSet(5), recentSet(6)];
    expect(consistencyScore(sets, 4)).toBe(0);
  });

  it('uses default window of 8 weeks', () => {
    // All 8 weeks covered → score should be 100
    const sets = [0, 1, 2, 3, 4, 5, 6, 7].map(recentSet);
    expect(consistencyScore(sets)).toBe(100);
  });
});
