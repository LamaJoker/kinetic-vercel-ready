/**
 * Perte de session au relancement (signalement iPhone, 9.17.2) — avec le VRAI client
 * supabase-js (auth-js 2.x) sur un faux serveur d'authentification, et le vrai store auth.
 *
 * - Cause certaine : l'écouteur onAuthStateChange de l'app attendait `getUser()` ; auth-js
 *   l'appelait en tenant son verrou → blocage définitif du client (échange du code OAuth jamais
 *   terminé, jeton plus jamais rafraîchi, synchro figée). auth-js n'a plus de verrou depuis
 *   (vérifié ci-dessous) ; l'écouteur de l'app n'attend toujours rien d'auth-js.
 * - Jeton refusé (« already used ») : auth-js SUPPRIME la session ; l'app garde le compte de
 *   l'appareil (pas de bascule en invité) et affiche le bandeau « Session expirée ».
 * - Rafraîchissements de la synchro : un seul à la fois, pas de rotation inutile, et sans
 *   délai au retour du réseau.
 */
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

const h = vi.hoisted(() => {
  const mem = new Map<string, string>();
  const calls = { refresh: 0, pkce: 0, user: 0 };
  const mode = { refresh: 'ok' as 'ok' | 'already_used' | 'offline' };
  // Non nul dès l'import du store (GUEST_MODE = client absent) ; remplacé à chaque test.
  const state = { client: {} as unknown };
  /** Appelé à chaque requête refusée faute de réseau. */
  const hooks = { onOffline: (): void => undefined };
  return { mem, calls, mode, state, KEY: 'kinetic-auth', hooks };
});

