import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const health = vi.hoisted(() => ({
  isAvailable: vi.fn(),
  requestAuthorization: vi.fn(),
  saveSample: vi.fn(),
  queryAggregated: vi.fn(),
  readSamples: vi.fn(),
  openHealthConnectSettings: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: vi.fn(() => true),
    getPlatform: vi.fn(() => 'android'),
    isPluginAvailable: vi.fn(() => true),
  },
}));
vi.mock('@capgo/capacitor-health', () => ({ Health: health }));

import { Capacitor } from '@capacitor/core';
import {
  disableHealth,
  enableHealth,
  healthAvailability,
  healthEnabled,
  healthPlatform,
  lastNightWindow,
  openHealthSettings,
  readHealthToday,
  unionSleepMinutes,
  writeBodyweight,
} from '../../apps/web/src/lib/health.js';

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
  vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
  vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(true);
  for (const fn of Object.values(health)) fn.mockReset();
});

afterEach(() => vi.unstubAllGlobals());

const granted = { readAuthorized: ['steps'], readDenied: [], writeAuthorized: [], writeDenied: [] };
const at = (h: number, m = 0, day = 13): string => new Date(2026, 4, day, h, m).toISOString();

describe('disponibilité et activation', () => {
  it('reconnaît Health Connect installé, absent ou hors Android', async () => {
    health.isAvailable.mockResolvedValueOnce({ available: true });
    expect(await healthAvailability()).toBe('available');
    health.isAvailable.mockResolvedValueOnce({ available: false });
    expect(await healthAvailability()).toBe('not-installed');
    vi.mocked(Capacitor.getPlatform).mockReturnValue('web');
    expect(await healthAvailability()).toBe('unsupported');
  });

  it("s'active seulement si une autorisation est accordée", async () => {
    health.requestAuthorization.mockResolvedValueOnce(granted);
    expect(await enableHealth()).toBe(true);
    expect(healthEnabled()).toBe(true);
    disableHealth();
    expect(healthEnabled()).toBe(false);

    health.requestAuthorization.mockResolvedValueOnce({ ...granted, readAuthorized: [] });
    expect(await enableHealth()).toBe(false);
    health.requestAuthorization.mockRejectedValueOnce(new Error('boom'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await enableHealth()).toBe(false);
    warn.mockRestore();
  });

  it('ouvre les réglages Health Connect sans échouer', async () => {
    health.openHealthConnectSettings.mockRejectedValueOnce(new Error('absent'));
    await expect(openHealthSettings()).resolves.toBeUndefined();
  });
});

describe('writeBodyweight', () => {
  it("n'écrit rien tant que Health Connect n'est pas activé", async () => {
    await writeBodyweight(80, 15);
    expect(health.saveSample).not.toHaveBeenCalled();
  });

  it('enregistre le poids et la masse grasse', async () => {
    health.requestAuthorization.mockResolvedValueOnce(granted);
    await enableHealth();
    await writeBodyweight(80.4, 15.2);
    expect(health.saveSample).toHaveBeenCalledWith(
      expect.objectContaining({ dataType: 'weight', value: 80.4, unit: 'kilogram' }),
    );
    expect(health.saveSample).toHaveBeenCalledWith(
      expect.objectContaining({ dataType: 'bodyFat', value: 15.2, unit: 'percent' }),
    );
    health.saveSample.mockClear();
    await writeBodyweight(80, null);
    expect(health.saveSample).toHaveBeenCalledTimes(1);
  });

  it('une pesée d’un jour passé est datée de ce jour (pas comme poids actuel)', async () => {
    health.requestAuthorization.mockResolvedValueOnce(granted);
    await enableHealth();
    await writeBodyweight(82, null, '2025-03-10');
    const at = new Date(2025, 2, 10, 12).toISOString();
    expect(health.saveSample).toHaveBeenCalledWith(
      expect.objectContaining({ dataType: 'weight', value: 82, startDate: at, endDate: at }),
    );
  });
});

describe('sommeil', () => {
  it('retire les éveils quand les phases sont connues', () => {
    const session = {
      dataType: 'sleep' as const,
      value: 440,
      unit: 'minute' as const,
      startDate: at(0, 0),
      endDate: at(7, 20),
    };
    expect(
      unionSleepMinutes([
        {
          ...session,
          hasStageData: true,
          stages: [
            { stage: 'deep', durationMinutes: 300, startDate: at(0, 0), endDate: at(5, 0) },
            { stage: 'awake', durationMinutes: 40, startDate: at(5, 0), endDate: at(5, 40) },
            { stage: 'rem', durationMinutes: 100, startDate: at(5, 40), endDate: at(7, 20) },
          ],
        },
      ]),
    ).toBe(400);
    // Phases inconnues : la session entière.
    expect(unionSleepMinutes([session])).toBe(440);
  });

  it('cherche la nuit à partir de 18 h la veille', () => {
    const now = new Date(2026, 4, 13, 9, 30);
    expect(lastNightWindow(now)).toEqual({ start: new Date(2026, 4, 12, 18, 0), end: now });
  });
});

describe('readHealthToday', () => {
  const now = new Date(2026, 4, 13, 9, 30);

  it('renvoie du vide tant que ce n’est pas activé', async () => {
    expect(await readHealthToday(now)).toEqual({ steps: null, sleepMinutes: null });
  });

  it('additionne les pas du jour et le sommeil de la nuit', async () => {
    health.requestAuthorization.mockResolvedValueOnce(granted);
    await enableHealth();
    health.queryAggregated.mockResolvedValueOnce({ samples: [{ value: 5000.4 }, { value: 1200 }] });
    health.readSamples.mockResolvedValueOnce({
      samples: [
        { value: 450, startDate: at(23, 30, 12), endDate: at(7, 0) },
        { value: 60, startDate: at(14, 0, 12), endDate: at(15, 0, 12) },
      ],
    });
    expect(await readHealthToday(now)).toEqual({ steps: 6200, sleepMinutes: 450 });
  });

  it('même nuit écrite par deux apps (montre et téléphone) : comptée une seule fois', async () => {
    health.requestAuthorization.mockResolvedValueOnce(granted);
    await enableHealth();
    health.queryAggregated.mockResolvedValueOnce({ samples: [] });
    const session = (from: string, to: string) => ({
      value: (Date.parse(to) - Date.parse(from)) / 60000,
      startDate: from,
      endDate: to,
    });
    const stage = (name: string, from: string, to: string) => ({
      stage: name,
      startDate: from,
      endDate: to,
      durationMinutes: (Date.parse(to) - Date.parse(from)) / 60000,
    });
    health.readSamples.mockResolvedValueOnce({
      samples: [
        // Rendormi une demi-heure après s'être levé : s'ajoute à la nuit.
        session(at(8, 30), at(9, 0)),
        {
          ...session(at(1, 0), at(5, 30)),
          hasStageData: true,
          stages: [
            stage('light', at(1, 0), at(3, 0)),
            stage('awake', at(3, 0), at(3, 15)),
            stage('deep', at(3, 15), at(5, 30)),
          ],
        },
        { ...session(at(1, 10), at(2, 50)), hasStageData: false },
        { ...session(at(3, 20), at(5, 30)), hasStageData: false },
      ],
    });
    // 4 h 15, puis 30 min : loin des 7 h (avant : 8 h 35, tâche « Dormir 7 h » cochée à tort).
    expect((await readHealthToday(now)).sleepMinutes).toBe(4 * 60 + 45);
  });

  it('garde ce qui a pu être lu quand une lecture échoue', async () => {
    health.requestAuthorization.mockResolvedValueOnce(granted);
    await enableHealth();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    health.queryAggregated.mockRejectedValueOnce(new Error('denied'));
    health.readSamples.mockResolvedValueOnce({ samples: [] });
    expect(await readHealthToday(now)).toEqual({ steps: null, sleepMinutes: null });
    // Message fixe : jamais l'objet d'erreur natif dans les journaux.
    health.queryAggregated.mockResolvedValueOnce({ samples: [] });
    health.readSamples.mockRejectedValueOnce(new Error('sommeil 7 h 12'));
    await readHealthToday(now);
    health.saveSample.mockRejectedValueOnce(new Error('poids 80,2 kg'));
    await writeBodyweight(80.2, null);
    health.requestAuthorization.mockRejectedValueOnce(new Error('boom 80,2'));
    await enableHealth();
    expect(warn.mock.calls.length).toBeGreaterThanOrEqual(4);
    for (const call of warn.mock.calls) expect(call.every((a) => typeof a === 'string')).toBe(true);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/denied|7 h 12|80,2/);
    warn.mockRestore();
  });
});

