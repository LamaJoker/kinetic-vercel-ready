/**
 * Onglet « Corps » : sous-navigation Poids | Mensurations | Photos en haut des trois pages.
 * L'onglet Corps de la barre du bas ouvre /bodyweight ; avant ce garde-fou, le seul
 * lien vers /mensurations disparaissait dès qu'une estimation de masse grasse existait.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const PAGES = resolve(__dirname, '../../apps/web/src/pages');
const read = (f: string) => readFileSync(resolve(PAGES, f), 'utf8');
const CSS = readFileSync(resolve(__dirname, '../../apps/web/src/styles/finitions.css'), 'utf8');

/** Bloc <nav aria-label="Corps"> … </nav> d'une page. */
function subnav(html: string): string {
  const start = html.indexOf('<nav aria-label="Corps"');
  expect(start).toBeGreaterThanOrEqual(0);
  return html.slice(start, html.indexOf('</nav>', start) + 6);
}

/** Liens <a …>texte</a> du bloc : href, aria-current, texte. */
function links(nav: string) {
  return [...nav.matchAll(/<a\s([^>]*)>([^<]*)<\/a>/g)].map((m) => ({
    href: /href="([^"]*)"/.exec(m[1]!)?.[1],
    current: /aria-current="([^"]*)"/.exec(m[1]!)?.[1] ?? null,
    on: /class="[^"]*\bon\b/.test(m[1]!),
    text: m[2]!.trim(),
  }));
}

