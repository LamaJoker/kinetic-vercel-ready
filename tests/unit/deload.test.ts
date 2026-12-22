/**
 * Semaine allégée (v9.61.0) : proposée après 6 semaines d'entraînement d'affilée, 7 jours
 * à « Alléger » (−10 %, une série de moins) sur chaque séance, « Plus tard », « Arrêter ».
 */
import { describe, expect, it } from 'vitest';
import {
  DELOAD_RULES,
  deloadOutlook,
  deloadState,
  parseDeloadStored,
  trainingWeeksInARow,
  type DeloadSession,
} from '@kinetic/core';

const DAY = 86_400_000;
// Mercredi 16 décembre 2026, midi UTC.
const NOW = Date.parse('2026-12-16T12:00:00Z');

/** Deux séances par semaine pendant `weeks` semaines avant la semaine en cours. */
function history(
  weeks: number,
  opts: { lightWeek?: number; thinWeek?: number } = {},
): DeloadSession[] {
  const out: DeloadSession[] = [];
  for (let w = 1; w <= weeks; w++) {
    for (const d of [0, 2]) {
      if (opts.thinWeek === w && d === 2) continue;
      // Lundi de la semaine w avant (NOW est un mercredi) + d jours.
      const t = NOW - 2 * DAY - w * 7 * DAY + d * DAY;
      const at = new Date(t).toISOString();
      out.push({ startedAt: at, endedAt: at, lightened: opts.lightWeek === w });
    }
  }
  return out;
}

describe('trainingWeeksInARow', () => {
  it('compte les semaines pleines qui précèdent, s’arrête à une semaine légère ou allégée', () => {
    expect(trainingWeeksInARow(history(8), NOW)).toBe(8);
    expect(trainingWeeksInARow(history(8, { thinWeek: 3 }), NOW)).toBe(2);
    expect(trainingWeeksInARow(history(8, { lightWeek: 5 }), NOW)).toBe(4);
    expect(trainingWeeksInARow([], NOW)).toBe(0);
  });

  it('séance en cours (non terminée) ignorée', () => {
    const s = history(6).map((x, i) => (i === 0 ? { startedAt: x.startedAt } : x));
    expect(trainingWeeksInARow(s, NOW)).toBe(0);
  });
});

describe('deloadState', () => {
  const sessions = history(DELOAD_RULES.afterWeeks);

  it(`proposée après ${DELOAD_RULES.afterWeeks} semaines, pas avant`, () => {
    expect(deloadState({ sessions, stored: {}, now: NOW })).toEqual({
      active: false,
      daysLeft: 0,
      offer: true,
      weeks: DELOAD_RULES.afterWeeks,
      left: 0,
      fatigue: null,
    });
    expect(deloadState({ sessions: history(5), stored: {}, now: NOW }).offer).toBe(false);
  });

  it('avec l’état des charges : dès 4 semaines si la moitié recule, sinon 10', () => {
    const tired = { total: 8, down: 5, drift: -0.04 };
    const fine = { total: 8, down: 1, drift: 0.01 };
    const at = (weeks: number, signs: typeof tired) =>
      deloadState({ sessions: history(weeks), stored: {}, now: NOW, signs });
    expect(at(3, tired).offer).toBe(false);
    expect(at(4, tired)).toMatchObject({ offer: true, fatigue: { down: 5, total: 8 } });
    expect(deloadOutlook(at(4, tired))).toBe(
      'Semaine allégée conseillée maintenant : 5 exercices sur 8 reculent en même temps.',
    );
    expect(at(8, fine)).toMatchObject({ offer: false, left: 2 });
    expect(at(10, fine)).toMatchObject({ offer: true, fatigue: null });
    // Trop peu d'exercices pour conclure : l'ancien repère de 6 semaines.
    expect(at(6, { total: 2, down: 2, drift: -0.1 })).toMatchObject({ offer: true, fatigue: null });
  });

  it('« Plus tard » : masquée 7 jours', () => {
    const snoozedAt = new Date(NOW - 3 * DAY).toISOString();
    expect(deloadState({ sessions, stored: { snoozedAt }, now: NOW }).offer).toBe(false);
    const old = new Date(NOW - 8 * DAY).toISOString();
    expect(deloadState({ sessions, stored: { snoozedAt: old }, now: NOW }).offer).toBe(true);
  });

  it('lancée : active 7 jours, jours restants, puis plus de proposition pendant 6 semaines', () => {
    const startedAt = new Date(NOW - 2 * DAY).toISOString();
    expect(deloadState({ sessions, stored: { startedAt }, now: NOW })).toMatchObject({
      active: true,
      daysLeft: 5,
      offer: false,
    });
    const ended = new Date(NOW - 10 * DAY).toISOString();
    expect(deloadState({ sessions, stored: { startedAt: ended }, now: NOW })).toMatchObject({
      active: false,
      offer: false,
    });
  });

  it('valeur mémorisée abîmée : ignorée', () => {
    expect(parseDeloadStored('x')).toEqual({});
    expect(parseDeloadStored({ startedAt: 'pas une date', snoozedAt: 3 })).toEqual({});
    expect(parseDeloadStored({ startedAt: '2026-12-01T00:00:00Z' })).toEqual({
      startedAt: '2026-12-01T00:00:00Z',
    });
  });
});

describe('deloadOutlook (aperçu d’un modèle)', () => {
  const base = { active: false, daysLeft: 0, offer: false, weeks: 0, left: 6, fatigue: null };
  it('en cours : jours restants, ou dernier jour', () => {
    expect(deloadOutlook({ ...base, active: true, daysLeft: 4 })).toBe(
      'Semaine allégée en cours : encore 4 jours, charges −10 % et une série de moins.',
    );
    expect(deloadOutlook({ ...base, active: true, daysLeft: 1 })).toMatch(/dernier jour/);
  });
  it('conseillée maintenant', () => {
    expect(deloadOutlook({ ...base, offer: true, weeks: 7 })).toBe(
      "Semaine allégée conseillée maintenant : 7 semaines d'entraînement d'affilée.",
    );
  });
  it('à venir : semaines restantes avant la proposition', () => {
    expect(deloadOutlook({ ...base, weeks: 2, left: 4 })).toBe(
      "Prochaine semaine allégée : après encore 4 semaines d'entraînement.",
    );
    expect(deloadOutlook({ ...base, weeks: 5, left: 1 })).toBe(
      "Prochaine semaine allégée : après encore 1 semaine d'entraînement.",
    );
    // Proposition repoussée (« Plus tard ») ou semaine allégée récente.
    expect(deloadOutlook({ ...base, weeks: 6, left: 0 })).toBe(
      'Semaine allégée à prévoir prochainement.',
    );
  });
});
