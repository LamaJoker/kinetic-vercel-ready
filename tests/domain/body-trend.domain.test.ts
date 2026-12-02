import { describe, it, expect } from 'vitest';
import * as bodyTrend from '../../packages/core/src/domain/body-trend.domain';
import * as nutritionHistory from '../../packages/core/src/domain/nutrition-history.domain';
import {
  recentWeeklyTrend,
  shiftDay,
  WEEKLY_TREND_RULES,
  weightSlopePerDay,
  weightTrend,
  type WeightPoint,
} from '@kinetic/core';

describe('body-trend : tendance du poids', () => {
  it('nutrition-history réexporte les mêmes fonctions (API inchangée)', () => {
    expect(nutritionHistory.weightTrend).toBe(bodyTrend.weightTrend);
    expect(nutritionHistory.weightSlopePerDay).toBe(bodyTrend.weightSlopePerDay);
    expect(weightTrend).toBe(bodyTrend.weightTrend);
    expect(weightSlopePerDay).toBe(bodyTrend.weightSlopePerDay);
  });

  it('tendance lissée : suit le poids avec retard, plus vite après un long écart', () => {
    const t = bodyTrend.weightTrend([
      { date: '2026-01-01', weight: 80 },
      { date: '2026-01-02', weight: 81 },
      { date: '2026-01-12', weight: 81 },
    ]);
    expect(t[0]!.trend).toBe(80);
    expect(t[1]!.trend).toBeCloseTo(80.1, 2);
    expect(t[2]!.trend).toBeCloseTo(80.1 + 0.9 * (1 - 0.9 ** 10), 2);
    expect(bodyTrend.weightTrend([])).toEqual([]);
  });

  it('pente des moindres carrés en kg/jour', () => {
    const pts: WeightPoint[] = [0, 7, 14, 21].map((d, i) => ({
      date: shiftDay('2026-01-01', d),
      weight: 80 - 0.5 * i + (i % 2 ? 0.1 : -0.1),
    }));
    expect(bodyTrend.weightSlopePerDay(pts)! * 7).toBeCloseTo(-0.46, 2);
    expect(bodyTrend.weightSlopePerDay(pts.slice(0, 1))).toBeNull();
    expect(bodyTrend.weightSlopePerDay([pts[0]!, { ...pts[0]! }])).toBeNull();
  });

  describe('recentWeeklyTrend (badge de la page Poids)', () => {
    const today = '2026-12-02';

    it('pente × 7 sur les 14 derniers jours (aujourd’hui compris)', () => {
      const pts = [
        { date: '2026-11-18', weight: 90 }, // hors fenêtre (15 jours)
        { date: '2026-11-19', weight: 80 },
        { date: '2026-11-26', weight: 79.5 },
        { date: '2026-12-02', weight: 79 },
      ];
      expect(WEEKLY_TREND_RULES.windowDays).toBe(14);
      expect(recentWeeklyTrend(pts, today)).toBeCloseTo(weightSlopePerDay(pts.slice(1))! * 7, 9);
    });

    it('au moins 3 pesées couvrant au moins 4 jours, sinon null', () => {
      expect(
        recentWeeklyTrend(
          [
            { date: '2026-12-01', weight: 77 },
            { date: '2026-12-02', weight: 78 },
          ],
          today,
        ),
      ).toBeNull();
      expect(
        recentWeeklyTrend(
          [
            { date: '2026-11-30', weight: 77 },
            { date: '2026-12-01', weight: 77.5 },
            { date: '2026-12-02', weight: 78 },
          ],
          today,
        ),
      ).toBeNull();
      expect(
        recentWeeklyTrend(
          [
            { date: '2026-11-29', weight: 78 },
            { date: '2026-12-01', weight: 77.8 },
            { date: '2026-12-02', weight: 77.7 },
          ],
          today,
        ),
      ).not.toBeNull();
    });

    it('ignore les pesées futures et invalides, ordre indifférent', () => {
      const pts = [
        { date: '2026-12-02', weight: 79 },
        { date: '2026-11-26', weight: 79.5 },
        { date: '2026-12-05', weight: 60 },
        { date: '2026-11-28', weight: Number.NaN },
        { date: '2026-11-20', weight: 80 },
      ];
      expect(recentWeeklyTrend(pts, today)).toBeCloseTo(
        weightSlopePerDay([pts[4]!, pts[1]!, pts[0]!])! * 7,
        9,
      );
    });
  });
});
