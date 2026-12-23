/**
 * Un repas écrit en une phrase : « 2 œufs, 150 g de riz et une banane ».
 *
 * Chaque morceau donne une quantité et une recherche dans la base. Sans unité, le nombre
 * compte des portions usuelles (« 2 œufs ») ; au-delà de 20, ce sont des grammes (« 150 riz »).
 * Rien n'est ajouté sans que l'utilisateur ait vu la liste : ici, on propose seulement.
 *
 * Pur, sans I/O.
 */
import type { FoodServing } from './food-portions.domain.js';
import { foldText } from './text-search.domain.js';

/** `usual` : mots vagues (« riz », « lait ») pour lesquels c'est l'aliment d'usage. */
export interface MealFood {
  name: string;
  usual?: readonly string[];
}

/** Portions connues d'un aliment (« œuf », « tranche »…). */
type Servings = readonly FoodServing[] | undefined;

/** Quantité lue : des grammes, ou un nombre de portions (d'un nom donné, ou la première). */
export type MealAmount = { grams: number } | { count: number; serving: string };

export interface MealLine<T> {
  /** Morceau tel que tapé. */
  text: string;
  amount: MealAmount;
  /** Aliments possibles, le plus probable d'abord. Vide : rien trouvé. */
  choices: T[];
}

const NUMBERS: Readonly<Record<string, number>> = {
  demi: 0.5,
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
};
/** Grammes par unité ; les liquides de la base sont comptés à 1 g par ml. */
const UNITS: ReadonlyArray<[RegExp, number]> = [
  [/^(?:kg|kilos?)$/, 1000],
  [/^(?:g|gr|grammes?)$/, 1],
  [/^(?:l|litres?)$/, 1000],
  [/^dl$/, 100],
  [/^cl$/, 10],
  [/^ml$/, 1],
];
const SPOONS: ReadonlyArray<[RegExp, string, number]> = [
  [/^(?:c ?a ?s|cuill?eres? a soupe|c a soupe)\b/, 'c a soupe', 15],
  [/^(?:c ?a ?c|cuill?eres? a cafe|c a cafe)\b/, 'c a cafe', 5],
];
/** Au-delà, un nombre seul est un poids. */
const MAX_COUNT = 20;
const MAX_GRAMS = 5000;
const MAX_CHOICES = 8;

const singular = (q: string): string =>
  q
    .split(' ')
    .map((w) => (w.length > 3 ? w.replace(/[sx]$/, '') : w))
    .join(' ');

