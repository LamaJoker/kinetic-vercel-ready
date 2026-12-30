/**
 * Programmes publiés : lire un programme ne remplace pas celui que l'on suit. « Suivre ce
 * programme » le choisit ; sa semaine est retenue, celle des autres non. Ses séances sont
 * montrées telles qu'elles se lancent : exercices, charges, compléments. « Arrêter ce programme »
 * n'en fait pas revenir un ancien.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRESET_SPLITS, STORAGE_KEYS, findProgram } from '@kinetic/core';

const store = new Map<string, unknown>();
let failWrites = false;
/** Un par test : la liste des séances est gardée en mémoire d'une lecture à l'autre. */
const newStorage = () => ({
  get: vi.fn(async (k: string) => store.get(k) ?? null),
  set: vi.fn(async (k: string, v: unknown) => {
    if (failWrites) throw new Error('plein');
    store.set(k, structuredClone(v));
  }),
  setMany: vi.fn(async (writes: { key: string }[]) => {
    if (failWrites) throw new Error('plein');
    for (const { key } of writes) store.delete(key);
  }),
  keys: vi.fn(async () => [...store.keys()]),
});
let storage = newStorage();
const notify = vi.hoisted(() => vi.fn());
const navigate = vi.hoisted(() => vi.fn());
vi.mock('../../apps/web/src/deps', () => ({ getDeps: async () => ({ storage }) }));
vi.mock('../../apps/web/src/lib/notify', () => ({ notify }));
vi.mock('../../apps/web/src/router', () => ({ navigate }));

const { programsPage, setRows } = await import('../../apps/web/src/pages/programs.page.js');
const { program } = await import('../../apps/web/src/pages/program.page.js');
const { loadProgramWeek, resolveFollowedProgram } =
  await import('../../apps/web/src/lib/program-week.js');

