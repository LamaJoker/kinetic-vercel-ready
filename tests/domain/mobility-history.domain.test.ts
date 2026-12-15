/**
 * Historique de mobilité (mobility.domain) : minutes et routines par semaine, bilan de tout
 * le journal (total, plus longue série, première routine).
 */
import { describe, it, expect } from 'vitest';
import {
  mobilityTotals,
  mobilityWeeks,
  type MobilityLogEntry,
} from '../../packages/core/src/domain/mobility.domain.js';

function entry(id: string, doneAt: string, durationSec = 600): MobilityLogEntry {
  return {
    id,
    routineId: 'souplesse-bas',
    version: 'courte',
    doneAt,
    durationSec,
    stepsDone: 5,
    stepsTotal: 5,
    updatedAt: doneAt,
  };
}

/** Date locale à midi, en ISO (indépendant du fuseau de la machine de test). */
function local(y: number, m: number, d: number, h = 12): string {
  return new Date(y, m - 1, d, h).toISOString();
}

describe('mobilityWeeks', () => {
  // Mercredi 16 décembre 2026, 18 h : semaine du lundi 14.
  const now = new Date(2026, 11, 16, 18);

  it('semaines du lundi, de la plus ancienne à la semaine en cours, vides comprises', () => {
    const weeks = mobilityWeeks([], now, 4);
    expect(weeks.map((w) => w.start)).toEqual([
      '2026-11-23',
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
    ]);
    expect(weeks.every((w) => w.count === 0 && w.minutes === 0)).toBe(true);
  });

  it('range chaque routine dans sa semaine ; dimanche dans la semaine qui finit', () => {
    const log = [
      entry('a', local(2026, 12, 14, 7), 600), // lundi de la semaine en cours
      entry('b', local(2026, 12, 16, 8), 300), // aujourd'hui
      entry('c', local(2026, 12, 13, 21), 900), // dimanche : semaine précédente
      entry('d', local(2026, 12, 7, 9), 1200), // lundi de la semaine précédente
      entry('e', local(2026, 11, 1), 600), // hors fenêtre (trop ancien)
      entry('f', local(2026, 12, 17), 600), // futur : ignoré
      entry('g', 'pas une date', 600),
    ];
    const weeks = mobilityWeeks(log, now, 4);
    expect(weeks.at(-1)).toEqual({ start: '2026-12-14', count: 2, minutes: 15 });
    expect(weeks.at(-2)).toEqual({ start: '2026-12-07', count: 2, minutes: 35 });
    expect(weeks[0]).toEqual({ start: '2026-11-23', count: 0, minutes: 0 });
  });

  it('au moins une semaine, même pour un nombre nul ou négatif', () => {
    expect(mobilityWeeks([], now, 0)).toHaveLength(1);
    expect(mobilityWeeks([], now, -3)).toHaveLength(1);
    expect(mobilityWeeks([], now)).toHaveLength(12);
  });

  it('un lundi est le début de sa propre semaine', () => {
    const monday = new Date(2026, 11, 14, 0, 30);
    expect(mobilityWeeks([], monday, 1)[0]!.start).toBe('2026-12-14');
    const sunday = new Date(2026, 11, 13, 23, 30);
    expect(mobilityWeeks([], sunday, 1)[0]!.start).toBe('2026-12-07');
  });
});

describe('mobilityTotals', () => {
  it('journal vide : zéro, pas de date', () => {
    expect(mobilityTotals([])).toEqual({ count: 0, minutes: 0, bestStreak: 0, since: null });
  });

  it('total, première routine et plus longue série de jours (plusieurs routines un jour = un jour)', () => {
    const log = [
      entry('a', local(2026, 12, 1), 600),
      entry('b', local(2026, 12, 2), 600),
      entry('c', local(2026, 12, 2, 19), 300), // même jour
      entry('d', local(2026, 12, 3), 600),
      entry('e', local(2026, 12, 10), 600),
      entry('f', local(2026, 12, 11), 600),
      entry('g', 'pas une date', 999),
    ];
    expect(mobilityTotals(log)).toEqual({
      count: 6,
      minutes: Math.round((600 * 5 + 300) / 60),
      bestStreak: 3,
      since: '2026-12-01',
    });
  });

  it('série qui passe un changement de mois et d’année', () => {
    const log = [
      entry('a', local(2026, 12, 30)),
      entry('b', local(2026, 12, 31)),
      entry('c', local(2027, 1, 1)),
    ];
    expect(mobilityTotals(log).bestStreak).toBe(3);
  });

  it('une durée négative ne retire pas de minutes', () => {
    expect(mobilityTotals([entry('a', local(2026, 12, 1), -600)]).minutes).toBe(0);
  });
});
