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
const search = (q: string, exact = false) => searchFoodDb(DB, q, 60, !exact);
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

/** Phrases comme on en tape au téléphone → aliments et grammes attendus (`?` : pas trouvé). */
const PHRASES: ReadonlyArray<[string, string]> = [
  // Quantité avant ou après, sans virgules, sans unité.
  ['2 oeufs 150g de riz une banane', 'Œufs entiers 100 | Riz blanc cuit 150 | Banane 120'],
  [
    'steak haché 125g riz 200g tomates',
    'Bœuf haché 5% cuit 125 | Riz blanc cuit 200 | Tomates 120',
  ],
  ['POULET 200G RIZ 150G', 'Blanc de poulet cuit 200 | Riz blanc cuit 150'],
  ['poulet 150 riz 100 cru', 'Blanc de poulet cuit 150 | Riz blanc cru 100'],
  ['riz 150 g cuit poulet 200 g grillé', 'Riz blanc cuit 150 | Blanc de poulet cuit 200'],
  ['poulet 150 g au curry', 'Poulet au curry 150'],
  ['riz 200 – poulet 150', 'Riz blanc cuit 200 | Blanc de poulet cuit 150'],
  ['poulet (150g) riz (100g)', 'Blanc de poulet cuit 150 | Riz blanc cuit 100'],
  ['poulet:150g / riz:100g.', 'Blanc de poulet cuit 150 | Riz blanc cuit 100'],
  ['- 2 oeufs\n- 100g de pain\n- 1 pomme', 'Œufs entiers 100 | Baguette 100 | Pomme 150'],
  ['🍌 1 banane 🍎 2 pommes', 'Banane 120 | Pomme 300'],
  ['Ce midi : poulet 200g puis riz 150g', 'Blanc de poulet cuit 200 | Riz blanc cuit 150'],
  ["J'ai mangé un burger et des frites", 'Burger (cheeseburger) 120 | Frites 80'],
  ['burger frites 150g', 'Burger (cheeseburger) 120 | Frites 150'],
  ['burger petite frite', 'Burger (cheeseburger) 120 | Frites 80'],
  ['pain beurre confiture', 'Baguette 15 | Beurre 5 | Confiture 20'],
  // Portions nommées, cuillères, tailles.
  ['pain de mie 2 tranches', 'Pain de mie complet (tranche) 54'],
  ['2 tranches de jambon et 50g de pain', 'Jambon blanc 80 | Baguette 50'],
  ['une assiette de riz et du poulet', 'Riz blanc cuit 150 | Blanc de poulet cuit 90'],
  ["2 c. à s. d'huile d'olive, 1cc de sucre", "Huile d'olive 24 | Sucre blanc 5"],
  ['1 pavé de saumon avec du riz', 'Saumon cuit 100 | Riz blanc cuit 150'],
  ['une poignée de noix de cajou', 'Noix de cajou 30'],
  ['une grosse pomme, une petite banane', 'Pomme 180 | Banane 96'],
  ['un petit suisse', 'Petit-suisse nature 60'],
  // Nombres en lettres, fractions, fourchettes, produits.
  ['deux cent cinquante grammes de fromage blanc', 'Fromage blanc 0% 250'],
  ['quatre-vingt-dix grammes de pâtes', 'Pâtes cuites 90'],
  ['une douzaine de crevettes', 'Crevettes cuites 84'],
  ['quatre oeufs', 'Œufs entiers 200'],
  ['trois quarts de baguette', 'Baguette 187.5'],
  ["la moitié d'une pizza", 'Pizza margherita 200'],
  ['1/4 de melon, 1½ banane', 'Melon 62.5 | Banane 180'],
  ['un verre et demi de lait', 'Lait demi-écrémé 300'],
  ['une banane et demie', 'Banane 180'],
  ['150 à 200g de riz', 'Riz blanc cuit 175'],
  ['2-3 oeufs', 'Œufs entiers 125'],
  ['environ 0,5 L de lait', 'Lait demi-écrémé 500'],
  ['2 x 125 g de skyr', 'Skyr nature 250'],
  ['skyr 150g x2', 'Skyr nature 300'],
  ['oeufs x3', 'Œufs entiers 150'],
  // Pièges : nombre ou « et » dans le nom, 5% n'est pas 15%, chacun ou en tout.
  ['une pizza 4 fromages', 'Pizza 4 fromages 400'],
  ['une part de quatre-quarts', 'Quatre-quarts 40'],
  ['fromage blanc 0% 200g', 'Fromage blanc 0% 200'],
  ['steak haché 15 % 100g', 'Steak haché 15% cuit 100'],
  ['bœuf haché 5% cuit 100g', 'Bœuf haché 5% cuit 100'],
  ['lait 1/2 écrémé 200 ml', 'Lait demi-écrémé 200'],
  ['3 œufs 150 g', 'Œufs entiers 150'],
  ['2 steaks de 125 g', 'Steak de bœuf cuit 250'],
  [
    '30g fromage frais ail et fines herbes, 2 oeufs',
    'Fromage frais ail et fines herbes 30 | Œufs entiers 100',
  ],
  ['2 oeufs jambon', 'Œufs entiers 100 | Jambon blanc 40'],
  ['un café sans sucre', 'Café noir 200'],
  // Comptés à la pièce, ou par la portion qui désigne l'aliment.
  ['10 amandes et 2 noix', 'Amandes 12 | Noix 8'],
  ['skyr et amandes', 'Skyr nature 150 | Amandes 30'],
  ['3 oeufs brouillés', 'Œufs brouillés 180'],
  ['une omelette de 3 oeufs', 'Omelette nature 180'],
  ['une tablette de chocolat', 'Chocolat noir 70% 100'],
  ['2 tartines beurre confiture', 'Baguette 60 | Beurre 5 | Confiture 20'],
  ['une boîte de thon', 'Thon en boîte (au naturel) 104'],
  ['2 tranches de saumon', 'Saumon fumé 70'],
  ['un verre de rouge', 'Vin rouge 125'],
  // Mots de tous les jours, marques comprises.
  ['burger + frites + coca', 'Burger (cheeseburger) 120 | Frites 80 | Soda (cola, limonade) 200'],
  ['un coca zéro', 'Soda zéro 330'],
  ["un verre d'eau et un citron", 'Eau 200 | Citron 60'],
  ['un ice tea et un mars', 'Thé glacé 330 | Barre chocolatée au caramel 50'],
  ['du pain et du fromage', 'Baguette 15 | Emmental 20'],
  ['1 yaourt à la grecque, 1 pêche', 'Yaourt à la grecque nature 125 | Pêche 130'],
  ['steak haché 5% 100g', 'Bœuf haché 5% cuit 100'],
  // Fautes, mots inconnus.
  ['1 bananne, 2 oeuf', 'Banane 120 | Œufs entiers 100'],
  ['2 oeufs truc bidule 100g de riz', 'Œufs entiers 100 | ? 100 | Riz blanc cuit 100'],
];

