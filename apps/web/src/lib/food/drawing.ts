/**
 * Dessins des aliments et des repas : les mêmes sur tous les téléphones, contrairement aux emojis.
 *
 * Les tracés sont générés (food-art.ts, par scripts/generate-food-art.mjs) ; ils deviennent ici
 * un SVG en couleurs, affiché par `x-svg`.
 */
import { foodPicture, mealPicture } from '@kinetic/core';
import { FOOD_ART, FOOD_VARIANTS } from './food-art';

/** Couleur de chaque lettre ; `d`, `f` et `w` ombrent ou éclairent ce qu'elles recouvrent. */
const COLORS: Readonly<Record<string, string>> = {
  r: '#F2614F', // rouge
  p: '#E56A74', // viande
  k: '#FF9FA6', // rose
  m: '#C2508F', // betterave, vin
  o: '#FF9A45', // orange
  y: '#FFC94A', // jaune
  t: '#EDBE84', // blond
  a: '#DB9150', // doré
  b: '#B06F47', // brun
  h: '#8A563C', // brun foncé
  c: '#FFF0D9', // crème
  l: '#A9D66C', // vert clair
  g: '#5DBB6B', // vert
  n: '#3A9A66', // vert foncé
  u: '#6FB9F5', // bleu
  v: '#9B84F2', // violet
  s: '#AAB4D4', // métal
};
const VEIL: Readonly<Record<string, string>> = {
  d: 'fill="#000" fill-opacity=".16"',
  f: 'fill="#000" fill-opacity=".09"',
  w: 'fill="#fff" fill-opacity=".45"',
  q: 'fill="#CBD8FF" fill-opacity=".45"',
};

/** « O x y rx ry » → deux arcs ; « U », tracé dans l'autre sens, fait un trou. */
function rounds(path: string): string {
  return path.replace(/([OU])([^A-Za-z]+)/g, (_, kind: string, numbers: string) => {
    const [x = 0, y = 0, rx = 0, ry = rx] = (numbers.match(/\d*\.\d+|\d+/g) ?? []).map(Number);
    const half = `a${rx} ${ry} 0 1 ${kind === 'O' ? 0 : 1}`;
    return `M${x - rx} ${y}${half} ${2 * rx} 0${half} ${-2 * rx} 0z`;
  });
}

function shape(layer: string, swap: ReadonlyMap<string, string>): string {
  const [, letter = '', width = '', path = ''] = /^(.)([\d.]*)(.+)$/.exec(layer) ?? [];
  const color = swap.get(letter) ?? letter;
  const paint = VEIL[color] ?? `fill="${COLORS[color]}"`;
  const d = `<path d="${rounds(path)}" `;
  if (width)
    return `${d}${paint.replaceAll('fill', 'stroke')} fill="none" stroke-width="${width}"/>`;
  // Le crème se perdrait sur une carte blanche : un filet, dessous, le détache.
  const edge =
    color === 'c' ? `${d}stroke="#7A6A5A" stroke-opacity=".32" stroke-width="1.4"/>` : '';
  return `${edge}${d}${paint}/>`;
}

/** SVG d'un dessin, par sa clé. */
export function foodDrawing(key: string): string {
  const [base = key, ...pairs] = (FOOD_VARIANTS[key] ?? key).split(' ');
  const swap = new Map(pairs.map((pair) => [pair.charAt(0), pair.charAt(1)]));
  const layers = (FOOD_ART[base] ?? '').split(';').filter(Boolean);
  return `<svg viewBox="0 0 48 48" stroke-linecap="round" stroke-linejoin="round">${layers
    .map((layer) => shape(layer, swap))
    .join('')}</svg>`;
}

/** Dessins déjà faits : une liste redemande les mêmes à chaque lettre tapée. */
const made = new Map<string, string>();
function image(key: string): string {
  let svg = made.get(key);
  if (!svg) made.set(key, (svg = foodDrawing(key)));
  return svg;
}

/** Nom lu dans un journal enregistré : une vieille entrée abîmée peut ne pas en avoir. */
type StoredName = string | null | undefined;

/** Images de la page Nutrition, pour `x-svg` : un aliment ou un repas, d'après son nom. */
export const foodImage = (name: StoredName): string => image(foodPicture(name ?? ''));
export const mealImage = (mealName: StoredName): string => image(mealPicture(mealName ?? ''));
