/**
 * En-tête CSP de production (vercel.json) : la seule CSP réellement appliquée
 * (la version web). Vérifie qu'elle reste stricte pour les scripts et qu'elle
 * autorise chaque hôte que l'app appelle réellement depuis le navigateur.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function directives(): Map<string, string[]> {
  const vercel = JSON.parse(readFileSync(resolve(__dirname, '../../vercel.json'), 'utf8')) as {
    headers?: { headers?: { key: string; value: string }[] }[];
  };
  const value = (vercel.headers ?? [])
    .flatMap((b) => b.headers ?? [])
    .find((h) => h.key.toLowerCase() === 'content-security-policy')?.value;
  if (!value) throw new Error('CSP introuvable dans vercel.json');
  return new Map(
    value
      .split(';')
      .map((d) => d.trim().split(/\s+/))
      .filter((p) => p[0])
      .map(([name, ...sources]) => [name!, sources]),
  );
}

describe('CSP de production (vercel.json)', () => {
  const csp = directives();

  it("scripts : uniquement 'self', jamais unsafe-inline ni unsafe-eval", () => {
    expect(csp.get('script-src')).toEqual(["'self'"]);
    for (const sources of csp.values()) {
      expect(sources).not.toContain("'unsafe-eval'");
    }
  });

  it('aucun cadre, aucun plugin, base et formulaires limités au site', () => {
    expect(csp.get('frame-ancestors')).toEqual(["'none'"]);
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
    expect(csp.get('form-action')).toEqual(["'self'"]);
  });

  it('connect-src autorise OpenFoodFacts (recherche par code-barres sur le web)', () => {
    // Avant v9.37.1, l'appel était bloqué par la CSP sur la version web :
    // tout code saisi finissait en « Produit introuvable ».
    const api = 'https://world.openfoodfacts.org/api/v2/product';
    const src = readFileSync(resolve(__dirname, '../../apps/web/src/lib/openfoodfacts.ts'), 'utf8');
    expect(src).toContain(api);
    expect(csp.get('connect-src')).toContain(new URL(api).origin);
    // Recherche de produits de marque par nom (v10.6.0).
    const search = 'https://search.openfoodfacts.org/search';
    expect(src).toContain(search);
    expect(csp.get('connect-src')).toContain(new URL(search).origin);
  });
});
