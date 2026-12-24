import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn() }));
vi.mock('../../apps/web/src/lib/health.js', () => ({
  readHealthToday: vi.fn(),
  STEPS_GOAL: 8000,
  SLEEP_GOAL_MIN: 420,
}));
// iPhone sans plugin HealthKit : données importées par le raccourci Santé (HEALTH_DAYS).
const shortcuts = { on: false };
vi.mock('../../apps/web/src/lib/health-shortcut-gate.js', () => ({
  healthShortcutsAvailable: () => shortcuts.on,
}));
vi.mock('../../apps/web/src/lib/health-shortcut.js', async (orig) => ({
  ...(await orig<typeof import('../../apps/web/src/lib/health-shortcut.js')>()),
  shortcutHealthToday: vi.fn(),
}));
// Android : import Health Connect élargi (garde du démarrage et module à la demande simulés).
const device = vi.hoisted(() => ({
  due: false,
  garmin: false,
  sync: vi.fn(async () => undefined),
}));
vi.mock('../../apps/web/src/lib/device-health-gate.js', () => ({
  deviceHealthDue: () => device.due,
  garminKeySet: () => device.garmin,
}));
// Clé Garmin : pas et sommeil du jour relus dans HEALTH_DAYS (module à la demande simulé).
const garminToday = vi.hoisted(() => vi.fn());
vi.mock('../../apps/web/src/lib/health-store.js', async (orig) => ({
  ...(await orig<typeof import('../../apps/web/src/lib/health-store.js')>()),
  todayFromHealthDays: garminToday,
}));
vi.mock('../../apps/web/src/lib/device-health.js', () => ({ deviceHealthSync: device.sync }));
// Décocher une tâche : seul le retrait des XP est simulé.
vi.mock('@kinetic/core', async (orig) => ({
  ...(await orig<typeof import('@kinetic/core')>()),
  undoTask_usecase: vi.fn(async () => ({ ok: true, undone: true, xpRemoved: 40 })),
  syncDailyLog: vi.fn(async () => undefined),
}));

import { getDeps } from '../../apps/web/src/deps.js';
import { readHealthToday } from '../../apps/web/src/lib/health.js';
import { shortcutHealthToday } from '../../apps/web/src/lib/health-shortcut.js';
import { vitaliteStore } from '../../apps/web/src/stores/vitalite.js';
import { STORAGE_KEYS, type Task } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs.js';

function task(id: string, done = false): Task {
  return { id, title: id, xp: 40, priority: 'med', done } as unknown as Task;
}

describe('vitalité × Health Connect', () => {
  beforeEach(() => {
    vi.mocked(getDeps).mockResolvedValue({} as never);
  });

  it('affiche les pas et le sommeil sous les tâches concernées', () => {
    const store = vitaliteStore();
    expect(store.taskMeta(task('evening-walk'))).toBe('+40 XP · Priorité moyenne');
    expect(store.taskMeta(task('hydration', true))).toBe('Terminé');
    store.healthSteps = 6240;
    store.healthSleep = 400;
    expect(store.taskMeta(task('evening-walk'))).toBe("6 240 / 8 000 pas aujourd'hui");
    expect(store.taskMeta(task('sleep-routine'))).toBe('6 h 40 de sommeil cette nuit');
    store.healthSleep = 480;
    expect(store.taskMeta(task('sleep-routine'))).toBe('8 h de sommeil cette nuit');
  });

  it('coche les tâches dont l’objectif est atteint, une seule fois', async () => {
    const store = vitaliteStore();
    store.tasks = [task('evening-walk'), task('sleep-routine'), task('hydration')];
    const complete = vi.spyOn(store, 'complete').mockResolvedValue(undefined);

    vi.mocked(readHealthToday).mockResolvedValueOnce({ steps: 9100, sleepMinutes: 380 });
    await store.syncHealth();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledWith('evening-walk', false); // false : pas de vibration (coche automatique)

    store.tasks = [task('evening-walk', true), task('sleep-routine')];
    vi.mocked(readHealthToday).mockResolvedValueOnce({ steps: 9500, sleepMinutes: 430 });
    await store.syncHealth();
    expect(complete).toHaveBeenLastCalledWith('sleep-routine', false);
    expect(complete).toHaveBeenCalledTimes(2);
  });
});

