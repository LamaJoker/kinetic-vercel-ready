/** Un repas en une phrase : lu sur la vraie base d'aliments. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mealGrams, parseMealText, searchFoodDb, type FoodServing } from '@kinetic/core';

interface Food {
  id: string;
  name: string;
  servings: FoodServing[];
  aliases?: string[];
  usual?: string[];
}
const DB = JSON.parse(
  readFileSync(resolve(__dirname, '../../apps/web/public/foods.fr.json'), 'utf8'),
) as Food[];
const search = (q: string) => searchFoodDb(DB, q, 60);
const read = (text: string, mine?: (f: Food) => boolean) =>
  parseMealText(text, search, mine)?.map((l) => [
    l.choices[0]?.name ?? null,
    mealGrams(l.amount, l.choices[0]?.servings),
  ]) ?? null;

describe('parseMealText', () => {
  it('plusieurs aliments, unités et portions', () => {
    expect(read('2 œufs, 150 g de riz et une banane')).toEqual([
      ['Œufs entiers', 100],
      ['Riz blanc cuit', 150],
      ['Banane', 120],
    ]);
    expect(read('50g flocons d’avoine + 20 cl de lait + 1 c. à soupe de miel')).toEqual([
      ["Flocons d'avoine", 50],
      ['Lait demi-écrémé', 200],
      ['Miel', mealGrams({ count: 1, serving: 'c a soupe|15' }, search('miel')[0]!.servings)],
    ]);
  });

  it.each([
    ['riz 200g', 'Riz blanc cuit', 200],
    ['0,2 kg de poulet', 'Blanc de poulet cuit', 200],
    ['1,5 banane', 'Banane', 180],
    ['un demi avocat', 'Avocat', 0.5],
    ['½ avocat', 'Avocat', 0.5],
    ['1/2 avocat', 'Avocat', 0.5],
    ['150 riz', 'Riz blanc cuit', 150],
    ['deux yaourts', 'Yaourt nature', 2],
    ['1 baguette', 'Baguette', 1],
  ])('« %s »', (text, name, grams) => {
    const [line] = parseMealText(text, search)!;
    expect(line!.choices[0]!.name).toBe(name);
    const g = mealGrams(line!.amount, line!.choices[0]?.servings);
    if (grams >= 100) expect(g).toBe(grams);
    else {
      // Petits nombres : des portions de l'aliment.
      const own = line!.choices[0]!.servings;
      const s = own.find((x) => x.label.startsWith(name.toLowerCase())) ?? own[0]!;
      expect(g).toBe(Math.round(grams * s.g * 10) / 10);
    }
  });

  it('« 2 tranches de… » : la portion nommée ; cuillères même sans portion connue', () => {
    const [bread] = parseMealText('2 tranches de pain complet', search)!;
    const slice = bread!.choices[0]!.servings.find((s) => s.label.startsWith('tranche'))!;
    expect(mealGrams(bread!.amount, bread!.choices[0]?.servings)).toBe(2 * slice.g);
    expect(mealGrams({ count: 2, serving: 'c a cafe|5' }, undefined)).toBe(10);
    expect(mealGrams({ count: 2, serving: 'pot' }, undefined)).toBe(200);
  });

  it('« poulet et riz » : deux aliments ; « ail et fines herbes » : un seul', () => {
    expect(read('poulet et riz')?.map(([n]) => n)).toEqual([
      'Blanc de poulet cuit',
      'Riz blanc cuit',
    ]);
    expect(read('30 g de fromage frais ail et fines herbes')).toEqual([
      ['Fromage frais ail et fines herbes', 30],
    ]);
  });

  it('un seul aliment sans quantité : null, la recherche habituelle s’en charge', () => {
    for (const q of ['riz', 'fromage blanc 0%', 'pizza 4 fromages', 'steak haché 5%', 'lait', ''])
      expect(read(q), q).toBeNull();
    expect(read('zzzz, yyyy')).toBeNull();
  });

  it('un morceau inconnu est gardé, sans choix, pour le dire', () => {
    const lines = parseMealText('2 œufs, 1 xyzwv', search)!;
    expect(lines.map((l) => l.choices.length > 0)).toEqual([true, false]);
    expect(lines[1]!.text).toBe('1 xyzwv');
  });

  it('un aliment déjà mangé passe devant l’aliment d’usage', () => {
    expect(read('100 g riz', (f) => f.name === 'Riz complet cuit')).toEqual([
      ['Riz complet cuit', 100],
    ]);
  });

  it('poids bornés, jamais négatifs ni absurdes', () => {
    expect(mealGrams({ grams: 999_999 }, undefined)).toBe(5000);
    expect(mealGrams({ count: 0, serving: '' }, undefined)).toBe(0);
  });

  it('un seul aliment d’usage par mot, que ce mot trouve bien', () => {
    const words = DB.flatMap((f) => (f.usual ?? []).map((w) => [w, f.name] as const));
    expect(words.length).toBeGreaterThan(25);
    expect(new Set(words.map(([w]) => w)).size).toBe(words.length);
    for (const [word, name] of words)
      expect(
        search(word).map((f) => f.name),
        word,
      ).toContain(name);
  });
});
