import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: vi.fn().mockResolvedValue({
    storage: {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn(),
      remove: vi.fn(),
      keys: vi.fn().mockResolvedValue([]),
      clear: vi.fn(),
    },
  }),
}));

vi.mock('../../apps/web/src/lib/openfoodfacts.js', () => ({
  normalizeBarcode: (raw: string) => (raw ?? '').replace(/\D/g, ''),
  fetchFoodByBarcode: vi.fn(),
}));

import { nutritionStore } from '../../apps/web/src/stores/nutrition.js';
import type { LoggedMeal, FoodEntry } from '../../apps/web/src/stores/nutrition.js';
import type { NutritionPlan } from '@kinetic/core';
import { getDeps } from '../../apps/web/src/deps.js';
import { fetchFoodByBarcode } from '../../apps/web/src/lib/openfoodfacts.js';

function makeMeal(overrides: Partial<LoggedMeal> = {}): LoggedMeal {
  return {
    id: 'meal-1',
    mealName: 'Breakfast',
    loggedAt: '2026-01-01T08:00:00.000Z',
    items: [
      {
        food: { name: 'Oats', kcalPer100: 370, proteinPer100: 13, carbsPer100: 67, fatPer100: 7 },
        grams: 100,
      },
    ],
    ...overrides,
  };
}

describe('nutritionStore.consumed', () => {
  let store: ReturnType<typeof nutritionStore>;

  beforeEach(() => {
    store = nutritionStore();
  });

  it('returns zero totals for empty log', () => {
    store.todayLog = [];
    const c = store.consumed;
    expect(c.kcal).toBe(0);
    expect(c.proteinG).toBe(0);
    expect(c.carbsG).toBe(0);
    expect(c.fatG).toBe(0);
  });

  it('sums macros from all meal items', () => {
    store.todayLog = [makeMeal()];
    const c = store.consumed;
    // 100g of oats: kcal=370, protein=13, carbs=67, fat=7
    expect(c.kcal).toBe(370);
    expect(c.proteinG).toBe(13);
    expect(c.carbsG).toBe(67);
    expect(c.fatG).toBe(7);
  });

  it('scales correctly by grams', () => {
    store.todayLog = [
      makeMeal({
        items: [
          {
            food: {
              name: 'Chicken',
              kcalPer100: 165,
              proteinPer100: 31,
              carbsPer100: 0,
              fatPer100: 3.6,
            },
            grams: 200,
          },
        ],
      }),
    ];
    const c = store.consumed;
    expect(c.kcal).toBe(Math.round(165 * 2));
    expect(c.proteinG).toBeCloseTo(31 * 2, 1);
  });

  it('sums across multiple meals', () => {
    store.todayLog = [
      makeMeal({
        id: 'meal-1',
        items: [
          {
            food: { name: 'A', kcalPer100: 100, proteinPer100: 10, carbsPer100: 10, fatPer100: 5 },
            grams: 100,
          },
        ],
      }),
      makeMeal({
        id: 'meal-2',
        items: [
          {
            food: { name: 'B', kcalPer100: 200, proteinPer100: 20, carbsPer100: 20, fatPer100: 10 },
            grams: 100,
          },
        ],
      }),
    ];
    const c = store.consumed;
    expect(c.kcal).toBe(300);
    expect(c.proteinG).toBeCloseTo(30, 1);
  });

  it('rounds kcal to integer', () => {
    store.todayLog = [
      makeMeal({
        items: [
          {
            food: { name: 'X', kcalPer100: 333, proteinPer100: 10, carbsPer100: 10, fatPer100: 5 },
            grams: 50,
          },
        ],
      }),
    ];
    const c = store.consumed;
    expect(Number.isInteger(c.kcal)).toBe(true);
  });
});

describe('nutritionStore.progress', () => {
  it('returns null when no plan', () => {
    const store = nutritionStore();
    store.plan = null;
    expect(store.progress).toBeNull();
  });

  it('returns a non-null progress object when plan has macros', () => {
    const store = nutritionStore();
    store.plan = {
      macros: { kcal: 2000, proteinG: 150, carbsG: 250, fatG: 65, fiberG: 30, waterMl: 2500 },
    } as NutritionPlan;
    store.todayLog = [];
    expect(store.progress).not.toBeNull();
  });
});

