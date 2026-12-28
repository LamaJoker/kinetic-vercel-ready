/**
 * Lecture ratée à l'ouverture d'une page (stockage de l'iPhone momentanément indisponible) :
 * la liste en mémoire est vide. La saisie suivante s'ajoute à ce qui est enregistré, elle ne
 * le remplace jamais ; si la lecture échoue encore, rien n'est écrit et c'est signalé.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const stored = new Map<string, unknown>();
let failReads = false;
const storage = {
  get: vi.fn(async (k: string) => {
    if (failReads) throw new Error('idb');
    return stored.has(k) ? structuredClone(stored.get(k)) : null;
  }),
  set: vi.fn(async (k: string, v: unknown) => void stored.set(k, structuredClone(v))),
  remove: vi.fn(),
  keys: vi.fn(async () => [...stored.keys()]),
  clear: vi.fn(),
};
const { failed } = vi.hoisted(() => ({ failed: vi.fn((_what: string, _err: unknown) => {}) }));
vi.mock('../../apps/web/src/lib/write-errors', () => ({ notifyWriteFailed: failed }));
vi.mock('../../apps/web/src/deps', () => ({
  getDeps: async () => ({ storage, idGen: { newId: () => 'neuf' } }),
}));
vi.mock('alpinejs', () => ({ default: { store: () => undefined } }));
vi.mock('../../apps/web/src/lib/health', () => ({ writeBodyweight: vi.fn() }));
vi.mock('../../apps/web/src/lib/haptics', () => ({
  hapticLight: vi.fn(),
  hapticSuccess: vi.fn(),
  setHapticsEnabled: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
  registerPlugin: () => ({}),
}));

vi.mock('../../apps/web/src/lib/training/rest-alert', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

import { STORAGE_KEYS, addWater, localDay, waterTotal, type WaterLog } from '@kinetic/core';
import { bodyweight } from '../../apps/web/src/pages/bodyweight.page.js';
import { mensurations } from '../../apps/web/src/pages/mensurations.page.js';
import { seances } from '../../apps/web/src/pages/seances.page.js';
import { strengthGoals } from '../../apps/web/src/components/strength-goals.js';
import { timersPage } from '../../apps/web/src/pages/timers.page.js';
import { plates } from '../../apps/web/src/pages/plates.page.js';
import { goalsStore } from '../../apps/web/src/stores/goals.js';
import { programsPage } from '../../apps/web/src/pages/programs.page.js';
import { formCheckin, waterTracker } from '../../apps/web/src/components/wellness.js';
import { vitaliteStore } from '../../apps/web/src/stores/vitalite.js';

const length = (key: string) => (stored.get(key) as unknown[]).length;

beforeEach(() => {
  stored.clear();
  failed.mockClear();
  storage.set.mockClear();
  failReads = true; // l'ouverture de la page échoue
  vi.stubGlobal('window', {
    dispatchEvent: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    location: { search: '' },
  });
  vi.stubGlobal('document', { getElementById: () => null, addEventListener: vi.fn() });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('lecture ratée à l’ouverture : rien n’est perdu', () => {
  it('Poids', async () => {
    const KEY = STORAGE_KEYS.BODYWEIGHT_ENTRIES;
    stored.set(KEY, [
      { date: '2026-01-05', weight: 82, bodyFatPct: null, note: null },
      { date: '2026-01-12', weight: 81, bodyFatPct: null, note: null },
    ]);
    const p = bodyweight();
    await p.init();
    p.newWeight = 80;
    await p.addEntry(); // toujours illisible
    expect(storage.set).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledWith('ta pesée', expect.any(Error));

    failReads = false;
    await p.addEntry();
    expect(length(KEY)).toBe(3);
    expect(p.entries).toHaveLength(3);
  });

  it('Mensurations', async () => {
    const KEY = STORAGE_KEYS.MEASUREMENTS_ENTRIES;
    stored.set(KEY, [
      { id: 'a', date: '2026-01-05', waist: 84 },
      { id: 'b', date: '2026-02-05', waist: 83 },
    ]);
    const p = mensurations();
    await p.init();
    p.fWaist = 82;
    await p.addEntry();
    expect(storage.set).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledWith('tes mesures', expect.any(Error));

    failReads = false;
    await p.addEntry();
    expect(length(KEY)).toBe(3);
  });

  it('Minuteurs : préréglages', async () => {
    failReads = false;
    const first = timersPage();
    await first.savePreset();
    expect(length(STORAGE_KEYS.TIMER_PRESETS)).toBe(1);

    failReads = true;
    const p = timersPage();
    await p.init();
    failReads = false;
    p.setMode('emom');
    await p.savePreset();
    expect(length(STORAGE_KEYS.TIMER_PRESETS)).toBe(2);
  });

  it('Récup : tâche perso et tâche masquée', async () => {
    stored.set(STORAGE_KEYS.VITALITE_CUSTOM_TASKS, [
      { id: 'custom-1', title: 'Lire', icon: '📚', xp: 40, priority: 'medium' },
    ]);
    stored.set(STORAGE_KEYS.VITALITE_HIDDEN_TASKS, ['protein-target']);
    const s = vitaliteStore();
    await s.init(false);
    s.newTaskTitle = 'Marcher';
    await s.addCustomTask();
    await s.hideTask('morning-stretch');
    expect(storage.set).not.toHaveBeenCalled();

    failReads = false;
    s.newTaskTitle = 'Marcher';
    await s.addCustomTask();
    await s.hideTask('morning-stretch');
    expect(length(STORAGE_KEYS.VITALITE_CUSTOM_TASKS)).toBe(2);
    expect(stored.get(STORAGE_KEYS.VITALITE_HIDDEN_TASKS)).toEqual([
      'protein-target',
      'morning-stretch',
    ]);
  });

  it('Séances : modèle créé depuis la séance en cours', async () => {
    const KEY = STORAGE_KEYS.TRAINING_TEMPLATES;
    const at = '2026-01-01T00:00:00Z';
    stored.set(KEY, [{ id: 'mien', name: 'Mon modèle', createdAt: at, exercises: [] }]);
    const p = seances(); // modèles jamais lus
    p.currentSession = { id: 's', name: 'Séance', startedAt: at, entries: [] };
    p.templateName = 'Nouveau';
    await p.saveTemplateFromCurrent();
    expect(storage.set).not.toHaveBeenCalled();

    failReads = false;
    p.templateName = 'Nouveau';
    await p.saveTemplateFromCurrent();
    expect((stored.get(KEY) as { name: string }[]).map((t) => t.name)).toEqual([
      'Mon modèle',
      'Nouveau',
    ]);
  });

  it('Objectifs de force', async () => {
    const KEY = STORAGE_KEYS.STRENGTH_GOALS;
    const goal = (exerciseId: string) => ({
      id: exerciseId,
      exerciseId,
      kind: 'weight',
      targetKg: 120,
      createdAt: '2026-01-01T00:00:00Z',
    });
    stored.set(KEY, [goal('squat')]);
    const p = strengthGoals(); // objectifs jamais lus
    p.form = { id: '', exerciseId: 'bench', kind: 'weight', targetKg: '100', targetReps: '8' };
    await p.save();
    expect(storage.set).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledWith('ton objectif', expect.any(Error));

    failReads = false;
    await p.save();
    expect((stored.get(KEY) as { exerciseId: string }[]).map((g) => g.exerciseId)).toEqual([
      'squat',
      'bench',
    ]);
  });

  it('Eau : les jours précédents et les verres du jour restent', async () => {
    const KEY = STORAGE_KEYS.WELLNESS_WATER;
    const today = localDay(new Date());
    stored.set(KEY, addWater(addWater({}, '2026-01-05', 1500), today, 250));
    const p = waterTracker(); // eau jamais lue
    await p.add();
    expect(storage.set).not.toHaveBeenCalled();

    failReads = false;
    await p.add();
    const log = stored.get(KEY) as WaterLog;
    expect(waterTotal(log, '2026-01-05')).toBe(1500);
    expect(waterTotal(log, today)).toBe(250 + p.glass);
  });

  it('Programmes : saisir un 1RM garde les autres', async () => {
    const KEY = STORAGE_KEYS.PROGRAM_ONE_RMS;
    stored.set(KEY, { squat: 140, bench: 100 });
    const p = programsPage(); // 1RM jamais lus
    await p.setOneRm('deadlift', '180');
    expect(storage.set).not.toHaveBeenCalled();
    expect(p.oneRms).not.toHaveProperty('deadlift');

    failReads = false;
    await p.setOneRm('deadlift', '180');
    expect(stored.get(KEY)).toEqual({ squat: 140, bench: 100, deadlift: 180 });
    expect(p.oneRms).toMatchObject({ squat: 140, bench: 100, deadlift: 180 });
  });

  it('Objectifs de la semaine : le programme suivi ne remet pas les réglages par défaut', async () => {
    const KEY = STORAGE_KEYS.GOALS_WEEKLY;
    const mine = { targetSessions: 5, targetTonnageKg: 20000, xpAwardedWeek: '', planTarget: 0 };
    stored.set(KEY, mine);
    const s = goalsStore();
    await s.reload();
    await s.usePlanTarget(4); // l'accueil, sans action de la personne
    await s.commit();
    expect(stored.get(KEY)).toEqual(mine);

    failReads = false;
    await s.usePlanTarget(4);
    expect(stored.get(KEY)).toMatchObject({
      targetSessions: 5,
      targetTonnageKg: 20000,
      planTarget: 4,
    });
  });
});

describe('réglage touché pendant la lecture : gardé', () => {
  beforeEach(() => (failReads = false));

  it('Poids : objectif', async () => {
    stored.set(STORAGE_KEYS.BODYWEIGHT_GOAL, 90);
    const p = bodyweight();
    const reading = p.init();
    p.goalWeight = 78;
    p.goalDirty = true; // frappe dans « Objectif »
    await reading;
    expect(p.goalWeight).toBe(78);
  });

  it('Disques : charge changée, le reste relu', async () => {
    stored.set(STORAGE_KEYS.PLATE_PREFS, { barKg: 15, targetKg: 60, enabledPlates: [20, 10] });
    const p = plates();
    const reading = p.init();
    p.targetKg = 82.5;
    await reading;
    expect(p.targetKg).toBe(82.5);
    expect(p.barKg).toBe(15);
    expect(p.enabledPlates).toEqual([20, 10]);
  });

  it('Forme du jour : les réponses données avant la fin de la lecture comptent', async () => {
    const p = formCheckin();
    const reading = p.init();
    p.pickSleep('good');
    p.pickEnergy(4);
    await reading;
    expect(p.asks(2)).toBe(true);
    p.pickSoreness('none');
    await vi.waitFor(() => expect(p.done).toBe(true));
    expect(stored.get(STORAGE_KEYS.WELLNESS_CHECKINS)).toMatchObject({
      [localDay(new Date())]: { sleep: 'good', energy: 4, soreness: 'none' },
    });
  });

  it('Forme du jour : déjà donnée ce matin, elle l’emporte sur une touche trop tôt', async () => {
    const date = localDay(new Date());
    const mine = { date, sleep: 'bad', energy: 2, soreness: 'light' };
    stored.set(STORAGE_KEYS.WELLNESS_CHECKINS, { [date]: mine });
    const p = formCheckin();
    const reading = p.init();
    p.pickSleep('good');
    await reading;
    expect(p.done).toBe(true);
    expect(p.summary).toBe('Sommeil mauvais · énergie 2/5 · courbatures légères');
    p.edit();
    expect([p.sleep, p.energy, p.soreness]).toEqual(['bad', 2, 'light']);
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('Eau : changer de verre garde l’objectif choisi', async () => {
    stored.set(STORAGE_KEYS.WELLNESS_WATER_PREFS, { goalMl: 3000, glassMl: 250 });
    const p = waterTracker(); // réglages pas encore lus
    p.setGlass(500);
    await vi.waitFor(() => expect(storage.set).toHaveBeenCalled());
    expect(stored.get(STORAGE_KEYS.WELLNESS_WATER_PREFS)).toEqual({ goalMl: 3000, glassMl: 500 });
    await vi.waitFor(() => expect(p.goal).toBe(3000));
  });

  it('Eau : deux touches rapides comptent deux verres', async () => {
    const p = waterTracker();
    await Promise.all([p.add(), p.add()]);
    const log = stored.get(STORAGE_KEYS.WELLNESS_WATER) as WaterLog;
    expect(waterTotal(log, localDay(new Date()))).toBe(2 * p.glass);
  });
});