const phase = (stage: string, from: string, to: string) => ({
  dataType: 'sleep' as const,
  value: (Date.parse(to) - Date.parse(from)) / 60000,
  unit: 'minute' as const,
  startDate: from,
  endDate: to,
  sleepState: stage as 'asleep',
});

describe('iPhone (Apple Santé)', () => {
  beforeEach(() => vi.mocked(Capacitor.getPlatform).mockReturnValue('ios'));

  it('IPA normale (plugin absent) : aucun appel HealthKit, même option restée cochée', async () => {
    vi.mocked(Capacitor.isPluginAvailable).mockReturnValue(false);
    // Option cochée dans l'IPA d'essai, puis IPA normale réinstallée par-dessus.
    store.set('kinetic:health:enabled', '1');
    expect(healthPlatform()).toBeNull();
    expect(await healthAvailability()).toBe('unsupported');
    expect(await enableHealth()).toBe(false);
    await writeBodyweight(80, 15);
    expect(await readHealthToday(new Date(2026, 4, 13, 9, 30))).toEqual({
      steps: null,
      sleepMinutes: null,
    });
    await openHealthSettings();
    for (const fn of Object.values(health)) {
      if (fn !== health.openHealthConnectSettings) expect(fn).not.toHaveBeenCalled();
    }
    expect(Capacitor.isPluginAvailable).toHaveBeenCalledWith('Health');
  });

  it('IPA d’essai : disponible si Santé existe, rien à installer sinon', async () => {
    expect(healthPlatform()).toBe('ios');
    health.isAvailable.mockResolvedValueOnce({ available: true });
    expect(await healthAvailability()).toBe('available');
    health.isAvailable.mockResolvedValueOnce({ available: false });
    expect(await healthAvailability()).toBe('unsupported');
  });

  it('activée dès que la demande aboutit (la lecture n’est jamais révélée)', async () => {
    health.requestAuthorization.mockResolvedValueOnce({
      readAuthorized: [],
      readDenied: ['steps', 'sleep'],
      writeAuthorized: [],
      writeDenied: ['weight', 'bodyFat'],
    });
    expect(await enableHealth()).toBe(true);
    expect(healthEnabled()).toBe(true);
    // Entitlement HealthKit absent (signature sans l'autorisation) : refus du natif.
    health.requestAuthorization.mockRejectedValueOnce(
      new Error('Missing com.apple.developer.healthkit entitlement.'),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await enableHealth()).toBe(false);
    expect(healthEnabled()).toBe(false);
    warn.mockRestore();
  });

  it('enregistre la masse grasse en pourcentage : le plugin en fait la fraction d’HealthKit', async () => {
    health.requestAuthorization.mockResolvedValueOnce(granted);
    await enableHealth();
    await writeBodyweight(80.4, 15.2);
    expect(health.saveSample).toHaveBeenCalledWith(
      expect.objectContaining({ dataType: 'weight', value: 80.4, unit: 'kilogram' }),
    );
    expect(health.saveSample).toHaveBeenCalledWith(
      expect.objectContaining({ dataType: 'bodyFat', value: 15.2, unit: 'percent' }),
    );
    // Avant la 8.14, l'app divisait elle-même : 15,2 % deviendraient 0,152 % divisés deux fois.
    const swift = readFileSync(
      resolve(
        __dirname,
        '../../node_modules/@capgo/capacitor-health/ios/Sources/HealthPlugin/Health.swift',
      ),
      'utf8',
    );
    expect(swift).toMatch(/usesPluginPercentScale \? pluginValue \/ 100(\.0)? : pluginValue/);
    expect(swift).toMatch(/let healthKitValue = try dataType\.healthKitValue\(fromPlugin: value\)/);
  });

  it('lit les pas et la nuit (phases de plusieurs sources réunies)', async () => {
    health.requestAuthorization.mockResolvedValueOnce(granted);
    await enableHealth();
    health.queryAggregated.mockResolvedValueOnce({ samples: [{ value: 9100 }] });
    health.readSamples.mockResolvedValueOnce({
      samples: [
        phase('inBed', at(23, 0, 12), at(7, 30)),
        phase('light', at(23, 30, 12), at(3, 0)),
        phase('awake', at(3, 0), at(3, 20)),
        phase('deep', at(3, 20), at(7, 0)),
        // Même nuit vue par une autre app : chevauche, ne compte pas deux fois.
        phase('asleep', at(0, 0), at(2, 30)),
      ],
    });
    expect(await readHealthToday(new Date(2026, 4, 13, 9, 30))).toEqual({
      steps: 9100,
      sleepMinutes: 7 * 60 + 10,
    });
    expect(health.readSamples).toHaveBeenCalledWith(
      expect.objectContaining({ dataType: 'sleep', limit: 500 }),
    );
  });

  it('pas refusés dans Santé (liste vide, sans erreur) : rien plutôt qu’un faux 0', async () => {
    health.requestAuthorization.mockResolvedValueOnce(granted);
    await enableHealth();
    health.queryAggregated.mockResolvedValueOnce({ samples: [] });
    health.readSamples.mockResolvedValueOnce({ samples: [] });
    expect(await readHealthToday(new Date(2026, 4, 13, 9, 30))).toEqual({
      steps: null,
      sleepMinutes: null,
    });
  });
});

