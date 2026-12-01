import { describe, expect, it } from 'vitest';
import {
  appendToMeal,
  clampServingCount,
  defaultServingChoice,
  formatServingCount,
  lastGramsFor,
  matchServing,
  mealPortions,
  normalizeFavorites,
  normalizeRecents,
  portionDetail,
  portionQuantity,
  portionSummary,
  preferServing,
  pushRecent,
  sanitizeFood,
  sanitizeServings,
  scannedServings,
  servingCountFor,
  servingPlural,
  servingsToGrams,
  servingSummary,
  servingText,
  stepServingCount,
  withCatalogServings,
  type FoodPer100,
  type FoodServing,
} from '../../packages/core/src/index';

const slice: FoodServing = { label: 'tranche', g: 35 };
const bread: FoodPer100 = {
  name: 'Pain complet',
  kcalPer100: 247,
  proteinPer100: 13,
  carbsPer100: 41,
  fatPer100: 3.4,
  servings: [slice],
};

describe('servingPlural', () => {
  it('accorde chaque mot jusqu’à la première préposition', () => {
    expect(servingPlural({ label: 'tranche' })).toBe('tranches');
    expect(servingPlural({ label: 'œuf' })).toBe('œufs');
    expect(servingPlural({ label: 'gros œuf' })).toBe('gros œufs');
    expect(servingPlural({ label: 'banane moyenne' })).toBe('bananes moyennes');
    expect(servingPlural({ label: 'fruit moyen' })).toBe('fruits moyens');
    expect(servingPlural({ label: 'c. à soupe' })).toBe('c. à soupe');
    expect(servingPlural({ label: 'c. à café' })).toBe('c. à café');
    expect(servingPlural({ label: 'quart de baguette' })).toBe('quarts de baguette');
    expect(servingPlural({ label: 'champignon de Paris' })).toBe('champignons de Paris');
    expect(servingPlural({ label: 'petite boîte (égoutté)' })).toBe('petites boîtes (égoutté)');
    expect(servingPlural({ label: 'noix' })).toBe('noix');
    expect(servingPlural({ label: 'gâteau' })).toBe('gâteaux');
  });

  it('utilise le pluriel donné s’il existe', () => {
    expect(
      servingPlural({ label: 'pomme de terre moyenne', plural: 'pommes de terre moyennes' }),
    ).toBe('pommes de terre moyennes');
  });
});

describe('nombre de portions', () => {
  it('arrondit à la demi-portion, entre ½ et 20', () => {
    expect(clampServingCount(1.2)).toBe(1);
    expect(clampServingCount(1.3)).toBe(1.5);
    expect(clampServingCount(0)).toBe(0.5);
    expect(clampServingCount(-4)).toBe(0.5);
    expect(clampServingCount(99)).toBe(20);
    expect(clampServingCount(NaN)).toBe(1);
  });

  it('−/+ par pas de ½, jamais sous ½', () => {
    expect(stepServingCount(1, 1)).toBe(1.5);
    expect(stepServingCount(1, -1)).toBe(0.5);
    expect(stepServingCount(0.5, -1)).toBe(0.5);
    expect(stepServingCount(20, 1)).toBe(20);
    expect(stepServingCount(0.514, 1)).toBe(1);
  });

  it('hors pas de ½ : + va à la demi-portion au-dessus, − à celle en dessous', () => {
    // 100 g de pain = 2,86 tranches : + donne 3 (pas 3 ½), − donne 2 ½.
    expect(stepServingCount(100 / 35, 1)).toBe(3);
    expect(stepServingCount(100 / 35, -1)).toBe(2.5);
    expect(stepServingCount(1.2, -1)).toBe(1);
    expect(stepServingCount(1.2, 1)).toBe(1.5);
    expect(stepServingCount(0.3, -1)).toBe(0.5);
  });

  it('s’affiche en fractions', () => {
    expect(formatServingCount(0.5)).toBe('½');
    expect(formatServingCount(1)).toBe('1');
    expect(formatServingCount(1.5)).toBe('1 ½');
    expect(formatServingCount(3)).toBe('3');
  });
});

