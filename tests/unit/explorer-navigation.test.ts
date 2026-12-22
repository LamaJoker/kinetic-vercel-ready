/**
 * Navigation : bouton « Retour » qui revient à l'écran précédent, et page « Tout Kinetic ».
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
  registerPlugin: () => ({}),
}));
const navigate = vi.fn();
vi.mock('../../apps/web/src/router', () => ({ navigate: (p: string) => navigate(p) }));

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STORAGE_KEYS } from '@kinetic/core';
import { backGoesToPrevious } from '../../apps/web/src/lib/nav-motion.js';
import { explorerPage } from '../../apps/web/src/pages/explorer.page.js';

const read = (p: string) => readFileSync(resolve(__dirname, '../..', p), 'utf8');

describe('bouton « Retour »', () => {
  it('revient à l’écran précédent de l’app (Profil › Programmes › Retour = Profil)', () => {
    expect(backGoesToPrevious(3, '/programs', '/profile')).toBe(true);
    expect(backGoesToPrevious(1, '/records', '/')).toBe(true);
  });

  it('page ouverte directement (lien, raccourci) : suit son lien habituel', () => {
    expect(backGoesToPrevious(0, '/programs', undefined)).toBe(false);
    expect(backGoesToPrevious(2, '/programs', undefined)).toBe(false);
  });

  it('même écran (autre jour, autre vue) : suit son lien, pas de retour en boucle', () => {
    expect(backGoesToPrevious(2, '/nutrition-historique', '/nutrition-historique')).toBe(false);
    expect(backGoesToPrevious(2, '/mobilite?historique=1', '/mobilite')).toBe(false);
  });

  it('le routeur l’applique aux seuls liens .k-back', () => {
    const src = read('apps/web/src/router.ts');
    expect(src).toMatch(/link\.classList\.contains\('k-back'\)\s*&&\s*backGoesToPrevious\(/);
    expect(src).toContain('window.history.back()');
  });
});

describe('page « Tout Kinetic » (/explorer)', () => {
  it('recherche et compte', () => {
    const p = explorerPage();
    expect(p.count).toBeGreaterThanOrEqual(20);
    expect(p.countText).toBe(`${p.count} fonctionnalités`);
    p.query = 'chargement';
    expect(p.countText).toBe('1 fonctionnalité');
    expect(p.sections[0]!.features[0]!.href).toBe('/plates');
    p.query = 'zzz';
    expect(p.countText).toBe('Aucun résultat');
    p.clearQuery();
    expect(p.query).toBe('');
  });

  it('thèmes fermés au départ, gardés ouverts au retour ; la recherche ouvre tout', () => {
    const p = explorerPage();
    const [first, second] = p.sections;
    expect(p.isOpen(first!.id)).toBe(false);
    expect(p.contents(first!)).toMatch(/^Séances, Programmes/);
    p.remember(first!.id, true);
    p.query = 'poids';
    expect(p.isOpen(second!.id)).toBe(true);
    p.remember(second!.id, true); // ouvert par la recherche : pas retenu
    p.clearQuery();
    expect(explorerPage().isOpen(first!.id)).toBe(true);
    expect(explorerPage().isOpen(second!.id)).toBe(false);
    p.remember(first!.id, false);
    expect(explorerPage().isOpen(first!.id)).toBe(false);
  });

  it('« Revoir la visite guidée » : relancée sur l’accueil', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    explorerPage().replayTour();
    expect(store.get(STORAGE_KEYS.FIRST_RUN_TOUR)).toBe('replay');
    expect(navigate).toHaveBeenCalledWith('/');
    vi.unstubAllGlobals();
  });

  it('accessible depuis l’accueil (en haut) et le profil ; route déclarée', () => {
    expect(read('apps/web/src/pages/dashboard.html')).toMatch(
      /href="\/explorer"[\s\S]{0,80}aria-label="Tout Kinetic/,
    );
    expect(read('apps/web/src/pages/profile.html')).toContain('href="/explorer"');
    expect(read('apps/web/src/router.ts')).toContain("'/explorer': './pages/explorer.html'");
  });

  it('accueil : la tuile Mobilité remplace Poids (déjà un onglet)', () => {
    const home = read('apps/web/src/pages/dashboard.html');
    expect(home).toContain('<a href="/mobilite" class="k-tile k-tile-mini k-press">');
    expect(home).not.toContain('<a href="/bodyweight"');
  });
});
