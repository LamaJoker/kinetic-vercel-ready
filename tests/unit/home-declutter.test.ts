/**
 * Accueil et Profil allégés : cartes facultatives masquables (feuille « Personnaliser
 * l'accueil »), doublons retirés (niveau, série en deux tuiles, XP du Profil), récompenses
 * repliées, Explorer remonté dans le Profil.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../../apps/web/src/router', () => ({ navigate: vi.fn() }));
vi.mock('../../apps/web/src/lib/haptics', () => ({ hapticLight: vi.fn() }));
vi.mock('alpinejs', () => ({ default: { store: vi.fn() } }));

const { HOME_CARDS, STORAGE_KEYS } = await import('@kinetic/core');
const { dashboard } = await import('../../apps/web/src/pages/dashboard.page.js');
const { rewardsDigest } = await import('../../apps/web/src/pages/profile.page.js');
const { getHiddenHomeCards, homeTopPlace, initHomeCards, keepHomeTop, toggleHomeCard } =
  await import('../../apps/web/src/lib/home-cards.js');

const read = (p: string) => readFileSync(resolve(__dirname, '../..', p), 'utf8');

function fakeLocalStorage(): Map<string, string> {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  return store;
}

function fakeDocument(): Map<string, string> {
  const attrs = new Map<string, string>();
  vi.stubGlobal('document', {
    documentElement: { setAttribute: (k: string, v: string) => void attrs.set(k, v) },
  });
  return attrs;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('cartes masquées (lib/home-cards.ts)', () => {
  it('bascule enregistrée et appliquée sur <html>', () => {
    const store = fakeLocalStorage();
    const attrs = fakeDocument();
    expect(getHiddenHomeCards()).toEqual([]);
    toggleHomeCard('water');
    toggleHomeCard('strength');
    expect(JSON.parse(store.get(STORAGE_KEYS.HOME_HIDDEN_CARDS)!)).toEqual(['water', 'strength']);
    expect(attrs.get('data-home-hide')).toBe('water strength');
    toggleHomeCard('water');
    expect(attrs.get('data-home-hide')).toBe('strength');
  });

  it('au démarrage : préférence appliquée ; stockage indisponible : rien de masqué', () => {
    const store = fakeLocalStorage();
    store.set(STORAGE_KEYS.HOME_HIDDEN_CARDS, '["muscles"]');
    const attrs = fakeDocument();
    initHomeCards();
    expect(attrs.get('data-home-hide')).toBe('muscles');
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('bloqué');
      },
      setItem: () => {
        throw new Error('bloqué');
      },
    });
    expect(getHiddenHomeCards()).toEqual([]);
    expect(toggleHomeCard('water')).toEqual(['water']);
    expect(attrs.get('data-home-hide')).toBe('water');
  });

  it('chaque carte facultative est balisée dans l’accueil et a sa règle CSS', () => {
    const html = read('apps/web/src/pages/dashboard.html');
    const css = read('apps/web/src/styles.css');
    for (const { id } of HOME_CARDS) {
      expect(html.match(new RegExp(`data-home-card="${id}"`, 'g'))).toHaveLength(1);
      expect(css).toContain(`html[data-home-hide~='${id}'] [data-home-card='${id}']`);
    }
    expect(read('apps/web/src/main.ts')).toMatch(/initHomeCards\(\);/);
  });
});

describe('haut de l’accueil : sa place est prise avant la fin de la lecture', () => {
  it('la hauteur de la dernière fois ; la première, celle d’une séance du jour ordinaire', () => {
    const store = fakeLocalStorage();
    expect(homeTopPlace()).toBe('min-height: 23.875rem');
    keepHomeTop(512);
    expect(store.get(STORAGE_KEYS.HOME_TOP)).toBe('512');
    expect(homeTopPlace()).toBe('min-height: 512px');
    expect(dashboard().place).toBe('min-height: 512px');
  });

  it('tout lu : la carte reprend sa taille à elle, et la hauteur se retient', async () => {
    const store = fakeLocalStorage();
    // En fin d'année, l'annonce du bilan fait partie du haut : elle est attendue.
    vi.useFakeTimers({ now: new Date(2026, 5, 17, 12), toFake: ['Date'] });
    const page = dashboard();
    page.$refs = { top: { offsetHeight: 431 } as HTMLElement };
    page.$nextTick = (run) => run();
    page._loadMotivation();
    await vi.waitFor(() => expect(page.place).toBe(''));
    expect(store.get(STORAGE_KEYS.HOME_TOP)).toBe('431');
  });

  it('page quittée pendant la lecture : aucune erreur, la hauteur connue reste', async () => {
    const store = fakeLocalStorage();
    vi.useFakeTimers({ now: new Date(2026, 5, 17, 12), toFake: ['Date'] });
    keepHomeTop(431);
    for (const refs of [{}, { top: { offsetHeight: 0 } as HTMLElement }]) {
      const page = dashboard();
      page.$refs = refs;
      const measure = vi.fn((run: () => void) => run());
      page.$nextTick = measure;
      page._loadMotivation();
      await vi.waitFor(() => expect(measure).toHaveBeenCalled());
      expect(measure.mock.results[0]!.type).toBe('return');
      expect(store.get(STORAGE_KEYS.HOME_TOP)).toBe('431');
    }
  });
});

describe('accueil : feuille « Personnaliser l’accueil »', () => {
  it('ouvre avec l’état enregistré, bascule une carte', () => {
    fakeLocalStorage();
    fakeDocument();
    const page = dashboard();
    page.openCustomize();
    expect(page.customizeOpen).toBe(true);
    expect(page.homeCardRows.every((c) => c.shown)).toBe(true);
    expect(page.hiddenCardsLabel).toBe('Toutes les cartes affichées');
    page.toggleCard('water');
    expect(page.homeCardRows.find((c) => c.id === 'water')!.shown).toBe(false);
    expect(page.hiddenCardsLabel).toBe('1 carte masquée');
    page.closeCustomize();
    expect(page.customizeOpen).toBe(false);
  });

  it('doublons retirés : plus de carte Niveau ni de deux tuiles Série', () => {
    const html = read('apps/web/src/pages/dashboard.html');
    expect(html).not.toContain('Meilleure série');
    expect(html).not.toContain('Niveau maximum atteint');
    expect(html).toContain('data-home-streak');
    expect(html).toContain("'XP du niveau ' + $store.xp.currentLevel");
    expect(html).toContain('data-home-customize');
  });
});

describe('Profil allégé', () => {
  const rewards = [
    { level: 1, title: 'A' },
    { level: 3, title: 'B' },
    { level: 6, title: 'C' },
  ];

  it('récompenses repliées : compte et prochaine à débloquer', () => {
    const d = rewardsDigest(rewards, (l) => l <= 3);
    expect(d.summary).toBe('2 / 3 débloquées');
    expect(d.next?.title).toBe('C');
    const all = rewardsDigest(rewards, () => true);
    expect(all.next).toBeNull();
    expect(all.summary).toBe('Les 3 récompenses sont débloquées');
  });

  it('ordre : Explorer avant Récompenses, couleur d’accent dans Préférences, XP non doublée', () => {
    const html = read('apps/web/src/pages/profile.html');
    const at = (s: string) => html.indexOf(s);
    expect(at('<h2 class="k-section mb-2.5">Explorer</h2>')).toBeGreaterThan(0);
    expect(at('<h2 class="k-section mb-2.5">Explorer</h2>')).toBeLessThan(
      at('<h2 class="k-section">Récompenses</h2>'),
    );
    const prefs = at('<h2 class="k-section mb-2.5">Préférences</h2>');
    expect(at("Couleur d'accent")).toBeGreaterThan(prefs);
    expect(at('href="/?personnaliser=1"')).toBeGreaterThan(prefs);
    expect(html).not.toMatch(/mt-1\.5">XP<\/p>/);
    expect(html).toContain('x-for="reward in shownRewards"');
  });
});
