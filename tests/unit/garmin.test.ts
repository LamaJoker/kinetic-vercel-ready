/**
 * API Personal Garmin, côté app (lib/garmin/client.ts, lib/garmin/sync.ts, lib/device-health,
 * components/garmin-connect.ts) : échange de la clé, jeton en mémoire, nouvel échange sur un
 * 401, codes d'erreur, web sans appel, clé jamais journalisée ni écrite ailleurs que dans
 * GARMIN_KEY, synchro partielle, une seule écriture groupée, rappel d'expiration, garde
 * de 2 h. HTTP natif SIMULÉ (`CapacitorHttp.request`) : réponses synthétiques
 * (tests/fixtures/garmin), aucune vraie clé, aucun vrai jeton, aucun appel réseau.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { StorageWrite } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs';

const http = vi.hoisted(() => ({ request: vi.fn() }));
const platform = { native: true, name: 'android' };
vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => platform.native,
    getPlatform: () => platform.name,
    isPluginAvailable: () => true,
  },
  CapacitorHttp: http,
  registerPlugin: () => ({}),
}));

class Storage extends InMemoryStorage {
  batches: StorageWrite[][] = [];
  async setMany(writes: readonly StorageWrite[]): Promise<void> {
    this.batches.push([...writes]);
    for (const w of writes) {
      if (w.remove) await this.remove(w.key);
      else await this.set(w.key, w.value);
    }
  }
}
let storage = new Storage();
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));

import { GARMIN_API_BASE, GARMIN_TOKEN_PATH, STORAGE_KEYS } from '@kinetic/core';
import {
  GarminError,
  exchangeGarminKey,
  forgetGarminToken,
  garminAvailable,
  garminGet,
} from '../../apps/web/src/lib/garmin/client.js';
import {
  deleteGarminKey,
  garminExpiry,
  garminProfileState,
  garminSync,
  readGarminKey,
  readGarminState,
  saveGarminKey,
} from '../../apps/web/src/lib/garmin/sync.js';
import { deviceHealthSync } from '../../apps/web/src/lib/device-health.js';
import {
  DEVICE_HEALTH_GAP_MS,
  deviceHealthDue,
  garminDue,
} from '../../apps/web/src/lib/device-health-gate.js';
import { garminConnect } from '../../apps/web/src/components/garmin-connect.js';
import { snapshotStorage } from '../../apps/web/src/lib/backup.js';
import capacitorConfig from '../../apps/web/capacitor.config.js';

const NOW = new Date(2026, 11, 7, 20, 0);
/** Clé et jeton INVENTÉS (formes seulement). */
const KEY = `${'k3Y.a_B-c/'.repeat(13)}xyz`;
const JWT = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJlLWludmVudGVl';
const JWT2 = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJ0ZXN0MiJ9.c2lnbmF0dXJlLWludmVudGVlMg';
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(__dirname, '../fixtures/garmin', `${name}.json`), 'utf8'));

const local = new Map<string, string>();
const events: Array<{ type: string; detail?: unknown }> = [];
const win = {
  location: { pathname: '/' },
  dispatchEvent: (e: { type: string; detail?: unknown }) => void events.push(e),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  confirm: vi.fn(() => true),
  Alpine: { store: () => ({ syncHealth: vi.fn(async () => undefined) }) },
};
const toasts = () =>
  events
    .filter((e) => e.type === STORAGE_KEYS.EVENT_NOTIFY)
    .map((e) => e.detail as { kind: string; message: string });
/** Tout ce qui est passé à console.* pendant un test. */
const logged: unknown[] = [];

type Req = { method: string; url: string; headers: Record<string, string> };
const calls = (): Req[] => http.request.mock.calls.map(([r]) => r as Req);
const paths = () => calls().map((r) => r.url.replace(GARMIN_API_BASE, '').split('?')[0]);