describe('phrases telles qu’on les tape', () => {
  it.each(PHRASES)('« %s »', (text, want) => {
    const lines = read(text)?.map(([name, grams]) => `${name ?? '?'} ${grams}`);
    expect(lines?.join(' | ')).toBe(want);
  });

  it('chaque ligne garde le morceau tapé', () => {
    const texts = (text: string) => parseMealText(text, search)?.map((l) => l.text);
    expect(texts('Riz 150g, une banane et demie')).toEqual(['Riz 150g', 'une banane et demie']);
    expect(texts('2 burgers frites')).toEqual(['2 burgers', 'frites']);
    expect(texts('miel 2 cuillères, 1 c. à soupe de sucre')).toEqual([
      'miel 2 cuillères',
      '1 c. à soupe de sucre',
    ]);
  });

  it('un aliment composé, tapé sans quantité, reste une recherche', () => {
    for (const q of [
      'jambon beurre',
      'poulet au curry',
      'café au lait',
      'pain au chocolat',
      '100g',
    ])
      expect(read(q), q).toBeNull();
  });

  it('texte quelconque : jamais d’erreur, et une réponse rapide', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % n;
    const names = DB.flatMap((f) => f.name.toLowerCase().split(' '));
    const pick: Array<() => string> = [
      () => String.fromCharCode(97 + random(26)) + (random(5) ? '' : ' '),
      () => 'aeéœc0123456789 ,.;+/-\n%½x()'.charAt(random(29)),
      () => String.fromCodePoint(random(0x3000)),
      () => `${random(3) ? names[random(names.length)] : random(300)} `,
    ];
    for (const next of pick) {
      // Temps de calcul, pas d'horloge : la machine peut être occupée ailleurs.
      const from = process.cpuUsage().user;
      for (let k = 0; k < 20; k++) {
        let text = '';
        while (text.length < 300) text += next();
        for (const l of parseMealText(text, search) ?? []) {
          const g = mealGrams(l.amount, l.choices[0]?.servings);
          expect(g >= 0 && g <= 5000, text).toBe(true);
        }
      }
      expect((process.cpuUsage().user - from) / 1000 / 20).toBeLessThan(50);
    }
  });
});