/** Découpage enregistré avant la 10.22, sous son nom anglais. */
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
  storage = newStorage();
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
    await p.select('531-bbb');
    await p.nextWeek();
    p.back();
    await p.select('gzclp');
    expect(p.isFollowed(p.selectedProgram)).toBe(false);
    expect(storage.set).not.toHaveBeenCalled();
    expect(followed()).toBe('Un muscle par jour');
  });

  it('« Suivre ce programme » : il remplace le découpage, sa semaine est retenue', async () => {
    const p = await page();
    await p.select('531-bbb');
    await p.follow();
    expect(notify).toHaveBeenCalledWith('success', 'Programme suivi ✓');
    expect(followed()).toBe('5/3/1 BBB');
    // Regarder la semaine d'après ne décale pas le programme…
    await p.nextWeek();
    expect(p.currentWeekIndex).toBe(1);
    expect(p.offWeek()).toBe(true);
    expect(store.get(STORAGE_KEYS.ACTIVE_PROGRAM)).toMatchObject({ weekIndex: 0 });
    expect(p.cards.some((c) => c.startable)).toBe(false);
    // … y passer est un choix.
    await p.useWeek();
    expect(notify).toHaveBeenLastCalledWith('success', 'Ton programme continue en semaine 2.');
    expect(p.offWeek()).toBe(false);
    expect(p.cards.every((c) => c.startable)).toBe(true);
    // En lire un autre, puis revenir : la semaine en cours n’est pas perdue.
    await p.select('gzclp');
    await p.nextWeek();
    await p.nextWeek();
    await p.select('531-bbb');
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
    await p.nextWeek();
    expect(p.offWeek()).toBe(false); // pas suivi : aucune semaine en cours à rappeler
    expect(followed()).toBe('Un muscle par jour');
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
    expect(p.cards).toHaveLength(4);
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
    await p.select('gzclp');
    failWrites = true;
    await p.follow();
    expect(p.isFollowed(p.selectedProgram)).toBe(false);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('error', expect.stringContaining('Impossible'));
    vi.unstubAllGlobals();
  });

  describe('« Arrêter ce programme »', () => {
    const PUBLISHED = { id: '531-bbb', weekIndex: 2, selectedAt: '2026-12-14T08:00:00.000Z' };
    const confirm = vi.fn(() => true);
    const goals = { usePlanTarget: vi.fn(async () => undefined) };
    beforeEach(() => {
      confirm.mockClear().mockReturnValue(true);
      goals.usePlanTarget.mockClear();
      vi.stubGlobal('window', { confirm, dispatchEvent: vi.fn() });
      store.set(STORAGE_KEYS.ACTIVE_PROGRAM, PUBLISHED);
      store.set(STORAGE_KEYS.PROGRAM_ONE_RMS, { squat: 140 });
    });
    afterEach(() => vi.unstubAllGlobals());
    const published = async () => Object.assign(await page(), { $store: { goals } });
    /** « Mon programme » ouvert sur le découpage enregistré. */
    const split = async () => {
      const p = Object.assign(program(), { $store: { goals } });
      vi.spyOn(p, '_showWeekPlan').mockResolvedValue();
      await p.init();
      expect(p.activeProgram?.name).toBe('Un muscle par jour');
      expect(p.sessionNames).toHaveLength(5);
      return p;
    };

    it('plus aucun programme : le découpage d’avant ne revient pas, les 1RM restent', async () => {
      const p = await published();
      expect(followed()).toBe('5/3/1 BBB');
      await p.stop();
      expect(confirm).toHaveBeenCalledWith(
        'Arrêter ce programme ? Tes séances et tes 1RM sont gardés.',
      );
      expect(await loadProgramWeek(storage as never)).toBeNull();
      expect([...store.keys()]).toEqual([STORAGE_KEYS.PROGRAM_ONE_RMS]);
      expect(goals.usePlanTarget).toHaveBeenCalledWith(0);
      expect(notify).toHaveBeenLastCalledWith('success', 'Programme arrêté.');
      // Toujours à l'écran, sans rien à commencer : on peut le relire, et le reprendre.
      expect(p.selectedProgram?.id).toBe('531-bbb');
      expect(p.isFollowed(p.selectedProgram)).toBe(false);
      expect(p.cards.some((c) => c.startable)).toBe(false);
      expect((await page()).selectedProgram).toBeNull();
      await p.follow();
      expect(followed()).toBe('5/3/1 BBB');
    });

    it('réponse « non » : rien ne change', async () => {
      confirm.mockReturnValue(false);
      const p = await published();
      await p.stop();
      expect(p.isFollowed(p.selectedProgram)).toBe(true);
      expect(storage.setMany).not.toHaveBeenCalled();
      expect(notify).not.toHaveBeenCalled();
    });

    it('écriture refusée : prévenu, et il reste suivi', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const p = await published();
      failWrites = true;
      await p.stop();
      expect(p.isFollowed(p.selectedProgram)).toBe(true);
      expect(followed()).toBe('5/3/1 BBB');
      expect(notify.mock.calls).toEqual([['error', expect.stringContaining('Impossible')]]);
      expect(goals.usePlanTarget).not.toHaveBeenCalled();
    });

    it('« Mon programme » : le découpage suivi, et un programme publié plus ancien', async () => {
      store.set(STORAGE_KEYS.ACTIVE_PROGRAM, {
        ...PUBLISHED,
        selectedAt: '2026-11-01T08:00:00.000Z',
      });
      const p = await split();
      expect(p.missing).toBeGreaterThan(0);
      await p.stop();
      expect(await loadProgramWeek(storage as never)).toBeNull();
      expect(goals.usePlanTarget).toHaveBeenCalledWith(0);
      expect(p.activeProgram).toBeNull();
      expect([p.todayFocus, p.todayLines, p.missing, p.mismatched]).toEqual([null, [], 0, 0]);
    });

    it('« Mon programme » : un programme publié choisi depuis reste suivi', async () => {
      const p = await split();
      await p.stop();
      expect(p.activeProgram).toBeNull();
      expect(store.has(STORAGE_KEYS.PROGRAM_ACTIVE)).toBe(false);
      expect(followed()).toBe('5/3/1 BBB');
      expect(goals.usePlanTarget).not.toHaveBeenCalled();
    });
  });

  it('séries identiques réunies ; un tiret tant que le 1RM manque', () => {
    const sets = (weightKg: number, reps: number, n = 1, max = false) =>
      Array.from({ length: n }, () => ({ weightKg, reps, rpe: 8, ...(max && { max }) }));
    const plan = [...sets(62.5, 5), ...sets(72.5, 5, 1, true), ...sets(45, 10, 5)];
    expect(setRows(plan as Parameters<typeof setRows>[0])).toEqual([
      { at: '1', load: '62.5 kg', reps: '5', max: false },
      { at: '2', load: '72.5 kg', reps: '5+', max: true },
      { at: '3 à 7', load: '45 kg', reps: '10', max: false },
    ]);
    expect(setRows(sets(0, 5, 3))).toEqual([{ at: '1 à 3', load: '—', reps: '5', max: false }]);
    expect(setRows([])).toEqual([]);
  });

  it('jours en pastilles : ceux du planning', () => {
    const p = programsPage();
    const days = (n: number) => p.weekDots(n).flatMap((on, d) => (on ? [d] : []));
    expect(days(3)).toEqual([0, 2, 4]);
    expect(days(4)).toEqual([0, 1, 3, 4]);
    for (const { id, daysPerWeek } of p.catalog)
      expect(days(daysPerWeek), id).toHaveLength(daysPerWeek);
  });

  it('jour prévu à côté de chaque séance : les mêmes que les pastilles et le planning', async () => {
    const p = programsPage();
    const days = () => p.cards.map((c) => c.day);
    await p.select('starting-strength');
    expect(days()).toEqual(['lundi', 'mercredi', 'vendredi']);
    await p.select('531-bbb');
    expect(days()).toEqual(['lundi', 'mardi', 'jeudi', 'vendredi']);
  });

  it('une phrase courte par programme dans la liste', () => {
    for (const { id, summary } of programsPage().catalog) {
      expect(summary.length, id).toBeLessThanOrEqual(42);
      expect(summary, id).not.toMatch(/[.…]$/);
    }
  });

  describe('séances montrées telles qu’elles se lancent', () => {
    const DAY = 86_400_000;
    /** Séance faite il y a `ago` jours. */
    const did = (id: string, ago: number, rest: object) => {
      const startedAt = new Date(Date.now() - ago * DAY).toISOString();
      store.set(`kinetic:training:session:${id}`, { id, startedAt, endedAt: startedAt, ...rest });
    };
    const lift = (exerciseId: string, weightKg: number, reps: number) => ({
      exerciseId,
      sets: [{ setIndex: 0, weightKg, reps, performedAt: '' }],
    });

    it('un second exercice chaque jour (nSuns), et les compléments (GZCLP)', async () => {
      const p = await page();
      await p.select('nsuns-531-lp');
      expect(p.cards.map((c) => c.exercises.filter((e) => e.rows.length).map((e) => e.id))).toEqual(
        [
          ['bp', 'ohp'],
          ['sq', 'sumo'],
          ['bp', 'cgbp'],
          ['dl', 'fsq'],
        ],
      );
      await p.select('gzclp');
      const extra = p.cards[0]!.exercises.at(-1)!;
      expect(extra).toMatchObject({ id: 'lat', rows: [], dose: '3 × 15+' });
    });

    it('chaque exercice : son nom, son image et sa tension', async () => {
      const p = await page();
      for (const { id } of p.catalog) {
        await p.select(id);
        for (const e of p.cards.flatMap((c) => c.exercises)) {
          expect(e.tag.text, `${id} ${e.id}`).not.toBe('');
          expect(e.rows.length > 0, `${id} ${e.id}`).toBe(e.dose === '');
        }
      }
    });

    it('charges : 1RM saisi, sinon estimé d’après les séances, sinon un tiret', async () => {
      did('a', 5, { name: 'Libre', entries: [lift('bp', 80, 5)] });
      store.set(STORAGE_KEYS.PROGRAM_ONE_RMS, { squat: 140 });
      const p = await page();
      await p.select('531-bbb');
      const first = (i: number) => p.cards[i]!.exercises[0]!.rows[0]!.load;
      expect(first(3)).toBe('82.5 kg'); // squat : 140 × 0,9 × 0,65
      expect(first(2)).toBe('55 kg'); // développé couché : 80 × 5, soit 93 kg
      expect(first(0)).toBe('—');
      expect([p.oneRmHint('bench'), p.oneRmHint('overhead_press')]).toEqual(['≈ 93', 'kg']);
      // Saisi : les charges suivent aussitôt, et la case vidée revient à l'estimation.
      await p.setOneRm('bench', '100');
      expect(first(2)).toBe('57.5 kg');
      await p.setOneRm('bench', '');
      expect(first(2)).toBe('55 kg');
    });

    it('cases remplies coup sur coup : toutes gardées, et l’écran garde la dernière frappe', async () => {
      const kept = { id: '531-bbb', weekIndex: 0, selectedAt: '2026-12-14T08:00:00.000Z' };
      store.set(STORAGE_KEYS.ACTIVE_PROGRAM, kept);
      const p = await page();
      vi.stubGlobal('sessionStorage', { setItem: vi.fn() });
      // Chaque frappe enregistre, sans attendre la précédente.
      for (const typed of ['1', '12', '120']) void p.setOneRm('squat', typed);
      void p.setOneRm('bench', '90');
      expect(p.oneRms).toEqual({ squat: 120, bench: 90 });
      const seen = new Set<unknown>();
      storage.set.mockImplementation(async (k: string, v: unknown) => {
        seen.add(p.oneRms.squat);
        store.set(k, structuredClone(v));
      });
      navigate.mockClear();
      navigate.mockImplementationOnce(() => {
        // Séance lancée aussitôt : les 1RM sont déjà enregistrés.
        expect(store.get(STORAGE_KEYS.PROGRAM_ONE_RMS)).toEqual({ squat: 120, bench: 90 });
      });
      await p.start('x');
      expect(navigate).toHaveBeenCalledOnce();
      expect([...seen]).toEqual([120]);
      expect(p.oneRms).toEqual({ squat: 120, bench: 90 });
      vi.unstubAllGlobals();
    });

    it('semaine en cours : séance faite marquée, les autres se lancent d’ici', async () => {
      const kept = { id: '531-bbb', weekIndex: 0, selectedAt: '2026-12-14T08:00:00.000Z' };
      store.set(STORAGE_KEYS.ACTIVE_PROGRAM, kept);
      store.set(STORAGE_KEYS.PROGRAM_ONE_RMS, { overhead_press: 60 });
      did('m', 0, {
        name: 'Développé militaire',
        program: { id: '531-bbb', week: 0, session: 0, lifts: [] },
        entries: [lift('ohp', 45, 8)],
      });
      const p = await page();
      expect(p.cards.map((c) => c.day)).toEqual(['Faite ✓', 'mardi', 'jeudi', 'vendredi']);
      expect(p.cards.map((c) => c.startable)).toEqual([false, true, true, true]);
      expect(p.cards[0]!.exercises[0]!.why).toContain('1RM');
      const saved = new Map<string, string>();
      vi.stubGlobal('sessionStorage', { setItem: (k: string, v: string) => saved.set(k, v) });
      await p.start(p.cards[1]!.id);
      expect(saved.get(STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE)).toBe('Soulevé de terre');
      expect(navigate).toHaveBeenCalledWith('/seances');
      vi.unstubAllGlobals();
    });

    it('la semaine avance d’elle-même après une semaine d’entraînement', async () => {
      const kept = { id: '531-bbb', weekIndex: 0, selectedAt: '2026-12-07T08:00:00.000Z' };
      store.set(STORAGE_KEYS.ACTIVE_PROGRAM, kept);
      did('m', 6, {
        name: 'Développé militaire',
        program: { id: '531-bbb', week: 0, session: 0, lifts: [] },
        entries: [lift('ohp', 45, 8)],
      });
      const p = await page();
      expect(p.currentWeekIndex).toBe(1);
      expect(p.currentWeekLabel).toBe(findProgram('531-bbb')!.weeks[1]!.label);
    });

    it('modèle à soi du même nom : ses exercices à la place des compléments', async () => {
      store.set(STORAGE_KEYS.ACTIVE_PROGRAM, { id: '531-bbb', weekIndex: 0 });
      store.delete(STORAGE_KEYS.PROGRAM_ACTIVE);
      const line = (exerciseId: string) => ({ exerciseId, sets: 3, targetReps: 12, targetRpe: 8 });
      store.set(STORAGE_KEYS.TRAINING_TEMPLATES, [
        { id: 'tpl', name: 'Squat', createdAt: '', exercises: [line('sq'), line('leg_curl')] },
      ]);
      const p = await page();
      const squat = p.cards[3]!;
      expect(squat.id).toBe('tpl');
      expect(squat.exercises.map((e) => [e.id, e.dose])).toEqual([
        ['sq', ''],
        ['leg_curl', '3 × 12'],
      ]);
    });
  });
});