describe('sous-navigation de l’onglet Corps', () => {
  for (const [page, active] of [
    ['bodyweight.html', '/bodyweight'],
    ['mensurations.html', '/mensurations'],
    ['photos.html', '/photos'],
  ] as const) {
    it(`${page} : liens Poids | Mensurations | Photos, ${active} marqué page courante`, () => {
      const html = read(page);
      const nav = subnav(html);
      expect(nav).toContain('class="k-seg k-seg-nav');
      const l = links(nav);
      expect(l.map((x) => [x.href, x.text])).toEqual([
        ['/bodyweight', 'Poids'],
        ['/mensurations', 'Mensurations'],
        ['/photos', 'Photos'],
      ]);
      for (const x of l) {
        expect(x.current, x.href).toBe(x.href === active ? 'page' : null);
        expect(x.on, x.href).toBe(x.href === active);
      }
      // Juste sous le grand titre : avant tout le contenu de la page
      expect(html.indexOf('<nav aria-label="Corps"')).toBeLessThan(html.indexOf('<section'));
    });
  }

  it('Mensurations est une page racine de l’onglet : plus de bouton retour vers l’accueil', () => {
    const html = read('mensurations.html');
    expect(html).not.toContain('class="k-back"');
    expect(html).toMatch(/<h1[^>]*data-large-title[^>]*>\s*Mensurations\s*<\/h1>/);
  });

  it('Photos de progrès fait partie de Corps : pas de retour vers le Profil, même nom partout', () => {
    const html = read('photos.html');
    expect(html).not.toContain('class="k-back"');
    expect(html).toMatch(/<h1[^>]*data-large-title[^>]*>\s*Photos de progrès\s*<\/h1>/);
    expect(read('profile.html')).toMatch(/href="\/photos"[\s\S]*?>Photos de progrès</);
    expect(read('mensurations.html')).toMatch(/>Photos de progrès<\/h2>/);
  });

  it('l’onglet Corps de la barre du bas reste allumé sur Poids, Mensurations et Photos', async () => {
    const { isBodyTab, navDirection } = await import('../../apps/web/src/lib/nav-motion');
    for (const p of ['/bodyweight', '/mensurations', '/photos', '/photos/', '/photos?x=1']) {
      expect(isBodyTab(p), p).toBe(true);
    }
    for (const p of ['/', '/profile', '/records', '/photo']) expect(isBodyTab(p), p).toBe(false);
    // D'un segment à l'autre : fondu d'onglet dans les deux sens (pas de glissé « en avant »).
    expect(navDirection('/bodyweight', '/photos', 'push')).toBe('tab');
    expect(navDirection('/photos', '/mensurations', 'push')).toBe('tab');
    // Depuis le Profil : changement d'onglet vers Corps (fondu), comme la barre du bas
    // qui allume « Corps » ; le retour se fait par l'onglet Profil, pas de bouton retour.
    expect(navDirection('/profile', '/photos', 'push')).toBe('tab');
    expect(navDirection('/photos', '/profile', 'push')).toBe('tab');
    // Page racine de l'onglet : pas de « balayage retour » vers une page masquée.
    const { isRootTab } = await import('../../apps/web/src/lib/nav-motion');
    expect(isRootTab('/photos')).toBe(true);
    // Une page poussée depuis Photos (ex. réglages) reste un glissé.
    expect(navDirection('/photos', '/records', 'push')).toBe('forward');
    const main = readFileSync(resolve(__dirname, '../../apps/web/src/main.ts'), 'utf8');
    expect(main).toContain('return isBodyTab(this.currentPath);');
    // v9.37.0 : l'onglet Nutrition s'insère en 3e position, Corps passe au rang 3 (sur 0 à 5).
    expect(main).toContain('if (isBodyTab(p)) return 3;');
  });

  it('la carte masse grasse garde un lien vers les mensurations quand une estimation existe', () => {
    const html = read('bodyweight.html');
    const withEstimate = html.slice(
      html.indexOf('<template x-if="hasEstimate">'),
      html.indexOf('<template x-if="!hasEstimate">'),
    );
    // Carte compacte (« 13,9 % estimés (US Navy) · Voir le détail ») : le détail est dans Mensurations.
    expect(withEstimate).toMatch(
      /<a\s+x-show="linkMeasures"\s+href="\/mensurations"[^>]*>Voir le détail<\/a/,
    );
    expect(withEstimate).toContain('x-text="compactText"');
    // Nom explicite pour un lecteur d'écran, et l'avertissement de plausibilité reste visible.
    expect(withEstimate).toContain('aria-label="Voir le détail de la masse grasse"');
    expect(withEstimate).toContain('x-show="issue"');
  });

  it('segments-liens : trois segments, pastille sur le 2e ou le 3e quand il est actif, cibles de 44 px', () => {
    expect(CSS).toMatch(/\.k-seg-nav \{\s*--k-seg-n: 3;/);
    expect(CSS).toMatch(/\.k-seg-nav:has\(> a:nth-of-type\(2\)\.on\) \{\s*--k-seg-i: 1;/);
    expect(CSS).toMatch(/\.k-seg-nav:has\(> a:nth-of-type\(3\)\.on\) \{\s*--k-seg-i: 2;/);
    expect(CSS).toMatch(/\.k-seg-nav > \.k-seg-item \{[^}]*min-height: 2\.75rem;/);
  });
});

describe('objectif de poids : champ et affichage', () => {
  const html = read('bodyweight.html');

  it('le champ Objectif signale une valeur peu plausible (message lié, annoncé poliment)', () => {
    expect(html).toMatch(
      /id="f-bodyweight-3"[\s\S]*?@input="onGoalInput"\s+@change="onGoalChange"[\s\S]*?:aria-invalid="goalIssue \? 'true' : 'false'"[\s\S]*?aria-describedby="bw-goal-error"/,
    );
    // Validé à la fin de la saisie et annoncé sans interrompre (pas d'alerte à chaque frappe).
    expect(html).toMatch(
      /<p\s+id="bw-goal-error"\s+x-show="goalIssue"[^>]*aria-live="polite"\s+x-text="goalIssue"/,
    );
    expect(html).not.toMatch(/id="bw-goal-error"[^>]*role="alert"/);
  });

  it('les messages d’erreur sont en couleur d’erreur (k-caption gris ne l’emporte pas)', () => {
    // .k-caption est hors @layer : sans « ! », sa couleur grise écrase l'utilitaire.
    expect(html).toMatch(/id="bw-goal-error"[^>]*class="k-caption mt-2 !text-kinetic-coral"/);
    expect(html).toContain('class="k-caption -mt-1 mb-3 !text-kinetic-coral"');
    expect(html).not.toMatch(/k-caption[^"]*\stext-kinetic-electric/);
    expect(read('mensurations.html')).not.toMatch(/k-caption[^"]*\stext-kinetic-electric/);
  });

  it('un objectif hors bornes : avertissement, ni anneau ni « Encore … »', () => {
    expect(html).toContain('<template x-if="hasGoal">');
    expect(html).toContain('x-show="latest && hasGoal && goalProgress < 100"');
    expect(html).toMatch(
      /x-show="goalIssue"[^>]*\s*>Peu plausible : à corriger dans Nouvelle pesée</,
    );
  });
});
