/**
 * Store auth : session disparue sans déconnexion volontaire (docs/architecture/sync.md § 4.12).
 * Le compte de l'appareil est gardé (pas de mode invité), le bandeau « Session expirée » est
 * affiché, la reconnexion relance la synchro ou change de base (autre compte).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@kinetic/adapters-web', () => ({
  supabase: {
    auth: {
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
  getAuthUser: vi.fn().mockResolvedValue(null),
  getLocalSessionUser: vi.fn().mockReturnValue(null),
  signInWithEmail: vi.fn(),
  signInWithGitHub: vi.fn(),
  signInWithGoogle: vi.fn(),
  signOut: vi.fn().mockResolvedValue(undefined),
  closeAllLocalDatabases: vi.fn().mockResolvedValue(undefined),
  authRateLimiter: {
    canSendMagicLink: vi.fn().mockReturnValue(true),
    getWaitTimeMs: vi.fn().mockReturnValue(0),
    recordMagicLink: vi.fn(),
    canOAuth: vi.fn().mockReturnValue(true),
    recordOAuth: vi.fn(),
  },
  callbackUrl: vi.fn().mockReturnValue('https://example.com/callback'),
}));

vi.mock('../../apps/web/src/deps.js', () => ({
  flushAndResetDeps: vi.fn().mockResolvedValue(undefined),
  resetDeps: vi.fn(),
  pendingAfterFlush: vi.fn().mockResolvedValue(0),
}));

import { STORAGE_KEYS } from '@kinetic/core';
import { authStore } from '../../apps/web/src/stores/auth.js';
import { getLocalSessionUser, supabase } from '@kinetic/adapters-web';
import { flushAndResetDeps } from '../../apps/web/src/deps.js';
import { readDeviceAccount } from '../../apps/web/src/lib/device-account';

const ALICE = { id: 'u-alice', email: 'alice@kinetic.app', full_name: 'Alice', avatar_url: null };
const sessionOf = (id: string, email: string) => ({ user: { id, email, user_metadata: {} } });

const mem = new Map<string, string>();
const dispatchFn = vi.fn();
type Callback = (event: string, session: unknown) => Promise<void>;
const callback = (): Callback =>
  (supabase as unknown as { auth: { onAuthStateChange: { mock: { calls: Callback[][] } } } }).auth
    .onAuthStateChange.mock.calls[0]![0]!;
const authChangedEvents = () =>
  dispatchFn.mock.calls.filter(([e]) => (e as Event).type === STORAGE_KEYS.EVENT_AUTH_CHANGED);

beforeEach(() => {
  vi.clearAllMocks();
  mem.clear();
  vi.mocked(getLocalSessionUser).mockReturnValue(null);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  });
  vi.stubGlobal('window', {
    dispatchEvent: dispatchFn,
    location: { pathname: '/', search: '', replace: vi.fn() },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('session expirée au démarrage', () => {
  it('compte de l’appareil gardé, bandeau, premier écran sans attendre le réseau', async () => {
    mem.set(STORAGE_KEYS.DEVICE_ACCOUNT, JSON.stringify(ALICE));
    const store = authStore();
    await store.init();
    expect(store.user).toMatchObject({ id: ALICE.id, email: ALICE.email });
    expect(store.isGuest).toBe(false);
    expect(store.sessionExpired).toBe(true);
    expect(store.showSessionExpired).toBe(true);
    expect(store.accountEmail).toBe(ALICE.email);
    expect(dispatchFn).toHaveBeenCalledTimes(1); // auth-ready, une fois
    expect(flushAndResetDeps).not.toHaveBeenCalled();
  });

  it('aucun compte mémorisé (vrai invité) : pas de bandeau', async () => {
    const store = authStore();
    await store.init();
    expect(store.user).toBeNull();
    expect(store.showSessionExpired).toBe(false);
  });

  it('session présente : compte mémorisé pour la suite', async () => {
    vi.mocked(getLocalSessionUser).mockReturnValue(ALICE);
    const store = authStore();
    await store.init();
    expect(readDeviceAccount()).toEqual(ALICE);
    expect(store.sessionExpired).toBe(false);
  });
});

describe('reconnexion', () => {
  it('même compte : bandeau retiré, synchro relancée (EVENT_AUTH_CHANGED)', async () => {
    mem.set(STORAGE_KEYS.DEVICE_ACCOUNT, JSON.stringify(ALICE));
    const store = authStore();
    await store.init();
    await callback()('SIGNED_IN', sessionOf(ALICE.id, ALICE.email));
    expect(store.sessionExpired).toBe(false);
    expect(store.user).toMatchObject({ id: ALICE.id });
    expect(authChangedEvents()).toHaveLength(1);
  });

  it('autre compte : il devient le compte de l’appareil, la base change (EVENT_AUTH_CHANGED)', async () => {
    mem.set(STORAGE_KEYS.DEVICE_ACCOUNT, JSON.stringify(ALICE));
    const store = authStore();
    await store.init();
    await callback()('SIGNED_IN', sessionOf('u-bob', 'bob@kinetic.app'));
    expect(store.user).toMatchObject({ id: 'u-bob' });
    expect(readDeviceAccount()?.id).toBe('u-bob');
    expect(authChangedEvents()).toHaveLength(1);
  });

  it('jeton rafraîchi normalement : aucun événement de changement de compte', async () => {
    vi.mocked(getLocalSessionUser).mockReturnValue(ALICE);
    const store = authStore();
    await store.init();
    await callback()('TOKEN_REFRESHED', sessionOf(ALICE.id, ALICE.email));
    expect(authChangedEvents()).toHaveLength(0);
  });
});

describe('déconnexion', () => {
  it('volontaire : compte oublié, invité, même si un événement de session arrive en retard', async () => {
    vi.mocked(getLocalSessionUser).mockReturnValue(ALICE);
    const store = authStore();
    await store.init();
    await store.logout();
    expect(readDeviceAccount()).toBeNull();
    // INITIAL_SESSION retardé (avant la suppression) puis SIGNED_OUT.
    await callback()('INITIAL_SESSION', sessionOf(ALICE.id, ALICE.email));
    expect(readDeviceAccount()).toBeNull();
    await callback()('SIGNED_OUT', null);
    expect(store.user).toBeNull();
    expect(store.sessionExpired).toBe(false);
    expect(flushAndResetDeps).toHaveBeenCalled();
  });

  it('INITIAL_SESSION null avec la session toujours enregistrée (hors-ligne) : pas de bandeau', async () => {
    vi.mocked(getLocalSessionUser).mockReturnValue(ALICE);
    const store = authStore();
    await store.init();
    await callback()('INITIAL_SESSION', null);
    expect(store.user).toMatchObject({ id: ALICE.id });
    expect(store.sessionExpired).toBe(false);
    expect(flushAndResetDeps).not.toHaveBeenCalled();
  });

  it('involontaire (SIGNED_OUT sans bouton) : compte et base gardés', async () => {
    vi.mocked(getLocalSessionUser).mockReturnValue(ALICE);
    const store = authStore();
    await store.init();
    await callback()('SIGNED_OUT', null);
    expect(store.user).toMatchObject({ id: ALICE.id });
    expect(store.sessionExpired).toBe(true);
    expect(flushAndResetDeps).not.toHaveBeenCalled();
  });
});