function jwt(sub: string, exp: number): string {
  const b = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ sub, exp, session_id: 's1', role: 'authenticated' })}.sig`;
}
const USER = {
  id: 'u1',
  email: 'a@kinetic.app',
  aud: 'authenticated',
  app_metadata: {},
  user_metadata: { full_name: 'Alice' },
  created_at: '2026-01-01T00:00:00Z',
};
function session(refresh: string, expiresInSec: number) {
  const exp = Math.floor(Date.now() / 1000) + expiresInSec;
  return {
    access_token: jwt('u1', exp),
    refresh_token: refresh,
    expires_in: expiresInSec,
    expires_at: exp,
    token_type: 'bearer',
    user: USER,
  };
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function fakeFetch(url: string | URL | Request): Promise<Response> {
  const u = String(url);
  if (u.includes('grant_type=refresh_token')) {
    h.calls.refresh++;
    if (h.mode.refresh === 'offline') {
      h.hooks.onOffline();
      throw new TypeError('Load failed');
    }
    if (h.mode.refresh === 'already_used') {
      return json(
        {
          code: 400,
          error_code: 'refresh_token_already_used',
          msg: 'Invalid Refresh Token: Already Used',
        },
        400,
      );
    }
    // Lenteur réseau : laisse le temps à des appels concurrents de se chevaucher.
    await new Promise((r) => setTimeout(r, 20));
    return json(session(`r${h.calls.refresh}`, 3600));
  }
  if (u.includes('grant_type=pkce')) {
    h.calls.pkce++;
    return json(session('r-pkce', 3600));
  }
  if (u.includes('/logout')) {
    if (h.mode.refresh === 'offline') throw new TypeError('Load failed');
    return new Response(null, { status: 204 });
  }
  if (u.endsWith('/user')) {
    h.calls.user++;
    if (h.mode.refresh === 'offline') throw new TypeError('Load failed');
    return json(USER);
  }
  return json({}, 404);
}

let clientEpoch = 0;

async function newClient() {
  const { createClient } = await import('@supabase/supabase-js');
  // Un client d'un test précédent peut réessayer en retard (délai croissant d'auth-js) : il
  // ne doit ni écrire dans la session du test en cours, ni compter dans ses requêtes.
  const mine = ++clientEpoch;
  const live = (): boolean => mine === clientEpoch;
  return createClient('https://kinetic-test.supabase.co', 'eyJ' + 'x'.repeat(40), {
    auth: {
      storage: {
        getItem: (k: string) => (live() ? (h.mem.get(k) ?? null) : null),
        setItem: (k: string, v: string) => void (live() && h.mem.set(k, v)),
        removeItem: (k: string) => void (live() && h.mem.delete(k)),
      },
      storageKey: h.KEY,
      persistSession: true,
      autoRefreshToken: false, // pas de minuterie dans les tests : rafraîchissements explicites
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
    global: {
      fetch: ((url: string) =>
        live() ? fakeFetch(url) : new Promise<Response>(() => undefined)) as typeof fetch,
    },
  });
}

vi.mock('@kinetic/adapters-web', async () => {
  const actual = await vi.importActual<typeof import('../../packages/adapter-web/src/index')>(
    '../../packages/adapter-web/src/index',
  );
  type Client = Awaited<ReturnType<typeof newClient>>;
  const client = (): Client => h.state.client as Client;
  return {
    ...actual,
    get supabase() {
      return h.state.client;
    },
    getLocalSessionUser: () =>
      actual.getLocalSessionUser({ getItem: (k) => h.mem.get(k) ?? null }, h.KEY),
    getAuthUser: async () => {
      const { data, error } = await client().auth.getUser();
      if (error || !data.user) return null;
      return {
        id: data.user.id,
        email: data.user.email ?? null,
        avatar_url: null,
        full_name: null,
      };
    },
    signOut: () =>
      actual.signOut(
        client() as never,
        {
          removeItem: (k) => void h.mem.delete(k),
          key: (i) => [...h.mem.keys()][i] ?? null,
          get length() {
            return h.mem.size;
          },
        },
        h.KEY,
      ),
  };
});

vi.mock('../../apps/web/src/deps.js', () => ({
  flushAndResetDeps: vi.fn().mockResolvedValue(undefined),
  resetDeps: vi.fn(),
  pendingAfterFlush: vi.fn().mockResolvedValue(0),
}));

import { SupabaseSyncRemote } from '../../packages/adapter-web/src/supabase/SupabaseSyncRemote';
import { forgetRefreshFailure } from '../../packages/adapter-web/src/supabase/auth';
import { authStore } from '../../apps/web/src/stores/auth.js';
import { flushAndResetDeps } from '../../apps/web/src/deps.js';
import {
  deviceOwnerId,
  readDeviceAccount,
  rememberDeviceAccount,
} from '../../apps/web/src/lib/device-account';

type Client = Awaited<ReturnType<typeof newClient>>;
const client = (): Client => h.state.client as Client;

/** Attend une condition (opérations auth-js non attendues par `initialize()`). */
async function until(cond: () => boolean, ms = 1000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('condition jamais remplie');
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** Résout la promesse, ou 'BLOQUÉ' si elle ne se termine pas. */
function settle<T>(p: Promise<T>, ms = 1000): Promise<T | 'BLOQUÉ'> {
  return Promise.race([p, new Promise<'BLOQUÉ'>((r) => setTimeout(() => r('BLOQUÉ'), ms))]);
}

const device = new Map<string, string>();
const deviceStore = {
  getItem: (k: string) => device.get(k) ?? null,
  setItem: (k: string, v: string) => void device.set(k, v),
  removeItem: (k: string) => void device.delete(k),
};

beforeEach(async () => {
  clientEpoch++;
  h.mem.clear();
  device.clear();
  h.calls.refresh = 0;
  h.calls.pkce = 0;
  h.calls.user = 0;
  h.mode.refresh = 'ok';
  h.hooks.onOffline = () => undefined;
  vi.mocked(flushAndResetDeps).mockClear();
  vi.stubGlobal('localStorage', deviceStore);
  vi.stubGlobal('window', { dispatchEvent: vi.fn(), location: { pathname: '/', search: '' } });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function bootWith(stored: ReturnType<typeof session> | null) {
  if (stored) h.mem.set(h.KEY, JSON.stringify(stored));
  h.state.client = await newClient();
  await client().auth.initialize();
}

describe('jamais d’appel auth attendu dans l’écouteur', () => {
  it('ancienne cause : un écouteur qui attend getUser() ne bloque plus le client', async () => {
    // Jusqu'à auth-js 2.106 : 'BLOQUÉ'. Si ce test échoue après une mise à jour, le verrou est revenu.
    await bootWith(session('r0', 3600));
    let answered = false;
    client().auth.onAuthStateChange(async (event) => {
      if (event !== 'TOKEN_REFRESHED') return;
      await client().auth.getUser();
      answered = true;
    });
    expect(await settle(client().auth.refreshSession())).not.toBe('BLOQUÉ');
    expect(answered).toBe(true);
  });

  it('écouteur de l’app : rafraîchissement terminé, client toujours utilisable', async () => {
    await bootWith(session('r0', 3600));
    rememberDeviceAccount({ id: 'u1', email: null, full_name: null, avatar_url: null });
    const store = authStore();
    await store.init();
    const r = await settle(client().auth.refreshSession());
    expect(r).not.toBe('BLOQUÉ');
    expect(await settle(client().auth.getSession())).not.toBe('BLOQUÉ');
    expect(store.user).toMatchObject({ id: 'u1' });
    expect(store.sessionExpired).toBe(false);
  });

  it('connexion OAuth (échange du code) : se termine, compte de l’appareil mémorisé', async () => {
    await bootWith(null);
    const store = authStore();
    await store.init();
    h.mem.set(`${h.KEY}-code-verifier`, JSON.stringify('verifier-xyz')); // posé par signInWithOAuth
    const r = await settle(client().auth.exchangeCodeForSession('code-1'));
    expect(r).not.toBe('BLOQUÉ');
    expect(h.calls.pkce).toBe(1);
    expect(store.user).toMatchObject({ id: 'u1' });
    expect(readDeviceAccount()?.id).toBe('u1');
  });
});

describe('jeton refusé au relancement', () => {
  it('« already used » : session supprimée par auth-js, l’app GARDE le compte (pas d’invité)', async () => {
    rememberDeviceAccount({ id: 'u1', email: 'a@kinetic.app', full_name: null, avatar_url: null });
    h.mode.refresh = 'already_used';
    await bootWith(session('r-stale', -60)); // jeton expiré : rafraîchi au démarrage
    await until(() => !h.mem.has(h.KEY)); // auth-js supprime la session
    expect(h.calls.refresh).toBe(1);
    const store = authStore();
    await store.init();
    expect(store.user).toMatchObject({ id: 'u1', email: 'a@kinetic.app' });
    expect(store.isGuest).toBe(false);
    expect(store.sessionExpired).toBe(true);
    expect(store.showSessionExpired).toBe(true);
    expect(flushAndResetDeps).not.toHaveBeenCalled();
    // Base ouverte (deps.ts) : celle du compte, pas l'invité.
    expect(deviceOwnerId(null)).toBe('u1');
  });

  it('renouvellement refusé, jeton d’accès encore valable : session gardée, rien à refaire', async () => {
    // Jusqu'à auth-js 2.106, la session était supprimée ici, avec jusqu'à une heure d'avance.
    await bootWith(session('r0', 3600));
    const store = authStore();
    await store.init();
    h.mode.refresh = 'already_used';
    await settle(client().auth.refreshSession());
    expect(h.calls.refresh).toBe(1);
    expect(h.mem.has(h.KEY)).toBe(true);
    expect(store.user).toMatchObject({ id: 'u1' });
    expect(store.sessionExpired).toBe(false);
    const { data } = await client().auth.getSession();
    expect(data.session?.user.id).toBe('u1');
  });

  it('session refusée PENDANT l’utilisation (SIGNED_OUT) : compte gardé, base non réinitialisée', async () => {
    await bootWith(session('r0', 3600));
    const store = authStore();
    await store.init();
    expect(store.sessionExpired).toBe(false);
    h.mem.set(h.KEY, JSON.stringify(session('r0', -60))); // l'heure est passée : jeton d'accès expiré
    h.mode.refresh = 'already_used';
    await settle(client().auth.refreshSession());
    await until(() => !h.mem.has(h.KEY));
    expect(store.user).toMatchObject({ id: 'u1' });
    expect(store.sessionExpired).toBe(true);
    expect(flushAndResetDeps).not.toHaveBeenCalled();
  });

  it('réseau coupé au démarrage : erreur réessayable, session conservée', async () => {
    h.mode.refresh = 'offline';
    await bootWith(session('r0', -60));
    await until(() => h.calls.refresh > 0);
    await new Promise((r) => setTimeout(r, 50));
    expect(h.mem.has(h.KEY)).toBe(true);
  });

  it('hors-ligne au relancement, jeton d’accès expiré : PAS de « session expirée »', async () => {
    // auth-js réessaie un rafraîchissement réseau pendant ~30 s : l'horloge avance à chaque
    // échec pour arrêter les nouveaux essais (le résultat est le même, sans attendre).
    const realNow = Date.now.bind(Date);
    let offset = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset);
    onTestFinished(() => clock.mockRestore());
    h.hooks.onOffline = () => {
      offset += 31_000;
    };
    rememberDeviceAccount({ id: 'u1', email: 'a@kinetic.app', full_name: null, avatar_url: null });
    h.mode.refresh = 'offline';
    await bootWith(session('r0', -60));
    const store = authStore();
    await store.init();
    // INITIAL_SESSION est émis à l'abonnement : getSession échoue (réseau) → session `null`.
    await new Promise((r) => setTimeout(r, 50));
    expect(h.mem.has(h.KEY)).toBe(true); // session intacte
    expect(store.user).toMatchObject({ id: 'u1' });
    expect(store.sessionExpired).toBe(false);
    expect(store.showSessionExpired).toBe(false);
  });

  it('déconnexion volontaire : compte oublié, mode invité', async () => {
    await bootWith(session('r0', 3600));
    const store = authStore();
    await store.init();
    expect(readDeviceAccount()?.id).toBe('u1');
    window.location = { pathname: '/', search: '', replace: vi.fn() } as never;
    await store.logout();
    expect(readDeviceAccount()).toBeNull();
    expect(store.user).toBeNull();
    expect(store.sessionExpired).toBe(false);
    expect(flushAndResetDeps).toHaveBeenCalled();
  });
});

describe('déconnexion volontaire hors-ligne', () => {
  it('serveur injoignable : la session est quand même supprimée de l’appareil', async () => {
    await bootWith(session('r0', 3600));
    const store = authStore();
    await store.init();
    window.location = { pathname: '/', search: '', replace: vi.fn() } as never;
    // Connexion commencée puis abandonnée : auth-js range le vérificateur sous trois noms.
    await client().auth.signInWithOAuth({
      provider: 'google',
      options: { skipBrowserRedirect: true },
    });
    const left = (): string[] => [...h.mem.keys()].filter((k) => k.startsWith(h.KEY));
    expect(left().length).toBe(4); // la session et ces trois noms
    h.mem.set('kinetic:theme-mode', 'dark');
    h.mode.refresh = 'offline';
    await store.logout();
    // Sinon : compte oublié mais session gardée → au rechargement, l'app est de nouveau
    // connectée (la déconnexion demandée n'a pas eu lieu).
    expect(left()).toEqual([]);
    expect(h.mem.get('kinetic:theme-mode')).toBe('dark'); // le reste n'est pas touché
    expect(readDeviceAccount()).toBeNull();
    expect(store.user).toBeNull();
  });
});

describe('synchro : un seul rafraîchissement à la fois', () => {
  it('appels concurrents (push, pull, deux instances) : une seule requête au serveur', async () => {
    await bootWith(session('r0', 3600));
    const a = new SupabaseSyncRemote(client() as never, 'u1', () => 'u1');
    const b = new SupabaseSyncRemote(client() as never, 'u1', () => 'u1');
    const results = await Promise.all([a.refreshSession(), b.refreshSession(), a.refreshSession()]);
    expect(results).toEqual([true, true, true]);
    expect(h.calls.refresh).toBe(1);
    // Rafraîchi à l'instant : un nouveau 401 ne refait pas de rotation.
    expect(await b.refreshSession()).toBe(true);
    expect(h.calls.refresh).toBe(1);
    // Le jeton enregistré est le dernier émis par le serveur.
    expect(JSON.parse(h.mem.get(h.KEY) ?? '{}').refresh_token).toBe('r1');
  });

  it('retour du réseau : jeton renouvelé tout de suite, sans la minute de pause d’auth-js', async () => {
    const realNow = Date.now.bind(Date);
    let offset = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset);
    onTestFinished(() => clock.mockRestore());
    h.hooks.onOffline = () => {
      offset += 31_000; // fin des essais d'auth-js (~30 s), sans attendre
    };
    h.mode.refresh = 'offline';
    await bootWith(session('r0', -60)); // en salle, sans réseau, jeton d'accès expiré
    const remote = new SupabaseSyncRemote(client() as never, 'u1', () => 'u1');
    expect(await remote.refreshSession()).toBe(false);
    const tries = h.calls.refresh;
    h.mode.refresh = 'ok'; // le réseau revient
    // Ce que ferait auth-js seul : l'échec retenu est rendu sans même demander au serveur.
    expect(await remote.refreshSession()).toBe(false);
    expect(h.calls.refresh).toBe(tries);
    forgetRefreshFailure(client() as never);
    expect(await remote.refreshSession()).toBe(true);
    expect(h.calls.refresh).toBeGreaterThan(tries);
  });

  it('cet oubli est branché sur l’événement `online`, avant l’écouteur de la synchro', async () => {
    const page = Object.assign(new EventTarget(), { location: { origin: 'https://k.test' } });
    vi.stubGlobal('window', page);
    vi.stubEnv('VITE_SUPABASE_URL', 'https://kinetic-test.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'eyJ' + 'x'.repeat(40));
    onTestFinished(() => void vi.unstubAllEnvs());
    vi.resetModules();
    const { supabase } = await import('../../packages/adapter-web/src/supabase/auth');
    const auth = supabase!.auth as unknown as { lastRefreshFailure: unknown };
    onTestFinished(() => supabase!.auth.stopAutoRefresh());
    let seenBySync: unknown = 'jamais appelé';
    page.addEventListener('online', () => (seenBySync = auth.lastRefreshFailure));
    auth.lastRefreshFailure = { refreshToken: 'r0', result: {}, expiresAt: Infinity };
    page.dispatchEvent(new Event('online'));
    expect(seenBySync).toBeNull();
  });

  it('autre compte sur le client : refusé sans appel réseau', async () => {
    await bootWith(session('r0', 3600));
    const other = new SupabaseSyncRemote(client() as never, 'u2', () => 'u1');
    expect(await other.refreshSession()).toBe(false);
    expect(h.calls.refresh).toBe(0);
  });
});
