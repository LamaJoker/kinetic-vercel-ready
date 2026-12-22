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
vi.mock('@capacitor/camera', () => ({ Camera: {}, CameraResultType: {}, CameraSource: {} }));

vi.mock('../../apps/web/src/lib/training/rest-alert', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

import { STORAGE_KEYS } from '@kinetic/core';
import { bodyweight } from '../../apps/web/src/pages/bodyweight.page.js';
import { mensurations } from '../../apps/web/src/pages/mensurations.page.js';
import { seances } from '../../apps/web/src/pages/seances.page.js';
import { strengthGoals } from '../../apps/web/src/components/strength-goals.js';
import { timersPage } from '../../apps/web/src/pages/timers.page.js';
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
});
