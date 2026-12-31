/**
 * Passage à 2027, jour par jour, dans trois fuseaux (Paris, Montréal, Auckland) : la semaine
 * 53 de 2026 (lundi 28 décembre → dimanche 3 janvier) est à cheval sur deux années.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn() }));

import { STORAGE_KEYS, buildRecap, type RecapPeriod } from '@kinetic/core';
import { getDeps } from '../../apps/web/src/deps.js';
import { bilan } from '../../apps/web/src/pages/bilan.page.js';
import { InMemoryStorage } from '../helpers/stubs.js';

const ORIGINAL_TZ = process.env['TZ'];
const ZONES = ['Europe/Paris', 'America/Montreal', 'Pacific/Auckland'] as const;

/** Horodatage enregistré (UTC) d'une heure locale. */
const at = (day: string, h = 12, min = 0): Date => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, h, min);
};

/** Base en mémoire de la personne, lue par les pages. */
let storage: InMemoryStorage;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  storage = new InMemoryStorage();
  vi.mocked(getDeps).mockResolvedValue({ storage } as never);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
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
      'Juste après minuit : 1er déc.',
      'Le jour seul : 15 déc.',
      'Réveillon : 31 déc.',
    ]);
  });

  it('Bilan : une semaine à cheval sur deux périodes compte une fois, avec ses 7 jours', () => {
    // Trois séances chaque semaine, sans exception, depuis fin 2025 : toujours 100 %.
    const weekly = (days: readonly number[]) => {
      const out: Array<{ startedAt: string; entries: [] }> = [];
      for (let d = at('2025-12-01', 18); d < at('2027-02-01'); d.setDate(d.getDate() + 1))
        if (days.includes(d.getDay())) out.push({ startedAt: d.toISOString(), entries: [] });
      return out;
    };
    const weeksOf = (days: readonly number[], key: string, now: Date) => {
      const sessions = weekly(days).filter((s) => Date.parse(s.startedAt) <= now.getTime());
      const kind = key.length === 4 ? 'year' : 'month';
      const r = buildRecap({ sessions, weeklyTarget: 3 }, { kind, key }, now);
      return `${r.activeWeeks}/${r.totalWeeks} · ${r.regularityPct} % · objectif ${r.weeklyGoalsHit}`;
    };
    for (const days of [
      [2, 4, 6], // mardi, jeudi, samedi
      [1, 3, 5], // lundi, mercredi, vendredi
      [5, 6, 0], // vendredi, samedi, dimanche
    ]) {
      // Novembre 2026 : du dimanche 1er au lundi 30 ; « 4 semaines actives sur 6 » avant.
      expect(weeksOf(days, '2026-11', at('2026-12-01', 21))).toBe('4/4 · 100 % · objectif 4');
      // Décembre et 2026 : la semaine 53 (28 décembre → 3 janvier) leur revient.
      expect(weeksOf(days, '2026-12', at('2027-01-04', 9))).toBe('5/5 · 100 % · objectif 5');
      expect(weeksOf(days, '2026', at('2027-01-04', 9))).toBe('53/53 · 100 % · objectif 53');
      expect(weeksOf(days, '2027-01', at('2027-02-01', 9))).toBe('4/4 · 100 % · objectif 4');
    }
    // 1er et 2 janvier 2027 : pas encore de semaine à soi, la semaine en cours est montrée.
    expect(weeksOf([5, 6, 0], '2027', at('2027-01-02', 21))).toMatch(/^1\/1 · 100 %/);
    // Lundi 11 janvier : semaine 1 finie, semaine 2 commencée.
    expect(weeksOf([1, 3, 5], '2027', at('2027-01-11', 21))).toBe('2/2 · 100 % · objectif 1');
  });

  it('Bilan : un mois dont la seule séance tombe dans une semaine à cheval le dit', () => {
    const page = bilan();
    // Lundi 30 novembre 2026 : sa semaine (jeudi 3 décembre) va à décembre.
    const sessions = [{ startedAt: at('2026-11-30', 18).toISOString(), entries: [] }];
    const show = (key: string) => {
      page.recap = buildRecap({ sessions }, { kind: 'month', key }, at('2027-01-04', 9));
      // « 0 % » n'aurait pas de sens juste après une séance : l'anneau laisse la place au texte.
      return page.straddling ? page.regularityDetail : `anneau, ${page.regularityDetail}`;
    };
    expect(show('2026-11')).toBe('Semaine à cheval, comptée avec le mois voisin.');
    expect(show('2026-12')).toBe('anneau, 1 semaine active sur 5.');
    expect(show('2026-10')).toBe('anneau, 0 semaine active sur 5.');
  });

  it('Bilan : l’objectif de la semaine est celui réglé sur l’accueil', async () => {
    const days = ['2026-12-28', '2026-12-30', '2027-01-02', '2027-01-05'];
    await storage.set(
      STORAGE_KEYS.TRAINING_SESSIONS,
      days.map((d) => ({ id: d, startedAt: at(d, 18).toISOString(), entries: [] })),
    );
    await storage.set(STORAGE_KEYS.GOALS_WEEKLY, { targetSessions: 3, targetTonnageKg: 0 });
    vi.stubGlobal('window', { location: { search: '?periode=2026-12' } });
    vi.setSystemTime(at('2027-01-05', 20));
    const page = bilan();
    await page.init();
    // Lundi 28, mercredi 30 et samedi 2 janvier : trois séances dans la semaine 53.
    expect(page.weeklyGoalsText).toBe('Objectif de la semaine atteint 1 fois.');
    // Programme suivi (4 séances prévues) : son objectif l'emporte, comme sur l'accueil.
    await storage.set(STORAGE_KEYS.GOALS_WEEKLY, { targetSessions: 3, planTarget: 4 });
    const followed = bilan();
    await followed.init();
    expect(followed.weeklyTarget).toBe(4);
    expect(followed.weeklyGoalsText).toBe('');
  });
});
