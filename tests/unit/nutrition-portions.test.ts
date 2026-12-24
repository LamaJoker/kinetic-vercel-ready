/**
 * Nutrition — portions usuelles : la base locale (foods.fr.json) et le formulaire
 * d'ajout qui propose directement « 1 tranche · 35 g » au lieu d'un grammage.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fakeStore = {
  plan: null,
  todayLog: [] as unknown[],
  // Jour affiché : aujourd'hui (le journal affiché est celui du jour).
  day: '',
  get dayLog(): unknown[] {
    return this.todayLog;
  },
  addMealItem: vi.fn(async (..._args: unknown[]) => true),
  scanBarcode: vi.fn(async (..._args: unknown[]): Promise<unknown> => null),
  applyDayLog: vi.fn(async (..._args: unknown[]) => false),
};

vi.mock('alpinejs', () => ({ default: { store: () => fakeStore } }));
vi.mock('../../apps/web/src/lib/barcode-camera', () => ({
  cameraScanSupported: () => false,
  scanBarcodeWithCamera: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/haptics', () => ({ hapticLight: vi.fn(), hapticSuccess: vi.fn() }));
vi.mock('../../apps/web/src/lib/notify', () => ({ notify: vi.fn() }));
vi.mock('../../apps/web/src/deps', () => ({
  getDeps: vi.fn(async () => ({ storage: { get: async () => null, set: async () => {} } })),
}));

import { sanitizeServings, searchFoodDb, servingPlural, type FoodServing } from '@kinetic/core';
import {
  foodResultHint,
  ingredientAddHint,
  nutrition,
  servingStepLabel,
} from '../../apps/web/src/pages/nutrition.page.js';

interface DbFood {
  id: string;
  name: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  category: string;
  servings?: FoodServing[];
  aliases?: string[];
  source?: string;
}

const DB = JSON.parse(
  readFileSync(resolve(__dirname, '../../apps/web/public/foods.fr.json'), 'utf8'),
) as DbFood[];
const byId = (id: string): DbFood => DB.find((f) => f.id === id)!;
/** Aliment de la base sans portion usuelle (toutes en ont aujourd'hui). */
const noServing: DbFood = {
  id: 'test_sans_portion',
  name: 'Purée maison',
  kcal: 90,
  protein: 2,
  carbs: 14,
  fat: 3,
  category: 'legumes',
};
const HTML = readFileSync(resolve(__dirname, '../../apps/web/src/pages/nutrition.html'), 'utf8');

// La page charge la base (/foods.fr.json) : servie depuis le fichier.
const fetchDb = vi.fn(async () => ({ json: async () => DB }));
vi.stubGlobal('fetch', fetchDb);

