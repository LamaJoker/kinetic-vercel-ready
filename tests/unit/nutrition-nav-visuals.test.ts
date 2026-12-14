/**
 * v9.37.0 : Nutrition dans la barre du bas (6 onglets), anneaux du jour lisibles par les
 * lecteurs d'écran (role="img" + aria-label chiffré), accès rapide « Ajouter un repas »,
 * jour vide engageant ; carte « Fil des amis » de l'accueil chargée seulement avec un compte.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../../apps/web/src/router', () => ({ navigate: vi.fn() }));
vi.mock('../../apps/web/src/lib/haptics', () => ({ hapticLight: vi.fn(), hapticSuccess: vi.fn() }));
vi.mock('alpinejs', () => ({ default: { store: vi.fn(), data: vi.fn() } }));

const WEB = resolve(__dirname, '../../apps/web');
const read = (p: string) => readFileSync(resolve(WEB, p), 'utf8');

const { nutritionRingsAria, nutritionEmptyHint, clampPct } =
  await import('../../apps/web/src/pages/nutrition.page');
const { isNutritionTab, isRootTab, navDirection } =
  await import('../../apps/web/src/lib/nav-motion');
const { friendsCardWanted } = await import('../../apps/web/src/pages/dashboard.page');

// Milliers séparés par l'espace fine insécable de toLocaleString('fr-FR').
const ringsAria = (...a: Parameters<typeof nutritionRingsAria>) =>
  nutritionRingsAria(...a).replace(/\u202f/g, ' ');

const bars = [
  { label: 'Protéines', consumed: 85, target: 170 },
  { label: 'Glucides', consumed: 141.4, target: 282 },
  { label: 'Lipides', consumed: 0, target: 78 },
];

describe('anneaux de Nutrition : calculs et aria-label', () => {
  it('chaque anneau avec sa valeur, son objectif et sa part', () => {
    expect(ringsAria(1254, 2508, bars)).toBe(
      'Calories : 1 254 sur 2 508 kcal (50 %). Protéines : 85 sur 170 g (50 %). ' +
        'Glucides : 141 sur 282 g (50 %). Lipides : 0 sur 78 g (0 %).',
    );
  });

  it('dépassement plafonné à 100 %, objectif absent sans division par zéro', () => {
    expect(ringsAria(3000, 2000, [])).toBe('Calories : 3 000 sur 2 000 kcal (100 %).');
    expect(ringsAria(500, 0, [{ label: 'Protéines', consumed: 20 }])).toBe(
      'Calories : 500 sur 0 kcal (0 %). Protéines : 20 sur 0 g (0 %).',
    );
    expect(ringsAria(Number.NaN, 2000, [])).toBe('Calories : 0 sur 2 000 kcal (0 %).');
    expect(clampPct(-5, 100)).toBe(0);
  });

  it('jour vide : message selon le jour, rien dès le premier aliment', () => {
    expect(nutritionEmptyHint(0, true, false)).toMatch(/^Rien de noté aujourd’hui/);
    expect(nutritionEmptyHint(0, false, true)).toMatch(/^Prévois tes repas/);
    expect(nutritionEmptyHint(0, false, false)).toMatch(/^Rien de noté ce jour-là/);
    expect(nutritionEmptyHint(120, true, false)).toBe('');
  });

  it('gabarit : anneaux en role="img" étiquetés, ajout rapide, pas de bouton retour', () => {
    const html = read('src/pages/nutrition.html');
    expect(html).toMatch(/role="img"\s+:aria-label="ringsAria"\s+data-nutrition-rings/);
    expect(html).toMatch(/@click="openAdd\(''\)"[^>]*data-nutrition-quick-add/);
    expect(html).toContain('x-text="emptyHint"');
    expect(html).toContain('href="/nutrition-historique"');
    expect(html).not.toContain('class="k-back"');
  });
});

describe('barre du bas : onglet Nutrition', () => {
  it('Nutrition et son historique allument l’onglet ; /nutrition est un écran racine', () => {
    expect(isNutritionTab('/nutrition')).toBe(true);
    expect(isNutritionTab('/nutrition-historique')).toBe(true);
    expect(isNutritionTab('/nutrition/')).toBe(true);
    expect(isNutritionTab('/bodyweight')).toBe(false);
    expect(isRootTab('/nutrition')).toBe(true);
    expect(isRootTab('/nutrition-historique')).toBe(false);
    expect(navDirection('/', '/nutrition', 'push')).toBe('tab');
    expect(navDirection('/nutrition', '/nutrition-historique', 'push')).toBe('forward');
  });

  it('six onglets, Nutrition en 3e, pastille au sixième de la largeur', () => {
    const index = read('index.html');
    const bar = index.slice(index.indexOf('k-tab-pill'), index.indexOf('</nav>'));
    const hrefs = [...bar.matchAll(/<a\s+href="([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual(['/', '/seances', '/nutrition', '/bodyweight', '/vitalite', '/profile']);
    expect(bar).toMatch(
      /href="\/nutrition"\s+:aria-current="isNutritionPage\(\) \? 'page' : null"/,
    );
    expect(bar).toContain('>Nutrition</span>');
    const main = read('src/main.ts');
    expect(main).toContain('if (isNutritionTab(p)) return 2;');
    expect(main).toContain("if (p === '/profile') return 5;");
    expect(main).toContain('return isNutritionTab(this.currentPath);');
    const css = read('src/styles.css');
    expect(css).toContain('width: calc((100% - 0.75rem) / 6);');
    expect(css).toMatch(/@media \(max-width: 359px\)/);
  });
});

describe('accueil : carte « Fil des amis »', () => {
  it('module chargé seulement avec un compte connecté et le réseau', () => {
    const user = { user: { id: 'abc' } };
    expect(friendsCardWanted(user, true)).toBe(true);
    expect(friendsCardWanted(user, false)).toBe(false);
    expect(friendsCardWanted({ user: null }, true)).toBe(false);
    expect(friendsCardWanted({ user: { id: 'guest' } }, true)).toBe(false);
    expect(friendsCardWanted({ ...user, sessionExpired: true }, true)).toBe(false);
    expect(friendsCardWanted(undefined, true)).toBe(false);
  });

  it('gabarit : carte à la demande, masquée tant qu’elle est vide, « Tout voir » vers /amis', () => {
    const html = read('src/pages/dashboard.html');
    const card = html.slice(html.indexOf('<template x-if="friendsReady">'));
    expect(card).toMatch(/x-data="friendsFeedCard"\s+x-show="lines.length"/);
    expect(card).toContain('<a href="/amis" class="k-link text-sm">Tout voir</a>');
    expect(card).toMatch(/x-text="l.title"/);
    const lazy = read('src/lib/lazy-component.ts');
    expect(lazy).toContain("friendsFeedCard: () => import('./friends/feed-card')");
  });
});
