/**
 * Rendu allégé de /achievements (émulateur Android de la CI perdu sur cette page :
 * 78 calques, 44 filtres CSS, 50 animations simultanées) :
 *  - au plus 8 enfants animés dans une cascade .k-stagger ;
 *  - aucune propriété `filter` sur les médailles et leurs dessins (.k-medal-face svg) ;
 *  - cartes de médailles hors écran non dessinées (content-visibility) ;
 *  - mode autotest : animations coupées et mouvement réduit côté JS.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTOTEST_ATTR, markAutotest } from '../../apps/web/src/lib/autotest';
import { prefersReducedMotion } from '../../apps/web/src/lib/nav-motion';
import { bindCountUp } from '../../apps/web/src/lib/count-up';

const WEB = resolve(__dirname, '../../apps/web/src');
const styles = readFileSync(resolve(WEB, 'styles.css'), 'utf8');
const finitions = readFileSync(resolve(WEB, 'styles/finitions.css'), 'utf8');
const achievements = readFileSync(resolve(WEB, 'pages/achievements.html'), 'utf8');

/** Règles CSS (sélecteur, déclarations) de premier niveau ou dans une @media. */
function rules(css: string): Array<{ selector: string; body: string }> {
  const out: Array<{ selector: string; body: string }> = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of clean.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    out.push({ selector: m[1]!.trim().replace(/\s+/g, ' '), body: m[2]! });
  }
  return out;
}

describe('cascade .k-stagger : 8 enfants animés au plus', () => {
  const stagger = rules(styles).filter((r) => r.selector.includes('.k-stagger >'));

  it('l’animation de base vise tous les enfants, coupée à partir du 9e', () => {
    expect(
      stagger.some((r) => /\.k-stagger > \*/.test(r.selector) && /animation:/.test(r.body)),
    ).toBe(true);
    const cut = stagger.find((r) =>
      r.selector.split(',').some((s) => s.trim() === '.k-stagger > :nth-child(n + 9)'),
    );
    expect(cut, 'règle .k-stagger > :nth-child(n + 9)').toBeDefined();
    expect(cut!.body).toMatch(/animation:\s*none/);
  });

  it('la coupure ne vaut que sur téléphone : sur grand écran, le 9e serait visible avant le 2e', () => {
    const clean = styles.replace(/\/\*[\s\S]*?\*\//g, '');
    const at = clean.indexOf('.k-stagger > :nth-child(n + 9)');
    const media = clean.lastIndexOf('@media', at);
    expect(media).toBeGreaterThan(-1);
    // La règle est bien à l'intérieur de ce @media (aucune accolade fermante entre les deux
    // hormis celles de règles internes : le bloc @media n'est pas refermé avant elle).
    const between = clean.slice(clean.indexOf('{', media) + 1, at);
    expect(between.split('{').length).toBe(between.split('}').length);
    expect(clean.slice(media, clean.indexOf('{', media))).toMatch(
      /@media \(max-width: 767px\)\s*$/,
    );
  });

  it('aucune règle ne relance l’animation d’un enfant au-delà du 8e', () => {
    for (const r of stagger) {
      for (const sel of r.selector.split(',').map((s) => s.trim())) {
        const nth = /\.k-stagger > :nth-child\((\d+)\)/.exec(sel);
        if (nth && Number(nth[1]) > 8) expect(r.body).not.toMatch(/animation(-name)?:\s*k-/);
      }
    }
  });
});

describe('médailles sans filtre CSS', () => {
  const medal = rules(finitions).filter((r) => r.selector.includes('.k-medal'));

  it('aucune règle de médaille ne pose de filter', () => {
    expect(medal.some((r) => r.selector === '.k-medal-face svg')).toBe(true);
    for (const r of medal) expect(r.body, r.selector).not.toMatch(/(^|[;\s])filter\s*:/);
  });

  it('verrouillée : le dessin prend le gris des libellés, lisible en sombre et en clair', () => {
    const locked = medal.find((r) => r.selector === '.k-medal.is-locked .k-medal-face svg');
    expect(locked!.body.trim()).toBe('color: var(--tx2);');
  });
});

describe('/achievements : cartes hors écran non dessinées', () => {
  it('dès la 9e carte du catalogue : content-visibility: auto et une taille réservée', () => {
    const at = achievements.indexOf('ach in shownCatalog');
    const grid = achievements.slice(achievements.lastIndexOf('<div', at), at);
    expect(grid).toContain('[&>:nth-child(n+10)]:[content-visibility:auto]');
    expect(grid).toMatch(/\[&>:nth-child\(n\+10\)\]:\[contain-intrinsic-size:auto_\d+rem\]/);
    // Jamais sur les 8 premières : elles précèdent « Tout afficher », qui se décalerait.
    const card = /<div\s+class="k-card[^"]*"/.exec(achievements.slice(at))![0];
    expect(card).not.toContain('content-visibility');
  });

  it('le défilement des défis réussis se fait défiler au clavier (focusable et nommé)', () => {
    const strip = achievements.slice(achievements.indexOf('Défis réussis'));
    const tag = /<div\s+class="[^"]*overflow-x-auto[^"]*"[^>]*>/.exec(strip)![0];
    expect(tag).toContain('tabindex="0"');
    expect(tag).toContain('role="group"');
    expect(tag).toContain('aria-label="Défis réussis"');
  });

  it('le défilement des défis réussis isole son calque (pas de recomposition en cascade)', () => {
    const strip = achievements.slice(achievements.indexOf('Défis réussis'));
    expect(/<div\s+class="([^"]*overflow-x-auto[^"]*)"/.exec(strip)![1]!.split(' ')).toContain(
      'isolate',
    );
  });
});