describe('texte et grammes', () => {
  it('« 1 tranche · 35 g », « 2 tranches · 70 g », « ½ tranche · 17.5 g »', () => {
    expect(servingSummary(1, slice)).toBe('1 tranche · 35 g');
    expect(servingSummary(2, slice)).toBe('2 tranches · 70 g');
    expect(servingSummary(0.5, slice)).toBe('½ tranche · 17.5 g');
    // Règle française : singulier sous 2.
    expect(servingText(1.5, { label: 'œuf', g: 55 })).toBe('1 ½ œuf');
    expect(servingText(3, { label: 'c. à soupe', g: 10 })).toBe('3 c. à soupe');
  });

  it('convertit portions → grammes (au dixième)', () => {
    expect(servingsToGrams(2, slice)).toBe(70);
    expect(servingsToGrams(1.5, { label: 'x', g: 33 })).toBe(49.5);
    expect(servingsToGrams(0.5, { label: 'x', g: 12.5 })).toBe(6.3);
  });

  it('retrouve le nombre de portions d’une quantité en grammes', () => {
    expect(servingCountFor(70, slice)).toBe(2);
    expect(servingCountFor(17.5, slice)).toBe(0.5);
    expect(servingCountFor(100, slice)).toBeNull();
    expect(servingCountFor(0, slice)).toBeNull();
    expect(servingCountFor(35 * 25, slice)).toBeNull(); // > 20 portions
    expect(servingCountFor(49.5, { label: 'x', g: 33 })).toBe(1.5);
  });

  it('matchServing : première portion qui tombe juste', () => {
    const eggs: FoodServing[] = [
      { label: 'œuf', g: 55 },
      { label: 'gros œuf', g: 65 },
    ];
    expect(matchServing(eggs, 110)).toEqual({ index: 0, count: 2 });
    expect(matchServing(eggs, 130)).toEqual({ index: 1, count: 2 });
    expect(matchServing(eggs, 100)).toBeNull();
    expect(matchServing(undefined, 100)).toBeNull();
  });
});

describe('defaultServingChoice', () => {
  it('1 portion par défaut, la dernière quantité si elle tombe juste (½ accepté)', () => {
    expect(defaultServingChoice([slice], null)).toEqual({ index: 0, count: 1 });
    expect(defaultServingChoice([slice], 70)).toEqual({ index: 0, count: 2 });
    expect(defaultServingChoice([slice], 52.5)).toEqual({ index: 0, count: 1.5 });
    expect(defaultServingChoice([slice], 100)).toEqual({ index: 0, count: 1 });
    expect(defaultServingChoice([], 70)).toBeNull();
    expect(defaultServingChoice(undefined, 70)).toBeNull();
  });

  it('preferServing met la portion choisie en tête (copie)', () => {
    const list: FoodServing[] = [slice, { label: 'quart de baguette', g: 62 }];
    const next = preferServing(list, 1);
    expect(next.map((s) => s.label)).toEqual(['quart de baguette', 'tranche']);
    expect(list[0]).toBe(slice);
    expect(preferServing(list, 9)).toEqual(list);
  });
});

describe('sanitizeServings', () => {
  it('écarte les portions invalides, les doublons, garde 4 portions au plus', () => {
    expect(
      sanitizeServings([
        { label: '  tranche  ', g: 35 },
        { label: 'Tranche', g: 40 },
        { label: '', g: 10 },
        { label: 'pot', g: 0 },
        { label: 'pot', g: -5 },
        { label: 'seau', g: 5000 },
        { label: 'x'.repeat(41), g: 10 },
        { label: 'dose', g: NaN },
        { label: 'pot', g: 125.04, plural: ' pots ' },
        null,
        'tranche',
        { label: 'a', g: 1 },
        { label: 'b', g: 2 },
        { label: 'c', g: 3 },
      ]),
    ).toEqual([
      { label: 'tranche', g: 35 },
      { label: 'pot', g: 125, plural: 'pots' },
      { label: 'a', g: 1 },
      { label: 'b', g: 2 },
    ]);
    expect(sanitizeServings('tranche')).toEqual([]);
    expect(sanitizeServings(undefined)).toEqual([]);
  });

  it('produit scanné : une « portion » du poids indiqué par OpenFoodFacts', () => {
    expect(scannedServings(30)).toEqual([{ label: 'portion', g: 30 }]);
    expect(scannedServings(undefined)).toEqual([]);
    expect(scannedServings(0)).toEqual([]);
  });
});

