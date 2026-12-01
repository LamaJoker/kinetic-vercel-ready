/**
 * Nutrition — portions usuelles (« 1 tranche », « 2 œufs », « 1 c. à soupe »).
 *
 * Un aliment peut porter une ou plusieurs portions `{ label, g }` (poids d'une
 * portion, partie comestible). Le formulaire d'ajout propose alors directement
 * un nombre de portions (pas de ½) au lieu d'un grammage. Ce qui est enregistré
 * dans le journal reste des grammes : une portion n'est qu'une façon de les saisir
 * et de les afficher (« 2 tranches · 70 g »), les repas déjà enregistrés restent
 * valides tels quels.
 *
 * Pur — aucune dépendance, aucun I/O.
 */

export interface FoodServing {
  /** Nom au singulier : « tranche », « œuf », « c. à soupe ». */
  label: string;
  /** Poids d'une portion (g), partie comestible. */
  g: number;
  /** Pluriel si la règle simple ne convient pas (« pommes de terre moyennes »). */
  plural?: string;
}

/** Une quantité exprimée en portions : laquelle, combien. */
export interface ServingChoice {
  index: number;
  count: number;
}

/** Pas des boutons −/+ (demi-portion). */
export const SERVING_STEP = 0.5;
export const MAX_SERVING_COUNT = 20;
/** Plafond d'une portion (g) : au-delà, c'est une erreur de saisie. */
export const MAX_SERVING_G = 1000;
const MAX_SERVINGS_PER_FOOD = 4;
const MAX_LABEL_LENGTH = 40;

/** Mots qui arrêtent l'accord : « pomme de terre », « c. à soupe ». */
const STOP_WORDS = new Set(['de', 'du', 'des', 'à', 'au', 'aux', 'en', 'sans', 'avec']);

function pluralWord(word: string): string {
  if (word.endsWith('.') || /[sxz]$/i.test(word)) return word;
  if (/(eau|au|eu)$/i.test(word)) return `${word}x`;
  return `${word}s`;
}

/**
 * Pluriel d'une étiquette : chaque mot s'accorde jusqu'à la première préposition
 * (« banane moyenne » → « bananes moyennes », « c. à soupe » → « c. à soupe »).
 */
