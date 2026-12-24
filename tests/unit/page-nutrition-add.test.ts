/** Page Nutrition — renseigner facilement : mes aliments, marques, aliment absent, saisie libre. */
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
  searchFoodsOnline: (q: string) => online(q),
}));
vi.mock('../../apps/web/src/lib/barcode-camera', () => ({
  cameraScanSupported: () => false,
  scanBarcodeWithCamera: vi.fn(),
  cameraScanMessage: () => '',
}));
vi.mock('../../apps/web/src/lib/haptics', () => ({ hapticLight: vi.fn(), hapticSuccess: vi.fn() }));
const online = vi.fn();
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

import { STORAGE_KEYS } from '@kinetic/core';
import { nutrition } from '../../apps/web/src/pages/nutrition.page.js';
import { fetchFoodByBarcode } from '../../apps/web/src/lib/openfoodfacts.js';

const PLAN = {
  bmrKcal: 1800,
  tdeeKcal: 2700,
  targetKcal: 2500,
  macros: { kcal: 2500, proteinG: 160, carbsG: 300, fatG: 70, fiberG: 30, waterMl: 2500 },
  notes: [],
  weeklyFatLossG: null,
};

const egg = { name: 'Œuf', kcalPer100: 150, proteinPer100: 12, carbsPer100: 1, fatPer100: 10 };

const DB = [
  { id: 'skyr', name: 'Skyr nature', kcal: 60, protein: 10.5, carbs: 4, fat: 0.2 },
  ...Array.from({ length: 12 }, (_, i) => ({
    id: `p${i}`,
    name: `Pain ${i}`,
    kcal: 250,
    protein: 9,
    carbs: 50,
    fat: 1,
  })),
];

beforeEach(() => {
  stored.clear();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 2, 10, 0));
  store = nutritionStore();
  vi.stubGlobal('window', {
    location: { pathname: '/nutrition', search: '' },
    history: { state: { kIdx: 3 }, replaceState: vi.fn() },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => f());
  vi.stubGlobal('document', { getElementById: () => null, querySelector: () => null });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => DB })),
  );
  stored.set(STORAGE_KEYS.NUTRITION_PLAN, PLAN);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openSheet() {
  const p = nutrition();
  await p.init();
  await p.loadLibrary();
  p.openAdd('Midi');
  return p;
}
const type = async (p: ReturnType<typeof nutrition>, q: string) => {
  p.foodQuery = q;
  await p.typedFood();
};