describe('aliments à portions dans la bibliothèque', () => {
  it('sanitizeFood garde les portions valides, rien sinon (rétro-compatible)', () => {
    expect(sanitizeFood({ ...bread, servings: [slice, { label: '', g: 3 }] })?.servings).toEqual([
      slice,
    ]);
    expect(sanitizeFood({ ...bread, servings: [] })).not.toHaveProperty('servings');
    expect(sanitizeFood({ ...bread, servings: 'tranche' })).not.toHaveProperty('servings');
  });

  it('résumé et ligne du journal en portions quand la quantité tombe juste', () => {
    expect(portionQuantity({ food: bread, grams: 70 })).toBe('2 tranches · 70 g');
    expect(portionQuantity({ food: bread, grams: 100 })).toBe('100 g');
    expect(portionSummary({ food: bread, grams: 70 })).toBe('2 tranches · 70 g · 173 kcal · P 9 g');
    expect(portionSummary({ food: bread, grams: 17.5 })).toBe(
      '½ tranche · 17.5 g · 43 kcal · P 2 g',
    );
    expect(portionDetail({ food: bread, grams: 70 })).toBe(
      '2 tranches · 70 g · P 9 · G 29 · L 2 g',
    );
    const { servings: _ignored, ...plainBread } = bread;
    expect(portionDetail({ food: plainBread, grams: 70 })).toBe('70 g · P 9 · G 29 · L 2 g');
  });

  it('les repas déjà enregistrés en grammes (sans portions) restent valides', () => {
    const { servings: _ignored, ...oldBread } = bread;
    const log = appendToMeal([], 'Matin', [{ food: oldBread, grams: 80 }], { id: 'm', at: '' });
    expect(mealPortions(log, 'Matin')).toEqual([{ food: oldBread, grams: 80 }]);
    expect(portionSummary({ food: oldBread, grams: 80 })).toBe('80 g · 198 kcal · P 10 g');
  });

  it('les portions suivent l’aliment dans le journal, les récents et les favoris', () => {
    const log = appendToMeal([], 'Matin', [{ food: bread, grams: 70 }], { id: 'm', at: '' });
    expect(mealPortions(log, 'Matin')[0]!.food.servings).toEqual([slice]);
    const recents = normalizeRecents(pushRecent([], { food: bread, grams: 70 }, '2026-12-01'));
    expect(recents[0]!.food.servings).toEqual([slice]);
    expect(normalizeFavorites([bread])[0]!.servings).toEqual([slice]);
  });

  it('lastGramsFor : dernière quantité, sinon 1 portion, sinon 100 g', () => {
    const recents = normalizeRecents(pushRecent([], { food: bread, grams: 70 }, '2026-12-01'));
    expect(lastGramsFor(recents, bread)).toBe(70);
    expect(lastGramsFor([], bread)).toBe(35);
    const { servings: _ignored, ...plainBread } = bread;
    expect(lastGramsFor([], plainBread)).toBe(100);
  });
});

describe('données invalides et aliments déjà enregistrés', () => {
  it('une portion malformée (import JSON, ancien stockage) est ignorée, la ligne reste en grammes', () => {
    for (const servings of [{}, [{ g: 35 }], [{ label: 't', g: '35' }], 'tranche', [null]]) {
      const food = { ...bread, servings } as unknown as FoodPer100;
      expect(portionQuantity({ food, grams: 70 })).toBe('70 g');
      expect(portionDetail({ food, grams: 70 })).toBe('70 g · P 9 · G 29 · L 2 g');
      expect(portionSummary({ food, grams: 70 })).toBe('70 g · 173 kcal · P 9 g');
      expect(lastGramsFor([], food)).toBe(100);
    }
  });

  it('withCatalogServings : reprend les portions de la base pour un aliment enregistré sans', () => {
    const { servings: _ignored, ...oldBread } = bread;
    const catalog = new Map([['pain complet', [slice]]]);
    expect(withCatalogServings(oldBread, catalog).servings).toEqual([slice]);
    expect(
      withCatalogServings({ ...oldBread, name: '  PAIN  Complet ' }, catalog).servings,
    ).toEqual([slice]);
    // Portions déjà présentes : gardées (la portion choisie reste en tête).
    const egg: FoodServing = { label: 'gros œuf', g: 60 };
    expect(withCatalogServings({ ...oldBread, servings: [egg] }, catalog).servings).toEqual([egg]);
    // Aliment inconnu, portion de recette : inchangés.
    expect(withCatalogServings({ ...oldBread, name: 'Brioche' }, catalog)).toEqual({
      ...oldBread,
      name: 'Brioche',
    });
    expect(withCatalogServings({ ...oldBread, recipeId: 'r1' }, catalog)).not.toHaveProperty(
      'servings',
    );
    // L'aliment d'origine n'est pas modifié.
    expect(oldBread).not.toHaveProperty('servings');
  });
});
