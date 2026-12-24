/**
 * Une tâche de récupération ne rapporte ses points qu'une fois par jour : double appui, app
 * relancée, décochée puis recochée. Joué avec les vrais magasins (stores/vitalite, stores/xp),
 * pas avec une copie de leur logique.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn() }));

import { STORAGE_KEYS } from '@kinetic/core';
import { getDeps } from '../../apps/web/src/deps.js';
import { vitaliteStore } from '../../apps/web/src/stores/vitalite.js';
import { xpStore } from '../../apps/web/src/stores/xp.js';
import { InMemoryStorage, SequentialIdGenerator, SpyNotifier } from '../helpers/stubs.js';

const TASK = 'morning-stretch'; // 40 points
let storage: InMemoryStorage;
let xp: ReturnType<typeof xpStore>;

const day = (iso: string): void => void vi.setSystemTime(new Date(`${iso}T10:00:00`));
const open = async (): Promise<ReturnType<typeof vitaliteStore>> => {
  const store = vitaliteStore();
  await store.init(false);
  await xp.reload();
  return store;
};
const isDone = (store: ReturnType<typeof vitaliteStore>): boolean =>
  store.tasks.find((t) => t.id === TASK)!.done;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  day('2026-12-29');
  storage = new InMemoryStorage();
  vi.mocked(getDeps).mockResolvedValue({
    storage,
    clock: {
      nowIso: () => new Date().toISOString(),
      todayIsoDate: () => new Date().toISOString().slice(0, 10),
      timestamp: () => Date.now(),
    },
    idGen: new SequentialIdGenerator(),
    notifier: new SpyNotifier(),
  } as never);
  xp = xpStore();
  vi.stubGlobal('window', {
    dispatchEvent: vi.fn(),
    addEventListener: vi.fn(),
    Alpine: { store: (name: string) => (name === 'xp' ? xp : undefined) },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('Une tâche cochée compte une fois', () => {
  it('points et série de jours suivent tout de suite, sans changer de page', async () => {
    const store = await open();
    expect([xp.xp, xp.streak, xp.bestStreak]).toEqual([0, 0, 0]);
    await store.complete(TASK);
    expect(isDone(store)).toBe(true);
    expect([xp.xp, xp.streak, xp.bestStreak]).toEqual([40, 1, 1]);
  });

  it('double appui : une seule fois les points', async () => {
    const store = await open();
    await Promise.all([store.complete(TASK), store.complete(TASK)]);
    await store.complete(TASK);
    expect(xp.xp).toBe(40);
  });

  it('app relancée : la tâche reste faite, et la recocher ne donne rien', async () => {
    await (await open()).complete(TASK);
    const again = await open();
    expect(isDone(again)).toBe(true);
    again.tasks = again.tasks.map((t) => ({ ...t, done: false })); // écran resté en retard
    await again.complete(TASK);
    expect(isDone(again)).toBe(true);
    expect(xp.xp).toBe(40);
  });

  it('décochée puis recochée : les points reviennent, sans s’ajouter', async () => {
    const store = await open();
    await store.complete(TASK);
    await store.undo(TASK);
    expect([isDone(store), xp.xp]).toEqual([false, 0]);
    await store.complete(TASK);
    expect(xp.xp).toBe(40);
  });

  it('le lendemain, elle compte de nouveau et la série passe à 2', async () => {
    await (await open()).complete(TASK);
    day('2026-12-30');
    const store = await open();
    expect([isDone(store), xp.streak]).toEqual([false, 1]);
    await store.complete(TASK);
    expect([xp.xp, xp.streak]).toEqual([80, 2]);
  });
});

describe('Série affichée', () => {
  it('perdue après un jour entier sans rien : 0, et le record reste', async () => {
    await storage.set(STORAGE_KEYS.STREAK, { count: 12, best: 20, lastActiveDate: '2026-12-28' });
    await xp.reload();
    expect([xp.streak, xp.bestStreak]).toEqual([12, 20]); // hier : elle tient encore
    day('2026-12-30');
    await xp.reload();
    expect([xp.streak, xp.bestStreak]).toEqual([0, 20]);
  });
});
