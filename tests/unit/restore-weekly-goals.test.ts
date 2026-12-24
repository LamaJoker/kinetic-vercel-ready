/**
 * Restauration : les magasins déjà chargés (objectifs de la semaine) gardent en mémoire les
 * réglages d'avant. Ils ne doivent pas être réveillés séance par séance pendant la
 * restauration, sinon ils réécrivent leurs anciens objectifs par-dessus ceux de la sauvegarde.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn() }));

import { STORAGE_KEYS } from '@kinetic/core';
import { getDeps } from '../../apps/web/src/deps.js';
import { restoreBackup } from '../../apps/web/src/lib/backup.js';
import { mergeIntoStorage, parseKineticJson } from '../../apps/web/src/lib/training/import.js';
import { goalsStore } from '../../apps/web/src/stores/goals.js';
import {
  FakeClock,
  InMemoryStorage,
  SequentialIdGenerator,
  SpyNotifier,
} from '../helpers/stubs.js';

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('restauration avec les objectifs de la semaine déjà chargés', () => {
  const storage = new InMemoryStorage();
  beforeEach(() => {
    vi.stubGlobal('window', new EventTarget());
    vi.mocked(getDeps).mockResolvedValue({
      storage,
      clock: new FakeClock('2026-12-24'),
      idGen: new SequentialIdGenerator(),
      notifier: new SpyNotifier(),
    } as never);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('l’objectif de la sauvegarde (5 séances) n’est pas remplacé par celui de l’appareil (3)', async () => {
    const store = goalsStore();
    await store.init();
    expect(store.targetSessions).toBe(3); // téléphone neuf : objectif d'office

    // Sauvegarde du jour : déjà 3 séances cette semaine, objectif réglé à 5.
    const now = Date.now();
    const goals = { targetSessions: 5, targetTonnageKg: 12000, xpAwardedWeek: '', planTarget: 0 };
    const bundle = parseKineticJson(
      JSON.stringify({
        version: 2,
        exercises: [],
        sessions: [1, 2, 3].map((n) => ({
          id: `s${n}`,
          name: 'Push',
          startedAt: new Date(now - n * 1000).toISOString(),
          endedAt: new Date(now).toISOString(),
          entries: [],
        })),
        data: { [STORAGE_KEYS.GOALS_WEEKLY]: goals, [STORAGE_KEYS.XP]: { xp: 900 } },
      }),
    );
    await restoreBackup(storage, bundle, (j) => mergeIntoStorage(j, bundle, 'kinetic-json'));
    await settle();

    expect(await storage.get(STORAGE_KEYS.GOALS_WEEKLY)).toEqual(goals);
    expect(await storage.get(STORAGE_KEYS.XP)).toEqual({ xp: 900 });
    store.destroy();
  });
});