describe('foods.fr.json : portions usuelles', () => {
  it('ids uniques, macros valides', () => {
    expect(new Set(DB.map((f) => f.id)).size).toBe(DB.length);
    for (const f of DB) {
      for (const v of [f.kcal, f.protein, f.carbs, f.fat])
        expect(v, f.id).toBeGreaterThanOrEqual(0);
    }
  });

  it('chaque portion : étiquette non vide, poids > 0 et raisonnable, déjà propre', () => {
    const withServings = DB.filter((f) => f.servings);
    expect(withServings.length).toBeGreaterThan(80);
    for (const f of withServings) {
      expect(f.servings!.length, f.id).toBeGreaterThan(0);
      // Rien que sanitizeServings écarterait ou modifierait.
      expect(sanitizeServings(f.servings), f.id).toEqual(f.servings);
      for (const s of f.servings!) {
        expect(s.label.trim(), f.id).toBe(s.label);
        expect(s.label.length, f.id).toBeGreaterThan(0);
        expect(s.g, `${f.id} ${s.label}`).toBeGreaterThan(0);
        expect(s.g, `${f.id} ${s.label}`).toBeLessThanOrEqual(400);
        expect(s.label, f.id).toBe(s.label.toLocaleLowerCase('fr-FR').replace('paris', 'Paris'));
        expect(servingPlural(s).length, f.id).toBeGreaterThan(0);
      }
    }
  });

  it('poids de référence (portions usuelles, emballages courants)', () => {
    const first = (id: string) => byId(id).servings![0]!;
    expect(first('pain_complet')).toEqual({ label: 'tranche', g: 35 });
    expect(first('oeufs').label).toBe('œuf');
    expect(first('oeufs').g).toBeGreaterThanOrEqual(50);
    expect(first('oeufs').g).toBeLessThanOrEqual(60);
    expect(first('whey')).toEqual({ label: 'dose', g: 30 });
    expect(first('huile_olive').label).toBe('c. à soupe');
    expect(first('beurre_cacahuete').label).toBe('c. à soupe');
    expect(first('banane').label).toBe('banane moyenne');
    expect(first('jambon').label).toBe('tranche');
    expect(first('skyr').label).toBe('pot');
  });

  it('poids corrigés après revue (partie comestible, cuillères pleines)', () => {
    const serving = (id: string, label: string) =>
      byId(id).servings!.find((s) => s.label === label)!.g;
    // Œuf moyen (calibre M) ≈ 50 g sans coquille, gros (calibre L) ≈ 60 g.
    expect(serving('oeufs', 'œuf')).toBe(50);
    expect(serving('oeufs', 'gros œuf')).toBeGreaterThanOrEqual(55);
    expect(serving('oeufs', 'gros œuf')).toBeLessThanOrEqual(65);
    // 15 ml d'huile × 0,91 ≈ 13,7 g (rase ≈ 12) ; 5 ml ≈ 4,5 g.
    expect(serving('huile_olive', 'c. à soupe')).toBe(12);
    expect(serving('huile_olive', 'c. à café')).toBe(4.5);
    expect(serving('ricotta', 'c. à soupe')).toBe(20);
    expect(serving('pamplemousse', 'pamplemousse')).toBe(250);
    expect(serving('carottes', 'carotte moyenne')).toBe(70);
    expect(serving('artichaut', 'artichaut')).toBe(120);
    expect(serving('soja_texturé', 'portion')).toBe(100);
    expect(serving('cafe', 'expresso')).toBe(40);
  });

  it('boissons : macros pour 100 g, nom sans volume (un verre ne double pas les kcal)', () => {
    for (const f of DB) expect(f.name, f.id).not.toMatch(/\d\s*ml\b/i);
    const juice = byId('jus_orange');
    const glass = juice.servings!.find((s) => s.label === 'verre')!;
    // Jus d'orange ≈ 44 kcal / 100 g : un verre de 200 g ≈ 88 kcal.
    expect(Math.round((juice.kcal * glass.g) / 100)).toBeGreaterThanOrEqual(80);
    expect(Math.round((juice.kcal * glass.g) / 100)).toBeLessThanOrEqual(100);
    expect(byId('cafe').kcal).toBeLessThanOrEqual(5);
  });

  it('viandes et poissons : cru indiqué, version cuite CIQUAL à côté', () => {
    const pairs: Array<[string, string, string]> = [
      ['poulet_blanc', 'poulet_blanc_cuit', 'Blanc de poulet'],
      ['poulet_cuisse', 'poulet_cuisse_cuite', 'Cuisse de poulet'],
      ['boeuf_haché', 'boeuf_haché_cuit', 'Bœuf haché 5%'],
      ['boeuf_steak', 'boeuf_steak_cuit', 'Steak de bœuf'],
      ['dinde', 'dinde_cuite', 'Blanc de dinde'],
      ['porc_filet', 'porc_filet_cuit', 'Filet de porc'],
      ['saumon', 'saumon_cuit', 'Saumon'],
      ['cabillaud', 'cabillaud_cuit', 'Cabillaud'],
    ];
    for (const [rawId, cookedId, oldName] of pairs) {
      const raw = byId(rawId);
      const cooked = byId(cookedId);
      expect(raw.name, rawId).toMatch(/ crue?$/);
      // L'ancien nom reste reconnu (journal, récents, favoris enregistrés avant).
      expect(raw.aliases, rawId).toEqual([oldName]);
      expect(cooked.name, cookedId).toMatch(/ cuite?$/);
      // CIQUAL, ou calculé depuis le cru quand CIQUAL n'a pas le même morceau cuit.
      expect(cooked.source, cookedId).toMatch(
        /^(CIQUAL \d+|Calculé depuis le cru \(rendement de cuisson \d+ %\))$/,
      );
      expect(cooked.category, cookedId).toBe(raw.category);
      // La cuisson fait perdre de l'eau : plus dense en protéines, une portion cuite plus légère.
      expect(cooked.protein, cookedId).toBeGreaterThan(raw.protein);
      expect(cooked.kcal, cookedId).toBeGreaterThan(raw.kcal);
      expect(cooked.servings![0]!.g, cookedId).toBeLessThan(raw.servings![0]!.g);
      // Cohérence énergétique (Atwater 4/4/9, à 15 % près).
      const atwater = 4 * cooked.protein + 4 * cooked.carbs + 9 * cooked.fat;
      expect(Math.abs(atwater - cooked.kcal) / cooked.kcal, cookedId).toBeLessThan(0.15);
    }
    // Valeurs CIQUAL de référence.
    expect(byId('poulet_blanc_cuit')).toMatchObject({ kcal: 141, protein: 30.1, fat: 2 });
    expect(byId('cabillaud_cuit')).toMatchObject({ kcal: 95, protein: 22.3 });
  });

  it('aucun nom en double, ancien nom compris', () => {
    const names = DB.flatMap((f) => [f.name, ...(f.aliases ?? [])]).map((n) => n.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it('pluriels affichés corrects', () => {
    const plural = (id: string) => servingPlural(byId(id).servings![0]!);
    expect(plural('pain_complet')).toBe('tranches');
    expect(plural('oeufs')).toBe('œufs');
    expect(plural('huile_olive')).toBe('c. à soupe');
    expect(plural('banane')).toBe('bananes moyennes');
    expect(plural('pomme_de_terre')).toBe('pommes de terre moyennes');
  });

  it('pluriel de chaque étiquette de la base (relu)', () => {
    const plurals = new Map<string, string>();
    for (const f of DB) for (const s of f.servings ?? []) plurals.set(s.label, servingPlural(s));
    // Un mot accordable après une préposition doit avoir son pluriel forcé (`plural`).
    for (const [label, plural] of plurals) {
      const after = label.split(/ (?:de|à) /)[1];
      if (after && /(moyenne?|petite?|grosse?)$/.test(after)) expect(plural, label).toMatch(/s$/);
      if (label.endsWith('(égouttée)')) expect(plural, label).toMatch(/\(égouttées\)$/);
    }
    expect(plurals.get('petite boîte (égouttée)')).toBe('petites boîtes (égouttées)');
    expect(plurals.get('boîte (égouttée)')).toBe('boîtes (égouttées)');
    expect(plurals.get('expresso')).toBe('expressos');
    expect(plurals.get('artichaut')).toBe('artichauts');
  });
});

type Page = ReturnType<typeof nutrition>;

function page(): Page {
  const p = nutrition();
  p.showAddForm = true;
  p.newMeal.mealName = 'Matin';
  return p;
}

const bread = byId('pain_complet');
/** Le pain complet tel que le journal / les récents le gardent (macros pour 100 g). */
const breadFood = {
  name: 'Pain complet',
  kcalPer100: 247,
  proteinPer100: bread.protein,
  carbsPer100: bread.carbs,
  fatPer100: bread.fat,
};

describe('formulaire d’ajout en portions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fakeStore.addMealItem.mockResolvedValue(true);
  });

  it('propose directement « 1 tranche · 35 g » à la sélection du pain complet', () => {
    const p = page();
    p.selectFood(bread);
    expect(p.portionMode).toBe(true);
    expect(p.servingLabel).toBe('1 tranche · 35 g');
    expect(p.newMeal.grams).toBe(35);
    expect(p.servingDecLabel).toBe('Retirer ½ tranche');
    expect(p.servingIncLabel).toBe('Ajouter ½ tranche');
  });

  it('−/+ par demi-tranche : grammes et macros suivent', () => {
    const p = page();
    p.selectFood(bread);
    p.stepServing(1);
    p.stepServing(1);
    expect(p.servingLabel).toBe('2 tranches · 70 g');
    expect(p.newMeal.grams).toBe(70);
    expect(Math.round((p.newMeal.kcal * p.newMeal.grams) / 100)).toBe(173);
    p.stepServing(-1);
    p.stepServing(-1);
    p.stepServing(-1);
    p.stepServing(-1);
    expect(p.servingLabel).toBe('½ tranche · 17.5 g');
  });

  it('reprend la dernière quantité si elle tombe sur des portions, sinon 1 portion', () => {
    const p = page();
    p.recents = [{ food: { ...breadFood }, grams: 70, usedAt: 'x' }];
    p.selectFood(bread);
    expect(p.servingLabel).toBe('2 tranches · 70 g');

    p.recents = [{ food: { ...breadFood }, grams: 100, usedAt: 'x' }];
    p.selectFood(bread);
    expect(p.servingLabel).toBe('1 tranche · 35 g');
  });

  it('plusieurs portions : pastilles, la dernière choisie est reproposée', async () => {
    const p = page();
    const baguette = byId('pain_blanc');
    p.selectFood(baguette);
    expect(p.servingChips.map((c) => c.pressed)).toEqual(['true', 'false']);
    p.chooseServing(1);
    expect(p.servingLabel).toBe('1 quart de baguette · 62 g');
    await p.logFood();
    const food = fakeStore.addMealItem.mock.calls[0]![1] as { servings: FoodServing[] };
    expect(food.servings[0]!.label).toBe('quart de baguette');
    expect(fakeStore.addMealItem.mock.calls[0]![2]).toBe(62);

    // Les récents gardent l'ordre : la prochaine fois, le quart de baguette d'abord.
    p.selectFood(baguette);
    expect(p.servingLabel).toBe('1 quart de baguette · 62 g');
  });

  it('bascule en grammes puis revient aux portions', () => {
    const p = page();
    p.selectFood(bread);
    p.useGrams();
    expect(p.portionMode).toBe(false);
    expect(p.portionsLinkLabel).toBe('En portions (tranche)');
    p.newMeal.grams = 75; // 2,1 tranches → arrondi à 2
    p.usePortions();
    expect(p.portionMode).toBe(true);
    expect(p.servingLabel).toBe('2 tranches · 70 g');
  });

  it('enregistre des grammes (et les portions de l’aliment) dans le journal', async () => {
    const p = page();
    p.selectFood(bread);
    p.stepServing(1);
    p.stepServing(1);
    await p.logFood();
    expect(fakeStore.addMealItem).toHaveBeenCalledWith(
      'Matin',
      expect.objectContaining({
        name: 'Pain complet',
        kcalPer100: 247,
        servings: [bread.servings![0]],
      }),
      70,
      // Jour visé explicite : le jour affiché (ici aujourd'hui), jamais deviné par le store.
      p.today,
    );
    // Le formulaire est remis à zéro (saisie en grammes, sans portion).
    expect(p.servings).toEqual([]);
    expect(p.portionMode).toBe(false);
  });

  it('aliment sans portion : grammes comme avant', () => {
    const p = page();
    p.selectFood(noServing);
    expect(p.portionMode).toBe(false);
    expect(p.newMeal.grams).toBe(100);
    expect(p.portionsLinkLabel).toBe('');
  });

  it('ajuster un récent : en portions si la quantité tombe juste, sinon en grammes', () => {
    const p = page();
    const food = { ...breadFood, servings: bread.servings! };
    p.adjustFood(food, 105);
    expect(p.portionMode).toBe(true);
    expect(p.servingLabel).toBe('3 tranches · 105 g');
    p.adjustFood(food, 50);
    expect(p.portionMode).toBe(false);
    expect(p.newMeal.grams).toBe(50);
  });

  it('produit scanné avec une portion OpenFoodFacts : « 1 portion · 30 g »', async () => {
    fakeStore.scanBarcode.mockResolvedValueOnce({
      name: 'Barre protéinée',
      kcalPer100: 380,
      proteinPer100: 30,
      carbsPer100: 40,
      fatPer100: 10,
      servingSizeG: 30,
    });
    const p = page();
    p.barcode = '3017620422003';
    await p.scanProduct();
    expect(p.servingLabel).toBe('1 portion · 30 g');
    expect(p.newMeal.grams).toBe(30);
  });

  it('produit scanné sans portion connue : grammes', async () => {
    fakeStore.scanBarcode.mockResolvedValueOnce({
      name: 'Yaourt',
      kcalPer100: 60,
      proteinPer100: 4,
      carbsPer100: 5,
      fatPer100: 3,
    });
    const p = page();
    p.barcode = '11111111';
    await p.scanProduct();
    expect(p.portionMode).toBe(false);
  });

  it('favori jamais ajouté : 1 portion plutôt que 100 g', () => {
    const p = page();
    p.favorites = [{ ...breadFood, servings: bread.servings! }];
    expect(p.favoriteViews[0]!.summary).toBe('1 tranche · 35 g · 86 kcal · P 3 g');
  });

  it('journal : « 2 tranches · 70 g · P 6 · G 30 · L 2 g »', () => {
    fakeStore.todayLog = [
      {
        id: 'm',
        mealName: 'Matin',
        loggedAt: '',
        items: [
          {
            food: { ...breadFood, servings: bread.servings },
            grams: 70,
          },
          {
            food: breadFood,
            grams: 70,
          },
        ],
      },
    ];
    const p = page();
    const matin = p.sections.find((s) => s.mealName === 'Matin')!;
    expect(matin.items.map((i) => i.detail)).toEqual([
      '2 tranches · 70 g · P 6 · G 30 · L 2 g',
      '70 g · P 6 · G 30 · L 2 g',
    ]);
    fakeStore.todayLog = [];
  });
});

