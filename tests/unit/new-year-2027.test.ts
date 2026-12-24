/**
 * Passage à 2027, jour par jour, dans trois fuseaux (Paris, Montréal, Auckland) : la semaine
 * 53 de 2026 (lundi 28 décembre → dimanche 3 janvier) est à cheval sur deux années.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn() }));

import { buildRecap, type RecapPeriod } from '@kinetic/core';
import { bilan } from '../../apps/web/src/pages/bilan.page.js';

const ORIGINAL_TZ = process.env['TZ'];
const ZONES = ['Europe/Paris', 'America/Montreal', 'Pacific/Auckland'] as const;

const pad = (n: number): string => String(n).padStart(2, '0');
/** Horodatage enregistré (UTC) d'une heure locale. */
const at = (day: string, h = 12, min = 0): Date => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, h, min);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env['TZ'];
  else process.env['TZ'] = ORIGINAL_TZ;
});

describe.each(ZONES)('passage à 2027 (%s)', (tz) => {
  beforeEach(() => {
    process.env['TZ'] = tz;
  });

  it('Bilan : un objectif atteint le soir ou après minuit porte le jour de la personne', () => {
    const page = bilan();
    const period: RecapPeriod = { kind: 'month', key: '2026-12' };
    const milestones = [
      { title: 'Juste après minuit', at: at('2026-12-01', 0, 20).toISOString() },
      { title: 'Le jour seul', at: '2026-12-15' },
      { title: 'Réveillon', at: at('2026-12-31', 23, 40).toISOString() },
    ];
    page.recap = buildRecap({ sessions: [], milestones }, period, at('2027-01-02'));
    expect(page.milestoneRows.map((m) => `${m.title} : ${m.day}`)).toEqual([
      'Juste après minuit : 1 déc.',
      'Le jour seul : 15 déc.',
      'Réveillon : 31 déc.',
    ]);
  });
});
