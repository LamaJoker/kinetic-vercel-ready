/**
 * Chaque page appartient à un onglet : il reste allumé sur ses sous-pages, et « Retour »
 * d'une page ouverte directement mène dans ce même onglet.
 */
import { describe, expect, it } from 'vitest';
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