describe('éditeur de recette : ingrédients en portions', () => {
  it('pain complet ajouté à 1 tranche, −/+ par demi-tranche', () => {
    const p = page();
    p.newRecipe();
    p.addIngredientFromSearch(bread);
    expect(p.recipeDraft!.ingredients[0]!.grams).toBe(35);
    expect(p.recipeIngredientViews[0]!.summary).toBe('1 tranche · 35 g · 86 kcal · P 3 g');
    expect(p.recipeIngredientViews[0]!.hasServing).toBe(true);
    p.stepIngredient(0, 1);
    expect(p.recipeDraft!.ingredients[0]!.grams).toBe(52.5);
    p.stepIngredient(0, -1);
    p.stepIngredient(0, -1);
    p.stepIngredient(0, -1);
    expect(p.recipeDraft!.ingredients[0]!.grams).toBe(17.5);
  });

  it('ingrédient sans portion : 100 g, sans −/+', () => {
    const p = page();
    p.newRecipe();
    p.addIngredientFromSearch(noServing);
    expect(p.recipeDraft!.ingredients[0]!.grams).toBe(100);
    expect(p.recipeIngredientViews[0]!.hasServing).toBe(false);
  });

  it('libellés des boutons', () => {
    expect(servingStepLabel(-1, { label: 'œuf', g: 55 })).toBe('Retirer ½ œuf');
    expect(servingStepLabel(1, { label: 'c. à soupe', g: 10 })).toBe('Ajouter ½ c. à soupe');
  });
});

