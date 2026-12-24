/**
 * Page Nutrition — stagnation du poids : carte « Ton poids ne baisse / monte pas » avec
 * un nouvel objectif calculé sur 4 semaines de repas notés et de pesées ; « Passer à … »
 * l'applique (maintenance mesurée gardée dans les réglages, plan recalculé), « Plus
 * tard » l'écarte 7 jours, « Revenir au calcul standard » rend l'objectif par formule.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const stored = new Map<string, unknown>();
const storage = {
  get: vi.fn(async (k: string) => (stored.has(k) ? structuredClone(stored.get(k)) : null)),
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
const notifySpy = vi.fn();
vi.mock('../../apps/web/src/lib/notify', () => ({
  notify: (...a: unknown[]) => notifySpy(...a),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
  registerPlugin: () => ({}),
}));

// Store réel, servi par Alpine.store('nutrition').
import { nutritionStore } from '../../apps/web/src/stores/nutrition.js';
let store: ReturnType<typeof nutritionStore>;
vi.mock('alpinejs', () => ({ default: { store: () => store } }));

import { STORAGE_KEYS, shiftDay, buildNutritionPlan, toUserMeasurements } from '@kinetic/core';
import { nutrition } from '../../apps/web/src/pages/nutrition.page.js';

const TODAY = '2026-12-15';
const LOG = STORAGE_KEYS.NUTRITION_LOG;
const PROFILE = {
  sex: 'male',
  ageYears: 28,
  heightCm: 178,
  weightKg: 72.7,
  activity: 'moderate',
  goal: 'lose_fat',
};
const formulaTarget = (goal = 'lose_fat') =>
  buildNutritionPlan(toUserMeasurements({ ...PROFILE, goal })!).targetKcal;

/** 28 jours notés à `kcal` par jour, pesées stables (ou pente `kgPerWeek`). */
function seed(kcal: number, kgPerWeek = 0, goal = 'lose_fat') {
  stored.set(STORAGE_KEYS.USER_PROFILE, { ...PROFILE, goal });
  const food = { name: 'Repas', kcalPer100: 100, proteinPer100: 8, carbsPer100: 10, fatPer100: 3 };
  for (let i = 1; i <= 28; i++)
    stored.set(LOG(shiftDay(TODAY, -i)), [
      { id: `m${i}`, mealName: 'Midi', loggedAt: 'x', items: [{ food, grams: kcal }] },
    ]);
  const weights = [];
  for (let d = -28; d <= 0; d += 3)
    weights.push({ date: shiftDay(TODAY, d), weight: 72.7 + ((d + 28) / 7) * kgPerWeek });
  stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, weights);
}

const prefs = () => stored.get(STORAGE_KEYS.NUTRITION_PREFS) as Record<string, unknown>;

beforeEach(() => {
  stored.clear();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 15, 10, 0));
  store = nutritionStore();
  vi.stubGlobal('window', {
    location: { pathname: '/nutrition', search: '' },
    history: { state: { kIdx: 3 }, replaceState: vi.fn() },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ json: async () => [] })),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('stagnation du poids', () => {
  it('perte : poids stable 400 kcal sous l’objectif → nouvel objectif, appliqué et annulable', async () => {
    const before = formulaTarget();
    seed(before - 400);
    const p = nutrition();
    await p.init();
    expect(store.plan!.macros.kcal).toBe(before);
    expect(p.stallTitle()).toBe('Ton poids ne baisse pas');
    expect(p.stallText()).toMatch(/ton poids est resté stable/);
    expect(p.stallCanApply()).toBe(true);
    expect(p.stallApplyLabel()).toMatch(/^Passer à [\d\u202f\u00a0 ]+ kcal$/);
    const proposed = p.stall!.kind === 'adjust' ? p.stall!.newTargetKcal : 0;

    await p.applyStall();
    expect(prefs()).toMatchObject({ calibratedAt: TODAY });
    expect(prefs().calibratedKcal).toBe(Math.round((before - 400) / 50) * 50);
    expect(store.plan!.measuredMaintenance).toBe(true);
    expect(Math.abs(store.plan!.macros.kcal - proposed)).toBeLessThanOrEqual(50);
    expect(store.plan!.macros.kcal).toBeLessThan(before);
    expect(p.stall).toBeNull();
    expect(p.calibrated()).toBe(true);
    expect(p.calibratedText()).toMatch(/^Objectif calculé sur ta maintenance mesurée/);
    expect(notifySpy).toHaveBeenCalledWith('success', expect.stringMatching(/^Nouvel objectif/));

    // Rouverte le lendemain : pas de nouvelle proposition (3 semaines d'attente).
    const again = nutrition();
    await again.init();
    expect(again.stall).toBeNull();
    expect(store.plan!.measuredMaintenance).toBe(true);

    await again.resetCalibration();
    expect(prefs().calibratedKcal).toBeNull();
    expect(store.plan!.macros.kcal).toBe(before);
    expect(again.calibrated()).toBe(false);
  });

  it('prise : poids qui ne monte pas → objectif plus haut', async () => {
    const before = formulaTarget('gain_muscle');
    seed(before, 0, 'gain_muscle');
    const p = nutrition();
    await p.init();
    expect(p.stallTitle()).toBe('Ton poids ne monte pas');
    await p.applyStall();
    expect(store.plan!.macros.kcal).toBeGreaterThan(before);
  });

  it('objectif non tenu : conseil sans bouton ; « Plus tard » écarte la carte 7 jours', async () => {
    seed(formulaTarget() + 400);
    const p = nutrition();
    await p.init();
    expect(p.stallText()).toMatch(/au-dessus de ton objectif/);
    expect(p.stallCanApply()).toBe(false);
    await p.dismissStall();
    expect(p.stall).toBeNull();
    expect(prefs().stallDismissedAt).toBe(TODAY);
    const again = nutrition();
    await again.init();
    expect(again.stall).toBeNull();
  });

  it('poids qui baisse comme prévu : pas de carte', async () => {
    seed(formulaTarget(), -0.4);
    const p = nutrition();
    await p.init();
    expect(p.stall).toBeNull();
  });
});