export function servingPlural(serving: Pick<FoodServing, 'label' | 'plural'>): string {
  if (serving.plural) return serving.plural;
  const words = serving.label.split(' ');
  let stop = false;
  return words
    .map((w) => {
      if (stop || STOP_WORDS.has(w.toLowerCase()) || /^(d'|d’|\()/i.test(w)) {
        stop = true;
        return w;
      }
      return pluralWord(w);
    })
    .join(' ');
}

/** Nombre de portions borné, arrondi à la demi-portion (½ au minimum). */
export function clampServingCount(n: number): number {
  if (!Number.isFinite(n)) return 1;
  const half = Math.round(n / SERVING_STEP) * SERVING_STEP;
  return Math.max(SERVING_STEP, Math.min(MAX_SERVING_COUNT, half));
}

/**
 * −/+ une demi-portion. Hors pas de ½ (quantité venue des grammes), + va à la
 * demi-portion au-dessus et − à celle en dessous (2,86 tranches → 3 ou 2 ½).
 */
export function stepServingCount(n: number, direction: number): number {
  if (!Number.isFinite(n)) return clampServingCount(n);
  const halves = n / SERVING_STEP;
  // Tolérance : 2,9999 reste 3 (arrondis des grammes au dixième).
  const near = Math.round(halves);
  const base =
    Math.abs(halves - near) < 1e-6 ? near : direction > 0 ? Math.floor(halves) : Math.ceil(halves);
  return clampServingCount((base + Math.sign(direction)) * SERVING_STEP);
}

/** « ½ », « 1 », « 1 ½ », « 2 ». */
export function formatServingCount(n: number): string {
  const whole = Math.floor(n);
  const half = n - whole >= 0.25;
  if (!half) return String(whole);
  return whole === 0 ? '½' : `${whole} ½`;
}

/** Grammes de `count` portions (au dixième). */
export function servingsToGrams(count: number, serving: Pick<FoodServing, 'g'>): number {
  return Math.round(count * serving.g * 10) / 10;
}

/** « 2 tranches », « ½ œuf », « 1 c. à soupe » (pluriel à partir de 2, règle française). */
export function servingText(count: number, serving: FoodServing): string {
  const label = count >= 2 ? servingPlural(serving) : serving.label;
  return `${formatServingCount(count)} ${label}`;
}

/** « 2 tranches · 70 g » */
export function servingSummary(count: number, serving: FoodServing): string {
  return `${servingText(count, serving)} · ${servingsToGrams(count, serving)} g`;
}

/**
 * Nombre de portions qui fait exactement `grams` (multiple de ½), sinon null.
 * Tolère l'arrondi au dixième de `servingsToGrams`.
 */
export function servingCountFor(grams: number, serving: Pick<FoodServing, 'g'>): number | null {
  if (!(grams > 0) || !(serving.g > 0)) return null;
  const count = Math.round(grams / serving.g / SERVING_STEP) * SERVING_STEP;
  if (count < SERVING_STEP || count > MAX_SERVING_COUNT) return null;
  return Math.abs(servingsToGrams(count, serving) - grams) < 0.1 ? count : null;
}

/** Première portion (dans l'ordre de la liste) qui correspond exactement à `grams`. */
export function matchServing(
  servings: readonly FoodServing[] | undefined,
  grams: number,
): ServingChoice | null {
  for (const [index, s] of (servings ?? []).entries()) {
    const count = servingCountFor(grams, s);
    if (count !== null) return { index, count };
  }
  return null;
}

/**
 * Quantité proposée à la sélection d'un aliment à portions : la dernière quantité
 * utilisée si elle tombe sur un nombre de portions (½ compris), sinon 1 portion de la
 * première. null si l'aliment n'a pas de portion.
 */
export function defaultServingChoice(
  servings: readonly FoodServing[] | undefined,
  lastGrams: number | null,
): ServingChoice | null {
  if (!servings || servings.length === 0) return null;
  return (lastGrams !== null && matchServing(servings, lastGrams)) || { index: 0, count: 1 };
}

/** Met la portion `index` en tête (la portion choisie devient celle proposée ensuite). */
export function preferServing(servings: readonly FoodServing[], index: number): FoodServing[] {
  const chosen = servings[index];
  if (!chosen) return servings.map((s) => ({ ...s }));
  return [{ ...chosen }, ...servings.filter((_, i) => i !== index).map((s) => ({ ...s }))];
}

/**
 * Portions lues depuis la base, le stockage ou un scan : étiquette non vide (40
 * caractères max), poids > 0 et ≤ 1 000 g, sans doublon d'étiquette, 4 au plus.
 */
export function sanitizeServings(raw: unknown): FoodServing[] {
  if (!Array.isArray(raw)) return [];
  const out: FoodServing[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const x = r as { label?: unknown; g?: unknown; plural?: unknown };
    const label = typeof x.label === 'string' ? x.label.trim().replace(/\s+/g, ' ') : '';
    const g = typeof x.g === 'number' && Number.isFinite(x.g) ? Math.round(x.g * 10) / 10 : 0;
    const key = label.toLocaleLowerCase('fr-FR');
    if (!label || label.length > MAX_LABEL_LENGTH || !(g > 0) || g > MAX_SERVING_G) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    const serving: FoodServing = { label, g };
    const plural = typeof x.plural === 'string' ? x.plural.trim() : '';
    if (plural && plural.length <= MAX_LABEL_LENGTH) serving.plural = plural;
    out.push(serving);
    if (out.length === MAX_SERVINGS_PER_FOOD) break;
  }
  return out;
}

/** Portion d'un produit scanné (OpenFoodFacts `serving_quantity`), sinon aucune. */
export function scannedServings(servingSizeG: number | undefined): FoodServing[] {
  return sanitizeServings([{ label: 'portion', g: servingSizeG }]);
}
