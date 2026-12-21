/**
 * Démarrage (v9.78.0) : ordre du <head>, écran de chargement utile, écran de lancement natif.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { skipDeprecatedAlpineGlobals, stylesheetFirst } from '../../apps/web/vite.config';
import capacitorConfig from '../../apps/web/capacitor.config';

const web = (f: string): string => readFileSync(resolve(__dirname, '../../apps/web', f), 'utf8');

const BUILT_HEAD = `<head>
    <title>Kinetic</title>
    <script type="module" crossorigin src="/static/main-Ab12.js"></script>
    <link rel="modulepreload" crossorigin href="/static/chunks/alpine-Cd34.js">
    <link rel="stylesheet" crossorigin href="/static/assets/main-Ef56.css">
  </head>`;

describe('stylesheetFirst : la feuille bloquante passe devant les scripts', () => {
  it('déplace la feuille principale juste avant le script d’entrée', () => {
    const out = stylesheetFirst(BUILT_HEAD);
    const css = out.indexOf('main-Ef56.css');
    expect(css).toBeGreaterThan(-1);
    expect(css).toBeLessThan(out.indexOf('main-Ab12.js'));
    expect(css).toBeLessThan(out.indexOf('alpine-Cd34.js'));
    expect(out.match(/rel="stylesheet"/g)).toHaveLength(1);
  });

  it('ne change rien si la feuille est déjà en tête ou absente', () => {
    const once = stylesheetFirst(BUILT_HEAD);
    expect(stylesheetFirst(once)).toBe(once);
    const noCss = BUILT_HEAD.replace(/\s*<link rel="stylesheet"[^>]*>/, '');
    expect(stylesheetFirst(noCss)).toBe(noCss);
  });
});

describe('écran de chargement', () => {
  it('index.html : message de démarrage lent avec un lien qui recharge sans JavaScript', () => {
    const html = web('index.html');
    const outlet = html.slice(html.indexOf('id="app-outlet"'), html.indexOf('</main>'));
    expect(outlet).toContain('class="k-boot-slow"');
    expect(outlet).toMatch(/<a href="">Recharger<\/a>/);
  });

  it('styles.css : message révélé après 6 s, y compris sous mouvement réduit', () => {
    const css = web('src/styles.css');
    expect(css).toMatch(
      /\.k-boot-slow \{[^}]*visibility: hidden;[^}]*animation: k-boot-reveal [^;]* 6s both;/,
    );
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(/\.k-boot-slow \{\s*animation-delay: 6s !important;/);
  });
});

describe('écran de lancement natif', () => {
  it('fond de WebView bleu nuit et masquage automatique en simple filet', () => {
    expect(capacitorConfig.backgroundColor).toBe('#0B0E1A');
    const splash = capacitorConfig.plugins?.['SplashScreen'] as { launchShowDuration: number };
    expect(splash.launchShowDuration).toBeGreaterThanOrEqual(3000);
  });

  it('Android bord-à-bord : viewport-fit=cover annoncé d’avance, comme dans index.html', () => {
    const bars = capacitorConfig.plugins?.['SystemBars'] as { initialViewportFitValueHint: string };
    expect(bars.initialViewportFitValueHint).toBe('cover');
    expect(web('index.html')).toMatch(/<meta name="viewport" content="[^"]*viewport-fit=cover/);
  });
});

describe('Alpine : global `fence` ignoré (alerte FencedFrame)', () => {
  it('ajoute `fence` à la liste des globaux qu’Alpine ne lit pas', () => {
    const src =
      'Object.getOwnPropertyNames(globalThis).forEach((key) => {\n' +
      '  if (key === "styleMedia" || key === "sharedStorage")\n    return;\n';
    expect(skipDeprecatedAlpineGlobals(src)).toContain(
      'key === "styleMedia" || key === "sharedStorage" || key === "fence"',
    );
  });

  it('signale une version d’Alpine dont la liste a changé (null : le build échoue)', () => {
    expect(skipDeprecatedAlpineGlobals('if (key === "styleMedia") return;')).toBeNull();
  });

  it('la version installée d’Alpine contient bien la liste attendue', () => {
    const alpine = readFileSync(
      resolve(__dirname, '../../node_modules/@alpinejs/csp/dist/module.esm.js'),
      'utf8',
    );
    expect(skipDeprecatedAlpineGlobals(alpine)).not.toBeNull();
  });
});