describe('chercher un aliment', () => {
  it('« Voir plus », puis message et création si rien ne correspond', async () => {
    const p = await openSheet();
    await type(p, 'pain');
    const first = p.foodResults.length;
    expect(p.foodHasMore).toBe(true);
    await p.moreFoods();
    expect(p.foodResults.length).toBeGreaterThan(first);
    await type(p, 'gratin de mamie');
    expect(p.noFood).toBe(true);
    p.createFood();
    expect(p.newMeal.name).toBe('Gratin de mamie');
    expect(p.newMeal.mealName).toBe('Midi');
    expect(p.noFood).toBe(false);
  });

  it('mes propres aliments sont dans la recherche', async () => {
    stored.set(STORAGE_KEYS.NUTRITION_RECENTS, [
      { food: { ...egg, name: 'Gratin de mamie' }, grams: 250 },
    ]);
    const p = await openSheet();
    await type(p, 'gratin mamie');
    expect(p.foodResults.map((f) => f.name)).toEqual(['Gratin de mamie']);
    p.selectFood(p.foodResults[0]!);
    expect(p.newMeal.grams).toBe(250);
  });

  it('un repas en une phrase, sans virgules : chaque quantité à son aliment', async () => {
    const p = await openSheet();
    await type(p, 'skyr 150g pain 60g truc');
    expect(p.mealLines.map((l) => [l.choices[l.pick]?.name, l.grams])).toEqual([
      ['Skyr nature', 150],
      ['Pain 0', 60],
      [undefined, 100],
    ]);
    expect(p.foodResults).toEqual([]);
    await p.addMealLines();
    expect(store.dayLog.at(-1)!.items.map((i) => [i.food.name, i.grams])).toEqual([
      ['Skyr nature', 150],
      ['Pain 0', 60],
    ]);
    // Un seul aliment, sans quantité : la recherche habituelle.
    p.openAdd('Midi');
    await type(p, 'skyr nature');
    expect(p.mealLines).toEqual([]);
    expect(p.foodResults[0]?.name).toBe('Skyr nature');
  });

  it('marques : à la demande, avec la marque dans le nom ; panne expliquée', async () => {
    const p = await openSheet();
    await type(p, 'skyr');
    expect(online).not.toHaveBeenCalled();
    online.mockResolvedValueOnce([
      { ...egg, name: 'Skyr', brand: 'Marque', barcode: '123', servingSizeG: 140 },
    ]);
    await p.searchBrands();
    expect(p.brandMode).toBe(true);
    expect(p.foodResults[0]!.name).toBe('Skyr (Marque)');
    await type(p, 'skyr n');
    expect(p.brandMode).toBe(false);
    online.mockResolvedValueOnce(null);
    await p.searchBrands();
    expect(notifySpy).toHaveBeenCalledWith('warning', expect.stringContaining('Open Food Facts'));
    expect(p.foodResults.map((f) => f.name)).toEqual(['Skyr nature']); // rien de perdu
    expect(p.brandLoading).toBe(false);
  });

  it('réponse des marques arrivée après une nouvelle frappe : ignorée', async () => {
    const p = await openSheet();
    await type(p, 'skyr');
    let answer!: (v: unknown) => void;
    online.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const pending = p.searchBrands();
    await type(p, 'pain');
    answer([{ ...egg, name: 'Skyr', barcode: '1' }]);
    await pending;
    expect(p.brandMode).toBe(false);
    expect(p.foodResults.every((f) => f.name.startsWith('Pain'))).toBe(true);
  });
});

describe('produit scanné', () => {
  it('fiche vide ou fausse : dit de comparer avec l’emballage au lieu de « trouvé »', async () => {
    const p = await openSheet();
    const scan = async (food: object) => {
      vi.mocked(fetchFoodByBarcode).mockResolvedValueOnce({
        barcode: '3017620422003',
        name: 'Barre',
        kcalPer100: 0,
        proteinPer100: 0,
        carbsPer100: 0,
        fatPer100: 0,
        ...food,
      });
      p.barcode = '3017620422003';
      await p.scanProduct();
      return notifySpy.mock.calls.at(-1);
    };
    expect(await scan({})).toEqual(['warning', expect.stringMatching(/^Barre : valeurs absentes/)]);
    expect(p.newMeal.name).toBe('Barre'); // prérempli quand même : il reste les valeurs à taper
    const good = { kcalPer100: 480, proteinPer100: 6, carbsPer100: 65, fatPer100: 22 };
    expect(await scan(good)).toEqual(['success', expect.stringMatching(/^Barre trouvé/)]);
  });
});

describe('saisie libre', () => {
  it('« Pour ce que je mange » : ramené à 100 g, calories calculées si vides', async () => {
    const p = await openSheet();
    p.setManualTotal(true);
    Object.assign(p.newMeal, { name: 'Gratin', grams: 250, protein: 20, carbs: 30, fat: 10 });
    expect(p.preview).toEqual({ kcal: 290, protein: 20, carbs: 30, fat: 10 });
    await p.logFood();
    const item = store.dayLog.at(-1)!.items.at(-1)!;
    expect(item.grams).toBe(250);
    expect(item.food).toMatchObject({ name: 'Gratin', kcalPer100: 116, proteinPer100: 8 });
  });

  it('pour 100 g : calories tapées gardées telles quelles ; valeur négative refusée', async () => {
    const p = await openSheet();
    Object.assign(p.newMeal, { name: 'X', grams: 50, kcal: 200, protein: 10, carbs: 0, fat: 0 });
    expect(p.preview.kcal).toBe(100);
    p.newMeal.carbs = -1;
    await p.logFood();
    expect(notifySpy).toHaveBeenCalledWith('warning', expect.stringContaining('invalides'));
  });
});
