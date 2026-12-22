/**
 * Nutrition — favoris par repas : l'onglet Favoris d'un repas ne montre que les siens
 * (« Voir les … favoris des autres repas » pour le reste), l'étoile agit sur ce repas, et
 * un favori ajouté à un autre repas y apparaît ensuite.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const storageSet = vi.fn(async (..._args: unknown[]) => {});

const fakeStore = {
  plan: null,
  todayLog: [] as unknown[],
  day: '',
  get dayLog(): unknown[] {
    return this.todayLog;
  },
  addMealItem: vi.fn(async (..._args: unknown[]) => true),
  scanBarcode: vi.fn(async (..._args: unknown[]): Promise<unknown> => null),
  applyDayLog: vi.fn(async (..._args: unknown[]) => true),
};

vi.mock('alpinejs', () => ({ default: { store: () => fakeStore } }));
vi.mock('../../apps/web/src/lib/barcode-camera', () => ({
  cameraScanSupported: () => false,
  scanBarcodeWithCamera: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/haptics', () => ({ hapticLight: vi.fn(), hapticSuccess: vi.fn() }));
vi.mock('../../apps/web/src/lib/notify', () => ({ notify: vi.fn() }));
vi.mock('../../apps/web/src/deps', () => ({
  getDeps: vi.fn(async () => ({ storage: { get: async () => null, set: storageSet } })),
}));
vi.stubGlobal(
  'fetch',
  vi.fn(async () => ({ json: async () => [] })),
);

import { STORAGE_KEYS } from '@kinetic/core';
import { nutrition } from '../../apps/web/src/pages/nutrition.page.js';

const oil = {
  name: 'Huile d’olive',
  kcalPer100: 900,
  proteinPer100: 0,
  carbsPer100: 0,
  fatPer100: 100,
};
const skyr = { name: 'Skyr', kcalPer100: 60, proteinPer100: 11, carbsPer100: 4, fatPer100: 0.2 };

function page(meal: string) {
  const p = nutrition();
  p._libraryRead = true; // page chargée
  p.favorites = [{ ...oil, meals: ['Dîner'] }, { ...skyr }];
  p.newMeal.mealName = meal;
  p.showAddForm = true;
  return p;
}

const lastSavedFavorites = () =>
  storageSet.mock.calls.filter((c) => c[0] === STORAGE_KEYS.NUTRITION_FAVORITES).at(-1)?.[1] as
    | Array<{ name: string; meals?: string[] }>
    | undefined;

describe('favoris par repas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('petit-déjeuner : l’huile du dîner est rangée sous « autres repas »', () => {
    const p = page('Matin');
    expect(p.mealFavoriteViews.map((f) => f.name)).toEqual(['Skyr']);
    expect(p.otherFavoriteCount).toBe(1);
    expect(p.allFavsLabel).toBe('Voir le favori des autres repas');
    p.showAllFavs = true;
    expect(p.mealFavoriteViews.map((f) => [f.name, f.here])).toEqual([
      ['Skyr', true],
      ['Huile d’olive', false],
    ]);
    expect(p.allFavsLabel).toBe('Masquer les favoris des autres repas');
    // Éditeur de recette : tous les favoris.
    expect(p.favoriteViews).toHaveLength(2);
  });

  it('dîner : l’huile est là, rien d’autre à voir', () => {
    const p = page('Dîner');
    expect(p.mealFavoriteViews.map((f) => f.name)).toEqual(['Huile d’olive', 'Skyr']);
    expect(p.otherFavoriteCount).toBe(0);
  });

  it('étoile d’un favori d’un autre repas : épinglé aussi dans celui-ci', async () => {
    const p = page('Matin');
    p.starFavorite(0);
    await vi.waitFor(() => expect(lastSavedFavorites()).toBeDefined());
    expect(lastSavedFavorites()![0]!.meals).toEqual(['Dîner', 'Matin']);
    expect(p.mealFavoriteViews.map((f) => f.name)).toEqual(['Huile d’olive', 'Skyr']);
  });

  it('étoile d’un favori de ce repas : retiré de ce repas seulement', async () => {
    const p = page('Dîner');
    p._libraryRead = true; // page chargée
    p.favorites = [{ ...oil, meals: ['Dîner', 'Déjeuner'] }];
    expect(p.currentIsFavorite).toBe(false);
    p.starFavorite(0);
    await vi.waitFor(() => expect(lastSavedFavorites()).toBeDefined());
    expect(lastSavedFavorites()![0]!.meals).toEqual(['Déjeuner']);
  });

  it('favori ajouté au déjeuner : il apparaît ensuite dans le déjeuner', async () => {
    const p = page('Déjeuner');
    expect(p.mealFavoriteViews.map((f) => f.name)).toEqual(['Skyr']);
    p.showAllFavs = true;
    await p.quickAddFavorite(0); // l'huile, depuis « autres repas »
    expect(fakeStore.applyDayLog).toHaveBeenCalled();
    await vi.waitFor(() => expect(lastSavedFavorites()).toBeDefined());
    expect(lastSavedFavorites()![0]!.meals).toEqual(['Dîner', 'Déjeuner']);
    p.showAllFavs = false;
    expect(p.mealFavoriteViews.map((f) => f.name)).toEqual(['Huile d’olive', 'Skyr']);
  });

  it('ouvrir l’ajout replie les favoris des autres repas', () => {
    const p = page('Matin');
    p.showAllFavs = true;
    p.openAdd('Dîner');
    expect(p.showAllFavs).toBe(false);
  });
});

describe('QA-08 — « récents » de nutrition', () => {
  it('échec d’écriture des récents : signalé une seule fois par visite', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    storageSet.mockImplementation(async (key: unknown) => {
      if (key === STORAGE_KEYS.NUTRITION_RECENTS)
        throw new DOMException('full', 'QuotaExceededError');
    });
    const p = page('Déjeuner');
    await p._remember({ food: skyr, grams: 150 });
    await p._remember({ food: oil, grams: 10 });
    // notifyWriteFailed (journal + toast) une seule fois, puis simple avertissement console.
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]?.[0])).toContain('tes aliments récents');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(p.recents.map((r) => r.food.name)).toEqual(['Huile d’olive', 'Skyr']);
    storageSet.mockImplementation(async () => {});
    error.mockRestore();
    warn.mockRestore();
  });
});
