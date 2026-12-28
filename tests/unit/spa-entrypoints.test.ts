import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { SHARE_PATH } from '@kinetic/core';
// @ts-expect-error — script Node en .mjs sans déclarations de types
import { extractRoutes, writeEntrypoints } from '../../scripts/spa-entrypoints.mjs';

const routerSource = readFileSync(resolve(__dirname, '../../apps/web/src/router.ts'), 'utf8');

describe('spa-entrypoints', () => {
  it('extrait toutes les routes déclarées dans router.ts', () => {
    const routes = extractRoutes(routerSource) as string[];
    const declared = [...routerSource.matchAll(/\|\s*'(\/[^']*)'/g)].map((m) => m[1]);
    expect(routes.length).toBeGreaterThanOrEqual(18);
    expect(new Set(routes)).toEqual(new Set(declared));
    for (const r of [
      '/records',
      '/plates',
      '/achievements',
      '/photos',
      '/programs',
      '/glossaire',
    ]) {
      expect(routes).toContain(r);
    }
  });

  it('génère un .html par route (hors /), l alias legacy /auth/callback et les liens partagés', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kinetic-dist-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html>');
    await writeEntrypoints(dir, ['/', '/records', '/auth-callback']);
    expect(existsSync(join(dir, 'records.html'))).toBe(true);
    expect(existsSync(join(dir, 'auth-callback.html'))).toBe(true);
    expect(existsSync(join(dir, 'auth', 'callback.html'))).toBe(true);
    // Vercel répond « introuvable » à une adresse sans fichier : aucun lien reçu ne s'ouvrirait.
    expect(existsSync(join(dir, `${SHARE_PATH}.html`))).toBe(true);
    expect(existsSync(join(dir, '.html'))).toBe(false);
  });

  it('adresse inconnue : l app et sa page « introuvable » ; fichier absent : une vraie erreur', () => {
    const { cleanUrls, rewrites } = JSON.parse(
      readFileSync(resolve(__dirname, '../../vercel.json'), 'utf8'),
    ) as { cleanUrls: boolean; rewrites: { source: string; destination: string }[] };
    expect(cleanUrls).toBe(true);
    // Avec cleanUrls, « /index.html » n'existe plus : Vercel affichait sa propre page, en anglais.
    expect(rewrites).toEqual([{ source: expect.any(String), destination: '/' }]);
    const caught = (path: string): boolean => new RegExp(`^${rewrites[0]!.source}$`).test(path);
    for (const path of ['/seance', '/nimporte/quoi', '/partage/']) expect(caught(path)).toBe(true);
    // Une page HTML rendue à la place d'un script serait gardée un an par le navigateur.
    for (const path of [
      '/static/ancien-abc.js',
      '/static/page.txt',
      '/exercises/x.svg',
      '/.well-known/x',
    ])
      expect(caught(path)).toBe(false);
    // La page de Kinetic parle français jusqu'au bout (« Retour au dashboard », avant).
    expect(routerSource).toMatch(
      /Page introuvable<\/p>\s*<a href="\/"[^>]*>Retour à l’accueil<\/a>/,
    );
  });
});
