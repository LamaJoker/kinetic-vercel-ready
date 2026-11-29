/**
 * Session disparue sans déconnexion volontaire (docs/architecture/sync.md § 4.12), avec le
 * code RÉEL : choix de la base (deps.factory + lib/device-account, comme deps.ts),
 * SyncedStorage + SupabaseSyncRemote, IndexedDB en mémoire et faux serveur 010.
 *
 * Signalement (iPhone, 9.17.2) : « en relançant, j'étais de nouveau en mode invité ; si je
 * saisis des données en ayant oublié de me reconnecter, j'ai peur que ça ne s'enregistre pas ».
 */
import { afterEach, describe, expect, it } from 'vitest';
import { SupabaseSyncRemote, SyncedStorage } from '@kinetic/adapters-web';
import { STORAGE_KEYS } from '@kinetic/core';
import {
  FakeClock,
  InMemoryStorage,
  SequentialIdGenerator,
  SpyNotifier,
} from '@test-helpers/stubs.ts';
import { createFakeIndexedDB } from '../support/fake-indexeddb';
import { FakeSyncServer, type FakeSupabaseClient } from '../support/fake-sync-server';
import { createDepsManager, GUEST_OWNER } from '../../apps/web/src/deps.factory';
import { syncMerge } from '../../apps/web/src/lib/sync-merge';
import {
  deviceOwnerId,
  forgetDeviceAccount,
  readDeviceAccount,
  rememberDeviceAccount,
} from '../../apps/web/src/lib/device-account';

const ALICE = 'user-alice';
const BOB = 'user-bob';
const SESSION = (id: string) => `${STORAGE_KEYS.TRAINING_SESSION_PREFIX}${id}`;
const account = (id: string) => ({
  id,
  email: `${id}@kinetic.app`,
  full_name: null,
  avatar_url: null,
});

function memoryStore() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    map,
  };
}

/** Téléphone : localStorage (session + compte de l'appareil), IndexedDB, client Supabase. */
class Device {
  readonly idb = createFakeIndexedDB().factory;
  readonly local = memoryStore();
  /** Session Supabase enregistrée (`kinetic-auth`) : supprimée par auth-js si refusée. */
  session: string | null = null;
  readonly client: FakeSupabaseClient;
  private readonly opened: SyncedStorage[] = [];
  manager = this.newManager();

  constructor(readonly server: FakeSyncServer) {
    this.client = server.client(null);
  }

  /** Connexion réussie : session posée, compte de l'appareil mémorisé (stores/auth.ts). */
  login(uid: string): void {
    this.session = uid;
    this.client.uid = uid;
    rememberDeviceAccount(account(uid), this.local);
  }

  /** auth-js supprime la session (jeton refusé : « already used », révoquée). */
  sessionLost(): void {
    this.session = null;
    this.client.uid = null;
  }

  /** Déconnexion volontaire (forceLogout) : compte oublié, puis session supprimée. */
  voluntaryLogout(): void {
    forgetDeviceAccount(this.local);
    this.sessionLost();
  }

  private newManager() {
    return createDepsManager({
      createLocalStorage: () => new InMemoryStorage(),
      createClock: () => new FakeClock(),
      createIdGen: () => new SequentialIdGenerator(),
      createNotifier: () => new SpyNotifier(),
      createNoopDailyLogSync: () => ({ upsert: async () => undefined }),
      createDailyLogSync: () => ({ upsert: async () => undefined }),
      hasRemoteSync: true,
      // Comme deps.ts : session, sinon compte de l'appareil, sinon invité.
      getSessionUserId: () => deviceOwnerId(this.session, this.local),
      openStorage: async (owner) => {
        const s = await SyncedStorage.open({
          owner,
          remote:
            owner === GUEST_OWNER
              ? null
              : // Contrôle de session STRICT (session réelle, pas le compte mémorisé).
                new SupabaseSyncRemote(this.client as never, owner, () => this.session),
          factory: this.idb,
          autoSync: false,
          eventTarget: new EventTarget(),
          loadMerge: async () => syncMerge,
        });
        this.opened.push(s);
        return s;
      },
    });
  }

  /** Relancement de l'app (nouvelle instance, mêmes données d'appareil). */
  async relaunch(): Promise<SyncedStorage> {
    this.manager.resetDeps();
    this.manager = this.newManager();
    return (await this.manager.getDeps()).storage as SyncedStorage;
  }

  dispose(): void {
    for (const s of this.opened) s.dispose();
  }
}

