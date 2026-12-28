/**
 * Rien d'inutile dans l'app livrée : icônes, dessins d'exercices.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { shortPath } from '../../scripts/exercise-illustrations/kit.mjs';

const ROOT = resolve(__dirname, '../..');
const read = (file: string) => readFileSync(resolve(ROOT, file), 'utf8');
const list = (dir: string, end: RegExp) =>
  readdirSync(resolve(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => end.test(f))
    .map((f) => `${dir}/${f}`);

describe('icônes de l’app', () => {
  const files = readdirSync(resolve(ROOT, 'apps/web/public/icons')).sort();
  const manifest = JSON.parse(read('apps/web/public/manifest.json')) as {
    icons: { src: string; sizes: string; purpose: string }[];
  };

  it('chaque fichier sert, chaque adresse citée existe', () => {
    const code = [
      'apps/web/index.html',
      'apps/web/public/manifest.json',
      'apps/web/public/sw.js',
      ...list('apps/web/src', /\.(ts|html|css)$/),
    ].map(read);
    const cited = new Set(code.flatMap((s) => s.match(/(?<=\/icons\/)[\w-]+\.png/g) ?? []));
    expect(files).toEqual([...cited].sort());
  });

  it('192 et 512, demandées par Chrome pour installer l’app, sont là', () => {
    for (const size of [192, 512]) {
      const icon = manifest.icons.find((i) => i.sizes === `${size}x${size}`);
      expect(icon?.purpose).toBe('maskable any');
      // Dimensions réelles du PNG (en-tête IHDR).
      const png = readFileSync(resolve(ROOT, `apps/web/public${icon!.src}`));
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
    }
  });
});

describe('dessins d’exercices', () => {
  const DIR = 'apps/web/public/exercises';
  const drawings = list(DIR, /\.svg$/);
  const css = read('apps/web/src/lib/exercise-illustrations.css').replace(/\/\*[\s\S]*?\*\//g, '');

  /** « path.b stroke » : ce que la feuille de style colore. */
  const painted = new Set<string>();
  for (const [, selectors, rule] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const selector of selectors!.split(',')) {
      const shape = /^\.k-ill ([a-z]*\.[a-z]+)$/.exec(selector.trim())?.[1];
      for (const prop of rule!.match(/\b(?:stroke|fill)(?=:)/g) ?? []) {
        if (shape) painted.add(`${shape} ${prop}`);
      }
    }
  }

  it('la feuille de style colore chaque forme (les fichiers n’ont pas de couleur)', () => {
    expect(drawings.length).toBeGreaterThan(200);
    const missing = new Set<string>();
    for (const file of drawings) {
      for (const [, tag, cls, rest] of read(file).matchAll(
        /<(path|circle|ellipse|rect|line|polyline|polygon)\b(?: class="([^"]*)")?([^>]*)>/g,
      )) {
        // Un tracé sans épaisseur prend celle de la racine : c'est toujours un trait.
        const prop = tag === 'path' || /stroke-width=/.test(rest!) ? 'stroke' : 'fill';
        if (painted.has(`${tag}.${cls} ${prop}`) || painted.has(`.${cls} ${prop}`)) continue;
        missing.add(`${file} : <${tag} class="${cls ?? ''}"> sans ${prop}`);
      }
    }
    expect([...missing]).toEqual([]);
  });

  it('aucune couleur ni nom en double dans les fichiers', () => {
    for (const file of drawings) {
      const svg = read(file);
      // Trait « muscle » : gardé pour les versions installées, qui ne le colorent pas.
      const colors = svg.replace(/<path class="m"[^>]*>/g, '').match(/(?:stroke|fill)="#[^"]*"/g);
      expect(colors, file).toBeNull();
      expect(svg, file).not.toMatch(/aria-label=/);
    }
  });

  it('écrits au plus court : épaisseur courante une seule fois, tracés sans détour', () => {
    let bytes = 0;
    for (const file of drawings) {
      const svg = read(file);
      bytes += Buffer.byteLength(svg);
      expect(svg.split('stroke-width="8.4"'), file).toHaveLength(2); // sur la racine
      expect(svg, file).not.toMatch(/ d="[^"]*(?:L[^"]* 0l|l0 0|[lL] )/);
    }
    // 395 Ko en 10.16 ; le même dessin, au pixel près, en tient 370.
    expect(bytes).toBeLessThan(375_000);
  });

  it('le tracé court passe par les mêmes points que le tracé d’origine', () => {
    expect(shortPath('M14 148L146 148')).toBe('M14 148h132');
    expect(shortPath('M10 10L20 20L20 25')).toBe('M10 10 20 20v5');
    expect(shortPath('M70.7 72L84.3 89.4L88.4 69.8Z')).toBe('M70.7 72 84.3 89.4l4.1-19.6z');
    expect(shortPath('M10 92A5 5 0 0 1 3 4')).toBe('M10 92A5 5 0 0 1 3 4'); // arc : laissé tel quel
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const point = () => [0, 0].map(() => Math.round((random() * 200 - 20) * 10) / 10).join(' ');
    for (let n = 0; n < 400; n++) {
      let d = `M${point()}`;
      for (let k = 0; k < 6; k++) {
        const c = 'LLQCZM'[Math.floor(random() * 6)]!;
        const pairs = { L: 1, Q: 2, C: 3, Z: 0, M: 1 }[c]!;
        d += c + Array.from({ length: pairs }, point).join(' ');
        if (c === 'Z') d += `M${point()}`;
      }
      const short = shortPath(d);
      expect(pathPoints(short), d).toEqual(pathPoints(d));
      expect(short.length).toBeLessThanOrEqual(d.length);
    }
  });
});