/** « 1,5 kg » reste entier : la virgule d'un nombre ne sépare pas deux aliments. */
function pieces(text: string): string[] {
  return text
    .split(/\s*(?:,(?!\d)|(?<!\d),|[;+\n]|\bplus\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Quantité au début (« 2 », « 150 g de », « une demi ») ou à la fin (« riz 150 g »). */
function readAmount(piece: string): { amount: MealAmount | null; food: string } {
  const text = piece.replace(/½|1\/2/g, ' 0.5 ').trim();
  // « riz 150 g » : l'unité est obligatoire à la fin (« fromage blanc 0% », « steak 5 »).
  const tail = /^(.*\D)\s+(\d+(?:[.,]\d+)?)\s*([a-z]+)$/i.exec(text);
  if (tail) {
    const per = UNITS.find(([re]) => re.test(foldText(tail[3]!)))?.[1];
    if (per) return { amount: { grams: toNumber(tail[2]!) * per }, food: tail[1]! };
  }
  const head = /^(\d+(?:[.,]\d+)?)\s*(?!\s*%)(.*)$/.exec(text);
  let count: number;
  let rest: string;
  if (head) {
    count = toNumber(head[1]!);
    rest = head[2]!;
  } else {
    const [first = '', ...others] = text.split(/\s+/);
    const n = NUMBERS[foldText(first)];
    if (n === undefined || others.length === 0) return { amount: null, food: text };
    count = n;
    rest = others.join(' ');
  }
  // « un demi avocat », « une demie baguette », « 0.5 avocat » après « 1/2 »
  const half = /^(?:demie?s?|0\.5)[\s-]+(.+)$/i.exec(rest);
  if (half) {
    count *= 0.5;
    rest = half[1]!;
  }

  const folded = foldText(rest);
  for (const [re, serving, g] of SPOONS) {
    const m = re.exec(folded);
    if (m)
      return { amount: { count, serving: `${serving}|${g}` }, food: folded.slice(m[0].length) };
  }
  const [word = '', ...others] = rest.split(/\s+/);
  const per = UNITS.find(([re]) => re.test(foldText(word)))?.[1];
  if (per && others.length) return { amount: { grams: count * per }, food: others.join(' ') };
  // « 2 tranches de pain » ; sans « de », le mot fait partie de l'aliment (« 1 barre protéinée »).
  const named = /^(\S+)\s+(?:de\s+|d['’]\s*|du\s+)(.+)$/i.exec(rest);
  if (named && SERVING_WORD.test(singular(foldText(named[1]!))))
    return { amount: { count, serving: singular(foldText(named[1]!)) }, food: named[2]! };
  if (count > MAX_COUNT) return { amount: { grams: count }, food: rest };
  return { amount: { count, serving: '' }, food: rest };
}

const SERVING_WORD =
  /^(?:tranche|verre|bol|tasse|mug|poignee|part|portion|pot|filet|morceau|carre|assiette|canette|bouteille|sachet|boule|dose|louche|noix|quart|brique|gousse|quartier)$/;

const toNumber = (s: string): number => Number(s.replace(',', '.'));

/** Poids (g) d'une quantité pour cet aliment. */
export function mealGrams(amount: MealAmount, known: Servings): number {
  let grams: number;
  if ('grams' in amount) grams = amount.grams;
  else {
    const [name = '', spoon] = amount.serving.split('|');
    const servings = known ?? [];
    const named = name && servings.find((s) => singular(foldText(s.label)).startsWith(name));
    const g = named ? named.g : spoon ? Number(spoon) : (servings[0]?.g ?? 100);
    grams = amount.count * g;
  }
  return Math.min(MAX_GRAMS, Math.max(0, Math.round(grams * 10) / 10));
}

/**
 * Lit la phrase, ou null si ce n'en est pas une (un seul aliment sans quantité : la recherche
 * habituelle s'en charge). `search` : la recherche de la page, mes aliments d'abord ; `mine` :
 * aliment déjà mangé, il passe devant l'aliment d'usage.
 */
export function parseMealText<T extends MealFood>(
  text: string,
  search: (query: string) => T[],
  mine: (food: T) => boolean = () => false,
): MealLine<T>[] | null {
  const lines: MealLine<T>[] = [];
  let quantities = 0;
  const read = (piece: string): void => {
    const { amount, food } = readAmount(piece);
    const query = foldText(food).replace(/^(?:de|du|des|d|la|le|les|l) /, '');
    if (!query) return;
    const found = search(query);
    // « ail et fines herbes » est un aliment ; « poulet et riz » en est deux.
    const both = found.length === 0 ? /^(.+?)\s+(?:et|avec)\s+(.+)$/i.exec(piece) : null;
    if (both) {
      read(both[1]!);
      read(both[2]!);
      return;
    }
    if (amount) quantities += 1;
    const word = singular(query);
    const rank = (f: T): number =>
      mine(f) && foldText(f.name).startsWith(word) ? 0 : f.usual?.includes(word) ? 1 : 2;
    const choices = [...found].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_CHOICES);
    // « une baguette » : la portion du même nom, pas la première (« demi-baguette »).
    const counted: MealAmount = amount ?? { count: 1, serving: '' };
    if ('count' in counted && !counted.serving) counted.serving = word;
    lines.push({ text: piece, amount: counted, choices });
  };
  for (const piece of pieces(text)) read(piece);
  if (!lines.some((l) => l.choices.length > 0)) return null;
  return quantities > 0 || lines.length > 1 ? lines : null;
}
