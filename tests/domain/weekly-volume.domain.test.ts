/**
 * Séries par muscle et par semaine face à la plage visée (Progression › Volume).
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WEEKLY_SETS,
  GOAL_GUIDES,
  VOLUME_GROUPS,
  WEEKLY_VOLUME_DAYS,
  buildMuscleMap,
  volumeZone,
  weeklyVolumeReport,
  type MuscleMapSession,
} from '../../packages/core/src/index';

const NOW = new Date('2026-12-16T12:00:00Z');
const MUSCLES: Record<string, string[]> = {
  bench: ['chest', 'triceps', 'shoulders'],
  row: ['back', 'biceps'],
  squat: ['quads', 'glutes'],
};

/** `n` séries de travail de chaque exercice, réparties sur une séance il y a `daysAgo` jours. */
function session(daysAgo: number, sets: Record<string, number>): MuscleMapSession {
  const at = new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString();
  return {
    startedAt: at,
    entries: Object.entries(sets).map(([exerciseId, n]) => ({
      exerciseId,
      sets: Array.from({ length: n }, () => ({ weightKg: 60, reps: 8 })),
    })),
  };
}

function report(sessions: MuscleMapSession[], goal?: string) {
  const map = buildMuscleMap({
    sessions,
    musclesOf: (id) => MUSCLES[id] ?? [],
    days: WEEKLY_VOLUME_DAYS,
    now: NOW,
  });
  return weeklyVolumeReport(map, goal);
}

describe('volumeZone', () => {
  it('rien, en dessous, dans la plage, au-dessus (bornes incluses)', () => {
    expect(volumeZone(0, [10, 20])).toBe('none');
    expect(volumeZone(9.5, [10, 20])).toBe('low');
    expect(volumeZone(10, [10, 20])).toBe('ok');
    expect(volumeZone(20, [10, 20])).toBe('ok');
    expect(volumeZone(20.5, [10, 20])).toBe('high');
    expect(volumeZone(Number.NaN, [10, 20])).toBe('none');
  });
});

describe('weeklyVolumeReport', () => {
  it('moyenne sur 14 jours, ½ série pour les muscles secondaires', () => {
    // 2 semaines × 12 séries de développé : 12 / sem pour les pectoraux, 6 pour triceps.
    const r = report([session(2, { bench: 12 }), session(9, { bench: 12 })], 'gain_muscle');
    const row = (k: string) => r.rows.find((x) => x.key === k)!;
    expect(row('chest').setsPerWeek).toBe(12);
    expect(row('chest').zone).toBe('ok');
    expect(row('triceps').setsPerWeek).toBe(6);
    expect(row('triceps').zone).toBe('low');
    expect(row('triceps').advice).toBe(
      'Ajoute 2 séries par semaine, puis refais le point dans 4 semaines (ex. : dips, extensions, barre au front).',
    );
    expect(row('quads').zone).toBe('none');
    expect(row('quads').advice).toContain('Pas travaillé ces 2 semaines');
  });

  it('Dos : la zone la plus travaillée, pas la somme (un rowing ne compte pas deux fois)', () => {
    const r = report([session(1, { row: 20 })]);
    expect(r.rows.find((x) => x.key === 'back')!.setsPerWeek).toBe(10);
  });

  it('séances hors des 14 jours ignorées ; plus rien : pas de données', () => {
    const r = report([session(20, { bench: 30 })]);
    expect(r.hasData).toBe(false);
    expect(r.rows.every((x) => x.zone === 'none')).toBe(true);
  });

  it('plage de l’objectif, sinon 10 à 20', () => {
    expect(report([], 'lose_fat').target).toEqual(GOAL_GUIDES.lose_fat.weeklySets);
    expect(report([], 'lose_fat').targetLabel).toBe('8 à 14 séries / semaine · Perte de gras');
    expect(report([]).target).toEqual(DEFAULT_WEEKLY_SETS);
    expect(report([], 'inconnu').targetLabel).toBe('10 à 20 séries / semaine');
  });

  it('au-dessus de la plage : conseil de prudence, échelle élargie', () => {
    const r = report([session(1, { squat: 30 }), session(8, { squat: 30 })], 'performance');
    const quads = r.rows.find((x) => x.key === 'quads')!;
    expect(quads.zone).toBe('high');
    expect(quads.advice).toContain('retire quelques séries');
    expect(quads.fillPct).toBe(100);
    expect(quads.bandEndPct).toBeLessThan(100);
  });

  it('résumé et compteurs sur les 10 groupes', () => {
    const r = report([session(2, { bench: 12 }), session(9, { bench: 12 })], 'gain_muscle');
    expect(r.rows).toHaveLength(VOLUME_GROUPS.length);
    const total = Object.values(r.counts).reduce((a, b) => a + b, 0);
    expect(total).toBe(VOLUME_GROUPS.length);
    expect(r.summary).toMatch(/^\d+ dans la plage · \d+ en dessous$/);
  });

  it('barres : la plage visée occupe les ¾ de l’échelle quand rien ne la dépasse', () => {
    const r = report([session(2, { bench: 12 }), session(9, { bench: 12 })], 'gain_muscle');
    const chest = r.rows.find((x) => x.key === 'chest')!;
    expect(chest.bandEndPct).toBe(75);
    expect(chest.bandStartPct).toBe(37.5);
    expect(chest.fillPct).toBe(45);
  });
});
