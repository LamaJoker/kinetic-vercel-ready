/**
 * Chaque page appartient à un onglet : il reste allumé sur ses sous-pages, et « Retour »
 * d'une page ouverte directement mène dans ce même onglet.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  forgetScroll,
  isBodyTab,
  isNutritionTab,
  isProfileTab,
  isRecupTab,
  isTrainingTab,
  rememberScroll,
  scrollAt,
} from '../../apps/web/src/lib/nav-motion.js';

const WEB = resolve(__dirname, '../../apps/web');
const router = readFileSync(resolve(WEB, 'src/router.ts'), 'utf8');
const TABS = [
  (p: string) => p === '/',
  isTrainingTab,
  isNutritionTab,
  isBodyTab,
  isRecupTab,
  isProfileTab,
];
/** Écrans plein cadre : sans barre d'onglets. */
const CHROMELESS = /^\/(onboarding|login|auth-callback|auth\/callback|legal\/.*)$/;

const routes = [...router.matchAll(/^ {2}'(\/[^']*)': '\.\/pages\/([\w-]+\.html)'/gm)].map((m) => ({
  path: m[1]!,
  file: m[2]!,
}));

describe('onglet de chaque page', () => {
  it('toute page avec la barre appartient à un onglet, et un seul', () => {
    expect(routes.length).toBeGreaterThan(20);
    for (const { path } of routes) {
      const owners = TABS.filter((is) => is(path)).length;
      expect(owners, path).toBe(CHROMELESS.test(path) ? 0 : 1);
    }
  });

  it('le lien de secours de « Retour » reste dans l’onglet de la page', () => {
    let checked = 0;
    for (const { path, file } of routes) {
      if (CHROMELESS.test(path)) continue;
      const html = readFileSync(resolve(WEB, 'src/pages', file), 'utf8');
      const href = /<a href="([^"]+)" class="k-back"/.exec(html)?.[1];
      if (!href) continue;
      checked++;
      expect(
        TABS.findIndex((is) => is(href)),
        `${path} → ${href}`,
      ).toBe(TABS.findIndex((is) => is(path)));
    }
    expect(checked).toBeGreaterThan(10);
  });
});

describe('hauteur de chaque écran', () => {
  it('retenue par entrée d’historique, oubliée pour une entrée neuve', () => {
    expect(scrollAt(3)).toBe(0);
    rememberScroll(3, 812.4);
    expect(scrollAt(3)).toBe(812);
    rememberScroll(3, -20); // rebond iOS
    expect(scrollAt(3)).toBe(0);
    rememberScroll(3, 50);
    forgetScroll(3);
    expect(scrollAt(3)).toBe(0);
  });
});

describe('app rechargée en cours de visite', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  const load = async () => {
    vi.resetModules();
    return import('../../apps/web/src/lib/nav-motion.js');
  };
  const stubStorage = (initial?: string) => {
    const kept = new Map<string, string>(initial ? [['kinetic:nav-memory', initial]] : []);
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    });
  };

  it('écrans et hauteurs repris : « Retour » mène au même endroit', async () => {
    stubStorage();
    const before = await load();
    before.rememberPath(0, '/profile');
    before.rememberScroll(0, 1388);
    before.rememberPath(1, '/glossaire');

    const after = await load();
    expect(after.pathAt(0)).toBeUndefined();
    after.restoreNavMemory();
    expect(after.pathAt(0)).toBe('/profile');
    expect(after.scrollAt(0)).toBe(1388);
  });

  it('mémoire illisible ou d’une autre forme : ignorée', async () => {
    for (const raw of ['pas du JSON', '{"paths":3}', '{"tops":[["a",1],[2,"b"]]}', 'null']) {
      stubStorage(raw);
      const nav = await load();
      expect(() => nav.restoreNavMemory()).not.toThrow();
      expect(nav.scrollAt(2)).toBe(0);
    }
  });
});
