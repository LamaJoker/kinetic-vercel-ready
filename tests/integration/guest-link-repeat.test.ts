/**
 * Liaison invité → compte (docs/architecture/sync.md § 4.1, § 4.12) : fusion sans perte ni
 * doublon quand le compte a déjà des données (cloud ET appareil), et données invité saisies
 * APRÈS une première décision : de nouveau proposées, seul le nouveau est ajouté.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { SyncedStorage } from '@kinetic/adapters-web';
import { STORAGE_KEYS } from '@kinetic/core';
import { createDevice, FakeSyncServer, type Device } from '../support/sync-harness';

const U1 = 'user-1';
const XP = STORAGE_KEYS.XP;
const SESSION = (id: string) => `${STORAGE_KEYS.TRAINING_SESSION_PREFIX}${id}`;

let opened: SyncedStorage[] = [];
async function open(dev: Device, owner: string): Promise<SyncedStorage> {
  const s = await dev.open(owner);
  opened.push(s);
  return s;
}
afterEach(() => {
  for (const s of opened) s.dispose();
  opened = [];
});

/** Écrit dans la base invité de l'appareil (mode invité réel), puis la referme. */
async function guestWrites(dev: Device, writes: Record<string, unknown>): Promise<void> {
  const g = await dev.open('guest');
  for (const [k, v] of Object.entries(writes)) await g.set(k, v);
  g.dispose();
}

const sessionKeys = (live: Record<string, unknown>) =>
  Object.keys(live)
    .filter((k) => k.startsWith(STORAGE_KEYS.TRAINING_SESSION_PREFIX))
    .sort();

