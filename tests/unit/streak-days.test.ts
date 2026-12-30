/**
 * Série de jours recomptée d'après les historiques (lib/streak.ts) : une séance, une routine de
 * mobilité ou une tâche cochée compte la journée. Joué avec le vrai stockage des séances et les
 * vrais magasins (XP, succès), pas avec une copie de leur logique.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn() }));

import { STORAGE_KEYS, type StreakState } from '@kinetic/core';
import { getDeps } from '../../apps/web/src/deps.js';
import { syncStreak } from '../../apps/web/src/lib/streak.js';
import { deleteSession, saveSession } from '../../apps/web/src/lib/training/storage.js';
import type { WorkoutSession } from '../../apps/web/src/lib/training/types.js';
import { achievementsStore } from '../../apps/web/src/stores/achievements.js';
import { vitaliteStore } from '../../apps/web/src/stores/vitalite.js';
import { xpStore } from '../../apps/web/src/stores/xp.js';
import { InMemoryStorage, SequentialIdGenerator, SpyNotifier } from '../helpers/stubs.js';

const NOW = new Date(2027, 0, 1, 18, 30);
let storage: InMemoryStorage;
let events: string[];

/** Séance commencée à `h` h le jour `day` (heure locale), d'une heure. */
function session(day: string, h = 10, extra: Partial<WorkoutSession> = {}): WorkoutSession {
  const start = new Date(`${day}T${String(h).padStart(2, '0')}:00:00`);
  return {
    id: `s-${day}-${h}`,
    templateId: null,
    name: 'Séance',
    startedAt: start.toISOString(),
    endedAt: new Date(start.getTime() + 3_600_000).toISOString(),
    durationMin: 60,
    entries: [],
    ...extra,
  } as unknown as WorkoutSession;
}
const mobility = (day: string) => ({
  id: `m-${day}`,
  routineId: 'reveil',
  doneAt: new Date(`${day}T07:00:00`).toISOString(),
  durationSec: 180,
});
const stored = () => storage.get<StreakState>(STORAGE_KEYS.STREAK);
const updates = () => events.filter((t) => t === STORAGE_KEYS.EVENT_STREAK_UPDATED).length;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  storage = new InMemoryStorage();
  events = [];
  vi.mocked(getDeps).mockResolvedValue({
    storage,
    clock: {
      nowIso: () => new Date().toISOString(),
      todayIsoDate: () => '2027-01-01',
      timestamp: () => Date.now(),
    },
    idGen: new SequentialIdGenerator(),
    notifier: new SpyNotifier(),
  } as never);
  vi.stubGlobal('window', {
    dispatchEvent: vi.fn((e: Event) => void events.push(e.type)),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    Alpine: { store: () => undefined },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('Un jour compte', () => {
  it('avec une séance, sans aucune tâche cochée', async () => {
    await saveSession(storage, session('2027-01-01'));
    expect(await syncStreak(storage)).toEqual({ count: 1, best: 1, lastActiveDate: '2027-01-01' });
    expect(await stored()).toEqual({ count: 1, best: 1, lastActiveDate: '2027-01-01' });
    expect(updates()).toBe(1);
  });

  it('avec une routine de mobilité, même courte', async () => {
    await storage.set(STORAGE_KEYS.MOBILITY_LOG, [mobility('2027-01-01')]);
    expect((await syncStreak(storage)).count).toBe(1);
  });

  it('avec une tâche ; décochée (liste vide), elle ne compte plus', async () => {
    await storage.set(STORAGE_KEYS.VITALITE_DONE('2027-01-01'), ['hydration']);
    await storage.set(STORAGE_KEYS.VITALITE_DONE('2026-12-31'), []);
    expect((await syncStreak(storage)).count).toBe(1);
  });

  it('séance, mobilité et tâche se relaient d’un jour à l’autre', async () => {
    await storage.set(STORAGE_KEYS.VITALITE_DONE('2026-12-29'), ['sleep-routine']);
    await saveSession(storage, session('2026-12-30'));
    await storage.set(STORAGE_KEYS.MOBILITY_LOG, [mobility('2026-12-31')]);
    await saveSession(storage, session('2027-01-01'));
    expect(await syncStreak(storage)).toEqual({ count: 4, best: 4, lastActiveDate: '2027-01-01' });
  });

  it('séance finie après minuit : elle compte pour le jour où elle a commencé', async () => {
    await saveSession(storage, session('2026-12-31', 23));
    expect((await syncStreak(storage)).lastActiveDate).toBe('2026-12-31');
  });

  it('séance pas terminée : rien', async () => {
    const open = session('2027-01-01');
    delete (open as { endedAt?: string }).endedAt;
    await saveSession(storage, open);
    expect((await syncStreak(storage)).count).toBe(0);
    expect(await stored()).toBeNull();
    expect(updates()).toBe(0);
  });
});

describe('L’acquis reste', () => {
  it('mise à jour : une série coupée à tort par un jour de séance est recollée', async () => {
    // Avant : tâche le 30, séance le 31 (ignorée), tâche le 1er → la série était repartie à 1.
    await storage.set(STORAGE_KEYS.STREAK, { count: 1, best: 9, lastActiveDate: '2027-01-01' });
    await storage.set(STORAGE_KEYS.VITALITE_DONE('2026-12-30'), ['hydration']);
    await storage.set(STORAGE_KEYS.VITALITE_DONE('2027-01-01'), ['hydration']);
    await saveSession(storage, session('2026-12-31'));
    expect(await syncStreak(storage)).toEqual({ count: 3, best: 9, lastActiveDate: '2027-01-01' });
  });

  it('série et record déjà acquis sans historique : rien ne bouge, rien n’est réécrit', async () => {
    const state = { count: 120, best: 200, lastActiveDate: '2027-01-01' };
    await storage.set(STORAGE_KEYS.STREAK, state);
    await saveSession(storage, session('2026-12-20'));
    const set = vi.spyOn(storage, 'set');
    expect(await syncStreak(storage)).toEqual(state);
    expect(set).not.toHaveBeenCalled();
    expect(updates()).toBe(0);
  });

  it('séance supprimée : le jour déjà compté le reste (comme une tâche décochée)', async () => {
    const done = session('2027-01-01');
    await saveSession(storage, done);
    await syncStreak(storage);
    await deleteSession(storage, done.id);
    expect((await syncStreak(storage)).count).toBe(1);
  });

  it('historique de mobilité abîmé : ignoré, sans erreur', async () => {
    await saveSession(storage, session('2027-01-01'));
    for (const raw of ['x', { a: 1 }, [null, {}, { doneAt: 12 }, { doneAt: 'hier' }]]) {
      await storage.set(STORAGE_KEYS.MOBILITY_LOG, raw);
      expect((await syncStreak(storage)).count).toBe(1);
    }
  });
});

describe('Avec les magasins de l’application', () => {
  it('séance enregistrée : la série affichée et les succès suivent dans la foulée', async () => {
    const xp = xpStore();
    const achievements = achievementsStore();
    for (const day of ['2026-12-30', '2026-12-31']) await saveSession(storage, session(day));
    await achievements.evaluate({ silent: true });
    await xp.reload();
    expect([xp.streak, xp.bestStreak]).toEqual([2, 2]);
    expect(achievements.isUnlocked('streak:3')).toBe(false);

    await saveSession(storage, session('2027-01-01'));
    await achievements.evaluate();
    await xp.reload();
    expect([xp.streak, xp.bestStreak]).toEqual([3, 3]);
    expect(achievements.isUnlocked('streak:3')).toBe(true); // « 3 jours d'activité consécutifs »
  });

  it('seconde séance pendant le calcul des succès : comptée elle aussi', async () => {
    const achievements = achievementsStore();
    await saveSession(storage, session('2026-12-31'));
    const first = achievements.evaluate({ silent: true });
    await saveSession(storage, session('2027-01-01'));
    await achievements.evaluate();
    await first;
    expect((await stored())?.count).toBe(2);
    expect(achievements.metrics?.totalCompletedSessions).toBe(2);
  });

  it('tâche cochée le lendemain d’une séance : la série continue', async () => {
    const xp = xpStore();
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      Alpine: { store: (name: string) => (name === 'xp' ? xp : undefined) },
    });
    await saveSession(storage, session('2026-12-31'));
    await syncStreak(storage);
    const routine = vitaliteStore();
    await routine.init(false);
    await routine.complete('hydration');
    expect(xp.streak).toBe(2);
  });
});
