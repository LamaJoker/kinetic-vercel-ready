/**
 * OpenFoodFacts — adaptateur réseau (produit par code-barres, recherche par nom).
 *
 * La logique de normalisation vit dans `@kinetic/core`
 * (`parseOpenFoodFactsProduct`, pure et testée). Ce module ne fait que l'I/O :
 * appel HTTP, timeout, gestion d'erreur. API publique, gratuite, sans clé.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  parseOpenFoodFactsProduct,
  parseOpenFoodFactsSearch,
  type ScannedFood,
} from '@kinetic/core';

const API = 'https://world.openfoodfacts.org/api/v2/product';
const FIELDS = 'product_name,generic_name,brands,serving_quantity,nutriments';
const SEARCH_API = 'https://search.openfoodfacts.org/search';
const SEARCH_FIELDS = 'code,product_name,product_name_fr,brands,nutriments,serving_quantity';
const TIMEOUT_MS = 8000;

/** Normalise un code-barres : ne garde que les chiffres. */
export function normalizeBarcode(raw: string): string {
  return (raw ?? '').replace(/\D/g, '');
}

/**
 * fetchFoodByBarcode — interroge OpenFoodFacts et renvoie un `ScannedFood`
 * normalisé, `null` si le produit est inconnu ou le code invalide, `'offline'` si le
 * service ne répond pas.
 */
export async function fetchFoodByBarcode(barcode: string): Promise<ScannedFood | 'offline' | null> {
  const code = normalizeBarcode(barcode);
  if (code.length < 8) return null; // EAN-8 = 8 chiffres minimum

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API}/${code}.json?fields=${FIELDS}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (res.status === 404) return null;
    if (!res.ok) return 'offline';
    const json: unknown = await res.json();
    return parseOpenFoodFactsProduct(code, json);
  } catch {
    return 'offline'; // abort / réseau / JSON invalide
  } finally {
    clearTimeout(timer);
  }
}

interface NativeHttp {
  get(options: {
    url: string;
    headers: Record<string, string>;
    connectTimeout: number;
    readTimeout: number;
  }): Promise<{ status: number; data: unknown }>;
}

/**
 * Le service de recherche refuse l'origine `capacitor://localhost` de l'app iPhone (CORS) :
 * là, la requête passe par le client HTTP de Capacitor, intégré à l'app.
 */
async function getJson(url: string): Promise<unknown> {
  const headers = { Accept: 'application/json' };
  if (Capacitor.getPlatform() === 'ios') {
    const http = registerPlugin<NativeHttp>('CapacitorHttp');
    const res = await http.get({
      url,
      headers,
      connectTimeout: TIMEOUT_MS,
      readTimeout: TIMEOUT_MS,
    });
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/**
 * Produits de marque par nom. `null` : service injoignable (hors ligne, panne) ; tableau
 * vide : rien trouvé. Appelé seulement quand l'utilisateur le demande.
 */
export async function searchFoodsOnline(query: string): Promise<ScannedFood[] | null> {
  const params = new URLSearchParams({
    q: query.trim().slice(0, 80),
    langs: 'fr',
    page_size: '30',
    fields: SEARCH_FIELDS,
  });
  try {
    return parseOpenFoodFactsSearch(await getJson(`${SEARCH_API}?${params}`));
  } catch {
    return null;
  }
}
