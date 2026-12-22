/**
 * Page Nutrition — geste fait avant la fin de la lecture (téléphone lent) : le choix reste
 * affiché et rien de ce qui était enregistré n'est perdu.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored = new Map<string, unknown>();
/** Lectures retenues (téléphone lent) jusqu'à `release()`. */
let gate: Promise<void> = Promise.resolve();
const storage = {
  get: vi.fn(async (k: string) => {
    const value = stored.has(k) ? structuredClone(stored.get(k)) : null;
    await gate;
    return value;
  }),
  set: vi.fn(async (k: string, v: unknown) => void stored.set(k, structuredClone(v))),
  remove: vi.fn(),
  keys: vi.fn(async () => [...stored.keys()]),
  clear: vi.fn(),
};

vi.mock('../../apps/web/src/deps', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/lib/openfoodfacts.js', () => ({
  normalizeBarcode: (raw: string) => raw,
  fetchFoodByBarcode: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/barcode-camera', () => ({
  cameraScanSupported: () => false,
  scanBarcodeWithCamera: vi.fn(),
  cameraScanMessage: () => '',
}));
vi.mock('../../apps/web/src/lib/haptics', () => ({ hapticLight: vi.fn(), hapticSuccess: vi.fn() }));
vi.mock('../../apps/web/src/lib/notify', () => ({
  notify: vi.fn(),
}));
const { notifyWriteFailed } = vi.hoisted(() => ({
  notifyWriteFailed: vi.fn((_what: string, _err: unknown) => {}),
}));
vi.mock('../../apps/web/src/lib/write-errors', () => ({ notifyWriteFailed }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
  registerPlugin: () => ({}),
}));

// Store réel, servi par Alpine.store('nutrition').
import { nutritionStore } from '../../apps/web/src/stores/nutrition.js';
let store: ReturnType<typeof nutritionStore>;
vi.mock('alpinejs', () => ({ default: { store: () => store } }));

import { DEFAULT_NUTRITION_PREFS, STORAGE_KEYS } from '@kinetic/core';
import { nutrition } from '../../apps/web/src/pages/nutrition.page.js';

const { NUTRITION_PREFS, NUTRITION_FAVORITES, NUTRITION_RECENTS } = STORAGE_KEYS;
const skyr = { name: 'Skyr', kcalPer100: 60, proteinPer100: 11, carbsPer100: 4, fatPer100: 0.2 };
const rice = { name: 'Riz', kcalPer100: 130, proteinPer100: 3, carbsPer100: 28, fatPer100: 0.3 };
const SAVED = {
  ...DEFAULT_NUTRITION_PREFS,
  mealsPerDay: 3,
  proteinPerMealG: 42,
  calibratedKcal: 2310,
  calibratedAt: '2026-12-01',
};
const names = (key: string) =>
  (stored.get(key) as Array<{ name?: string; food?: { name: string } }>).map(
    (f) => f.name ?? f.food?.name,
  );
const settle = () => new Promise((r) => setTimeout(r, 5));

let release: () => void;
beforeEach(() => {
  stored.clear();
  notifyWriteFailed.mockClear();
  store = nutritionStore();
  gate = new Promise((done) => (release = done));
  stored.set(NUTRITION_PREFS, SAVED);
});

describe('geste avant la fin de la lecture', () => {
  it('« 5 repas » : gardé à l’écran, les autres réglages enregistrés aussi', async () => {
    const p = nutrition();
    const loading = p.loadLibrary();
    p.setMealsPerDay(5);
    expect(p.prefs.mealsPerDay).toBe(5);
    await settle();
    expect(stored.get(NUTRITION_PREFS)).toEqual(SAVED); // rien écrit par-dessus
    release();
    await loading;
    await settle();
    expect(p.prefs.mealsPerDay).toBe(5);
    expect(p.perMealInput).toBe(42);
    expect(stored.get(NUTRITION_PREFS)).toEqual({ ...SAVED, mealsPerDay: 5 });
  });

  it('objectif par repas saisi trop tôt : il remplace l’ancien, seul', async () => {
    const p = nutrition();
    const loading = p.loadLibrary();
    p.perMealInput = 35;
    const saving = p.savePrefs();
    release();
    await Promise.all([loading, saving]);
    expect(p.perMealInput).toBe(35);
    expect(stored.get(NUTRITION_PREFS)).toEqual({ ...SAVED, proteinPerMealG: 35 });
  });

  it('étoile et aliment récent : ajoutés à la liste enregistrée, pas à une liste vide', async () => {
    stored.set(NUTRITION_FAVORITES, [{ ...rice, meals: ['Dîner'] }]);
    stored.set(NUTRITION_RECENTS, [{ food: rice, grams: 150, usedAt: '2026-12-14T12:00:00Z' }]);
    const p = nutrition();
    void p.loadLibrary();
    const done = Promise.all([p.toggleFav(skyr, 'Matin'), p._remember({ food: skyr, grams: 200 })]);
    release();
    await done;
    expect(names(NUTRITION_FAVORITES).sort()).toEqual(['Riz', 'Skyr']);
    expect(names(NUTRITION_RECENTS)).toEqual(['Skyr', 'Riz']);
  });

  it('lecture impossible : rien n’est écrit, et l’échec est signalé', async () => {
    storage.get.mockRejectedValue(new Error('idb'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const p = nutrition();
    p.setMealsPerDay(5);
    await p.toggleFav(skyr, 'Matin');
    await settle();
    expect(stored.get(NUTRITION_PREFS)).toEqual(SAVED);
    expect(stored.has(NUTRITION_FAVORITES)).toBe(false);
    expect(notifyWriteFailed.mock.calls.map((c) => c[0])).toEqual([
      'tes réglages de protéines',
      'tes favoris',
    ]);
  });
});