describe('nutritionStore initial state', () => {
  it('starts with loading=true and empty log', () => {
    const store = nutritionStore();
    expect(store.loading).toBe(true);
    expect(store.todayLog).toHaveLength(0);
    expect(store.plan).toBeNull();
  });
});

// ─── remaining getter ─────────────────────────────────────────────────────────

describe('nutritionStore.remaining', () => {
  it('returns null when plan is not set', () => {
    const store = nutritionStore();
    expect(store.remaining).toBeNull();
  });

  it('computes remaining macros by subtracting consumed from target', () => {
    const store = nutritionStore();
    store.plan = {
      macros: { kcal: 2000, proteinG: 150, carbsG: 250, fatG: 65 },
    } as NutritionPlan;
    store.todayLog = [makeMeal()]; // 370 kcal, 13g prot, 67g carbs, 7g fat
    const r = store.remaining!;
    expect(r.kcal).toBe(2000 - 370);
    expect(r.proteinG).toBeCloseTo(150 - 13, 1);
    expect(r.carbsG).toBeCloseTo(250 - 67, 1);
    expect(r.fatG).toBeCloseTo(65 - 7, 1);
  });

  it('clamps remaining to 0 when consumed exceeds target', () => {
    const store = nutritionStore();
    store.plan = {
      macros: { kcal: 100, proteinG: 5, carbsG: 10, fatG: 3 },
    } as NutritionPlan;
    store.todayLog = [makeMeal()]; // 370 kcal > 100 target
    const r = store.remaining!;
    expect(r.kcal).toBe(0);
    expect(r.proteinG).toBe(0);
    expect(r.carbsG).toBe(0);
    expect(r.fatG).toBe(0);
  });
});

// ─── init ─────────────────────────────────────────────────────────────────────

describe('nutritionStore.init', () => {
  it('sets loading=false and defaults to empty state when storage is empty', async () => {
    const store = nutritionStore();
    await store.init();
    expect(store.loading).toBe(false);
    expect(store.plan).toBeNull();
    expect(store.todayLog).toHaveLength(0);
  });

  it('loads plan and log from storage', async () => {
    const mockPlan = {
      macros: { kcal: 2000, proteinG: 150, carbsG: 250, fatG: 65 },
    } as NutritionPlan;
    const mockLog = [makeMeal()];

    vi.mocked(getDeps).mockResolvedValueOnce({
      storage: {
        get: vi
          .fn()
          .mockResolvedValueOnce(mockPlan) // KEY_PLAN
          .mockResolvedValueOnce(mockLog), // KEY_LOG
        set: vi.fn(),
        remove: vi.fn(),
        keys: vi.fn().mockResolvedValue([]),
        clear: vi.fn(),
      },
    } as unknown as Awaited<ReturnType<typeof getDeps>>);

    const store = nutritionStore();
    await store.init();

    expect(store.plan).toEqual(mockPlan);
    expect(store.todayLog).toEqual(mockLog);
    expect(store.loading).toBe(false);
  });

  it('handles getDeps failure gracefully, keeps loading=false', async () => {
    vi.mocked(getDeps).mockRejectedValueOnce(new Error('storage unavailable'));
    const store = nutritionStore();
    await store.init();
    expect(store.loading).toBe(false);
  });
});

// ─── addMealItem ──────────────────────────────────────────────────────────────

const egg: FoodEntry = {
  name: 'Egg',
  kcalPer100: 155,
  proteinPer100: 13,
  carbsPer100: 1,
  fatPer100: 11,
};
const toast: FoodEntry = {
  name: 'Toast',
  kcalPer100: 265,
  proteinPer100: 9,
  carbsPer100: 49,
  fatPer100: 3,
};