describe('constats de revue : formulaire', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fakeStore.addMealItem.mockResolvedValue(true);
  });

  it('riz pesé en grammes (180 g) : la recherche repropose 180 g, pas 1 portion', () => {
    const p = page();
    const rice = byId('riz_blanc');
    const riceFood = {
      name: rice.name,
      kcalPer100: rice.kcal,
      proteinPer100: rice.protein,
      carbsPer100: rice.carbs,
      fatPer100: rice.fat,
      servings: rice.servings!,
    };
    p.recents = [{ food: riceFood, grams: 180, usedAt: 'x' }];
    p.selectFood(rice);
    expect(p.portionMode).toBe(false);
    expect(p.newMeal.grams).toBe(180);
    expect(p.hasServings).toBe(true); // « En portions (portion) » reste proposé
  });

  it('aliment renommé en saisie manuelle : ses portions ne s’appliquent plus', async () => {
    const p = page();
    p.adjustFood({ ...breadFood, servings: bread.servings! }, 35);
    expect(p.portionMode).toBe(true);
    p.newMeal.name = 'Brioche';
    expect(p.portionMode).toBe(false);
    expect(p.hasServings).toBe(false);
    await p.logFood();
    const food = fakeStore.addMealItem.mock.calls[0]![1] as Record<string, unknown>;
    expect(food.name).toBe('Brioche');
    expect(food).not.toHaveProperty('servings');
  });

  it('produit scanné puis renommé : la portion du produit disparaît', async () => {
    fakeStore.scanBarcode.mockResolvedValueOnce({
      name: 'Soda canette',
      kcalPer100: 42,
      proteinPer100: 0,
      carbsPer100: 10.6,
      fatPer100: 0,
      servingSizeG: 330,
    });
    const p = page();
    p.barcode = '5449000000996';
    await p.scanProduct();
    expect(p.servingLabel).toBe('1 portion · 330 g');
    p.newMeal.name = 'Pomme maison';
    expect(p.portionMode).toBe(false);
  });

  it('scan sans portion après une ½ tranche : 100 g, pas 17,5 g', async () => {
    fakeStore.scanBarcode.mockResolvedValueOnce({
      name: 'Yaourt',
      kcalPer100: 60,
      proteinPer100: 4,
      carbsPer100: 5,
      fatPer100: 3,
    });
    const p = page();
    p.selectFood(bread);
    p.stepServing(-1);
    expect(p.newMeal.grams).toBe(17.5);
    p.barcode = '11111111';
    await p.scanProduct();
    expect(p.newMeal.grams).toBe(100);
  });

  it('« Effacer la recherche » après une portion : on repart de 100 g', () => {
    const p = page();
    p.selectFood(bread);
    expect(p.newMeal.grams).toBe(35);
    p.clearFoodSelection();
    expect(p.newMeal.grams).toBe(100);
  });

  it('−/+ sans effet à ½ et à 20 : signalés (aria-disabled), sans vibration', async () => {
    const { hapticLight } = await import('../../apps/web/src/lib/haptics');
    const p = page();
    p.selectFood(bread);
    expect(p.servingDecDisabled).toBe('false');
    p.stepServing(-1);
    expect(p.servingDecDisabled).toBe('true');
    vi.mocked(hapticLight).mockClear();
    p.stepServing(-1);
    expect(hapticLight).not.toHaveBeenCalled();
    expect(p.servingIncDisabled).toBe('false');
  });

  it('en portions, l’aperçu des macros n’est pas annoncé en plus du libellé', () => {
    const p = page();
    expect(p.previewLive).toBe('polite');
    p.selectFood(bread);
    expect(p.previewLive).toBe('off');
    p.useGrams();
    expect(p.previewLive).toBe('polite');
  });

  it('bascule portions ↔ grammes : le focus va au champ g, puis au bouton +', () => {
    const focused: string[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => cb());
    vi.stubGlobal('document', {
      getElementById: (id: string) => ({ focus: () => focused.push(id) }),
    });
    try {
      const p = page();
      p.selectFood(bread);
      p.useGrams();
      p.usePortions();
      expect(focused).toEqual(['f-nutrition-5', 'serving-inc']);
    } finally {
      vi.unstubAllGlobals();
      vi.stubGlobal('fetch', fetchDb);
    }
  });
});