/** Serveur Garmin simulé : `override(chemin)` renvoie une réponse pour remplacer la normale. */
function fakeGarmin(
  override?: (path: string, r: Req) => { status: number; data?: unknown } | void,
) {
  http.request.mockImplementation(async (r: Req) => {
    const path = r.url.replace(GARMIN_API_BASE, '');
    const o = override?.(path, r);
    if (o) return { headers: {}, url: r.url, ...o };
    if (path === GARMIN_TOKEN_PATH)
      return r.headers.Authorization === `ApiKey ${KEY}`
        ? { status: 200, data: `${JWT}\n`, headers: {}, url: r.url }
        : { status: 401, data: '', headers: {}, url: r.url };
    if (r.headers.Authorization !== `Bearer ${JWT}`) return { status: 401, data: '' };
    const data = path.startsWith('/usersummary-service/v2/dailysummaries')
      ? fixture('dailysummaries')
      : path.startsWith('/sleep-service/')
        ? fixture('sleep')
        : path.startsWith('/hrv-service/')
          ? JSON.stringify(fixture('hrv')) // texte JSON : relu
          : path.startsWith('/activitylist-service/')
            ? fixture('activities')
            : path.startsWith('/weight-service/')
              ? fixture('weights')
              : { heartRateValues: [] };
    return { status: 200, data, headers: {}, url: r.url };
  });
}

beforeEach(async () => {
  storage = new Storage();
  local.clear();
  events.length = 0;
  logged.length = 0;
  platform.native = true;
  platform.name = 'android';
  http.request.mockReset();
  forgetGarminToken();
  win.confirm.mockReturnValue(true);
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.stubGlobal('window', win);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => local.get(k) ?? null,
    setItem: (k: string, v: string) => void local.set(k, String(v)),
    removeItem: (k: string) => void local.delete(k),
  });
  vi.stubGlobal(
    'CustomEvent',
    class {
      constructor(
        public type: string,
        init?: { detail?: unknown },
      ) {
        this.detail = init?.detail;
      }
      detail: unknown;
    },
  );
  for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, m).mockImplementation((...args: unknown[]) => void logged.push(...args));
  await storage.set(STORAGE_KEYS.USER_PROFILE, { name: 'Test' });
});