describe('nutritionStore.addMealItem', () => {
  let store: ReturnType<typeof nutritionStore>;
  const dispatchFn = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('window', { dispatchEvent: dispatchFn });
    store = nutritionStore();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('returns false and notifies for zero grams', async () => {
    const result = await store.addMealItem('Breakfast', egg, 0);
    expect(result).toBe(false);
    expect(dispatchFn).toHaveBeenCalledTimes(1);
  });

  it('returns false for negative grams', async () => {
    const result = await store.addMealItem('Breakfast', egg, -50);
    expect(result).toBe(false);
  });

  it('returns false for NaN grams', async () => {
    const result = await store.addMealItem('Breakfast', egg, NaN);
    expect(result).toBe(false);
  });

  it('returns false immediately when meal is already pending', async () => {
    store._pendingMealNames = ['Breakfast'];
    const result = await store.addMealItem('Breakfast', egg, 100);
    expect(result).toBe(false);
  });

  it('creates a new meal entry and returns true', async () => {
    const result = await store.addMealItem('Breakfast', egg, 100);
    expect(result).toBe(true);
    expect(store.todayLog).toHaveLength(1);
    expect(store.todayLog[0]!.mealName).toBe('Breakfast');
    expect(store.todayLog[0]!.items[0]!.food.name).toBe('Egg');
    expect(store.todayLog[0]!.items[0]!.grams).toBe(100);
  });

  it('removes the meal name from _pendingMealNames on completion', async () => {
    await store.addMealItem('Breakfast', egg, 100);
    expect(store._pendingMealNames).not.toContain('Breakfast');
  });

  it('appends item to an existing meal (stateful storage)', async () => {
    // Use a stateful storage mock so the second get() sees the first write
    const stored = new Map<string, unknown>();
    vi.mocked(getDeps).mockResolvedValue({
      storage: {
        get: vi.fn().mockImplementation((k: string) => Promise.resolve(stored.get(k) ?? null)),
        set: vi.fn().mockImplementation((k: string, v: unknown) => {
          stored.set(k, v);
          return Promise.resolve();
        }),
        remove: vi.fn(),
        keys: vi.fn().mockResolvedValue([]),
        clear: vi.fn(),
      },
    } as unknown as Awaited<ReturnType<typeof getDeps>>);

    await store.addMealItem('Breakfast', egg, 100);
    await store.addMealItem('Breakfast', toast, 50);

    expect(store.todayLog).toHaveLength(1);
    expect(store.todayLog[0]!.items).toHaveLength(2);
    expect(store.todayLog[0]!.items[1]!.food.name).toBe('Toast');
  });

  it('passes other meals through unchanged when updating one meal (covers line 131 : m branch)', async () => {
    // Two distinct meals in storage; updating Lunch causes Breakfast to hit the `: m` pass-through
    const stored = new Map<string, unknown>();
    vi.mocked(getDeps).mockResolvedValue({
      storage: {
        get: vi.fn().mockImplementation((k: string) => Promise.resolve(stored.get(k) ?? null)),
        set: vi.fn().mockImplementation((k: string, v: unknown) => {
          stored.set(k, v);
          return Promise.resolve();
        }),
        remove: vi.fn(),
        keys: vi.fn().mockResolvedValue([]),
        clear: vi.fn(),
      },
    } as unknown as Awaited<ReturnType<typeof getDeps>>);

    await store.addMealItem('Breakfast', egg, 100); // creates Breakfast meal
    await store.addMealItem('Lunch', toast, 50); // creates Lunch meal
    // Adding another item to Lunch → map processes Breakfast (? m) and Lunch (update)
    await store.addMealItem('Lunch', egg, 30);

    expect(store.todayLog).toHaveLength(2);
    const breakfast = store.todayLog.find((m) => m.mealName === 'Breakfast');
    const lunch = store.todayLog.find((m) => m.mealName === 'Lunch');
    expect(breakfast?.items).toHaveLength(1);
    expect(lunch?.items).toHaveLength(2);
  });
});

// ─── removeMealItem ───────────────────────────────────────────────────────────

