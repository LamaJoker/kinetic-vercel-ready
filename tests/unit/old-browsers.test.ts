/**
 * Kinetic promet Chrome/WebView 92 et Safari 15.4 (public/compat.js). Ce que ces versions n'ont pas
 * casse sans bruit sur les téléphones qui les ont, jamais sur les nôtres : refusé ici. Une forme
 * récente reste possible si le code vérifie d'abord qu'elle existe ; l'ajouter alors à ALLOWED.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(ROOT + dir, { withFileTypes: true }).flatMap((e) => {
    const path = `${dir}/${e.name}`;
    if (e.isDirectory()) return files(path, ext);
    return ext.test(e.name) ? [path] : [];
  });
}

/** Le code sans ses commentaires, qui citent volontiers ces formes pour dire de les éviter. */
const code = (path: string): string =>
  readFileSync(ROOT + path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1');

const SCRIPT: ReadonlyArray<[what: string, form: RegExp]> = [
  ['AbortSignal.timeout / any : AbortController et setTimeout', /AbortSignal\.(timeout|any)\b/],
  ['structuredClone : copie écrite à la main', /\bstructuredClone\(/],
  ['findLast, findLastIndex', /\.findLast(Index)?\(/],
  ['Object.hasOwn : Object.prototype.hasOwnProperty.call', /\bObject\.hasOwn\(/],
  ['toSorted, toReversed, toSpliced : copier puis trier', /\.to(Sorted|Reversed|Spliced)\(/],
  ['groupBy, fromAsync, withResolvers', /\b(groupBy|fromAsync|withResolvers)\(/],
  ['recherche en arrière dans une expression régulière', /\(\?<[=!]/],
  ['(De)CompressionStream', /\b(De)?[Cc]ompressionStream\b/],
  ['OffscreenCanvas', /\bOffscreenCanvas\b/],
  ['bloc static { } d’une classe', /^\s*static\s*\{/m],
];
const STYLE: ReadonlyArray<[what: string, form: RegExp]> = [
  ['dvh, svh, lvh : vh', /\d[dsl]vh\b/],
  ['@container', /@container\b/],
  ['@layer hors de Tailwind', /@layer\s+(?!base|components|utilities)/],
  ['color-mix, oklch, light-dark', /\b(color-mix|oklch|oklab|light-dark)\(/],
  ['règles imbriquées', /^\s*&/m],
  ['translate, rotate, scale seuls : transform', /^\s*(translate|rotate|scale):/m],
  // Safari 15 l'ignore : l'arc reste entier, quelle que soit la valeur.
  ['stroke-dashoffset calculé : en px', /stroke-dash(offset|array):\s*calc\((?![^;]*px)/],
];

const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  // Ligne qui se tasse sous un appui long : simple effet, le menu s'ouvre sans lui.
  'apps/web/src/styles/native-feel.css': ['translate, rotate, scale seuls : transform'],
};

const found = (paths: string[], rules: typeof SCRIPT): string[] =>
  paths.flatMap((path) => {
    const text = code(path);
    return rules
      .filter(([what, form]) => form.test(text) && !ALLOWED[path]?.includes(what))
      .map(([what]) => `${path} : ${what}`);
  });

describe('rien de trop récent pour les téléphones promis', () => {
  const app = files('apps/web/src', /\.ts$/);
  const packages = readdirSync(`${ROOT}packages`).flatMap((p) =>
    files(`packages/${p}/src`, /\.ts$/),
  );

  it('scripts', () => {
    expect(app.length + packages.length).toBeGreaterThan(300); // le parcours trouve bien le code
    expect(found([...app, ...packages], SCRIPT)).toEqual([]);
  });

  it('styles et pages', () => {
    const sheets = files('apps/web/src', /\.css$/);
    const pages = files('apps/web/src', /\.html$/);
    expect(sheets.length).toBeGreaterThan(5);
    expect(pages.length).toBeGreaterThan(20);
    expect(found([...sheets, ...pages], STYLE)).toEqual([]);
  });
});
