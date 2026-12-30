/**
 * Dessins des aliments et des repas : les mêmes sur tous les téléphones, contrairement aux emojis.
 *
 * Les tracés sont générés (food-art.ts, par scripts/generate-food-art.mjs), mis en couleurs par
 * lib/art-svg.ts et affichés par `x-svg`.
 */
import { foodPicture, mealPicture } from '@kinetic/core';
import { artSvg } from '../art-svg';
import { FOOD_ART, FOOD_VARIANTS } from './food-art';

/** SVG d'un dessin, par sa clé. */
export function foodDrawing(key: string): string {
  const [base = key, ...pairs] = (FOOD_VARIANTS[key] ?? key).split(' ');
  const swap = new Map(pairs.map((pair) => [pair.charAt(0), pair.charAt(1)]));
  return artSvg(FOOD_ART[base] ?? '', swap);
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
