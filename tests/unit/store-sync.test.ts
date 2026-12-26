/**
 * Store `sync` et libellés de l'état de synchronisation (core/sync/sync-status) :
 * ce que l'utilisateur lit dans Profil › Synchronisation et sur la carte « Tes données ».
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  EMPTY_SYNC_STATUS,
  STORAGE_KEYS,
  isCloudBackedUp,
  syncReasonLabel,
  syncStatusLabel,
  type SyncStatus,
} from '@kinetic/core';

/** Liste de la démo dans la base ouverte (null : pas de démo). */
let manifest: string[] | null = null;
const local = { get: vi.fn(async () => manifest) };
const account = { isAuthenticated: true, isGuest: false };
const storage = {
  sync: vi.fn(async () => undefined),
  publishStatus: vi.fn(async () => EMPTY_SYNC_STATUS),
  retryBlocked: vi.fn(async () => undefined),
};
vi.mock('../../apps/web/src/deps', () => ({
  getDeps: vi.fn(async () => ({ storage: local })),
  getSyncedStorage: vi.fn(async () => storage),
}));
vi.mock('alpinejs', () => ({ default: { store: vi.fn(() => account) } }));

const { syncStore, formatSyncTime } = await import('../../apps/web/src/stores/sync.js');

const on = (over: Partial<SyncStatus> = {}): SyncStatus => ({
  ...EMPTY_SYNC_STATUS,
  enabled: true,
  ...over,
});

describe('syncStatusLabel', () => {
  it('invité : données sur cet appareil uniquement, quel que soit l’état', () => {
    expect(syncStatusLabel({ ...EMPTY_SYNC_STATUS, state: 'error' })).toBe(
      'Données enregistrées sur cet appareil uniquement',
    );
  });

  it('suppression cloud en attente prioritaire sur l’état', () => {
    expect(syncStatusLabel(on({ state: 'pending', deleteAllPending: true }))).toBe(
      'Suppression des données cloud en attente',
    );
  });

  it.each([
    [on({ state: 'offline' }), 'Hors ligne : vos données sont enregistrées sur cet appareil'],
    [on({ state: 'auth_required' }), 'Reconnectez-vous pour synchroniser'],
    [on({ state: 'syncing' }), 'Synchronisation…'],
    [on({ state: 'synced' }), 'Synchronisé'],
    [on({ state: 'pending', pending: 1 }), '1 modification en attente'],
    [on({ state: 'pending', pending: 3 }), '3 modifications en attente'],
    [on({ state: 'error' }), 'Synchronisation interrompue, nouvel essai bientôt'],
    [
      on({ state: 'error', blocked: [{ key: 'a', reason: 'quota_bytes' }] }),
      '1 élément non synchronisé',
    ],
    [
      on({
        state: 'error',
        blocked: [
          { key: 'a', reason: 'x' },
          { key: 'b', reason: 'y' },
        ],
      }),
      '2 éléments non synchronisés',
    ],
  ])('%#', (status, label) => {
    expect(syncStatusLabel(status)).toBe(label);
  });
});

describe('syncReasonLabel', () => {
  it.each([
    ['quota_bytes', 'Espace cloud plein (50 Mo)'],
    ['quota_keys', "Nombre maximal d'éléments atteint dans le cloud"],
    ['value_too_large', 'Élément trop volumineux pour le cloud'],
    ['forbidden', 'Accès refusé : reconnectez-vous'],
    ['invalid_key', 'Élément invalide (erreur interne)'],
    ['invalid_item', 'Élément invalide (erreur interne)'],
    ['invalid_base', 'Élément invalide (erreur interne)'],
    ['missing_value', 'Élément invalide (erreur interne)'],
    ['internal:42P01', 'Erreur du serveur (42P01)'],
    ['rejected', 'Erreur de synchronisation'],
  ])('%s', (reason, label) => {
    expect(syncReasonLabel(reason)).toBe(label);
  });
});

describe('isCloudBackedUp', () => {
  const ok = on({ lastPushAt: '2026-12-20T10:00:00.000Z' });
  it('vrai seulement : connecté, rien en attente ni bloqué, un échange réussi', () => {
    expect(isCloudBackedUp(ok)).toBe(true);
    expect(isCloudBackedUp(on({ lastPullAt: '2026-12-20T10:00:00.000Z' }))).toBe(true);
    expect(isCloudBackedUp({ ...ok, enabled: false })).toBe(false);
    expect(isCloudBackedUp({ ...ok, pending: 1 })).toBe(false);
    expect(isCloudBackedUp({ ...ok, blocked: [{ key: 'a', reason: 'x' }] })).toBe(false);
    expect(isCloudBackedUp({ ...ok, deleteAllPending: true })).toBe(false);
    expect(isCloudBackedUp(on())).toBe(false);
  });
});

describe('formatSyncTime', () => {
  const now = new Date(2026, 11, 21, 18, 0);
  it('aujourd’hui / autre jour / vide ou invalide', () => {
    expect(formatSyncTime(new Date(2026, 11, 21, 14, 32).toISOString(), now)).toBe(
      'aujourd’hui 14:32',
    );
    expect(formatSyncTime(new Date(2026, 10, 3, 9, 5).toISOString(), now)).toBe('3 nov. 09:05');
    expect(formatSyncTime(null, now)).toBe('');
    expect(formatSyncTime('pas une date', now)).toBe('');
  });
});