describe('vitalité × nouveau jour, app restée ouverte', () => {
  it('la nuit et les pas de la veille s’effacent avant la nouvelle lecture', async () => {
    vi.mocked(getDeps).mockResolvedValue({ storage: new InMemoryStorage() } as never);
    let read!: (v: { steps: number | null; sleepMinutes: number | null }) => void;
    vi.mocked(readHealthToday).mockReturnValue(new Promise((ok) => (read = ok)));
    const store = vitaliteStore();
    store.healthSteps = 9100;
    store.healthSleep = 450;
    // Relu après une synchro (sans lecture Santé) : les mesures du jour restent.
    await store.init(false);
    expect(store.healthSleep).toBe(450);
    await store.init();
    expect(store.healthSteps).toBeNull();
    expect(store.healthSleep).toBeNull();
    read({ steps: 120, sleepMinutes: 315 });
    await vi.waitFor(() => expect(store.healthSleep).toBe(315));
  });
});

describe('vitalité × import Health Connect élargi (Android)', () => {
  beforeEach(() => {
    vi.mocked(getDeps).mockResolvedValue({} as never);
    vi.mocked(readHealthToday).mockResolvedValue({ steps: null, sleepMinutes: null });
    device.sync.mockClear();
  });
  afterEach(() => {
    device.due = false;
  });

  it('lancé seulement si la garde le juge dû, jamais avec noAuto (pas de boucle)', async () => {
    const store = vitaliteStore();
    await store.syncHealth();
    await vi.waitFor(() => expect(device.sync).not.toHaveBeenCalled());
    device.due = true;
    await store.syncHealth({ noAuto: true });
    expect(device.sync).not.toHaveBeenCalled();
    await store.syncHealth();
    await vi.waitFor(() => expect(device.sync).toHaveBeenCalledWith({ manual: false }));
  });
});

describe('vitalité × Garmin (clé enregistrée)', () => {
  beforeEach(() => {
    vi.mocked(getDeps).mockResolvedValue({} as never);
    garminToday.mockReset();
  });
  afterEach(() => {
    device.garmin = false;
  });

  it('l’appareil ne donne rien : pas et sommeil importés de Garmin ; sinon l’appareil gagne', async () => {
    device.garmin = true;
    garminToday.mockResolvedValue({ steps: 10240, sleepMinutes: 430 });
    const store = vitaliteStore();
    store.tasks = [task('evening-walk'), task('sleep-routine')];
    const complete = vi.spyOn(store, 'complete').mockResolvedValue(undefined);
    vi.mocked(readHealthToday).mockResolvedValueOnce({ steps: 5000, sleepMinutes: null });
    await store.syncHealth();
    expect(store.healthSteps).toBe(5000);
    expect(store.healthSleep).toBe(430);
    expect(complete).toHaveBeenCalledWith('sleep-routine', false);
    expect(complete).not.toHaveBeenCalledWith('evening-walk', false);
    // Tout vient de l'appareil : HEALTH_DAYS n'est pas relu.
    garminToday.mockClear();
    vi.mocked(readHealthToday).mockResolvedValueOnce({ steps: 9000, sleepMinutes: 400 });
    await store.syncHealth();
    expect(garminToday).not.toHaveBeenCalled();
  });

  it('sans clé Garmin : HEALTH_DAYS jamais relu (hors iPhone)', async () => {
    vi.mocked(readHealthToday).mockResolvedValueOnce({ steps: null, sleepMinutes: null });
    await vitaliteStore().syncHealth();
    expect(garminToday).not.toHaveBeenCalled();
  });
});

