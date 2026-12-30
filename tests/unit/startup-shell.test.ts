/**
 * Démarrage (v9.78.0) : ordre du <head>, écran de chargement utile, écran de lancement natif.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import viteConfig, {
  productionReactivity,
  skipDeprecatedAlpineGlobals,
  stylesheetFirst,
} from '../../apps/web/vite.config';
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

describe('page de démarrage livrée', () => {
  type Hook = { order?: string; handler: (html: string) => string };
  const hooks = (viteConfig.plugins as { transformIndexHtml?: Hook }[])
    .map((p) => p.transformIndexHtml)
    .filter((h): h is Hook => h?.order === 'post');
  // Les réécritures du build, dans l'ordre de la configuration, sur la vraie page.
  const source = web('index.html');
  const out = hooks.reduce((html, h) => h.handler(html), source);

  it('sans commentaires ni indentation, politique de sécurité comprise', () => {
    expect(out).toContain('http-equiv="Content-Security-Policy"');
    expect(out).not.toContain('<!--');
    expect(out).not.toMatch(/\n[ \t]/);
    expect(out.length).toBeLessThan(source.length);
  });

  it('balise <head> intacte : l’app Android y insère le code de Capacitor', () => {
    expect(out.match(/<head>/g)).toHaveLength(1);
    expect(out).toMatch(/^<!doctype html>/i);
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

describe('Alpine : moteur de Vue remis en version de production', () => {
  it('écarte les branches de mise au point, sans toucher aux vraies comparaisons', () => {
    expect(productionReactivity('if (true) {\n  warn();\n}')).toBe('if (false) {\n  warn();\n}');
    expect(productionReactivity('const old = true ? copy(x) : void 0;')).toBe(
      'const old = false ? copy(x) : void 0;',
    );
    expect(productionReactivity('Symbol(true ? "iterate" : "")')).toBe(
      'Symbol(false ? "iterate" : "")',
    );
    for (const kept of ['c = c === true ? c = "" : c || "";', 'if (truely) go();'])
      expect(productionReactivity(kept)).toBe(kept);
  });

  it('dans la version installée : tout est chez Vue, rien n’est changé chez Alpine', () => {
    const alpine = readFileSync(
      resolve(__dirname, '../../node_modules/@alpinejs/csp/dist/module.esm.js'),
      'utf8',
    );
    const files = alpine.split(/^(?=\/\/ (?:packages|node_modules)\/)/m);
    const changed = files.filter((f) => productionReactivity(f) !== f).map((f) => f.split('\n')[0]);
    expect(changed.length).toBeGreaterThan(0);
    for (const file of changed) expect(file).toMatch(/^\/\/ node_modules\/@vue\//);
    expect(files.some((f) => f.startsWith('// packages/alpinejs/'))).toBe(true);
  });
});