describe('Android : journée sans pas', () => {
  it('liste vide → 0 pas (l’accès refusé lève une erreur sur Android)', async () => {
    health.requestAuthorization.mockResolvedValueOnce(granted);
    await enableHealth();
    health.queryAggregated.mockResolvedValueOnce({ samples: [] });
    health.readSamples.mockResolvedValueOnce({ samples: [] });
    expect((await readHealthToday(new Date(2026, 4, 13, 9, 30))).steps).toBe(0);
  });
});

describe('unionSleepMinutes', () => {
  it('réunit les phases endormies qui se chevauchent', () => {
    expect(
      unionSleepMinutes([
        phase('rem', at(1, 0), at(2, 0)),
        phase('asleep', at(1, 30), at(3, 0)),
        phase('deep', at(4, 0), at(5, 0)),
      ]),
    ).toBe(180);
  });

  it('iPhone seul (aucune phase endormie) : compte tout le temps au lit, éveils compris', () => {
    expect(
      unionSleepMinutes([phase('inBed', at(0, 0), at(8, 0)), phase('awake', at(2, 0), at(2, 30))]),
    ).toBe(480);
  });

  it('phases lues dans `stages` quand `sleepState` manque', () => {
    const { sleepState: _, ...light } = phase('light', at(1, 0), at(2, 0));
    expect(
      unionSleepMinutes([
        { ...light, stages: [{ stage: 'light', durationMinutes: 60, startDate: '', endDate: '' }] },
      ]),
    ).toBe(60);
  });

  it('rien d’utile : null', () => {
    expect(unionSleepMinutes([])).toBeNull();
    expect(unionSleepMinutes([phase('awake', at(2, 0), at(2, 30))])).toBeNull();
    expect(unionSleepMinutes([phase('deep', at(2, 0), at(2, 0))])).toBeNull();
  });
});