let devices: Device[] = [];
const device = (server: FakeSyncServer): Device => {
  const d = new Device(server);
  devices.push(d);
  return d;
};
afterEach(() => {
  for (const d of devices) d.dispose();
  devices = [];
});

describe('session expirée au démarrage', () => {
  it('base du compte gardée, saisie enregistrée et mise en attente, rien envoyé', async () => {
    const server = new FakeSyncServer();
    const phone = device(server);
    phone.login(ALICE);
    const s1 = await phone.relaunch();
    await s1.set(SESSION('avant'), { name: 'Avant' });
    await s1.sync({ ignoreBackoff: true });
    expect(server.live(ALICE)).toEqual({ [SESSION('avant')]: { name: 'Avant' } });

    // Relancement : auth-js a supprimé la session (rafraîchissement refusé).
    phone.sessionLost();
    const s2 = await phone.relaunch();
    expect(s2.owner).toBe(ALICE); // PAS la base invité
    expect(await s2.get(SESSION('avant'))).toEqual({ name: 'Avant' }); // données visibles
    const callsBefore = server.calls.length;
    await s2.set(SESSION('oubli'), { name: 'Saisie sans session' });
    await s2.sync({ ignoreBackoff: true });
    expect(server.calls.length).toBe(callsBefore); // aucun appel sans session
    expect(await s2.pendingCount()).toBe(1);
    expect((await s2.getStatus()).state).toBe('auth_required');
    expect(server.live(ALICE)[SESSION('oubli')]).toBeUndefined();
  });

  it('reconnexion avec le MÊME compte : la saisie part au cloud', async () => {
    const server = new FakeSyncServer();
    const phone = device(server);
    phone.login(ALICE);
    await phone.relaunch();
    phone.sessionLost();
    const s = await phone.relaunch();
    await s.set(SESSION('oubli'), { name: 'Saisie sans session' });
    await s.sync({ ignoreBackoff: true });

    phone.login(ALICE);
    expect(phone.manager.desiredOwner()).toBe(ALICE); // même base, pas de reconstruction
    s.resume(); // deps.ts resumeSyncForSession, sur EVENT_AUTH_CHANGED
    await s.sync({ ignoreBackoff: true });
    expect(server.live(ALICE)[SESSION('oubli')]).toEqual({ name: 'Saisie sans session' });
    expect(await s.pendingCount()).toBe(0);
  });

  it('reconnexion avec un AUTRE compte : isolation, les saisies du premier partent à son retour', async () => {
    const server = new FakeSyncServer();
    const phone = device(server);
    phone.login(ALICE);
    await phone.relaunch();
    phone.sessionLost();
    const a = await phone.relaunch();
    await a.set(SESSION('alice'), { name: 'Saisie d’Alice sans session' });
    await a.sync({ ignoreBackoff: true });

    phone.login(BOB);
    expect(readDeviceAccount(phone.local)?.id).toBe(BOB);
    const b = await phone.relaunch();
    expect(b.owner).toBe(BOB);
    expect(await b.get(SESSION('alice'))).toBeNull(); // rien d'Alice chez Bob
    await b.sync({ ignoreBackoff: true });
    expect(server.live(BOB)).toEqual({});
    expect(server.live(ALICE)).toEqual({});

    // Alice revient : sa base (intacte, en attente) est envoyée dans SON compte.
    phone.voluntaryLogout();
    phone.login(ALICE);
    const a2 = await phone.relaunch();
    expect(a2.owner).toBe(ALICE);
    await a2.sync({ ignoreBackoff: true });
    expect(server.live(ALICE)[SESSION('alice')]).toEqual({ name: 'Saisie d’Alice sans session' });
    expect(server.live(BOB)).toEqual({});
  });

  it('déconnexion VOLONTAIRE : mode invité (comportement inchangé)', async () => {
    const server = new FakeSyncServer();
    const phone = device(server);
    phone.login(ALICE);
    await phone.relaunch();
    phone.voluntaryLogout();
    const s = await phone.relaunch();
    expect(s.owner).toBe(GUEST_OWNER);
    expect(readDeviceAccount(phone.local)).toBeNull();
  });

  it('le compte mémorisé ne contient jamais de jeton', () => {
    const phone = device(new FakeSyncServer());
    rememberDeviceAccount(
      { ...account(ALICE), access_token: 'secret', refresh_token: 'secret' } as never,
      phone.local,
    );
    const raw = phone.local.getItem(STORAGE_KEYS.DEVICE_ACCOUNT) ?? '';
    expect(raw).not.toContain('secret');
    expect(JSON.parse(raw)).toEqual(account(ALICE));
  });
});