describe('syncStore', () => {
  const listeners = new Map<string, Set<EventListener>>();
  const fakeWindow = {
    addEventListener: (t: string, fn: EventListener) => {
      if (!listeners.has(t)) listeners.set(t, new Set());
      listeners.get(t)!.add(fn);
    },
    removeEventListener: (t: string, fn: EventListener) => listeners.get(t)?.delete(fn),
  };
  const publish = (detail: unknown) => {
    const ev = Object.assign(new Event(STORAGE_KEYS.EVENT_SYNC_STATUS), { detail });
    listeners.get(STORAGE_KEYS.EVENT_SYNC_STATUS)?.forEach((fn) => fn(ev));
  };
  let store: ReturnType<typeof syncStore>;

  beforeEach(() => {
    listeners.clear();
    vi.stubGlobal('window', fakeWindow);
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => mem.set(k, v),
      removeItem: (k: string) => mem.delete(k),
    });
    storage.sync.mockClear();
    storage.publishStatus.mockClear();
    storage.retryBlocked.mockClear();
    store = syncStore();
    store.init();
  });

  afterEach(() => {
    store.destroy();
    vi.unstubAllGlobals();
  });

  it('suit l’événement kinetic:sync-status, ignore un détail invalide', () => {
    expect(store.enabled).toBe(false);
    publish(on({ state: 'pending', pending: 2 }));
    expect(store.enabled).toBe(true);
    expect(store.pending).toBe(2);
    expect(store.label).toBe('2 modifications en attente');
    publish(null);
    publish('texte');
    expect(store.pending).toBe(2);
  });

  it('destroy retire l’écoute', () => {
    store.destroy();
    publish(on({ pending: 9 }));
    expect(store.pending).toBe(0);
    expect([...listeners.values()].every((set) => set.size === 0)).toBe(true);
  });

  it('démo : signalée sans compte, relue quand la base ouverte change', async () => {
    const reopen = () => {
      const ev = new Event(STORAGE_KEYS.EVENT_DEPS_READY);
      listeners.get(STORAGE_KEYS.EVENT_DEPS_READY)?.forEach((fn) => fn(ev));
    };
    Object.assign(account, { isAuthenticated: false });
    try {
      await vi.waitFor(() => expect(local.get).toHaveBeenCalledWith(STORAGE_KEYS.DEMO_MANIFEST));
      expect(store.notice).toBeNull();
      manifest = ['kinetic:xp'];
      reopen();
      await vi.waitFor(() => expect(store.notice?.title).toBe('Tu explores la démo'));
      manifest = null;
      reopen();
      await vi.waitFor(() => expect(store.notice).toBeNull());
    } finally {
      manifest = null;
      Object.assign(account, { isAuthenticated: true });
    }
  });

  it('éléments bloqués : libellés, erreur, reprise', () => {
    publish(
      on({ state: 'error', blocked: [{ key: 'kinetic:x', reason: 'quota_bytes' }], recovery: 2 }),
    );
    expect(store.hasBlocked).toBe(true);
    expect(store.isError).toBe(true);
    expect(store.recoveryCount).toBe(2);
    expect(store.blockedItems).toEqual([{ key: 'kinetic:x', label: 'Espace cloud plein (50 Mo)' }]);
    publish(on({ state: 'auth_required' }));
    expect(store.isError).toBe(true);
    publish(on({ state: 'offline' }));
    expect(store.isError).toBe(false);
  });

  it('dernière synchro : la plus récente des deux dates', () => {
    expect(store.lastSyncLabel).toBe('Pas encore synchronisé');
    const push = new Date(Date.now() - 60_000).toISOString();
    const pull = new Date(Date.now() - 3_600_000).toISOString();
    publish(on({ lastPushAt: pull, lastPullAt: push }));
    expect(store.lastSyncLabel).toBe(`Dernière synchronisation : ${formatSyncTime(push)}`);
    expect(store.cloudBackedUp).toBe(true);
  });

  it('syncNow : synchro forcée puis publication, un seul appel à la fois', async () => {
    let release!: () => void;
    storage.sync.mockImplementationOnce(
      () => new Promise<undefined>((r) => (release = () => r(undefined))),
    );
    const first = store.syncNow();
    expect(store.busy).toBe(true);
    await store.syncNow(); // ignoré pendant la première
    release();
    await first;
    expect(storage.sync).toHaveBeenCalledTimes(1);
    expect(storage.sync).toHaveBeenCalledWith({ ignoreBackoff: true });
    expect(storage.publishStatus).toHaveBeenCalledTimes(1);
    expect(store.busy).toBe(false);
  });

  it('une erreur de synchro ne laisse pas le bouton bloqué', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    storage.sync.mockRejectedValueOnce(new Error('réseau'));
    await store.syncNow();
    expect(store.busy).toBe(false);
    storage.retryBlocked.mockRejectedValueOnce(new Error('réseau'));
    await store.retryBlocked();
    expect(store.busy).toBe(false);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('carte « Tes données » : réessayer les éléments bloqués', async () => {
    publish(on({ state: 'error', blocked: [{ key: 'a', reason: 'quota_bytes' }] }));
    expect(store.notice?.action).toBe('retry');
    await store.noticeAct();
    expect(storage.retryBlocked).toHaveBeenCalledTimes(1);
    expect(storage.publishStatus).toHaveBeenCalledTimes(1);
  });

  it('« Plus tard » repousse la carte de sauvegarde', () => {
    expect(store.snoozedUntil).toBeNull();
    store.snoozeNotice();
    expect(store.snoozedUntil).toBeGreaterThan(Date.now());
  });
});