afterEach(() => {
  // Jamais la clé ni le jeton dans un journal, ni ailleurs que dans GARMIN_KEY.
  const text = JSON.stringify(logged.map((a) => (a instanceof Error ? a.message : a)));
  expect(text).not.toContain(KEY);
  expect(text).not.toContain(JWT);
  for (const [k, v] of local) {
    if (k !== STORAGE_KEYS.GARMIN_KEY) expect(v).not.toContain(KEY);
    expect(v).not.toContain(JWT);
  }
  expect(JSON.stringify(storage.snapshot())).not.toContain(KEY);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('client : échange de la clé et lectures', () => {
  it('échange : POST avec « ApiKey », jeton en texte brut gardé en mémoire', async () => {
    fakeGarmin();
    expect(await exchangeGarminKey(KEY)).toBe(JWT);
    expect(calls()[0]).toMatchObject({
      method: 'POST',
      url: GARMIN_API_BASE + GARMIN_TOKEN_PATH,
      headers: { Authorization: `ApiKey ${KEY}` },
    });
    await garminGet('/hrv-service/hrv/daily/2026-12-01/2026-12-07', KEY);
    await garminGet('/hrv-service/hrv/daily/2026-12-01/2026-12-07', KEY);
    // Un seul échange pour deux lectures.
    expect(calls().filter((r) => r.method === 'POST')).toHaveLength(1);
    expect(calls()[1]!.headers.Authorization).toBe(`Bearer ${JWT}`);
  });

  it('corps qui n’est pas un JWT, 401 à l’échange, 429, 500, réseau : codes', async () => {
    const code = async (p: Promise<unknown>) => {
      try {
        await p;
        return 'ok';
      } catch (e) {
        return e instanceof GarminError ? e.code : 'autre';
      }
    };
    fakeGarmin((p) => (p === GARMIN_TOKEN_PATH ? { status: 200, data: '{"a":1}' } : undefined));
    expect(await code(exchangeGarminKey(KEY))).toBe('http');
    fakeGarmin();
    expect(await code(exchangeGarminKey('autre-clé-inventée'))).toBe('key');
    fakeGarmin((p) => (p === GARMIN_TOKEN_PATH ? { status: 429 } : undefined));
    expect(await code(exchangeGarminKey(KEY))).toBe('rate');
    fakeGarmin((p) => (p === GARMIN_TOKEN_PATH ? { status: 500 } : undefined));
    expect(await code(exchangeGarminKey(KEY))).toBe('http');
    // Clé tronquée ou inconnue : tout refus 4xx à l'échange (sauf 429) = clé refusée.
    for (const status of [400, 403, 404]) {
      fakeGarmin((p) => (p === GARMIN_TOKEN_PATH ? { status } : undefined));
      expect(await code(exchangeGarminKey(KEY))).toBe('key');
    }
    http.request.mockRejectedValue(new Error(`timeout ${KEY}`));
    expect(await code(exchangeGarminKey(KEY))).toBe('network');
    fakeGarmin((p) => (p.startsWith('/hrv') ? { status: 200, data: 'pas du json' } : undefined));
    expect(await code(garminGet('/hrv-service/x', KEY))).toBe('http');
    expect(await code(garminGet('https://ailleurs.example/x', KEY))).toBe('http');
  });

  it('GET 401 : un seul nouvel échange puis la requête rejouée ; 2e 401 → « key »', async () => {
    let refused = 1;
    fakeGarmin((p, r) => {
      if (p.startsWith('/hrv') && refused > 0 && r.headers.Authorization === `Bearer ${JWT}`) {
        refused--;
        return { status: 401 };
      }
    });
    await expect(garminGet('/hrv-service/hrv/daily/a/b', KEY)).resolves.toMatchObject({
      hrvSummaries: expect.any(Array),
    });
    expect(calls().map((r) => r.method)).toEqual(['POST', 'GET', 'POST', 'GET']);
    http.request.mockClear();
    refused = 10;
    await expect(garminGet('/hrv-service/hrv/daily/a/b', KEY)).rejects.toMatchObject({
      code: 'key',
    });
    expect(calls().map((r) => r.method)).toEqual(['GET', 'POST', 'GET']);
  });

  it('GET 403 : échec de ce point d’accès seulement (« http »), sans nouvel échange', async () => {
    fakeGarmin((p) => (p.startsWith('/weight') ? { status: 403 } : undefined));
    await expect(garminGet('/weight-service/weight/range/a/b', KEY)).rejects.toMatchObject({
      code: 'http',
    });
    expect(calls().map((r) => r.method)).toEqual(['POST', 'GET']);
  });

  it('pont natif muet : la clé et le jeton ne partent jamais dans logcat (build debug)', () => {
    // Capacitor journalise sinon chaque appel natif (en-têtes) et chaque réponse en debug.
    expect(capacitorConfig.loggingBehavior).toBe('none');
  });

  it('web : aucun appel', async () => {
    platform.native = false;
    fakeGarmin();
    expect(garminAvailable()).toBe(false);
    await expect(exchangeGarminKey(KEY)).rejects.toMatchObject({ code: 'network' });
    expect(await saveGarminKey(KEY, '')).toBe('network');
    expect(http.request).not.toHaveBeenCalled();
  });
});

describe('clé : enregistrement, suppression, sauvegardes', () => {
  it('clé refusée ou illisible : rien n’est gardé ; clé valide : gardée sans espaces', async () => {
    fakeGarmin();
    expect(await saveGarminKey('trop courte', '')).toBe('invalid');
    expect(await saveGarminKey(`${KEY.slice(0, 50)}zzz${KEY.slice(53)}`, '')).toBe('key');
    expect(local.has(STORAGE_KEYS.GARMIN_KEY)).toBe(false);
    expect(await saveGarminKey(` ${KEY.slice(0, 70)}\n${KEY.slice(70)} `, '2027-03-12')).toBe('ok');
    expect(readGarminKey()).toBe(KEY);
    expect(local.get(STORAGE_KEYS.GARMIN_KEY_EXPIRES)).toBe('2027-03-12');
    deleteGarminKey();
    expect([...local.keys()].filter((k) => k.startsWith('kinetic:garmin:'))).toEqual([]);
  });

  it('Garmin ne répond pas : clé gardée (nouvel essai plus tard)', async () => {
    http.request.mockRejectedValue(new Error('offline'));
    expect(await saveGarminKey(KEY, 'pas une date')).toBe('network');
    expect(readGarminKey()).toBe(KEY);
    expect(local.has(STORAGE_KEYS.GARMIN_KEY_EXPIRES)).toBe(false);
  });

  it('jamais synchronisée, sauvegardée ni exportée (hors StoragePort)', async () => {
    fakeGarmin();
    await saveGarminKey(KEY, '2027-03-12');
    await garminSync(NOW, { manual: true });
    const snap = await snapshotStorage(storage);
    expect(JSON.stringify(snap)).not.toContain(KEY);
    expect(Object.keys(snap).some((k) => k.startsWith('kinetic:garmin:'))).toBe(false);
    const { SYNC_MERGE_RULES } = await import('@kinetic/core');
    expect(JSON.stringify(SYNC_MERGE_RULES)).not.toContain('kinetic:garmin');
  });
});

describe('synchro', () => {
  beforeEach(() => {
    local.set(STORAGE_KEYS.GARMIN_KEY, KEY);
  });

  it('lit les 5 points d’accès, une seule écriture, événement ; 2e passage : rien de nouveau', async () => {
    fakeGarmin();
    const changes = await garminSync(NOW, { manual: true });
    expect(changes).toBeGreaterThan(0);
    expect(paths()).toEqual([
      GARMIN_TOKEN_PATH,
      '/usersummary-service/v2/dailysummaries',
      '/sleep-service/sleep/dailySleepSummariesByDate',
      '/hrv-service/hrv/daily/2026-11-10/2026-12-07',
      '/activitylist-service/activities/search/activities',
      '/weight-service/weight/range/2026-11-10/2026-12-07',
    ]);
    expect(calls()[4]!.url).toContain('limit=50');
    expect(storage.batches).toHaveLength(1);
    const days = (await storage.get(STORAGE_KEYS.HEALTH_DAYS)) as Record<string, object>;
    expect(days['2026-12-07']).toMatchObject({ bb: 81, stress: 27, rhr: 52, by: 'garmin' });
    expect(events.some((e) => e.type === STORAGE_KEYS.EVENT_HEALTH_IMPORTED)).toBe(true);
    expect(toasts()[0]!.message).toMatch(/^Garmin synchronisé : /);
    expect(readGarminState()).toMatchObject({ lastSync: NOW.toISOString(), error: null });

    http.request.mockClear();
    events.length = 0;
    expect(await garminSync(new Date(NOW.getTime() + 60_000), { manual: true })).toBe(0);
    expect(storage.batches).toHaveLength(1);
    // Ensuite : jours depuis la dernière synchro − 2, 20 activités.
    expect(calls().find((r) => r.url.includes('/hrv-service/'))!.url).toContain(
      '/2026-12-05/2026-12-07',
    );
    expect(calls().find((r) => r.url.includes('/activitylist-'))!.url).toContain('limit=20');
    expect(toasts()[0]!.message).toBe('Déjà à jour : rien de nouveau chez Garmin');
  });

  it('un point d’accès en échec (500, 403) n’empêche pas les autres ; signalé « partial »', async () => {
    fakeGarmin((p) =>
      p.startsWith('/sleep-service/')
        ? { status: 500 }
        : p.startsWith('/weight-service/')
          ? { status: 403 }
          : undefined,
    );
    expect(await garminSync(NOW, { manual: false })).toBeGreaterThan(0);
    const days = (await storage.get(STORAGE_KEYS.HEALTH_DAYS)) as Record<string, object>;
    expect(days['2026-12-06']).toMatchObject({ steps: 10240 });
    expect(days['2026-12-06']).not.toHaveProperty('sleepMin');
    // Synchro faite (automatique maintenue), mais l'échec reste visible dans le Profil.
    expect(readGarminState()).toMatchObject({ error: 'partial', lastSync: NOW.toISOString() });
    expect(garminProfileState(NOW).error).toBe(
      'Une partie de tes données Garmin n’a pas pu être lue. Kinetic réessaiera.',
    );
    expect(garminDue(new Date(NOW.getTime() + DEVICE_HEALTH_GAP_MS))).toBe(true);
    // Synchro suivante complète : plus d'alerte.
    fakeGarmin();
    await garminSync(new Date(NOW.getTime() + 60_000), { manual: true });
    expect(readGarminState().error).toBeNull();
  });

  it('limite de débit (429) : arrêt au premier refus, rien d’écrit', async () => {
    fakeGarmin((p) => (p.startsWith('/usersummary-') ? { status: 429 } : undefined));
    expect(await garminSync(NOW, { manual: true })).toBeNull();
    expect(paths()).toEqual([GARMIN_TOKEN_PATH, '/usersummary-service/v2/dailysummaries']);
    expect(readGarminState().error).toBe('rate');
    expect(storage.batches).toHaveLength(0);
  });

  it('fin de synchro (réussie ou non) : événement pour le Profil', async () => {
    http.request.mockRejectedValue(new Error('offline'));
    await garminSync(NOW, { manual: false });
    expect(events.filter((e) => e.type === STORAGE_KEYS.EVENT_HEALTH_ATTEMPT)).toHaveLength(1);
    fakeGarmin();
    await garminSync(NOW, { manual: true });
    expect(events.filter((e) => e.type === STORAGE_KEYS.EVENT_HEALTH_ATTEMPT)).toHaveLength(2);
  });

  it('clé refusée en cours de route : arrêt, code « key », plus d’automatique', async () => {
    fakeGarmin((p) => (p === GARMIN_TOKEN_PATH ? { status: 401 } : undefined));
    expect(await garminSync(NOW, { manual: true })).toBeNull();
    expect(storage.batches).toHaveLength(0);
    expect(readGarminState().error).toBe('key');
    const refused =
      'Ta clé Garmin n’est plus valable : crée-en une nouvelle sur connect.garmin.com et colle-la dans Profil › Garmin Connect.';
    expect(toasts()[0]).toEqual({ kind: 'error', message: refused });
    expect(garminProfileState(NOW).error).toBe(refused);
    http.request.mockClear();
    events.length = 0;
    // Ensuite, en automatique : aucun appel, rappel au plus une fois par jour, garde de 2 h.
    const later = new Date(NOW.getTime() + 3 * 3600_000);
    expect(await garminSync(later, { manual: false })).toBeNull();
    expect(await garminSync(later, { manual: false })).toBeNull();
    expect(http.request).not.toHaveBeenCalled();
    expect(toasts()).toEqual([{ kind: 'info', message: refused }]);
    expect(garminDue(later)).toBe(false);
  });

  it('réseau coupé partout : un seul essai, rien d’écrit, code « network »', async () => {
    http.request.mockRejectedValue(new Error('offline'));
    expect(await garminSync(NOW, { manual: false })).toBeNull();
    // Arrêt dès l'échange en échec (pas 5 délais de 15 s).
    expect(http.request).toHaveBeenCalledTimes(1);
    expect(readGarminState()).toMatchObject({ error: 'network', lastAttempt: NOW.toISOString() });
    expect(readGarminState().lastSync).toBeUndefined();
    expect(storage.batches).toHaveLength(0);
  });

  it('clé expirée (date saisie) : aucun appel automatique, rappel une fois par jour', async () => {
    fakeGarmin();
    local.set(STORAGE_KEYS.GARMIN_KEY_EXPIRES, '2026-12-06');
    expect(await garminSync(NOW, { manual: false })).toBeNull();
    expect(await garminSync(NOW, { manual: false })).toBeNull();
    expect(http.request).not.toHaveBeenCalled();
    expect(toasts()).toEqual([
      {
        kind: 'info',
        message:
          'Ta clé Garmin a expiré le 6 décembre : crée-en une nouvelle sur connect.garmin.com et colle-la dans Profil › Garmin Connect.',
      },
    ]);
    // Garde de 2 h : pas de rechargement des modules à chaque retour dans l'app.
    expect(garminDue(NOW)).toBe(false);
    // À la main : essai quand même (date peut-être mal saisie).
    expect(await garminSync(NOW, { manual: true })).toBeGreaterThan(0);
  });

  it('rappel à J−7 : synchro faite, message au plus une fois par jour', async () => {
    fakeGarmin();
    local.set(STORAGE_KEYS.GARMIN_KEY_EXPIRES, '2026-12-12');
    expect(garminExpiry(NOW)!.text).toBe('Ta clé Garmin expire le 12 décembre (dans 5 jours).');
    await garminSync(NOW, { manual: false });
    await garminSync(new Date(NOW.getTime() + 3600_000), { manual: false });
    expect(toasts().filter((t) => t.kind === 'info')).toHaveLength(1);
    expect(http.request).toHaveBeenCalled();
  });

  it('FC d’une séance Kinetic faite sans activité de la montre : FC de la journée', async () => {
    const start = new Date(2026, 11, 7, 10, 0).getTime();
    await storage.set(STORAGE_KEYS.TRAINING_SESSION('s1'), {
      id: 's1',
      startedAt: new Date(start).toISOString(),
      endedAt: new Date(start + 60 * 60_000).toISOString(),
      name: 'Push',
      entries: [],
    });
    const values = Array.from({ length: 30 }, (_, i) => [start + i * 120_000, 120 + (i % 2) * 10]);
    fakeGarmin((p) =>
      p.startsWith('/wellness-service/')
        ? { status: 200, data: { heartRateValues: values } }
        : undefined,
    );
    await garminSync(NOW, { manual: false });
    expect(paths().at(-1)).toBe('/wellness-service/wellness/dailyHeartRate');
    expect(calls().at(-1)!.url).toContain('date=2026-12-07');
    const metrics = (await storage.get(STORAGE_KEYS.HEALTH_SESSION_METRICS)) as Record<
      string,
      object
    >;
    expect(metrics.s1).toMatchObject({ kcal: null, hrAvg: 125, src: 'garmin' });
  });
});

describe('déclenchement automatique', () => {
  it('garde : clé enregistrée (iPhone aussi), au plus toutes les 2 h ; web : jamais', () => {
    platform.name = 'ios';
    expect(deviceHealthDue(NOW)).toBe(false);
    local.set(STORAGE_KEYS.GARMIN_KEY, KEY);
    expect(deviceHealthDue(NOW)).toBe(true);
    local.set(
      STORAGE_KEYS.GARMIN_STATE,
      JSON.stringify({ lastAttempt: new Date(NOW.getTime() - DEVICE_HEALTH_GAP_MS + 60_000) }),
    );
    expect(garminDue(NOW)).toBe(false);
    expect(deviceHealthDue(NOW)).toBe(false);
    local.set(
      STORAGE_KEYS.GARMIN_STATE,
      JSON.stringify({ lastAttempt: new Date(NOW.getTime() + 3600_000) }),
    );
    expect(deviceHealthDue(NOW)).toBe(true);
    platform.native = false;
    expect(deviceHealthDue(NOW)).toBe(false);
  });

  it('jamais pendant une séance ; verrou ; source seule à la main', async () => {
    local.set(STORAGE_KEYS.GARMIN_KEY, KEY);
    fakeGarmin();
    await storage.set(STORAGE_KEYS.TRAINING_ACTIVE_SESSION, { id: 'x' });
    await deviceHealthSync({ manual: false });
    expect(http.request).not.toHaveBeenCalled();
    await storage.remove(STORAGE_KEYS.TRAINING_ACTIVE_SESSION);
    await Promise.all([deviceHealthSync({ manual: false }), deviceHealthSync({ manual: false })]);
    expect(calls().filter((r) => r.url.includes('dailysummaries'))).toHaveLength(1);
    // Moins de 2 h après : rien en automatique, mais « Synchroniser maintenant » passe.
    http.request.mockClear();
    await deviceHealthSync({ manual: false });
    expect(http.request).not.toHaveBeenCalled();
    await deviceHealthSync({ manual: true, only: 'garmin' });
    expect(http.request).toHaveBeenCalled();
    // « Importer maintenant » (Health Connect) ne lance pas Garmin.
    http.request.mockClear();
    await deviceHealthSync({ manual: true, only: 'hc' });
    expect(http.request).not.toHaveBeenCalled();
  });

  it('toucher Garmin pendant un autre import : Garmin lancé juste après (jamais perdu)', async () => {
    local.set(STORAGE_KEYS.GARMIN_KEY, KEY);
    fakeGarmin();
    const hc = deviceHealthSync({ manual: true, only: 'hc' });
    const garmin = deviceHealthSync({ manual: true, only: 'garmin' });
    await Promise.all([hc, garmin]);
    expect(calls().filter((r) => r.url.includes('dailysummaries'))).toHaveLength(1);
    // Double toucher sur le même bouton : un seul passage.
    http.request.mockClear();
    await Promise.all([
      deviceHealthSync({ manual: true, only: 'garmin' }),
      deviceHealthSync({ manual: true, only: 'garmin' }),
    ]);
    expect(calls().filter((r) => r.url.includes('dailysummaries'))).toHaveLength(1);
  });
});

describe('Profil › Garmin Connect', () => {
  it('clé invalide non gardée ; clé valide gardée, champ vidé, synchro lancée', async () => {
    fakeGarmin();
    const c = garminConnect();
    c.init();
    expect(c.hasKey).toBe(false);
    expect(c.askKey).toBe(true);
    // Android : la présentation (gabarit) cite aussi Health Connect.
    expect(c.android).toBe(true);
    c.keyInput = '  ';
    await c.save();
    expect(toasts().at(-1)).toEqual({ kind: 'error', message: 'Colle d’abord ta clé.' });
    expect(http.request).not.toHaveBeenCalled();
    c.keyInput = 'mauvaise';
    await c.save();
    expect(c.keyInput).toBe('');
    expect(c.hasKey).toBe(false);
    expect(toasts().at(-1)).toEqual({
      kind: 'error',
      message: 'Clé illisible : copie-la en entier.',
    });
    c.keyInput = `${KEY.slice(0, 40)}AAA${KEY.slice(43)}`;
    await c.save();
    expect(toasts().at(-1)!.message).toBe(
      'Garmin refuse cette clé. Vérifie que tu l’as copiée en entier.',
    );
    events.length = 0;
    c.keyInput = KEY;
    c.expiresInput = '2026-12-10';
    await c.save();
    expect(c.keyInput).toBe('');
    expect(c.hasKey).toBe(true);
    expect(c.notice).toBe('Ta clé Garmin expire le 10 décembre (dans 3 jours).');
    expect(c.alert).toBe(c.notice);
    expect(c.askKey).toBe(false);
    expect(c.privacy).toMatch(/^Kinetic lit : Body Battery, .*Ta clé reste sur ce téléphone/);
    expect(c.guide).toContain('sinon, cherche « API » dans les paramètres');
    expect(c.guide).toContain('reporte sa date de fin dans « Elle expire le »');
    expect(c.label).toMatch(/^Dernière synchro : aujourd’hui à 20 h 00$/);
    // Un seul message Garmin après l'enregistrement (synchro lancée dans la foulée).
    const garminToasts = toasts().filter((t) => /Garmin/.test(t.message));
    expect(garminToasts).toHaveLength(1);
    expect(garminToasts[0]!.message).toMatch(
      /^Garmin synchronisé : .* · à voir dans Récupération$/,
    );
    expect(storage.batches).toHaveLength(1);
  });

  it('iPhone : présentation sans Health Connect', () => {
    platform.name = 'ios';
    expect(garminConnect().android).toBe(false);
  });

  it('clé refusée ou expirée : champ réaffiché ; « Remplacer la clé » à tout moment', async () => {
    fakeGarmin();
    local.set(STORAGE_KEYS.GARMIN_KEY, KEY);
    local.set(STORAGE_KEYS.GARMIN_STATE, JSON.stringify({ error: 'key' }));
    const c = garminConnect();
    c.init();
    expect(c.hasKey).toBe(true);
    expect(c.askKey).toBe(true);
    local.set(STORAGE_KEYS.GARMIN_STATE, JSON.stringify({}));
    local.set(STORAGE_KEYS.GARMIN_KEY_EXPIRES, '2026-12-01');
    c.refresh();
    expect(c.askKey).toBe(true);
    local.delete(STORAGE_KEYS.GARMIN_KEY_EXPIRES);
    c.refresh();
    expect(c.askKey).toBe(false);
    c.replace();
    expect(c.askKey).toBe(true);
    // Nouvelle clé refusée : l'ancienne reste.
    c.keyInput = `${KEY.slice(0, 40)}AAA${KEY.slice(43)}`;
    await c.save();
    expect(readGarminKey()).toBe(KEY);
    expect(c.askKey).toBe(true);
    c.keyInput = KEY;
    await c.save();
    expect(c.askKey).toBe(false);
    c.destroy();
  });

  it('Profil relu à la fin de chaque synchro, même en échec', () => {
    const c = garminConnect();
    c.init();
    expect(win.addEventListener).toHaveBeenCalledWith(
      STORAGE_KEYS.EVENT_HEALTH_ATTEMPT,
      expect.any(Function),
    );
    c.destroy();
  });

  it('rappel d’expiration et dernière erreur sur une seule ligne', () => {
    local.set(STORAGE_KEYS.GARMIN_KEY, KEY);
    local.set(STORAGE_KEYS.GARMIN_KEY_EXPIRES, '2026-12-08');
    local.set(STORAGE_KEYS.GARMIN_STATE, JSON.stringify({ error: 'network' }));
    const c = garminConnect();
    c.init();
    expect(c.label).toBe('Pas encore synchronisé');
    expect(c.alert).toBe(
      'Ta clé Garmin expire demain. Garmin ne répond pas. Kinetic réessaiera plus tard.',
    );
    c.destroy();
  });

  it('date changée, puis « Supprimer la clé » (après confirmation) vide les 3 clés', async () => {
    fakeGarmin();
    local.set(STORAGE_KEYS.GARMIN_KEY, KEY);
    local.set(STORAGE_KEYS.GARMIN_STATE, JSON.stringify({ lastSync: NOW.toISOString() }));
    const c = garminConnect();
    c.init();
    c.expiresInput = '2027-06-01';
    c.saveExpiry();
    expect(local.get(STORAGE_KEYS.GARMIN_KEY_EXPIRES)).toBe('2027-06-01');
    expect(c.notice).toBe('');
    expect(toasts().at(-1)).toEqual({
      kind: 'success',
      message: 'Date notée : rappel 7 jours avant.',
    });
    c.expiresInput = '';
    c.saveExpiry();
    expect(toasts().at(-1)!.message).toBe('Date retirée.');
    expect(local.has(STORAGE_KEYS.GARMIN_KEY_EXPIRES)).toBe(false);
    win.confirm.mockReturnValueOnce(false);
    c.remove();
    expect(c.hasKey).toBe(true);
    c.remove();
    expect(c.hasKey).toBe(false);
    expect([...local.keys()].filter((k) => k.startsWith('kinetic:garmin:'))).toEqual([]);
    c.destroy();
  });
});
