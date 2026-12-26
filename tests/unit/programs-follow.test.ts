/**
 * Programmes publiés : lire un programme ne remplace pas celui que l'on suit. « Suivre ce
 * programme » le choisit ; sa semaine est retenue, celle des autres non.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRESET_SPLITS, STORAGE_KEYS, exerciseTension, type LiftKey } from '@kinetic/core';

const store = new Map<string, unknown>();
let failWrites = false;
const storage = {
  get: vi.fn(async (k: string) => store.get(k) ?? null),
  set: vi.fn(async (k: string, v: unknown) => {
    if (failWrites) throw new Error('plein');
    store.set(k, structuredClone(v));
  }),
};
const notify = vi.hoisted(() => vi.fn());
vi.mock('../../apps/web/src/deps', () => ({ getDeps: async () => ({ storage }) }));
vi.mock('../../apps/web/src/lib/notify', () => ({ notify }));

const { programsPage } = await import('../../apps/web/src/pages/programs.page.js');
const { resolveFollowedProgram } = await import('../../apps/web/src/lib/program-week.js');

const SPLIT = {
  id: 's',
  name: 'Bro Split',
  createdAt: '2026-12-01T10:00:00.000Z',
  schedule: PRESET_SPLITS.bro_split.schedule,
};
const followed = () =>
  resolveFollowedProgram(
    store.get(STORAGE_KEYS.PROGRAM_ACTIVE) as typeof SPLIT,
    (store.get(STORAGE_KEYS.ACTIVE_PROGRAM) as { id: string }) ?? null,
  )?.title;

async function page() {
  const p = programsPage();
  await p.init();
  return p;
}

beforeEach(() => {
  store.clear();
  failWrites = false;
  notify.mockClear();
  store.set(STORAGE_KEYS.PROGRAM_ACTIVE, SPLIT);
  vi.useFakeTimers({ now: new Date('2026-12-21T10:00:00.000Z') });
});
afterEach(() => vi.useRealTimers());

describe('programmes publiés', () => {
  it('ouvrir un programme et ses semaines : rien ne change, le découpage reste suivi', async () => {
    const p = await page();
    expect(p.selectedProgram).toBeNull();
    p.select('531-bbb');
    p.nextWeek();
    p.back();
    p.select('gzclp');
    expect(p.isFollowed(p.selectedProgram)).toBe(false);
    expect(storage.set).not.toHaveBeenCalled();
    expect(followed()).toBe('Bro Split');
  });

  it('« Suivre ce programme » : il remplace le découpage, sa semaine est retenue', async () => {
    const p = await page();
    p.select('531-bbb');
    await p.follow();
    expect(notify).toHaveBeenCalledWith('success', 'Programme suivi ✓');
    expect(followed()).toBe('5/3/1 BBB');
    p.nextWeek();
    await vi.waitFor(() => expect(p.kept.weekIndex).toBe(1));
    // En lire un autre, puis revenir : la semaine en cours n’est pas perdue.
    p.select('gzclp');
    p.nextWeek();
    p.nextWeek();
    p.select('531-bbb');
    expect(p.currentWeekIndex).toBe(1);
    expect((await page()).currentWeekIndex).toBe(1);
    expect(store.get(STORAGE_KEYS.ACTIVE_PROGRAM)).toMatchObject({ id: '531-bbb', weekIndex: 1 });
  });

  it('un découpage choisi ensuite : le programme publié n’est plus « suivi »', async () => {
    store.set(STORAGE_KEYS.ACTIVE_PROGRAM, {
      id: '531-bbb',
      weekIndex: 2,
      selectedAt: '2026-11-01T10:00:00.000Z',
    });
    const p = await page();
    expect(p.selectedProgram?.id).toBe('531-bbb'); // rouvert à sa semaine, comme avant
    expect(p.currentWeekIndex).toBe(2);
    expect(p.isFollowed(p.selectedProgram)).toBe(false);
    p.nextWeek();
    expect(followed()).toBe('Bro Split');
    await p.follow();
    expect(p.isFollowed(p.selectedProgram)).toBe(true);
    expect(followed()).toBe('5/3/1 BBB');
  });

  it('programme suivi : la page s’ouvre sur lui, la liste n’apparaît pas avant', async () => {
    store.set(STORAGE_KEYS.ACTIVE_PROGRAM, { id: 'gzclp', weekIndex: 0 });
    const p = programsPage();
    const opening = p.init();
    expect(p.ready).toBe(false);
    await opening;
    expect(p.ready).toBe(true);
    expect(p.selectedProgram?.id).toBe('gzclp');
  });

  it('lecture en échec : la liste s’affiche quand même', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    storage.get.mockRejectedValueOnce(new Error('illisible')); // profil
    storage.get.mockRejectedValueOnce(new Error('illisible')); // 1RM
    const p = await page();
    expect(p.ready).toBe(true);
    expect(p.selectedProgram).toBeNull();
  });

  it('écriture refusée : prévenu, et rien n’est annoncé comme suivi', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    const p = await page();
    p.select('gzclp');
    failWrites = true;
    await p.follow();
    expect(p.isFollowed(p.selectedProgram)).toBe(false);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('error', expect.stringContaining('Impossible'));
    vi.unstubAllGlobals();
  });

  it('charge : un tiret tant que le 1RM manque', () => {
    const p = programsPage();
    expect(p.loadLabel(0)).toBe('—');
    expect(p.loadLabel(62.5)).toBe('62.5 kg');
  });

  it('jours en pastilles : ceux du planning ; mouvements : image et tension', () => {
    const p = programsPage();
    const days = (n: number) => p.weekDots(n).flatMap((on, d) => (on ? [d] : []));
    expect(days(3)).toEqual([0, 2, 4]);
    expect(days(4)).toEqual([0, 1, 3, 4]);
    for (const { id, daysPerWeek } of p.catalog)
      expect(days(daysPerWeek), id).toHaveLength(daysPerWeek);
    for (const lift of ['squat', 'bench', 'deadlift', 'overhead_press', 'row'] as LiftKey[]) {
      expect(p.liftTag(lift).text).not.toBe('');
      expect(exerciseTension({ id: p.liftId(lift) })).not.toBeNull();
    }
  });

  it('jour prévu à côté de chaque séance : les mêmes que les pastilles et le planning', () => {
    const p = programsPage();
    const days = () => p.resolvedSessions.map((_, i) => p.sessionDay(i));
    p.select('starting-strength');
    expect(days()).toEqual(['lundi', 'mercredi', 'vendredi']);
    p.select('531-bbb');
    expect(days()).toEqual(['lundi', 'mardi', 'jeudi', 'vendredi']);
  });

  it('une phrase courte par programme dans la liste', () => {
    for (const { id, summary } of programsPage().catalog) {
      expect(summary.length, id).toBeLessThanOrEqual(42);
      expect(summary, id).not.toMatch(/[.…]$/);
    }
  });
});