describe('constats de revue : gabarit', () => {
  it('ligne du journal sur plusieurs lignes (plus de « L … » coupé sur mobile)', () => {
    const line = HTML.split('\n').find((l) => l.includes('item.detail'))!;
    expect(line).not.toContain('truncate');
  });

  it('champs en grammes acceptent 17,5 ou 52,5 g (pas de pas de 5)', () => {
    const grams = HTML.match(/<input[^>]*id="f-nutrition-5"[^>]*>/)![0];
    expect(grams).toContain('step="any"');
    const ingredient = HTML.match(/<input[^>]*setIngredientGrams[^>]*>/)![0];
    expect(ingredient).toContain('step="any"');
  });

  it('aperçu, bouton −/+, indication de recette et mention « en grammes »', () => {
    expect(HTML).toContain(':aria-live="previewLive"');
    expect(HTML).toContain(':aria-disabled="servingDecDisabled"');
    expect(HTML).toContain('id="serving-inc"');
    expect(HTML).toContain('x-text="food.addHint"');
    expect(HTML).not.toContain('+ 100 g</span>');
    expect(HTML).toContain('Pas de portion usuelle : en grammes');
  });
});

describe('constats de revue : éditeur de recette', () => {
  it('indication « + 1 tranche » au lieu de « + 100 g »', async () => {
    expect(ingredientAddHint(bread)).toBe('+ 1 tranche');
    expect(ingredientAddHint(byId('beurre_cacahuete'))).toBe('+ 1 c. à soupe');
    expect(ingredientAddHint(noServing)).toBe('+ 100 g');
    const p = page();
    p.newRecipe();
    p.recipeQuery = 'pain complet';
    await p.searchRecipeFood();
    expect(p.recipeResults[0]!.addHint).toBe('+ 1 tranche');
  });

  it('100 g de pain puis + : 105 g (3 tranches), − : 87,5 g', () => {
    const p = page();
    p.newRecipe();
    p.addIngredientFromSearch(bread);
    p.setIngredientGrams(0, '100');
    p.stepIngredient(0, 1);
    expect(p.recipeDraft!.ingredients[0]!.grams).toBe(105);
    p.setIngredientGrams(0, '100');
    p.stepIngredient(0, -1);
    expect(p.recipeDraft!.ingredients[0]!.grams).toBe(87.5);
  });
});