describe('nutritionStore.removeMealItem', () => {
  let store: ReturnType<typeof nutritionStore>;

  beforeEach(() => {
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    store = nutritionStore();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('removes the item at the given index from storage and in-memory state', async () => {
    const stored = new Map<string, unknown>();
    vi.mocked(getDeps).mockResolvedValue({
      storage: {
        get: vi.fn().mockImplementation((k: string) => Promise.resolve(stored.get(k) ?? null)),
        set: vi.fn().mockImplementation((k: string, v: unknown) => {
          stored.set(k, v);
          return Promise.resolve();
        }),
        remove: vi.fn(),
        keys: vi.fn().mockResolvedValue([]),
        clear: vi.fn(),
      },
    } as unknown as Awaited<ReturnType<typeof getDeps>>);

    await store.addMealItem('Breakfast', egg, 100);
    await store.addMealItem('Breakfast', toast, 50);
    await store.removeMealItem('Breakfast', 0); // remove Egg

    expect(store.todayLog[0]!.items).toHaveLength(1);
    expect(store.todayLog[0]!.items[0]!.food.name).toBe('Toast');
  });

  it('handles removal gracefully when meal is not found in storage', async () => {
    // storage returns null → rawLog = [] → mapping produces []
    await expect(store.removeMealItem('Nonexistent', 0)).resolves.not.toThrow();
  });

  it('passes other meals through unchanged when removing from one meal (covers line 165 : m branch)', async () => {
    const stored = new Map<string, unknown>();
    vi.mocked(getDeps).mockResolvedValue({
      storage: {
        get: vi.fn().mockImplementation((k: string) => Promise.resolve(stored.get(k) ?? null)),
        set: vi.fn().mockImplementation((k: string, v: unknown) => {
          stored.set(k, v);
          return Promise.resolve();
        }),
        remove: vi.fn(),
        keys: vi.fn().mockResolvedValue([]),
        clear: vi.fn(),
      },
    } as unknown as Awaited<ReturnType<typeof getDeps>>);

    await store.addMealItem('Breakfast', egg, 100);
    await store.addMealItem('Breakfast', toast, 50);
    await store.addMealItem('Lunch', egg, 80);

    // Remove first item from Breakfast → Lunch hits the `: m` pass-through branch
    await store.removeMealItem('Breakfast', 0);

    expect(store.todayLog).toHaveLength(2);
    const breakfast = store.todayLog.find((m) => m.mealName === 'Breakfast');
    const lunch = store.todayLog.find((m) => m.mealName === 'Lunch');
    expect(breakfast?.items).toHaveLength(1);
    expect(breakfast?.items[0]!.food.name).toBe('Toast');
    expect(lunch?.items).toHaveLength(1);
  });

  it('drops a meal from the log once its last item is removed', async () => {
    const stored = new Map<string, unknown>();
    vi.mocked(getDeps).mockResolvedValue({
      storage: {
        get: vi.fn().mockImplementation((k: string) => Promise.resolve(stored.get(k) ?? null)),
        set: vi.fn().mockImplementation((k: string, v: unknown) => {
          stored.set(k, v);
          return Promise.resolve();
        }),
        remove: vi.fn(),
        keys: vi.fn().mockResolvedValue([]),
        clear: vi.fn(),
      },
    } as unknown as Awaited<ReturnType<typeof getDeps>>);

    await store.addMealItem('Breakfast', egg, 100);
    await store.addMealItem('Lunch', toast, 50);
    await store.removeMealItem('Breakfast', 0);

    expect(store.todayLog.map((m) => m.mealName)).toEqual(['Lunch']);
    const persisted = [...stored.values()][0] as { mealName: string }[];
    expect(persisted.map((m) => m.mealName)).toEqual(['Lunch']);
  });
});

// ─── recalculatePlan ─────────────────────────────────────────────────────────

describe('nutritionStore.recalculatePlan', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('is a no-op when no user profile is stored', async () => {
    // Default mock: storage.get returns null → profile is null → early return
    const store = nutritionStore();
    await store.recalculatePlan();
    expect(store.plan).toBeNull(); // unchanged
  });

  it('builds a plan and persists it when profile is available', async () => {
    const mockSet = vi.fn();
    vi.mocked(getDeps).mockResolvedValueOnce({
      storage: {
        get: vi.fn().mockResolvedValue({
          sex: 'male',
          ageYears: 30,
          heightCm: 180,
          weightKg: 80,
          bodyFatPct: null,
          activity: 'moderate',
          goal: 'maintain',
        }),
        set: mockSet,
        remove: vi.fn(),
        keys: vi.fn().mockResolvedValue([]),
        clear: vi.fn(),
      },
    } as unknown as Awaited<ReturnType<typeof getDeps>>);

    const store = nutritionStore();
    await store.recalculatePlan();

    expect(store.plan).not.toBeNull();
    expect(store.plan?.macros.kcal).toBeGreaterThan(0);
    expect(mockSet).toHaveBeenCalledOnce();
  });

  it('catches errors without throwing when getDeps fails', async () => {
    vi.mocked(getDeps).mockRejectedValueOnce(new Error('IDB unavailable'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const store = nutritionStore();
    await expect(store.recalculatePlan()).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('recalculate failed'),
      expect.any(Error),
    );
    errorSpy.mockRestore();
  });
});

// ─── addMealItem error path ───────────────────────────────────────────────────

describe('nutritionStore.addMealItem — storage.set failure', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('returns false and dispatches error notification when storage.set throws', async () => {
    const dispatchFn = vi.fn();
    vi.stubGlobal('window', { dispatchEvent: dispatchFn });

    vi.mocked(getDeps).mockResolvedValueOnce({
      storage: {
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn().mockRejectedValue(new Error('IDB write error')),
        remove: vi.fn(),
        keys: vi.fn().mockResolvedValue([]),
        clear: vi.fn(),
      },
    } as unknown as Awaited<ReturnType<typeof getDeps>>);

    const store = nutritionStore();
    const result = await store.addMealItem('Breakfast', egg, 100);

    expect(result).toBe(false);
    expect(dispatchFn).toHaveBeenCalledOnce();
    // Pending name must be released even on failure
    expect(store._pendingMealNames).not.toContain('Breakfast');
  });
});

// ─── removeMealItem error path ────────────────────────────────────────────────

describe('nutritionStore.removeMealItem — storage.set failure', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('dispatches error notification when storage.set throws', async () => {
    const dispatchFn = vi.fn();
    vi.stubGlobal('window', { dispatchEvent: dispatchFn });

    vi.mocked(getDeps).mockResolvedValueOnce({
      storage: {
        get: vi.fn().mockResolvedValue([makeMeal()]),
        set: vi.fn().mockRejectedValue(new Error('disk full')),
        remove: vi.fn(),
        keys: vi.fn().mockResolvedValue([]),
        clear: vi.fn(),
      },
    } as unknown as Awaited<ReturnType<typeof getDeps>>);

    const store = nutritionStore();
    store.todayLog = [makeMeal()];
    await store.removeMealItem('Breakfast', 0);

    expect(dispatchFn).toHaveBeenCalledOnce();
    // In-memory state must not be mutated when storage failed
    expect(store.todayLog).toHaveLength(1);
  });
});