describe('jours « impossibles à noter »', () => {
  it('des repas dehors non notés ne faussent plus la maintenance mesurée', async () => {
    const before = formulaTarget();
    seed(before); // poids stable en mangeant à l'objectif : maintenance réelle ≈ objectif
    const food = {
      name: 'Repas',
      kcalPer100: 100,
      proteinPer100: 8,
      carbsPer100: 10,
      fatPer100: 3,
    };
    const out: string[] = [];
    for (let i = 2; i <= 28; i += 4) {
      const d = shiftDay(TODAY, -i);
      out.push(d);
      stored.set(LOG(d), [
        { id: `o${i}`, mealName: 'Midi', loggedAt: 'x', items: [{ food, grams: 300 }] },
      ]);
    }
    const p = nutrition();
    await p.init();
    // 7 jours à moitié notés : la moyenne passe sous la dépense au repos, on parle du journal
    // sans proposer d'objectif.
    expect(p.stall).toMatchObject({ kind: 'adherence' });
    expect(p.stall!.kind === 'adherence' && p.stall!.avgKcal).toBeLessThan(before - 300);
    expect(p.stallText()).toMatch(/il manque donc des aliments dans ton journal/);
    expect(p.stallCanApply()).toBe(false);

    stored.set(
      STORAGE_KEYS.NUTRITION_UNLOGGABLE,
      Object.fromEntries(out.map((d) => [d, { off: true, at: 'x' }])),
    );
    const again = nutrition();
    await again.init();
    expect(again.stall).toMatchObject({ avgKcal: before });
    const fixed = again.stall!.kind === 'adjust' ? again.stall!.maintenanceKcal : 0;
    expect(Math.abs(fixed - before)).toBeLessThanOrEqual(50);
  });
});

describe('point de la semaine (v10.2.0)', () => {
  it('poids du profil dépassé : « Passer à … » corrige le profil et le plan, une seule fois', async () => {
    seed(1700, -0.6);
    stored.set(STORAGE_KEYS.USER_PROFILE, { ...PROFILE, weightKg: 92, createdAt: '2026-05-01' });
    const p = nutrition();
    await p.init();
    expect(store.plan!.macros.kcal).toBe(
      buildNutritionPlan(toUserMeasurements({ ...PROFILE, weightKg: 92 })!).targetKcal,
    );
    expect(p.stallTitle()).toBe('Ton poids a changé');
    const announced = p.stallApplyLabel().replace(/\D/g, '');
    await p.applyStall();
    const profile = stored.get(STORAGE_KEYS.USER_PROFILE) as Record<string, unknown>;
    expect(profile.weightKg).toBeCloseTo(70.4, 0);
    expect(profile).toMatchObject({ weightAt: TODAY, goal: 'lose_fat', createdAt: '2026-05-01' });
    expect(String(store.plan!.macros.kcal)).toBe(announced);
    expect(p.stall?.kind).not.toBe('weight');
  });

  it('résumé sans correction : trois lignes, « Vu » le range 7 jours', async () => {
    seed(formulaTarget(), -0.5);
    const p = nutrition();
    await p.init();
    expect(p.stallTitle()).toBe('Ta semaine');
    expect(p.weekRows().map((r) => r.label)).toEqual(['Calories', 'Protéines', 'Poids']);
    expect(p.stallCanApply()).toBe(false);
    expect(p.stallCloseLabel()).toBe('Vu');
    await p.dismissStall();
    expect(p.week).toBeNull();
    const again = nutrition();
    await again.init();
    expect(again.week).toBeNull();
  });

  it('écriture du profil impossible : objectif inchangé et message', async () => {
    seed(1700, -0.6);
    stored.set(STORAGE_KEYS.USER_PROFILE, { ...PROFILE, weightKg: 92 });
    const p = nutrition();
    await p.init();
    const before = store.plan!.macros.kcal;
    storage.set.mockRejectedValueOnce(new Error('plein'));
    await p.applyStall();
    expect(store.plan!.macros.kcal).toBe(before);
    expect(p.stall?.kind).toBe('weight');
    expect(notifySpy).toHaveBeenCalled();
  });
});
