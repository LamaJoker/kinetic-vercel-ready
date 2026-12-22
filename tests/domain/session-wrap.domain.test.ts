/** Résumé de fin de séance : ce qui a changé, et la suite prévue par la décision du coach. */
import { describe, expect, it } from 'vitest';
import {
  compareHeads,
  decideExercise,
  sessionWrap,
  type ProgressionContext,
  type WrapInput,
} from '@kinetic/core';

const T0 = Date.parse('2026-06-01T10:00:00Z');
const DAY = 86_400_000;
type S = [kg: number, reps: number, rpe?: number];
const input = (id: string, list: S[], more: Partial<ProgressionContext> = {}): WrapInput => ({
  exerciseId: id,
  ctx: {
    lastSessions: list.map(([weightKg, reps, rpe = 8], i) => ({
      sessionId: `s${i}`,
      startedAt: new Date(T0 + i * 4 * DAY).toISOString(),
      sets: [0, 1, 2].map(() => ({ weightKg, reps, rpe })),
    })),
    range: { min: 8, max: 12 },
    targetRpe: 8,
    equipment: 'barbell',
    incrementKg: 2.5,
    now: T0 + (list.length - 1) * 4 * DAY + 3_600_000,
    ...more,
  },
});

describe('compareHeads', () => {
  const h = (weightKg: number, reps: number, rpe = 8) => ({ weightKg, reps, rpe });
  it('charge, puis reps, puis facilité', () => {
    expect(compareHeads(h(82.5, 8), h(80, 12)).change).toBe('+2,5 kg');
    expect(compareHeads(h(80, 10), h(80, 8)).change).toBe('+2 reps');
    expect(compareHeads(h(80, 9), h(80, 8)).change).toBe('+1 rep');
    expect(compareHeads(h(80, 8, 7), h(80, 8, 8))).toEqual({
      trend: 'mieux',
      change: 'Plus facile',
    });
    expect(compareHeads(h(80, 8), h(80, 8)).trend).toBe('pareil');
    expect(compareHeads(h(77.5, 10), h(80, 8)).change).toBe('2,5 kg de moins');
    expect(compareHeads(h(80, 7), h(80, 8)).change).toBe('1 rep de moins');
    expect(compareHeads(h(80, 8), null).trend).toBe('premier');
  });
});

describe('sessionWrap', () => {
  it('progrès d’abord, titre qui compte, rien à dire sans série', () => {
    const w = sessionWrap([
      input('a', [
        [80, 10],
        [80, 9],
      ]),
      input('b', [
        [60, 8],
        [60, 10],
      ]),
      input('c', [[40, 8]]),
      input('vide', []),
    ])!;
    expect(w.rows.map((r) => r.exerciseId)).toEqual(['b', 'c', 'a']);
    expect(w.title).toBe('1 exercice sur 3 en progrès');
    expect(sessionWrap([input('vide', [])])).toBeNull();
    expect(
      sessionWrap([
        input('b', [
          [60, 8],
          [60, 10],
        ]),
      ])!.title,
    ).toBe('Tu as progressé');
    expect(sessionWrap([input('c', [[40, 8]])])!.title).toBe('Tes premiers repères sont posés');
    expect(
      sessionWrap([
        input('a', [
          [80, 10],
          [80, 9],
        ]),
      ])!.title,
    ).toBe('Séance faite, le travail compte');
  });

  it('la suite annoncée est celle que Séances proposera', () => {
    for (const list of [
      [
        [80, 10],
        [80, 12],
      ],
      [
        [80, 8],
        [80, 9],
      ],
      [
        [80, 6, 10],
        [80, 5, 10],
      ],
      [[60, 8]],
    ] as S[][]) {
      const x = input('a', list);
      const row = sessionWrap([x])!.rows[0]!;
      // Deux jours plus tard, la séance suivante lit le même historique.
      const later = decideExercise({ ...x.ctx, now: Number(x.ctx.now) + 2 * DAY });
      expect(row.verdict).toBe(later.verdict);
      expect(row.next).toBe(
        `Prochaine fois : ${String(later.plan.weightKg).replace('.', ',')} kg × ${later.plan.reps}`,
      );
    }
  });

  it('poids du corps : en reps ; séance allégée : jamais présentée comme une baisse', () => {
    const body = input(
      'pompes',
      [
        [0, 15],
        [0, 18],
      ],
      {
        bodyweight: true,
        equipment: 'bodyweight',
        incrementKg: undefined,
      },
    );
    const row = sessionWrap([body])!.rows[0]!;
    expect(row.change).toBe('+3 reps');
    expect(row.next).toMatch(/^Prochaine fois : \d+ reps$/);
    const light = input('a', [
      [80, 10],
      [72.5, 10],
    ]);
    const sessions = [...light.ctx.lastSessions];
    sessions[1] = { ...sessions[1]!, lightened: true };
    const l = sessionWrap([{ ...light, ctx: { ...light.ctx, lastSessions: sessions } }])!.rows[0]!;
    expect(l).toMatchObject({ trend: 'pareil', change: 'Séance allégée' });
  });
});
