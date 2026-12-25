/**
 * Onglet « Récup » : sous-navigation Routine | Mobilité en haut des deux pages, onglet de
 * la barre du bas allumé sur les deux (pas de 6e onglet : 5 onglets de 78 px à 390 px).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ROOT_TABS,
  isRecupTab,
  isRootScreen,
  isRootTab,
  navDirection,
} from '../../apps/web/src/lib/nav-motion';

const WEB = resolve(__dirname, '../../apps/web');
const read = (f: string) => readFileSync(resolve(WEB, 'src/pages', f), 'utf8');

/** Bloc <nav aria-label="Récupération"> … </nav> d'une page. */
function subnav(html: string): string {
  const start = html.indexOf('<nav');
  const tag = html.indexOf('aria-label="Récupération"', start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(tag).toBeGreaterThan(start);
  return html.slice(start, html.indexOf('</nav>', start) + 6);
}

function links(nav: string) {
  return [...nav.matchAll(/<a\s([^>]*)>([^<]*)<\/a>/g)].map((m) => ({
    href: /href="([^"]*)"/.exec(m[1]!)?.[1],
    current: /aria-current="([^"]*)"/.exec(m[1]!)?.[1] ?? null,
    on: /class="[^"]*\bon\b/.test(m[1]!),
    text: m[2]!.trim(),
  }));
}

describe('sous-navigation de l’onglet Récup', () => {
  for (const [page, active] of [
    ['vitalite.html', '/vitalite'],
    ['mobility.html', '/mobilite'],
  ] as const) {
    it(`${page} : liens Routine | Mobilité, ${active} marqué page courante`, () => {
      const html = read(page);
      const nav = subnav(html);
      expect(nav).toContain('class="k-seg k-seg-nav');
      // Deux segments : la pastille glissante prend la moitié de la largeur.
      expect(nav).toContain('style="--k-seg-n: 2"');
      const l = links(nav);
      expect(l.map((x) => [x.href, x.text])).toEqual([
        ['/vitalite', 'Routine'],
        ['/mobilite', 'Mobilité'],
      ]);
      for (const x of l) {
        expect(x.current, x.href).toBe(x.href === active ? 'page' : null);
        expect(x.on, x.href).toBe(x.href === active);
      }
      // Juste sous le grand titre, avant le contenu de la page.
      expect(html.indexOf('aria-label="Récupération"')).toBeLessThan(html.indexOf('<section'));
    });
  }

  it('l’onglet Récup reste allumé sur Routine et Mobilité, fondu entre les deux', () => {
    for (const p of ['/vitalite', '/mobilite', '/mobilite/', '/mobilite?routine=x&lecture=1']) {
      expect(isRecupTab(p), p).toBe(true);
    }
    for (const p of ['/', '/profile', '/mobil', '/minuteurs']) expect(isRecupTab(p), p).toBe(false);
    expect(ROOT_TABS).toContain('/mobilite');
    expect(isRootTab('/mobilite')).toBe(true);
    expect(navDirection('/vitalite', '/mobilite', 'push')).toBe('tab');
    expect(navDirection('/mobilite', '/vitalite', 'push')).toBe('tab');
    // Ouvert depuis Outils : changement d'onglet (fondu), comme la barre du bas.
    expect(navDirection('/outils', '/mobilite', 'push')).toBe('tab');
  });

  it('fiches de Mobilité : sous-écrans, le geste « retour » iOS y reste permis', () => {
    expect(isRootScreen('/mobilite')).toBe(true);
    expect(isRootScreen('/mobilite', '?objectif=souplesse')).toBe(true);
    for (const q of ['?routine=echauffer-squat', '?exo=gen-cardio&depuis=tous', '?tous=1']) {
      expect(isRootScreen('/mobilite', q), q).toBe(false);
    }
    expect(isRootScreen('/mobilite', '?routine=x&lecture=1')).toBe(false);
    // Lot 2 : fiche d'un test d'amplitude et lecteur de l'échauffement suggéré.
    expect(isRootScreen('/mobilite', '?test=knee-to-wall')).toBe(false);
    expect(isRootScreen('/mobilite', '?seance=tpl-push-a&lecture=1')).toBe(false);
    // La carte d'échauffement suggéré seule reste la liste (écran racine).
    expect(isRootScreen('/mobilite', '?seance=tpl-push-a')).toBe(true);
    // Les autres onglets ne changent pas, requête ou pas.
    expect(isRootScreen('/seances', '?routine=x')).toBe(true);
    expect(isRootScreen('/vitalite')).toBe(true);
    expect(isRootScreen('/records', '')).toBe(false);
    const gestures = readFileSync(resolve(WEB, 'src/lib/native-gestures.ts'), 'utf8');
    expect(gestures).toContain('isRootScreen(window.location.pathname, window.location.search)');
  });

  it('barre du bas : tabIndex → 4 et aria-current sur Récup pour les deux pages', () => {
    const main = readFileSync(resolve(WEB, 'src/main.ts'), 'utf8');
    // v9.37.0 : l'onglet Nutrition s'insère après Séances, Récup passe du rang 3 au rang 4.
    expect(main).toContain('if (isRecupTab(p)) return 4;');
    expect(main).toContain('return isRecupTab(this.currentPath);');
    const index = readFileSync(resolve(WEB, 'index.html'), 'utf8');
    expect(index).toMatch(/href="\/vitalite"\s+:aria-current="isRecupPage\(\) \? 'page' : null"/);
    // Six onglets depuis la v9.37.0 (Accueil, Séances, Nutrition, Corps, Récup, Profil) :
    // Nutrition a rejoint la barre ; toujours pas d'onglet « Mobilité » à part.
    const bar = index.slice(index.indexOf('k-tab-pill'));
    expect(bar.match(/class="k-tab /g)?.length).toBe(6);
    expect(bar).not.toContain('href="/mobilite"');
  });

  it('entrées secondaires : Outils et la tâche « Mobilité 10 minutes »', () => {
    expect(read('tools.html')).toContain('href="/mobilite"');
    expect(read('vitalite.html')).toMatch(
      /x-show="task\.id === 'morning-stretch' && !\$store\.vitalite\.editing"\s+href="\/mobilite\?objectif=souplesse"/,
    );
  });
});
