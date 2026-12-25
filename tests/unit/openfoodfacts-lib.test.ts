import { describe, it, expect, vi, afterEach } from 'vitest';

const native = vi.hoisted(() => ({ platform: 'web', get: vi.fn() }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => native.platform },
  registerPlugin: () => ({ get: native.get }),
}));

import {
  fetchFoodByBarcode,
  normalizeBarcode,
  searchFoodsOnline,
} from '../../apps/web/src/lib/openfoodfacts.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('normalizeBarcode', () => {
  it('ne garde que les chiffres', () => {
    expect(normalizeBarcode(' 3017-620 422003 ')).toBe('3017620422003');
    expect(normalizeBarcode('abc')).toBe('');
    // @ts-expect-error — robustesse aux entrées nulles
    expect(normalizeBarcode(null)).toBe('');
  });
});

describe('fetchFoodByBarcode', () => {
  it('retourne null sans appel réseau si le code fait moins de 8 chiffres', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const r = await fetchFoodByBarcode('123');
    expect(r).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('récupère et normalise un produit trouvé', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 1,
          product: {
            product_name: 'Nutella',
            brands: 'Ferrero',
            nutriments: {
              'energy-kcal_100g': 539,
              proteins_100g: 6.3,
              carbohydrates_100g: 57.5,
              fat_100g: 30.9,
            },
          },
        }),
      }),
    );
    const r = await fetchFoodByBarcode('3017620422003');
    expect(r).not.toBeNull();
    expect(r).toMatchObject({ name: 'Nutella', kcalPer100: 539 });
  });

  it('produit inconnu (404) : null', async () => {
    const res = { ok: false, status: 404, json: async () => ({}) };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(res));
    expect(await fetchFoodByBarcode('3017620422003')).toBeNull();
  });

  it('service en panne ou réseau absent : « offline », pas « inconnu »', async () => {
    const res = { ok: false, status: 503, json: async () => ({}) };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(res));
    expect(await fetchFoodByBarcode('3017620422003')).toBe('offline');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    expect(await fetchFoodByBarcode('3017620422003')).toBe('offline');
  });
});

describe('searchFoodsOnline', () => {
  const hit = (name: string, kcal: number, more: object = {}) => ({
    code: '3033490001100',
    product_name: name,
    brands: ['fr:Marque'],
    nutriments: {
      'energy-kcal_100g': kcal,
      proteins_100g: 10,
      carbohydrates_100g: 4,
      fat_100g: 1,
    },
    ...more,
  });
  const payload = {
    hits: [
      hit('Skyr', 57),
      hit('skyr', 57), // doublon
      hit('Eau', 0, { nutriments: { 'energy-kcal_100g': 0 } }),
      hit('Impossible', 5000),
      hit('', 50),
      null,
      hit('Greek', 90, { product_name_fr: 'Yaourt grec' }),
    ],
  };

  it('nom français, marque, sans doublon ni fiche aberrante ; recherche seule envoyée', async () => {
    const get = vi.fn(async (_url: string) => ({ ok: true, json: async () => payload }));
    vi.stubGlobal('fetch', get);
    const foods = await searchFoodsOnline('  skyr nature ');
    expect(foods!.map((f) => [f.name, f.brand])).toEqual([
      ['Skyr', 'Marque'],
      ['Yaourt grec', 'Marque'],
    ]);
    const url = new URL(get.mock.calls[0]![0]);
    expect(url.searchParams.get('q')).toBe('skyr nature');
    expect([...url.searchParams.keys()].sort()).toEqual(['fields', 'langs', 'page_size', 'q']);
  });

  it('service injoignable : null ; rien trouvé : tableau vide', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await searchFoodsOnline('skyr')).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    expect(await searchFoodsOnline('skyr')).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
    expect(await searchFoodsOnline('skyr')).toEqual([]);
  });

  it('iOS 15 (sans AbortSignal.timeout) : la recherche marche, et s’arrête au bout de 8 s', async () => {
    vi.stubGlobal('AbortSignal', { any: undefined, timeout: undefined });
    const ok = { ok: true, status: 200, json: async () => ({ hits: [hit('Skyr', 57)] }) };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok));
    expect((await searchFoodsOnline('skyr'))?.map((f) => f.name)).toEqual(['Skyr']);

    // Service muet : la requête est abandonnée, l'app répond « injoignable ».
    vi.useFakeTimers();
    try {
      const hang = (_url: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_ok, fail) => signal.addEventListener('abort', () => fail(signal.reason)));
      vi.stubGlobal('fetch', vi.fn(hang));
      const [search, code] = [searchFoodsOnline('skyr'), fetchFoodByBarcode('3017620422003')];
      await vi.advanceTimersByTimeAsync(8000);
      expect(await search).toBeNull();
      expect(await code).toBe('offline');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('iPhone : passe par le client HTTP de l’app, texte ou objet', async () => {
    native.platform = 'ios';
    const web = vi.fn();
    vi.stubGlobal('fetch', web);
    native.get.mockResolvedValueOnce({ status: 200, data: JSON.stringify(payload) });
    expect(await searchFoodsOnline('skyr')).toHaveLength(2);
    native.get.mockResolvedValueOnce({ status: 500, data: '' });
    expect(await searchFoodsOnline('skyr')).toBeNull();
    expect(web).not.toHaveBeenCalled();
    native.platform = 'web';
  });
});