// ─── scanBarcode (OpenFoodFacts) ───────────────────────────────────────────────
describe('nutritionStore.scanBarcode', () => {
  let store: ReturnType<typeof nutritionStore>;
  const dispatchFn = vi.fn();
  const mockFetch = vi.mocked(fetchFoodByBarcode);

  beforeEach(() => {
    vi.stubGlobal('window', { dispatchEvent: dispatchFn });
    store = nutritionStore();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('returns null and notifies for a too-short barcode (no network call)', async () => {
    const r = await store.scanBarcode('123');
    expect(r).toBeNull();
    expect(dispatchFn).toHaveBeenCalledTimes(1);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('returns null and notifies when the product is not found', async () => {
    mockFetch.mockResolvedValueOnce(null);
    const r = await store.scanBarcode('3017620422003');
    expect(r).toBeNull();
    expect(dispatchFn).toHaveBeenCalledTimes(1);
  });

  it('sans réseau : ne dit pas que le produit est introuvable', async () => {
    const told = () => (dispatchFn.mock.calls.at(-1)![0] as CustomEvent).detail.message;
    mockFetch.mockResolvedValueOnce('offline');
    expect(await store.scanBarcode('3017620422003')).toBeNull();
    expect(told()).toMatch(/ne répond pas/);
    mockFetch.mockResolvedValueOnce(null);
    await store.scanBarcode('3017620422003');
    expect(told()).toMatch(/introuvable/);
  });

  it('maps a found product to a FoodEntry with the brand appended to the name', async () => {
    mockFetch.mockResolvedValueOnce({
      barcode: '3017620422003',
      name: 'Nutella',
      brand: 'Ferrero',
      kcalPer100: 539,
      proteinPer100: 6.3,
      carbsPer100: 57.5,
      fatPer100: 30.9,
    });
    const r = await store.scanBarcode('3017620422003');
    expect(r).toEqual({
      name: 'Nutella (Ferrero)',
      kcalPer100: 539,
      proteinPer100: 6.3,
      carbsPer100: 57.5,
      fatPer100: 30.9,
    });
  });

  it('uses the product name as-is when there is no brand', async () => {
    mockFetch.mockResolvedValueOnce({
      barcode: '11111111',
      name: 'Yaourt nature',
      kcalPer100: 60,
      proteinPer100: 4,
      carbsPer100: 5,
      fatPer100: 3,
    });
    const r = await store.scanBarcode('11111111');
    expect(r?.name).toBe('Yaourt nature');
  });
});
