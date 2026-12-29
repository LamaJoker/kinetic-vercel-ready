/** Quel dessin pour quel aliment (10.19) : jamais celui d'un autre. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FOOD_WORDS, UNKNOWN_FOOD, foodPicture, mealPicture } from '@kinetic/core';

const FOODS = JSON.parse(
  readFileSync(resolve(__dirname, '../../apps/web/public/foods.fr.json'), 'utf8'),
) as { name: string }[];

describe('foodPicture', () => {
  it('base d’aliments : tous reconnus, liste relue un par un', async () => {
    const list = FOODS.map(({ name }) => `${name} → ${foodPicture(name)}`);
    expect(list.filter((line) => line.endsWith(`→ ${UNKNOWN_FOOD}`))).toEqual([]);
    // Un mot ajouté à la table en change peut-être d'autres : la liste le montre.
    await expect(`${list.join('\n')}\n`).toMatchFileSnapshot('./food-pictures.txt');
  });

  it('un mot ne désigne qu’un dessin, écrit une seule fois', () => {
    const all = Object.values(FOOD_WORDS).flatMap((list) => list.split(','));
    expect(all.filter((word, i) => all.indexOf(word) !== i)).toEqual([]);
    // Dans un nom, chacun donne bien le sien : aucun n'est caché par un autre au même singulier.
    for (const [picture, list] of Object.entries(FOOD_WORDS))
      for (const word of list.split(',')) {
        const name = word.startsWith('^') ? word.slice(1) : `un ${word}`;
        expect(foodPicture(name), word).toBe(picture);
      }
  });

  it.each([
    // Le premier mot connu, le groupe le plus long d'abord
    ['Tarte aux pommes', 'pie'],
    ['Pomme de terre vapeur', 'potato'],
    ['Pommes', 'apple'],
    ['Beurre de cacahuète', 'nutbutter'],
    ['Lait de coco', 'coconut'],
    ['Galettes de riz', 'ricecake'],
    // Mots vagues : seulement si rien d'autre n'est reconnu
    ['Steak haché 5 %', 'meat'],
    ['Steak de thon', 'fish'],
    ['Steak végétal', 'tofu'],
    ['Escalope', 'meat'],
    ['Escalope de dinde', 'poultry'],
    // Même écriture, autre aliment
    ['Pâtes complètes', 'pasta'],
    ['Pâté de campagne', 'ham'],
    ['Bar grillé', 'fish'],
    ['Rillettes', 'ham'],
    ['Rillettes de thon', 'fish'],
    ['Protein bar', 'bar'],
    ['Vinaigre balsamique', 'vinegar'],
    ['Vin rouge', 'wine'],
    ['Glace vanille', 'icecream'],
    ['Thé glacé pêche', 'icedtea'],
    // Écrit autrement : accents, capitales, pluriel, marque, anglais
    ['OEUFS DURS', 'egg'],
    ['oeuf', 'egg'],
    ['Coca zéro 33 cl', 'dietsoda'],
    ['Chicken breast', 'poultry'],
    ['  skyr   nature ', 'yogurt'],
    // Produits scannés : la marque, et « sans » ou « goût » qui parlent d'autre chose
    ['Krisprolls complets sans sucres ajoutés', 'bread'],
    ['Sans sucres ajoutés mangue', 'mango'],
    ['Préparation sans sucre ni huile', UNKNOWN_FOOD],
    ['Coca-Cola sans sucres 1,5 L', 'dietsoda'],
    ['BN goût chocolat', 'cookie'],
    ['Fourré saveur fraise', UNKNOWN_FOOD],
    ['Cœur de Lion', 'whitecheese'],
    ['Lion', 'chocolatebar'],
    ['Lion Céréales', 'chococereal'],
    ['Carré Frais 0 % Ail & Fines Herbes', 'whitecheese'],
    ['Tartare ail et fines herbes', 'whitecheese'],
    ['Monster Munch', 'chips'],
    ['Monster Energy', 'energydrink'],
    ['Tomato Ketchup', 'sauce'],
    ['Côte d’Or lait', 'chocolate'],
    ['M&M’s', 'candy'],
    ['Pom’Potes', 'fruits'],
    ['Tropicana orange sans pulpe', 'juice'],
    ['Ben & Jerry’s Cookie Dough', 'icecream'],
    // Rien de connu : l'assiette, jamais un aliment au hasard
    ['', UNKNOWN_FOOD],
    ['Repas du midi chez Paul', UNKNOWN_FOOD],
    ['constructor', UNKNOWN_FOOD],
    ['12345', UNKNOWN_FOOD],
  ])('%s → %s', (name, picture) => {
    expect(foodPicture(name)).toBe(picture);
  });
});

describe('mealPicture', () => {
  it.each([
    ['Matin', 'morning'],
    ['Petit-déjeuner', 'morning'],
    ['Déjeuner', 'noon'],
    ['Collation', 'snack'],
    ['Goûter', 'snack'],
    ['Dîner', 'evening'],
    ['Pré-séance (−90 min)', 'before'],
    ['Post-séance (< 2 h)', 'shake'],
    ['Brunch', UNKNOWN_FOOD],
    ['', UNKNOWN_FOOD],
    ['constructor', UNKNOWN_FOOD],
  ])('%s → %s', (name, picture) => {
    expect(mealPicture(name)).toBe(picture);
  });
});