// En dernier : une fois la base chargée, ses portions s'appliquent aux aliments
// enregistrés sans (cache de module).
describe('aliments enregistrés avant les portions (récents, favoris, journal, recettes)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fakeStore.addMealItem.mockResolvedValue(true);
  });

  async function loadedPage(): Promise<Page> {
    const p = page();
    p.foodQuery = 'pain';
    await p.searchFood(); // charge la base
    p.foodDbReady = true;
    return p;
  }

  const banana = byId('banane');
  const oldBanana = {
    name: banana.name,
    kcalPer100: banana.kcal,
    proteinPer100: banana.protein,
    carbsPer100: banana.carbs,
    fatPer100: banana.fat,
  };

  it('récent « Banane · 120 g » : résumé, ajustement et ajout rapide en portions', async () => {
    const p = await loadedPage();
    p.recents = [{ food: oldBanana, grams: 120, usedAt: 'x' }];
    expect(p.recentViews[0]!.summary).toMatch(/^1 banane moyenne · 120 g · /);
    p.adjustRecent(0);
    expect(p.portionMode).toBe(true);
    expect(p.servingLabel).toBe('1 banane moyenne · 120 g');
    await p.quickAddRecent(0);
    const log = fakeStore.applyDayLog.mock.calls.at(-1)![0] as Array<{
      items: Array<{ food: { servings?: FoodServing[] }; grams: number }>;
    }>;
    expect(log[0]!.items[0]!.grams).toBe(120);
    expect(log[0]!.items[0]!.food.servings?.[0]?.label).toBe('banane moyenne');
  });

  it('récent enregistré sous l’ancien nom « Blanc de poulet » : portions du cru retrouvées', async () => {
    const p = await loadedPage();
    const raw = byId('poulet_blanc');
    p.recents = [
      {
        food: {
          name: 'Blanc de poulet',
          kcalPer100: raw.kcal,
          proteinPer100: raw.protein,
          carbsPer100: raw.carbs,
          fatPer100: raw.fat,
        },
        grams: 120,
        usedAt: 'x',
      },
    ];
    expect(p.recentViews[0]!.summary).toMatch(/^1 filet · 120 g · /);
  });

  it('favori enregistré sans portion : 1 portion proposée', () => {
    return loadedPage().then((p) => {
      p.favorites = [breadFood];
      expect(p.favoriteViews[0]!.summary).toBe('1 tranche · 35 g · 86 kcal · P 3 g');
    });
  });

  it('journal : une ligne d’avant affiche la portion quand elle tombe juste', async () => {
    fakeStore.todayLog = [
      { id: 'm', mealName: 'Matin', loggedAt: '', items: [{ food: oldBanana, grams: 120 }] },
    ];
    const p = await loadedPage();
    const matin = p.sections.find((s) => s.mealName === 'Matin')!;
    expect(matin.items[0]!.detail).toMatch(/^1 banane moyenne · 120 g · /);
    fakeStore.todayLog = [];
  });

  it('journal : des portions malformées (import JSON) n’empêchent pas l’affichage', async () => {
    fakeStore.todayLog = [
      {
        id: 'm',
        mealName: 'Matin',
        loggedAt: '',
        items: [
          { food: { ...breadFood, servings: {} }, grams: 70 },
          { food: { ...breadFood, name: 'Pain X', servings: [{ g: 35 }] }, grams: 70 },
        ],
      },
    ];
    const p = await loadedPage();
    const matin = p.sections.find((s) => s.mealName === 'Matin')!;
    // Le pain complet retrouve ses portions de la base ; l'inconnu reste en grammes.
    expect(matin.items.map((i) => i.detail)).toEqual([
      '2 tranches · 70 g · P 6 · G 30 · L 2 g',
      '70 g · P 6 · G 30 · L 2 g',
    ]);
    fakeStore.todayLog = [];
  });

  it('recette d’avant : l’ingrédient retrouve ses −/+ par portion', async () => {
    const p = await loadedPage();
    p.newRecipe();
    p.recipeDraft!.ingredients = [{ food: breadFood, grams: 70 }];
    expect(p.recipeIngredientViews[0]!.hasServing).toBe(true);
    p.stepIngredient(0, 1);
    expect(p.recipeDraft!.ingredients[0]!.grams).toBe(87.5);
  });
});