describe('vitalité × Apple Santé via Raccourcis (iPhone)', () => {
  beforeEach(() => {
    vi.mocked(getDeps).mockResolvedValue({} as never);
    vi.mocked(readHealthToday).mockResolvedValue({ steps: null, sleepMinutes: null });
    vi.mocked(shortcutHealthToday).mockClear();
    shortcuts.on = true;
  });
  afterEach(() => {
    shortcuts.on = false;
  });

  it('pas importés aujourd’hui ≥ 8 000 : tâche cochée (sans vibration)', async () => {
    const store = vitaliteStore();
    store.tasks = [task('evening-walk'), task('sleep-routine')];
    const complete = vi.spyOn(store, 'complete').mockResolvedValue(undefined);
    vi.mocked(shortcutHealthToday).mockResolvedValueOnce({ steps: 9100, sleepMinutes: 380 });
    await store.syncHealth();
    expect(store.healthSteps).toBe(9100);
    expect(store.healthSleep).toBe(380);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledWith('evening-walk', false);
  });

  it('données d’hier seulement (rien pour aujourd’hui) : rien de coché ni affiché', async () => {
    const store = vitaliteStore();
    store.tasks = [task('evening-walk'), task('sleep-routine')];
    const complete = vi.spyOn(store, 'complete').mockResolvedValue(undefined);
    vi.mocked(shortcutHealthToday).mockResolvedValueOnce({ steps: null, sleepMinutes: null });
    await store.syncHealth();
    expect(complete).not.toHaveBeenCalled();
    expect(store.taskMeta(task('evening-walk'))).toBe('+40 XP · Priorité moyenne');
  });

  it('hors iPhone : le raccourci n’est jamais lu', async () => {
    shortcuts.on = false;
    const store = vitaliteStore();
    store.tasks = [task('evening-walk')];
    await store.syncHealth();
    expect(shortcutHealthToday).not.toHaveBeenCalled();
  });
});

describe('tâche validée par Santé puis décochée à la main', () => {
  const local = new Map<string, string>();
  beforeEach(() => {
    local.clear();
    vi.mocked(getDeps).mockResolvedValue({ storage: {}, clock: {}, notifier: {} } as never);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => local.get(k) ?? null,
      setItem: (k: string, v: string) => void local.set(k, v),
    });
    vi.stubGlobal('window', { Alpine: { store: () => ({}) }, dispatchEvent: () => true });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('n’est plus recochée ce jour-là (pas d’XP en boucle) ; l’autre tâche l’est encore', async () => {
    const store = vitaliteStore();
    store.tasks = [task('evening-walk', true), task('sleep-routine')];
    await store.undo('evening-walk');
    expect(store.tasks[0]!.done).toBe(false);
    expect(JSON.parse(local.get(STORAGE_KEYS.HEALTH_AUTO_OFF)!).ids).toEqual(['evening-walk']);

    const complete = vi.spyOn(store, 'complete').mockResolvedValue(undefined);
    vi.mocked(readHealthToday).mockResolvedValueOnce({ steps: 9100, sleepMinutes: 450 });
    await store.syncHealth();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledWith('sleep-routine', false);
  });

  it('le lendemain, Santé valide de nouveau la tâche', async () => {
    local.set(
      STORAGE_KEYS.HEALTH_AUTO_OFF,
      JSON.stringify({ day: '2000-01-01', ids: ['evening-walk'] }),
    );
    const store = vitaliteStore();
    store.tasks = [task('evening-walk')];
    const complete = vi.spyOn(store, 'complete').mockResolvedValue(undefined);
    vi.mocked(readHealthToday).mockResolvedValueOnce({ steps: 9100, sleepMinutes: null });
    await store.syncHealth();
    expect(complete).toHaveBeenCalledWith('evening-walk', false);
  });

  it('une autre tâche décochée ne bloque rien ; valeur illisible tolérée', async () => {
    local.set(STORAGE_KEYS.HEALTH_AUTO_OFF, '{pas du json');
    const store = vitaliteStore();
    store.tasks = [task('hydration', true), task('evening-walk')];
    await store.undo('hydration');
    expect(local.get(STORAGE_KEYS.HEALTH_AUTO_OFF)).toBe('{pas du json');
    const complete = vi.spyOn(store, 'complete').mockResolvedValue(undefined);
    vi.mocked(readHealthToday).mockResolvedValueOnce({ steps: 9100, sleepMinutes: null });
    await store.syncHealth();
    expect(complete).toHaveBeenCalledWith('evening-walk', false);
  });
});
