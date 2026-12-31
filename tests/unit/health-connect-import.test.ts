/**
 * Health Connect élargi, côté app (lib/health-connect-import.ts, lib/device-health.ts,
 * lib/device-health-gate.ts) : permissions Android (iPhone inchangé), nouvelles permissions
 * vues sans feuille, lectures isolées (type refusé ignoré), pesées de Kinetic filtrées,
 * énergie et FC sur la fenêtre des séances, une seule écriture groupée, événement, import
 * idempotent, déclenchement automatique (2 h, séance en cours, verrou). Plugin SIMULÉ :
 * réponses synthétiques, aucune vraie donnée.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { StorageWrite } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs';

const health = vi.hoisted(() => ({
  isAvailable: vi.fn(),
  requestAuthorization: vi.fn(),
  checkAuthorization: vi.fn(),
  saveSample: vi.fn(),
  queryAggregated: vi.fn(),
  readSamples: vi.fn(),
  queryWorkouts: vi.fn(),
  openHealthConnectSettings: vi.fn(),
}));
const platform = { native: true, name: 'android', plugin: true };
vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => platform.native,
    getPlatform: () => platform.name,
    isPluginAvailable: () => platform.plugin,
  },
  registerPlugin: () => ({}),
}));
vi.mock('@capgo/capacitor-health', () => ({ Health: health }));

class Storage extends InMemoryStorage {
  batches: StorageWrite[][] = [];
  override async setMany(writes: readonly StorageWrite[]): Promise<void> {
    this.batches.push([...writes]);
    for (const w of writes) {
      if (w.remove) await this.remove(w.key);
      else await this.set(w.key, w.value);
    }
  }
}
let storage = new Storage();
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));

import { KINETIC_APP_ID, STORAGE_KEYS } from '@kinetic/core';
import { READ_ANDROID, enableHealth } from '../../apps/web/src/lib/health.js';
import {
  dayRanges,
  hcImportMessage,
  hcMissingPermissions,
  hcProfileState,
  importHealthConnect,
  readHcState,
  requestHcPermissions,
} from '../../apps/web/src/lib/health-connect-import.js';
import { deviceHealthSync } from '../../apps/web/src/lib/device-health.js';
import {
  DEVICE_HEALTH_GAP_MS,
  deviceHealthDue,
} from '../../apps/web/src/lib/device-health-gate.js';

const NOW = new Date(2026, 11, 7, 20, 0);
const iso = (h: number, mi = 0, d = 7) => new Date(2026, 11, d, h, mi).toISOString();
const local = new Map<string, string>();
const events: Array<{ type: string; detail?: unknown }> = [];
const win = {
  location: { pathname: '/' },
  dispatchEvent: (e: { type: string; detail?: unknown }) => void events.push(e),
  Alpine: { store: () => ({ syncHealth: vi.fn(async () => undefined) }) },
};
const toasts = () =>
  events
    .filter((e) => e.type === STORAGE_KEYS.EVENT_NOTIFY)
    .map((e) => e.detail as { kind: string; message: string });

/** Réponses synthétiques du plugin. */
function fakeHealthConnect(): void {
  health.readSamples.mockImplementation(async ({ dataType }: { dataType: string }) => {
    switch (dataType) {
      case 'restingHeartRate':
        return { samples: [{ startDate: iso(7), endDate: iso(7), value: 56 }] };
      case 'weight':
        return {
          samples: [
            {
              startDate: iso(7, 30),
              value: 80.2,
              sourceId: 'com.garmin.android.apps.connectmobile',
            },
            { startDate: iso(6, 0, 6), value: 81.5, sourceId: KINETIC_APP_ID },
          ],
        };
      case 'heartRateVariability':
        // Permission refusée : Health Connect lève une SecurityException.
        throw new Error('SecurityException: READ_HEART_RATE_VARIABILITY');
      default:
        return { samples: [] };
    }
  });
  health.queryAggregated.mockImplementation(
    async ({
      dataType,
      startDate,
      aggregation,
    }: {
      dataType: string;
      startDate: string;
      aggregation: string;
    }) => {
      // Fenêtre de la séance Kinetic (18 h 30) : énergie et FC moyenne sur la séance.
      if (startDate === iso(18, 30))
        return {
          samples: [
            dataType === 'calories'
              ? { startDate, value: 311.6 }
              : { startDate, value: aggregation === 'average' ? 127.4 : 0 },
          ],
        };
      if (dataType === 'steps') return { samples: [{ startDate: iso(0), value: 9100 }] };
      if (dataType === 'calories') return { samples: [{ startDate: iso(0), value: 480 }] };
      return { samples: [] };
    },
  );
  health.queryWorkouts.mockResolvedValue({
    workouts: [
      {
        workoutType: 'running',
        duration: 2520,
        startDate: iso(7, 0, 6),
        endDate: iso(7, 42, 6),
        totalEnergyBurned: 380,
        totalDistance: 6100,
        sourceId: 'com.garmin.android.apps.connectmobile',
        platformId: 'abc-123',
      },
    ],
  });
}

