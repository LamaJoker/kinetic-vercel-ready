/**
 * Plan de l'app (page « Tout Kinetic ») : chaque lien mène à une vraie route, chaque
 * onglet et chaque écran secondaire y figure, et la recherche trouve par synonymes.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_MAP, appMapCount, searchAppMap } from '../../packages/core/src/index';

const ROUTER = readFileSync(resolve(__dirname, '../../apps/web/src/router.ts'), 'utf8');
const routes = new Set([...ROUTER.matchAll(/^\s+'(\/[^']*)': '\.\/pages\//gm)].map((m) => m[1]!));
const all = APP_MAP.flatMap((s) => s.features);
const titles = (q: string) => searchAppMap(q).flatMap((s) => s.features.map((f) => f.id));

describe('plan de l’app', () => {
  it('chaque lien est une route de l’app ; identifiants uniques, textes renseignés', () => {
    expect(routes.size).toBeGreaterThan(20);
    expect(new Set(all.map((f) => f.id)).size).toBe(all.length);
    for (const f of all) {
      expect(routes.has(f.href.split('?')[0]!), f.href).toBe(true);
      expect(f.title.length, f.id).toBeGreaterThan(2);
      expect(f.hint.length, f.id).toBeGreaterThan(10);
      expect(f.where.length, f.id).toBeGreaterThan(3);
    }
  });

  it('couvre les écrans de l’app (hors connexion, onboarding, éditeurs et pages légales)', () => {
    const covered = new Set(all.map((f) => f.href.split('?')[0]));
    const skip = new Set([
      '/onboarding',
      '/login',
      '/auth-callback',
      '/legal/cgu',
      '/legal/confidentialite',
      '/modele', // éditeur ouvert depuis un modèle
      '/program', // programme en cours, ouvert depuis Programmes
      '/ami', // fiche d'un ami, ouverte depuis Amis
      '/explorer', // cette page
    ]);
    for (const r of routes) if (!skip.has(r)) expect(covered.has(r), r).toBe(true);
  });

  it('recherche : vide = tout, sans accents, par synonymes et emplacement', () => {
    expect(appMapCount(searchAppMap(''))).toBe(all.length);
    expect(titles('mobilite')).toEqual(['mobility', 'mobility-history']);
    expect(titles('1RM')[0]).toBe('tools'); // puis le glossaire (e1RM)
    expect(titles('hiit')).toEqual(['timers']);
    expect(titles('etirement')).toContain('mobility');
    expect(titles('photos avant')).toEqual(['photos']);
    expect(titles('onglet corps')).toEqual(['bodyweight', 'measurements', 'photos']);
    expect(titles('zzz')).toEqual([]);
    expect(searchAppMap('zzz')).toEqual([]);
  });

  it.each([
    ['photo', 'profile'],
    ['photo de profil', 'profile'],
    ['avatar', 'profile'],
    ['rappels', 'profile'],
    ['notification', 'profile'],
    ['importer', 'profile'],
    ['Strong', 'profile'],
    ['Hevy', 'profile'],
    ['Apple Santé', 'profile'],
    ['Health Connect', 'profile'],
    ['synchronisation', 'profile'],
    ['restaurer', 'profile'],
    ['effacer', 'profile'],
    ['recettes', 'nutrition'],
    ['favoris', 'nutrition'],
    ['scanner', 'nutrition'],
    ['échauffement', 'seances'],
    ['repos', 'seances'],
    ['coller un lien', 'seances'],
    ['coach', 'checkin'],
  ])('« %s » : un mot de tous les jours mène au bon endroit', (word, id) => {
    expect(titles(word)).toContain(id);
  });

  it('la recherche ne modifie pas le plan', () => {
    const before = JSON.stringify(APP_MAP);
    searchAppMap('poids').forEach((s) => (s.features as unknown[]).splice(0));
    expect(JSON.stringify(APP_MAP)).toBe(before);
  });
});