describe('invité → compte', () => {
  it('compte avec données dans le cloud ET sur l’appareil : tout est gardé, rien en double', async () => {
    const server = new FakeSyncServer();
    server.seed(U1, SESSION('cloud'), { name: 'Du cloud' });
    server.seed(U1, SESSION('commune'), { name: 'Même séance' });
    server.seed(U1, XP, 200);
    const dev = createDevice(server);
    // Base du compte sur l'appareil : synchronisée + une saisie pas encore envoyée.
    const a0 = await open(dev, U1);
    await a0.sync();
    dev.online.value = false;
    await a0.set(SESSION('appareil'), { name: 'Saisie hors-ligne' });
    a0.dispose();
    await guestWrites(dev, {
      [SESSION('invite')]: { name: 'En invité' },
      [SESSION('commune')]: { name: 'Même séance' },
      [XP]: 40,
    });

    dev.online.value = true;
    const a = await open(dev, U1);
    await a.sync({ ignoreBackoff: true });
    expect(await a.guestDataSummary()).toEqual({ count: 3, decision: null });
    await a.importGuestData();
    await a.flushPendingWrites({ ignoreBackoff: true });

    const live = server.live(U1);
    expect(sessionKeys(live)).toEqual(
      [SESSION('appareil'), SESSION('cloud'), SESSION('commune'), SESSION('invite')].sort(),
    );
    expect(live[SESSION('commune')]).toEqual({ name: 'Même séance' }); // pas de copie
    expect(live[XP]).toBe(240); // somme
    expect(await a.pendingCount()).toBe(0);
    expect(await a.guestDataSummary()).toEqual({ count: 3, decision: 'linked' });
  });

  it('saisies invité APRÈS la liaison : de nouveau proposées, seul le nouveau est ajouté', async () => {
    const server = new FakeSyncServer();
    server.seed(U1, XP, 200);
    const dev = createDevice(server);
    await guestWrites(dev, { [SESSION('g1')]: { name: 'Invité 1' }, [XP]: 40 });
    const a = await open(dev, U1);
    await a.sync();
    await a.importGuestData();
    await a.flushPendingWrites();
    expect(server.live(U1)[XP]).toBe(240);

    // Plus tard, l'appareil repasse en invité (ancienne version, déconnexion) : nouvelles saisies.
    await guestWrites(dev, { [SESSION('g2')]: { name: 'Invité 2' }, [XP]: 70 });
    expect(await a.guestDataSummary()).toEqual({ count: 2, decision: null }); // g2 + XP
    await a.importGuestData();
    await a.flushPendingWrites();

    const live = server.live(U1);
    expect(live[XP]).toBe(270); // +30 seulement (pas une seconde somme de 70)
    expect(sessionKeys(live)).toEqual([SESSION('g1'), SESSION('g2')]); // g1 pas en double
    expect((await a.guestDataSummary()).decision).toBe('linked');
  });

  it('refus puis nouvelles saisies invité : seules les nouvelles sont proposées et ajoutées', async () => {
    const server = new FakeSyncServer();
    const dev = createDevice(server);
    await guestWrites(dev, { [SESSION('old')]: { name: 'Refusée' }, [XP]: 30 });
    const a = await open(dev, U1);
    await a.sync();
    await a.declineGuestData();
    expect(await a.guestDataSummary()).toEqual({ count: 2, decision: 'declined' });

    await guestWrites(dev, { [SESSION('new')]: { name: 'Nouvelle' } });
    expect(await a.guestDataSummary()).toEqual({ count: 1, decision: null });
    await a.importGuestData();
    await a.flushPendingWrites();
    const live = server.live(U1);
    expect(sessionKeys(live)).toEqual([SESSION('new')]);
    expect(live[XP]).toBeUndefined(); // refusée, inchangée : pas ajoutée
  });

  it('démo sur l’appareil : rien n’est proposé au compte, et rien n’y entre', async () => {
    const server = new FakeSyncServer();
    server.seed(U1, XP, 200);
    const dev = createDevice(server);
    await guestWrites(dev, {
      [SESSION('demo-2026-12-01')]: { name: 'Fictive' },
      [XP]: 3000,
      [STORAGE_KEYS.XP_EARNED('2026-12-16')]: 40,
      [STORAGE_KEYS.TRAINING_EXERCISES]: [{ id: 'bp' }],
      [STORAGE_KEYS.COACH_HISTORY]: [],
      [STORAGE_KEYS.DEMO_MANIFEST]: [SESSION('demo-2026-12-01'), XP, STORAGE_KEYS.XP_EARNED_PREFIX],
    });
    const a = await open(dev, U1);
    await a.sync();
    expect(await a.guestDataSummary()).toEqual({ count: 0, decision: null });

    // Une vraie séance faite pendant la démo : elle seule est proposée, puis ajoutée.
    await guestWrites(dev, { [SESSION('vraie')]: { name: 'Vraie' } });
    expect(await a.guestDataSummary()).toEqual({ count: 1, decision: null });
    await a.importGuestData();
    await a.flushPendingWrites();
    const live = server.live(U1);
    expect(sessionKeys(live)).toEqual([SESSION('vraie')]);
    expect(live[XP]).toBe(200); // pas l'XP fictive
    expect(live[STORAGE_KEYS.XP_EARNED('2026-12-16')]).toBeUndefined();
    expect(live[STORAGE_KEYS.DEMO_MANIFEST]).toBeUndefined();
  });

  it('app ouverte sans rien saisir : rien à proposer', async () => {
    const dev = createDevice(new FakeSyncServer());
    await guestWrites(dev, {
      [STORAGE_KEYS.TRAINING_EXERCISES]: [{ id: 'bp' }],
      [STORAGE_KEYS.VITALITE_LAST_RESET]: '2026-12-16',
      [STORAGE_KEYS.COACH_HISTORY]: [],
    });
    const a = await open(dev, U1);
    await a.sync();
    expect(await a.guestDataSummary()).toEqual({ count: 0, decision: null });
  });

  it('décision prise pour un AUTRE compte : tout est proposé à ce compte', async () => {
    const server = new FakeSyncServer();
    const dev = createDevice(server);
    await guestWrites(dev, { [SESSION('g')]: { name: 'Invité' } });
    const other = await open(dev, 'user-2');
    await other.sync();
    await other.importGuestData();
    other.dispose();
    const a = await open(dev, U1);
    await a.sync();
    expect(await a.guestDataSummary()).toEqual({ count: 1, decision: null });
  });
});