beforeEach(async () => {
  storage = new Storage();
  local.clear();
  events.length = 0;
  platform.native = true;
  platform.name = 'android';
  platform.plugin = true;
  for (const fn of Object.values(health)) fn.mockReset();
  win.location.pathname = '/';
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
  local.set(STORAGE_KEYS.HEALTH_ENABLED, '1');
  await storage.set(STORAGE_KEYS.USER_PROFILE, { name: 'Test' });
  await storage.set(STORAGE_KEYS.TRAINING_SESSION('s1'), {
    id: 's1',
    startedAt: iso(18, 30),
    name: 'Push',
    endedAt: iso(19, 40),
    entries: [],
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('permissions', () => {
  it('Android demande tout en une feuille ; iPhone garde pas et sommeil seulement', async () => {
    health.requestAuthorization.mockResolvedValue({
      readAuthorized: ['steps'],
      readDenied: [],
      writeAuthorized: [],
      writeDenied: [],
    });
    await enableHealth();
    expect(health.requestAuthorization).toHaveBeenLastCalledWith({
      read: READ_ANDROID,
      write: ['weight', 'bodyFat'],
    });
    for (const t of ['restingHeartRate', 'heartRate', 'calories', 'weight', 'workouts'])
      expect(READ_ANDROID).toContain(t);
    platform.name = 'ios';
    await enableHealth();
    expect(health.requestAuthorization).toHaveBeenLastCalledWith({
      read: ['steps', 'sleep'],
      write: ['weight', 'bodyFat'],
    });
  });

  it('nouvelles permissions manquantes : sans feuille, pas et sommeil ignorés', async () => {
    health.checkAuthorization.mockResolvedValue({
      readAuthorized: [],
      readDenied: ['steps', 'workouts', 'restingHeartRate'],
      writeAuthorized: [],
      writeDenied: [],
    });
    expect(await hcMissingPermissions()).toEqual(['workouts', 'restingHeartRate']);
    expect(health.requestAuthorization).not.toHaveBeenCalled();
    expect(await hcProfileState(NOW)).toEqual({ missing: 2, label: 'Jamais importé' });
    health.checkAuthorization.mockRejectedValueOnce(new Error('x'));
    expect(await hcMissingPermissions()).toEqual([]);
    // Health Connect désactivé, iPhone, web : rien n'est demandé.
    local.delete(STORAGE_KEYS.HEALTH_ENABLED);
    expect(await hcMissingPermissions()).toEqual([]);
    expect(await requestHcPermissions()).toEqual([]);
    expect(health.checkAuthorization).toHaveBeenCalledTimes(3);
  });

  it('demande explicite : renvoie ce qui manque encore', async () => {
    health.requestAuthorization.mockResolvedValueOnce({
      readAuthorized: [],
      readDenied: ['calories'],
      writeAuthorized: [],
      writeDenied: [],
    });
    expect(await requestHcPermissions()).toEqual(['calories']);
    health.requestAuthorization.mockRejectedValueOnce(new Error('x'));
    expect((await requestHcPermissions()).length).toBeGreaterThan(0);
  });
});

describe('importHealthConnect', () => {
  it('écrit en une fois : jours, pesée d’une autre app, activité, mesure de séance', async () => {
    fakeHealthConnect();
    expect(await importHealthConnect(NOW, { manual: true })).toBe(4);
    expect(storage.batches).toHaveLength(1);
    const days = await storage.get<Record<string, Record<string, unknown>>>(
      STORAGE_KEYS.HEALTH_DAYS,
    );
    expect(days!['2026-12-07']).toMatchObject({ steps: 9100, kcal: 480, rhr: 56, by: 'hc' });
    // Pesée écrite par Kinetic (6 déc.) : jamais relue.
    expect(await storage.get(STORAGE_KEYS.BODYWEIGHT_ENTRIES)).toEqual([
      expect.objectContaining({ date: '2026-12-07', weight: 80.2, source: 'hc' }),
    ]);
    expect(await storage.get(STORAGE_KEYS.HEALTH_ACTIVITIES)).toEqual([
      expect.objectContaining({ id: 'hc:abc-123', type: 'course', kcal: 380, km: 6.1 }),
    ]);
    expect(await storage.get(STORAGE_KEYS.HEALTH_SESSION_METRICS)).toEqual({
      s1: { kcal: 312, hrAvg: 127, start: iso(18, 30), src: 'hc', at: NOW.toISOString() },
    });
    expect(readHcState()).toEqual({
      lastImport: NOW.toISOString(),
      lastAttempt: NOW.toISOString(),
    });
    expect(events.some((e) => e.type === STORAGE_KEYS.EVENT_HEALTH_IMPORTED)).toBe(true);
    expect(toasts()).toEqual([
      {
        kind: 'success',
        message: 'Health Connect importé : 1 jour, 1 pesée, 1 séance, 1 activité',
      },
    ]);
    // Fenêtre de la séance : énergie et FC lues sur la séance seulement.
    expect(health.queryAggregated).toHaveBeenCalledWith(
      expect.objectContaining({
        dataType: 'heartRate',
        aggregation: 'average',
        startDate: iso(18, 30),
      }),
    );
    // 1er import : 30 jours ; les suivants : 14.
    const first = health.readSamples.mock.calls[0]![0] as { startDate: string };
    expect(first.startDate).toBe(new Date(2026, 10, 7).toISOString());
  });

  it('relancer ne change rien (idempotent), sans message en automatique', async () => {
    fakeHealthConnect();
    await importHealthConnect(NOW);
    events.length = 0;
    expect(await importHealthConnect(NOW)).toBe(0);
    expect(storage.batches).toHaveLength(1);
    expect(toasts()).toEqual([]);
    // La séance déjà mesurée par Health Connect n'est plus relue.
    expect(
      health.queryAggregated.mock.calls.filter(
        (c) => (c[0] as { startDate: string }).startDate === iso(18, 30),
      ),
    ).toHaveLength(2);
    const second = health.readSamples.mock.calls.at(-1)![0] as { startDate: string };
    expect(second.startDate).toBe(new Date(2026, 10, 23).toISOString());
  });

  it('Health Connect vide ou erreur : message clair, rien d’écrit, jamais l’erreur native', async () => {
    health.readSamples.mockResolvedValue({ samples: [] });
    health.queryAggregated.mockResolvedValue({ samples: [] });
    health.queryWorkouts.mockResolvedValue({ workouts: [] });
    expect(await importHealthConnect(NOW, { manual: true })).toBe(0);
    // Cause probable pour un ami Garmin : le partage Garmin Connect → Health Connect.
    expect(toasts()[0]!.message).toBe(
      'Rien dans Health Connect pour l’instant. Vérifie que Garmin Connect (ou ta balance) y partage ses données, puis réessaie.',
    );
    expect(readHcState().lastImport).toBeUndefined();
    expect(readHcState().lastAttempt).toBe(NOW.toISOString());
    expect(storage.batches).toHaveLength(0);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const spy = vi.spyOn(storage, 'setMany').mockRejectedValueOnce(new Error('poids 80,2 kg'));
    health.readSamples.mockResolvedValue({
      samples: [{ startDate: iso(7), value: 80.2, sourceId: 'x' }],
    });
    expect(await importHealthConnect(NOW, { manual: true })).toBeNull();
    expect(toasts().at(-1)).toEqual({
      kind: 'error',
      message: 'Import Health Connect impossible. Réessaie.',
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain('80,2');
    spy.mockRestore();
    warn.mockRestore();
  });

  it('iPhone, web ou Health Connect désactivé : aucune lecture', async () => {
    for (const set of [
      () => (platform.name = 'ios'),
      () => (platform.native = false),
      () => local.delete(STORAGE_KEYS.HEALTH_ENABLED),
    ]) {
      set();
      expect(await importHealthConnect(NOW, { manual: true })).toBeNull();
    }
    expect(health.readSamples).not.toHaveBeenCalled();
    expect(local.has(STORAGE_KEYS.HEALTH_HC_STATE)).toBe(false);
  });

  it('message de fin', () => {
    expect(hcImportMessage(0, 4, '')).toBe('Déjà à jour : rien de nouveau dans Health Connect');
    expect(hcImportMessage(2, 4, '')).toBe('Health Connect importé');
  });

  it('toutes les lectures en échec : message d’erreur, pas « rien dans Health Connect »', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    health.readSamples.mockRejectedValue(new Error('poids 80,2 kg'));
    health.queryAggregated.mockRejectedValue(new Error('x'));
    health.queryWorkouts.mockRejectedValue(new Error('x'));
    expect(await importHealthConnect(NOW, { manual: true })).toBeNull();
    expect(toasts()).toEqual([
      { kind: 'error', message: 'Import Health Connect impossible. Réessaie.' },
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('80,2');
    // Une seule lecture qui aboutit (même vide) : ce n'est plus une panne.
    health.queryWorkouts.mockResolvedValue({ workouts: [] });
    expect(await importHealthConnect(NOW, { manual: true })).toBe(0);
    expect(toasts().at(-1)!.kind).toBe('info');
    warn.mockRestore();
  });

  it('premier import automatique qui reçoit des données : bilan affiché une fois', async () => {
    fakeHealthConnect();
    await importHealthConnect(NOW);
    expect(toasts()).toEqual([
      {
        kind: 'success',
        message: 'Health Connect importé : 1 jour, 1 pesée, 1 séance, 1 activité',
      },
    ]);
    events.length = 0;
    await importHealthConnect(new Date(NOW.getTime() + 60_000));
    expect(toasts()).toEqual([]);
  });

  it('premier import automatique sans données : silencieux (pas de message toutes les 2 h)', async () => {
    health.readSamples.mockResolvedValue({ samples: [] });
    health.queryAggregated.mockResolvedValue({ samples: [] });
    health.queryWorkouts.mockResolvedValue({ workouts: [] });
    await importHealthConnect(NOW);
    expect(toasts()).toEqual([]);
  });
});

describe('montre qui écrit une mesure toutes les 5 minutes', () => {
  /**
   * Lecture du plugin (HealthManager.kt, readRecords) : pages de Health Connect du plus ANCIEN
   * au plus récent, arrêt dès `limit` éléments lus ; le tri (récent d'abord) ne vient qu'après.
   */
  const pluginRead = (
    all: ReadonlyArray<{ startDate: string }>,
    q: { startDate: string; endDate: string; limit?: number },
  ) => {
    const limit = q.limit ?? 100;
    const inRange = all
      .filter((s) => s.startDate >= q.startDate && s.startDate < q.endDate)
      .sort((a, b) => (a.startDate < b.startDate ? -1 : 1));
    return (limit > 0 ? inRange.slice(0, limit) : inRange).reverse();
  };

  it('la VFC de chaque nuit est lue, la dernière comprise', async () => {
    // 28 nuits de 0 h à 8 h : 96 valeurs par nuit, 40 ms la première nuit, 67 la dernière.
    const hrv = Array.from({ length: 28 }, (_, n) =>
      Array.from({ length: 96 }, (_, i) => {
        const at = new Date(2026, 10, 10 + n, 0, i * 5).toISOString();
        return { startDate: at, endDate: at, value: 40 + n };
      }),
    ).flat();
    // Et des marches repérées toutes seules par le téléphone : 3 par jour.
    const walks = Array.from({ length: 84 }, (_, i) => ({
      workoutType: 'walking',
      startDate: new Date(2026, 10, 10 + Math.floor(i / 3), 9 + (i % 3) * 4).toISOString(),
      endDate: new Date(2026, 10, 10 + Math.floor(i / 3), 9 + (i % 3) * 4, 20).toISOString(),
      platformId: `marche-${i}`,
    }));
    fakeHealthConnect();
    health.readSamples.mockImplementation(async (q: Parameters<typeof pluginRead>[1]) => ({
      samples:
        (q as { dataType?: string }).dataType === 'heartRateVariability' ? pluginRead(hrv, q) : [],
    }));
    health.queryWorkouts.mockImplementation(async (q: Parameters<typeof pluginRead>[1]) => ({
      workouts: pluginRead(walks, q),
    }));
    await importHealthConnect(NOW);
    const days = await storage.get<Record<string, { hrv?: number }>>(STORAGE_KEYS.HEALTH_DAYS);
    expect(days!['2026-12-07']!.hrv).toBe(67);
    expect(days!['2026-12-04']!.hrv).toBe(64);
    expect(days!['2026-11-10']!.hrv).toBe(40);
    const activities = await storage.get<Array<{ id: string }>>(STORAGE_KEYS.HEALTH_ACTIVITIES);
    expect(activities!.map((a) => a.id)).toContain('hc:marche-83');
  });
});

describe('dayRanges : tranches de 24 h qui commencent à minuit local', () => {
  const tz = process.env.TZ;
  afterEach(() => {
    process.env.TZ = tz;
  });

  it('sans changement d’heure : une seule plage', () => {
    const from = new Date(2026, 10, 7);
    expect(dayRanges(from, NOW)).toEqual([
      { startDate: from.toISOString(), endDate: NOW.toISOString() },
    ]);
    expect(dayRanges(NOW, NOW)).toEqual([]);
  });

  it.each(['Europe/Paris', 'America/Los_Angeles', 'Pacific/Auckland'])(
    'changement d’heure (%s) : le jour de 23 ou 25 h est demandé seul',
    (zone) => {
      process.env.TZ = zone;
      // Fenêtres qui contiennent le changement d'heure de chaque fuseau.
      const [from, to] =
        zone === 'Europe/Paris'
          ? [new Date(2026, 2, 20), new Date(2026, 3, 5, 12)]
          : zone === 'America/Los_Angeles'
            ? [new Date(2026, 9, 20), new Date(2026, 10, 10, 12)]
            : [new Date(2026, 8, 15), new Date(2026, 9, 1, 12)];
      const ranges = dayRanges(from, to);
      expect(ranges).toHaveLength(3);
      expect(ranges[0]!.startDate).toBe(from.toISOString());
      expect(ranges.at(-1)!.endDate).toBe(to.toISOString());
      for (let i = 0; i < ranges.length; i++) {
        const start = new Date(ranges[i]!.startDate);
        // Chaque plage commence à minuit local et suit la précédente sans trou.
        expect([start.getHours(), start.getMinutes()]).toEqual([0, 0]);
        if (i > 0) expect(ranges[i]!.startDate).toBe(ranges[i - 1]!.endDate);
      }
      const odd = Date.parse(ranges[1]!.endDate) - Date.parse(ranges[1]!.startDate);
      expect(odd === 23 * 3600_000 || odd === 25 * 3600_000).toBe(true);
    },
  );
});

describe('déclenchement automatique', () => {
  // L'import automatique lit l'heure lui-même : la fixer, sinon la pesée du 7 déc. sort un jour
  // de sa fenêtre (30 jours) et l'essai échoue sans que l'app ait changé.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('garde : Android + Health Connect activé, au plus toutes les 2 h, date future non bloquante', () => {
    expect(deviceHealthDue(NOW)).toBe(true);
    const state = (at: Date) =>
      local.set(STORAGE_KEYS.HEALTH_HC_STATE, JSON.stringify({ lastAttempt: at.toISOString() }));
    state(new Date(NOW.getTime() - DEVICE_HEALTH_GAP_MS + 60_000));
    expect(deviceHealthDue(NOW)).toBe(false);
    state(new Date(NOW.getTime() - DEVICE_HEALTH_GAP_MS));
    expect(deviceHealthDue(NOW)).toBe(true);
    state(new Date(NOW.getTime() + 3600_000));
    expect(deviceHealthDue(NOW)).toBe(true);
    local.set(STORAGE_KEYS.HEALTH_HC_STATE, '{pas du json');
    expect(deviceHealthDue(NOW)).toBe(true);
    local.delete(STORAGE_KEYS.HEALTH_ENABLED);
    expect(deviceHealthDue(NOW)).toBe(false);
    local.set(STORAGE_KEYS.HEALTH_ENABLED, '1');
    platform.name = 'ios';
    expect(deviceHealthDue(NOW)).toBe(false);
    platform.name = 'android';
    platform.native = false;
    expect(deviceHealthDue(NOW)).toBe(false);
  });

  it('jamais pendant une séance ni avant la première configuration (sauf à la main)', async () => {
    fakeHealthConnect();
    await storage.set(STORAGE_KEYS.TRAINING_ACTIVE_SESSION, { id: 'x' });
    await deviceHealthSync({ manual: false });
    expect(health.readSamples).not.toHaveBeenCalled();
    await storage.remove(STORAGE_KEYS.TRAINING_ACTIVE_SESSION);
    await storage.remove(STORAGE_KEYS.USER_PROFILE);
    await deviceHealthSync({ manual: false });
    expect(health.readSamples).not.toHaveBeenCalled();
    await deviceHealthSync({ manual: true });
    expect(health.readSamples).toHaveBeenCalled();
  });

  it('verrou : deux appels simultanés ne lancent qu’un import ; routine relue sans relancer', async () => {
    fakeHealthConnect();
    const syncHealth = vi.fn(async () => undefined);
    win.Alpine.store = () => ({ syncHealth });
    await Promise.all([deviceHealthSync({ manual: false }), deviceHealthSync({ manual: false })]);
    expect(health.queryWorkouts).toHaveBeenCalledTimes(1);
    expect(syncHealth).toHaveBeenCalledWith({ noAuto: true });
    // Après la fin, un nouvel appel peut repartir.
    await deviceHealthSync({ manual: true });
    expect(health.queryWorkouts).toHaveBeenCalledTimes(2);
  });

  it('toucher « Importer maintenant » pendant un import automatique : message de fin affiché', async () => {
    fakeHealthConnect();
    local.set(STORAGE_KEYS.HEALTH_HC_STATE, JSON.stringify({ lastImport: iso(8) }));
    await Promise.all([deviceHealthSync({ manual: false }), deviceHealthSync({ manual: true })]);
    expect(health.queryWorkouts).toHaveBeenCalledTimes(1);
    expect(toasts()).toHaveLength(1);
    // Le toucher arrive pendant la vérification « séance en cours » : il passe outre.
    events.length = 0;
    await storage.set(STORAGE_KEYS.TRAINING_ACTIVE_SESSION, { id: 'x' });
    await Promise.all([deviceHealthSync({ manual: false }), deviceHealthSync({ manual: true })]);
    expect(health.queryWorkouts).toHaveBeenCalledTimes(2);
    expect(toasts()[0]!.message).toBe('Déjà à jour : rien de nouveau dans Health Connect');
  });
});
