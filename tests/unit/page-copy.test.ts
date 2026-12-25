/**
 * Copie figée d'une page (lib/page-layers.ts) : sous le doigt au retour par glissement (iPhone), et
 * dans l'aperçu de l'appui long. Elle est hors de #app-outlet : une règle qui ne vise que la page
 * lui manque. Le grand titre y perdait sa taille, et tout ce qui suit était décalé de 17 px.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = resolve(__dirname, '../../apps/web/src');
const css = ['styles.css', ...readdirSync(resolve(src, 'styles')).map((name) => `styles/${name}`)]
  .map((file) => readFileSync(resolve(src, file), 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

describe('copie figée d’une page : même apparence', () => {
  it('une règle sur le contenu de la page vaut aussi pour sa copie', () => {
    const onPage = css.match(/^[^{}]*#app-outlet[^{}]*(?=\{)/gm) ?? [];
    const content = onPage
      .flatMap((selectors) => selectors.split(/,(?![^(]*\))/))
      .map((selector) => selector.trim())
      // Pas le contenu : le conteneur lui-même, ou un état que la copie n'a pas (entrée, geste).
      .filter((selector) => /#app-outlet(?!\.k-|$)/.test(selector));
    expect(content).toContain(':is(#app-outlet, .k-copy) h1');
    expect(content.filter((selector) => !selector.includes(':is(#app-outlet, .k-copy)'))).toEqual(
      [],
    );
  });

  it('rien n’y rejoue : la page est déjà entrée', () => {
    expect(css).toMatch(/\.k-copy \* \{\s*animation: none !important;\s*\}/);
  });
});