describe('foods.fr.json : plats, boulangerie, restaurant (repas pris dehors)', () => {
  const find = (q: string) => searchFoodDb(DB, q, 8).map((f) => f.id);

  it('assez de plats pour estimer un repas dehors, tous avec une portion', () => {
    const outside = ['plats', 'fastfood', 'boulangerie', 'desserts', 'apero', 'boissons'];
    const count = DB.filter((f) => outside.includes(f.category)).length;
    expect(count).toBeGreaterThanOrEqual(150);
    for (const f of DB.filter((x) => outside.includes(x.category)))
      expect(f.servings?.length, f.id).toBeGreaterThan(0);
  });

  it('plats : calories cohérentes avec les macros (4/4/9 ; fibres et alcool à part)', () => {
    const dishes = ['plats', 'fastfood', 'boulangerie', 'desserts', 'apero', 'snacks', 'sauces'];
    for (const f of DB) {
      if (f.kcal < 20 || !dishes.includes(f.category)) continue;
      const est = 4 * f.protein + 4 * f.carbs + 9 * f.fat;
      expect(Math.abs(est - f.kcal) / f.kcal, f.id).toBeLessThanOrEqual(0.2);
    }
  });

  it('valeurs corrigées : prêts à manger, pas l’ingrédient sec ; alcool compté', () => {
    // CIQUAL 19590 (mozzarella au lait de vache) et 25598 (seitan préemballé).
    expect(byId('mozzarella')).toMatchObject({ kcal: 227, protein: 16.5, carbs: 0.7, fat: 17.7 });
    expect(byId('seitan')).toMatchObject({ kcal: 134, protein: 20.6, carbs: 6.7, fat: 2.5 });
    // Pastis à 45° dilué dans 5 volumes d'eau : 5,9 g d'alcool pour 100 g, à 7 kcal.
    expect(byId('cq_1010').kcal).toBeGreaterThanOrEqual(40);
    // Tout aliment : 100 g au plus de macros, jamais plus d'énergie que du gras pur.
    for (const f of DB) {
      expect(f.protein + f.carbs + f.fat, f.id).toBeLessThanOrEqual(101);
      expect(f.kcal, f.id).toBeLessThanOrEqual(900);
    }
  });

  it('noms uniques, mots-clés en texte', () => {
    const names = DB.map((f) => f.name.toLocaleLowerCase('fr-FR'));
    expect(new Set(names).size).toBe(names.length);
    for (const f of DB as Array<DbFood & { keywords?: unknown }>)
      if (f.keywords !== undefined) {
        expect(Array.isArray(f.keywords), f.id).toBe(true);
        for (const k of f.keywords as unknown[]) expect(typeof k, f.id).toBe('string');
      }
  });

  it('se trouvent comme on les tape (sans accents, surnoms)', () => {
    expect(find('pain d epices')[0]).toBe('pain_epices');
    expect(find('chocolatine')).toContain('pain_chocolat');
    expect(find('pizza').length).toBeGreaterThanOrEqual(4);
    expect(find('kebab')[0]).toBe('kebab');
    expect(find('biere')[0]).toBe('biere');
    expect(find('croissant')[0]).toBe('croissant');
    expect(find('nutella')).toContain('pate_tartiner');
  });

  it('ordres de grandeur d’une portion (valeurs moyennes)', () => {
    const portion = (id: string) => {
      const f = byId(id);
      return Math.round((f.kcal * f.servings![0]!.g) / 100);
    };
    expect(portion('pain_epices')).toBeGreaterThanOrEqual(70); // tranche ≈ 80 kcal
    expect(portion('pain_epices')).toBeLessThanOrEqual(95);
    expect(portion('croissant')).toBeGreaterThanOrEqual(220);
    expect(portion('croissant')).toBeLessThanOrEqual(280);
    expect(portion('kebab')).toBeGreaterThanOrEqual(650);
    expect(portion('kebab')).toBeLessThanOrEqual(900);
    expect(portion('biere')).toBeGreaterThanOrEqual(90); // demi
    expect(portion('biere')).toBeLessThanOrEqual(130);
  });

  it('résultat : calories d’une portion (« 1 tranche · 83 kcal »), sinon pour 100 g', () => {
    expect(foodResultHint(byId('pain_epices'))).toBe('1 tranche · 83 kcal');
    expect(foodResultHint(byId('frites'))).toBe('1 petite portion · 232 kcal');
    expect(foodResultHint(noServing)).toBe('90 kcal / 100 g');
  });
});
