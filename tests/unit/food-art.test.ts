/**
 * Dessins des aliments et des repas (10.19) : fichier généré à jour, gardés entiers par x-svg,
 * aucun en trop. Quel dessin pour quel aliment : tests/domain/food-picture.domain.test.ts ; leur
 * aspect dans les navigateurs : tests/e2e/food-pictures.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FOOD_WORDS, UNKNOWN_FOOD, foodPicture, mealPicture } from '@kinetic/core';
import { file, pack } from '../../scripts/generate-food-art.mjs';
import { foodDrawing, foodImage, mealImage } from '../../apps/web/src/lib/food/drawing';
import { FOOD_ART, FOOD_VARIANTS } from '../../apps/web/src/lib/food/food-art';
import { rebuilt } from '../helpers/rebuilt-svg';

const MEALS = ['Matin', 'Déjeuner', 'Collation', 'Dîner', 'Pré-séance (−90 min)', 'Post-séance'];
const KEYS = [...Object.keys(FOOD_ART), ...Object.keys(FOOD_VARIANTS)];

describe('dessins des aliments et des repas', () => {
  it('fichier généré à jour (node scripts/generate-food-art.mjs)', () => {
    const art = resolve(__dirname, '../../apps/web/src/lib/food/food-art.ts');
    expect(readFileSync(art, 'utf8')).toBe(file());
  });

  it('allégés sans rien fausser : au demi-carreau, un nombre ne se colle jamais au suivant', () => {
    // « 2.5-.2 » perdait sa séparation en perdant son signe ; « 10.5 » devenait « 1.5 ».
    expect(pack(['r M2.500-.2 10.500 .800', 'b3 M1 2l3.400-4 5 6'])).toBe(
      'rM2.5 0 10.5 1;b3M1 2l3.5-4 5 6',
    );
  });

  it('chacun sert, et chaque mot connu a le sien', () => {
    const used = new Set([...Object.keys(FOOD_WORDS), ...MEALS.map(mealPicture), UNKNOWN_FOOD]);
    expect([...used].sort()).toEqual([...KEYS].sort());
    expect(new Set(KEYS).size).toBe(KEYS.length);
  });

  it('une variante ne change que des couleurs présentes dans son dessin', () => {
    for (const [key, variant] of Object.entries(FOOD_VARIANTS)) {
      const [base, ...pairs] = variant.split(' ');
      const colors = FOOD_ART[base!]!.split(';').map((layer) => layer[0]);
      expect(pairs.length, key).toBeGreaterThan(0);
      for (const pair of pairs) expect(colors, `${key} : ${pair}`).toContain(pair[0]);
    }
  });

  it('x-svg garde chaque dessin en entier : aucun élément ni attribut retiré', () => {
    const drawn = KEYS.map(foodDrawing);
    for (const [i, svg] of drawn.entries()) {
      expect(svg, KEYS[i]).toMatch(/<path /);
      expect(svg, KEYS[i]).not.toMatch(/undefined|NaN/);
      expect(rebuilt(svg), KEYS[i]).toBe(svg);
    }
    expect(new Set(drawn).size, 'deux dessins identiques').toBe(KEYS.length);
  });

  it('dans les pages : un aliment et un repas, d’après leur nom', () => {
    expect(foodImage('Blanc de poulet')).toBe(foodDrawing('poultry'));
    expect(foodImage('Escalope de dinde')).toBe(foodImage('Blanc de poulet'));
    expect(foodImage('')).toBe(foodDrawing(UNKNOWN_FOOD));
    // Entrée abîmée d'un vieux journal, sans nom : une assiette, sans erreur.
    expect(foodImage(undefined)).toBe(foodDrawing(UNKNOWN_FOOD));
    expect(mealImage(null)).toBe(foodDrawing(UNKNOWN_FOOD));
    expect(mealImage('Dîner')).toBe(foodDrawing('evening'));
    expect(foodPicture('Dîner'), 'un repas n’est pas un aliment').toBe(UNKNOWN_FOOD);
  });
});
