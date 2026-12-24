/**
 * OpenFoodFacts Domain — mapping pur d'une réponse produit OpenFoodFacts
 * (API v2) vers un aliment normalisé avec macros pour 100 g.
 *
 * Le scan code-barres ne fait que récupérer un code (13 chiffres EAN) ; toute
 * la valeur est dans la normalisation : OpenFoodFacts est crowdsourcé, donc les
 * champs sont incohérents (énergie en kcal OU en kJ, macros manquantes, noms
 * vides). Cette fonction est pure et défensive — aucun I/O, aucune dépendance —
 * pour être testable exhaustivement.
 *
 * Source des champs : https://openfoodfacts.github.io/openfoodfacts-server/api/
 *   product.nutriments['energy-kcal_100g' | 'energy_100g'(kJ) | 'proteins_100g' …]
 *
 * Pur — aucune dépendance, aucun I/O.
 */

/** Aliment normalisé issu d'un scan, macros pour 100 g. */
export interface ScannedFood {
  barcode: string;
  name: string;
  brand?: string;
  kcalPer100: number;
  proteinPer100: number;
  carbsPer100: number;
  fatPer100: number;
  /** Taille d'une portion en grammes, si renseignée par OpenFoodFacts. */
  servingSizeG?: number;
  /** La fiche dit bien 0 kcal (eau, thé, soda zéro) : ce n'est pas une valeur absente. */
  zeroKcal?: true;
}

const KJ_PER_KCAL = 4.184;
/** Coefficients d'Atwater — fallback si l'énergie est absente mais les macros présentes. */
const KCAL_PER_G = { protein: 4, carbs: 4, fat: 9 } as const;

/** Convertit une valeur inconnue en nombre fini >= 0, sinon 0. */
function num(v: unknown): number {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** « Danone,Taillefine », ou `["xx:danone"]` dans les réponses de recherche. */
function firstBrand(raw: unknown): string | undefined {
  const text: unknown = Array.isArray(raw) ? raw[0] : raw;
  if (typeof text !== 'string') return undefined;
  const brand = text
    .split(',')[0]!
    .replace(/^[a-z]{2}:/, '')
    .trim();
  return brand ? brand.charAt(0).toLocaleUpperCase('fr-FR') + brand.slice(1) : undefined;
}

/**
 * parseOpenFoodFactsProduct — mappe une réponse API OpenFoodFacts v2 en
 * `ScannedFood`. Retourne `null` si le produit est introuvable ou inexploitable
 * (pas de nom ET pas une seule macro/énergie).
 */
export function parseOpenFoodFactsProduct(barcode: string, payload: unknown): ScannedFood | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;

  // status 0 = produit absent de la base
  if (root.status === 0 || root.status === '0') return null;

  const product = root.product;
  if (!product || typeof product !== 'object') return null;
  const p = product as Record<string, unknown>;

  const nutr = (p.nutriments as Record<string, unknown> | undefined) ?? {};

  const protein = num(nutr['proteins_100g']);
  const carbs = num(nutr['carbohydrates_100g']);
  const fat = num(nutr['fat_100g']);

  // Énergie : kcal direct > kJ converti > Atwater à partir des macros. « energy-kcal » seul
  // n'est pas lu : sans poids de portion connu, c'est la valeur d'une portion.
  let kcal = num(nutr['energy-kcal_100g']);
  // Bien plus que du gras pur : des kJ recopiés dans la case des kcal.
  if (kcal > 950) kcal /= KJ_PER_KCAL;
  if (kcal === 0) {
    const kj = num(nutr['energy_100g']) || num(nutr['energy-kj_100g']);
    if (kj > 0) kcal = kj / KJ_PER_KCAL;
  }
  if (kcal === 0) {
    kcal = protein * KCAL_PER_G.protein + carbs * KCAL_PER_G.carbs + fat * KCAL_PER_G.fat;
  }

  const name =
    (typeof p.product_name === 'string' && p.product_name.trim()) ||
    (typeof p.generic_name === 'string' && p.generic_name.trim()) ||
    '';

  // Inexploitable : ni nom ni aucune donnée nutritionnelle
  if (!name && kcal === 0 && protein === 0 && carbs === 0 && fat === 0) {
    return null;
  }

  const brand = firstBrand(p.brands);

  const servingSizeG = num(p.serving_quantity);

  return {
    barcode,
    name: name || `Produit ${barcode}`,
    ...(brand ? { brand } : {}),
    kcalPer100: Math.round(kcal),
    proteinPer100: round1(protein),
    carbsPer100: round1(carbs),
    fatPer100: round1(fat),
    ...(servingSizeG > 0 ? { servingSizeG } : {}),
    ...(kcal === 0 && parseFloat(String(nutr['energy-kcal_100g'] ?? nutr['energy_100g'])) === 0
      ? { zeroKcal: true as const }
      : {}),
  };
}

/** Valeurs connues et possibles pour 100 g (une fiche est écrite par n'importe qui). */
export function plausibleScan(
  f: Pick<ScannedFood, 'kcalPer100' | 'proteinPer100' | 'carbsPer100' | 'fatPer100' | 'zeroKcal'>,
): boolean {
  return (
    (f.kcalPer100 > 0 || f.zeroKcal === true) &&
    f.kcalPer100 <= 900 &&
    f.proteinPer100 + f.carbsPer100 + f.fatPer100 <= 105
  );
}

/**
 * Résultats d'une recherche par nom (search.openfoodfacts.org) : seulement les produits
 * nommés dont les valeurs sont connues et plausibles, un seul par nom et marque.
 */
export function parseOpenFoodFactsSearch(payload: unknown, limit = 12): ScannedFood[] {
  const hits = (payload as { hits?: unknown } | null)?.hits;
  if (!Array.isArray(hits)) return [];
  const seen = new Set<string>();
  const out: ScannedFood[] = [];
  for (const hit of hits as Array<Record<string, unknown> | null>) {
    if (!hit) continue;
    const name = hit['product_name_fr'] || hit['product_name'];
    if (typeof name !== 'string' || !name.trim()) continue;
    const food = parseOpenFoodFactsProduct(String(hit['code'] ?? ''), {
      product: { ...hit, product_name: name },
    });
    if (!food || food.kcalPer100 <= 0 || !plausibleScan(food)) continue;
    const key = `${food.name}|${food.brand ?? ''}`.toLocaleLowerCase('fr-FR');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(food);
    if (out.length >= limit) break;
  }
  return out;
}