/** Points d'un tracé, en coordonnées absolues : [commande, x, y…], quelle que soit l'écriture. */
function pathPoints(d: string): (string | number)[][] {
  const out: (string | number)[][] = [];
  let at = [0, 0];
  for (const [, letter, args] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const n = (args!.match(/-?(?:\d*\.\d+|\d+)/g) ?? []).map(Number);
    let c = letter!.toUpperCase();
    const relative = letter !== c;
    if (c === 'Z') out.push(['Z']);
    const size = { M: 2, L: 2, Q: 4, C: 6, H: 1, V: 1, Z: 0 }[c]!;
    for (let i = 0; size > 0 && i < n.length; i += size) {
      let v = n.slice(i, i + size);
      if (c === 'H') v = [v[0]!, relative ? 0 : at[1]!];
      if (c === 'V') v = [relative ? 0 : at[0]!, v[0]!];
      const abs = v.map((x, k) => Math.round((relative ? x + at[k % 2]! : x) * 10) / 10 + 0);
      out.push([c === 'H' || c === 'V' ? 'L' : c, ...abs]);
      at = abs.slice(-2);
      if (c === 'M') c = 'L';
    }
  }
  return out;
}

describe('feuille de style : rien d’inutilisé', () => {
  it('les outils retirés de Tailwind ne sont demandés nulle part (ils ne feraient plus rien)', async () => {
    const config = pathToFileURL(resolve(ROOT, 'apps/web/tailwind.config.js')).href;
    const { default: tailwind } = (await import(config)) as {
      default: { corePlugins: Record<string, boolean> };
    };
    const off = Object.entries(tailwind.corePlugins);
    expect(off.filter(([, on]) => !on).map(([name]) => name)).toContain('backgroundOpacity');
    const removed =
      /[\s"'`:](?:(?:bg|text|border|divide|placeholder|ring)-opacity-[\w[]|border-spacing-|snap-(?:x|y|both|none|mandatory|proximity)\b|contain-(?:none|content|strict|size|layout|paint|style)\b)/;
    const files = [
      'apps/web/index.html',
      ...list('apps/web/src', /\.(ts|html|css)$/).filter((f) => !f.endsWith('sw.ts')),
    ];
    expect(files.filter((f) => removed.test(read(f)))).toEqual([]);
  });

  it('chaque animation déclarée sert', () => {
    const css = list('apps/web/src', /\.css$/)
      .map(read)
      .join('\n');
    const code = list('apps/web/src', /\.(ts|html)$/)
      .map(read)
      .join('\n');
    const names = [...css.matchAll(/@keyframes ([\w-]+)/g)].map((m) => m[1]!);
    const rules = css.replace(/@keyframes [\w-]+/g, '');
    expect(names.length).toBeGreaterThan(20);
    expect(names.filter((n) => !new RegExp(`${n}(?![\\w-])`).test(rules + code))).toEqual([]);
  });
});
