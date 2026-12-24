/**
 * Rien d'inutile dans l'app livrée : icônes, dessins d'exercices.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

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
        const prop = /stroke-width=/.test(rest!) ? 'stroke' : 'fill';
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
});
