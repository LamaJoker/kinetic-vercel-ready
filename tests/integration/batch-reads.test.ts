/**
 * Lecture d'un historique : le nombre de transactions IndexedDB ne dépend pas de sa taille.
 *
 * Une transaction par clé (467 séances, 1 071 journaux de repas après trois ans) retardait
 * l'ouverture des pages sur téléphone. `readMany` lit tout d'un coup, avec les mêmes garanties
 * que `get` : mêmes valeurs, erreur levée (jamais « absent »), vue de l'app notée pour la
 * fusion des écritures périmées (voir aussi sync-stale-writes.test.ts, qui lit par lot).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS, readMany } from '@kinetic/core';
import type { SyncedStorage } from '@kinetic/adapters-web';
import { createDevice, FakeSyncServer, type Device } from '../support/sync-harness';
import { FakeDatabase } from '../support/fake-indexeddb';
import { InMemoryStorage } from '../helpers/stubs';
import { loadSessions } from '../../apps/web/src/lib/training/storage';
import { snapshotStorage } from '../../apps/web/src/lib/backup';

const LOG = STORAGE_KEYS.NUTRITION_LOG;
const opened: SyncedStorage[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const s of opened.splice(0)) s.dispose();
});

/** Compte invité avec `n` séances et `n` journaux de repas. */
async function history(n: number): Promise<{ dev: Device; s: SyncedStorage }> {
  const dev = createDevice(new FakeSyncServer());
  const s = await dev.open('guest');
  opened.push(s);
  const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString();
  await s.setMany(
    Array.from({ length: n }, (_, i) => [
      {
        key: STORAGE_KEYS.TRAINING_SESSION(`s${i}`),
        value: {
          id: `s${i}`,
          name: `Séance ${i}`,
          startedAt: day(i),
          endedAt: day(i),
          entries: [],
        },
      },
      { key: LOG(day(i).slice(0, 10)), value: [{ id: `m${i}`, items: [] }] },
    ]).flat(),
  );
  return { dev, s };
}

/** Transactions de lecture des données pendant `run` (l'état de la synchro lit d'autres stores). */
async function transactions(run: () => Promise<unknown>): Promise<number> {
  const spy = vi.spyOn(FakeDatabase.prototype, 'transaction');
  await run();
  const n = spy.mock.calls.filter(([names]) => String(names) === 'kv').length;
  spy.mockRestore();
  return n;
}

describe('lecture d’un historique en une transaction', () => {
  it('séances : autant de transactions pour 80 que pour 4, toutes lues et triées', async () => {
    const small = await history(4);
    const big = await history(80);
    const few = await transactions(() => loadSessions(small.s));
    expect(await transactions(() => loadSessions(big.s))).toBe(few);
    const list = await loadSessions(big.s);
    expect(list.map((x) => x.id)).toEqual(Array.from({ length: 80 }, (_, i) => `s${i}`));
  });

  it('sauvegarde : autant de transactions pour 80 journaux que pour 4, contenu complet', async () => {
    const small = await history(4);
    const big = await history(80);
    const few = await transactions(() => snapshotStorage(small.s));
    expect(await transactions(() => snapshotStorage(big.s))).toBe(few);
    expect(Object.keys(await snapshotStorage(big.s))).toHaveLength(80);
  });

  it('getMany : mêmes valeurs que get, dans l’ordre demandé, null pour une clé absente', async () => {
    const { s } = await history(12);
    const keys = (await s.keys()).slice().reverse();
    keys.splice(5, 0, STORAGE_KEYS.TRAINING_SESSION('absente'));
    const oneByOne = await Promise.all(keys.map((key) => s.get(key)));
    expect(oneByOne[5]).toBeNull();
    expect(await s.getMany(keys)).toEqual(oneByOne);
    expect(await s.getMany([])).toEqual([]);
  });

  it('une seule lecture en échec : erreur levée, jamais « absent » ; connexion perdue : relue', async () => {
    const { dev, s } = await history(6);
    const keys = await s.keys();
    dev.fake.failNext((op) => op.kind === 'get' && op.key === keys[3], 'UnknownError', 2);
    await expect(s.getMany(keys)).rejects.toThrow();
    dev.fake.breakConnections();
    expect(await s.getMany(keys)).toHaveLength(12);
  });

  it('stockage sans lecture par lot : clé par clé, même résultat', async () => {
    const storage = new InMemoryStorage();
    await storage.set('kinetic:a', 1);
    await storage.set('kinetic:c', { x: 3 });
    expect(await readMany(storage, ['kinetic:c', 'kinetic:b', 'kinetic:a'])).toEqual([
      { x: 3 },
      null,
      1,
    ]);
  });
});