describe('mode autotest', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('markAutotest pose data-autotest sur la racine', () => {
    const attrs = new Map<string, string>();
    markAutotest({ setAttribute: (k: string, v: string) => attrs.set(k, v) });
    expect(AUTOTEST_ATTR).toBe('data-autotest');
    expect(attrs.get('data-autotest')).toBe('');
  });

  it('styles.css coupe animations et transitions sous [data-autotest]', () => {
    const rule = rules(styles).find((r) => r.selector.startsWith('[data-autotest] *'));
    expect(rule).toBeDefined();
    expect(rule!.body).toMatch(/animation-duration:\s*0\.01ms !important/);
    expect(rule!.body).toMatch(/transition:\s*none !important/);
  });

  // Une durée infime lançait une transition par élément et par propriété changée : le texte
  // agrandi pouvait rester plus d'une seconde à l'ancienne taille dans Safari.
  it('mouvement réduit : aucune transition, pas même de 0,01 ms', () => {
    const reduced = styles.slice(styles.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(
      /^[^{]*\{\s*\*,\s*\*::before,\s*\*::after \{[^}]*transition: none !important;/,
    );
    expect(styles).not.toMatch(/transition-duration:\s*0\.01ms/);
  });

  it('prefersReducedMotion répond oui sous autotest (donc pas de View Transition)', () => {
    const matchMedia = () => ({ matches: false });
    vi.stubGlobal('window', { matchMedia });
    vi.stubGlobal('document', { documentElement: { hasAttribute: () => false } });
    expect(prefersReducedMotion()).toBe(false);
    vi.stubGlobal('document', {
      documentElement: { hasAttribute: (n: string) => n === 'data-autotest' },
    });
    expect(prefersReducedMotion()).toBe(true);
  });

  it('les animations pilotées en JS (compteurs, rangée de pastilles, ligne à glisser) suivent le mode autotest', () => {
    for (const f of ['count-up', 'chip-scroll', 'swipe-row']) {
      const src = readFileSync(resolve(WEB, `lib/${f}.ts`), 'utf8');
      expect(src, f).toContain("import { prefersReducedMotion } from './nav-motion';");
      expect(src, f).not.toContain('prefers-reduced-motion: reduce');
    }
  });

  it('compteur animé : aucune animation branchée sous autotest', () => {
    const observed = vi.fn();
    vi.stubGlobal(
      'MutationObserver',
      class {
        observe = observed;
        disconnect(): void {}
      },
    );
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
    vi.stubGlobal('document', {
      documentElement: { hasAttribute: (n: string) => n === 'data-autotest' },
    });
    const el = { textContent: '12' } as unknown as HTMLElement;
    bindCountUp(el)();
    expect(observed).not.toHaveBeenCalled();
    expect(el.textContent).toBe('12');
  });

  it('sans document (tests, rendu serveur), seule la préférence système compte', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    vi.stubGlobal('document', undefined);
    expect(prefersReducedMotion()).toBe(true);
  });
});
