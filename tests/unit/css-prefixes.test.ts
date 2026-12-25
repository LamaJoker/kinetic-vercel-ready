/**
 * Les navigateurs promis (Chrome/WebView 92, Safari 15.4 : public/compat.js) sont ceux que l'outil
 * CSS connaît. Sans la liste « browserslist » d'apps/web/package.json, il ne vise que les plus
 * récents et EFFACE les formes -webkit- écrites à la main : les barres et les feuilles perdaient
 * leur flou sur tous les iPhone d'avant iOS 18.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const APP = new URL('../../apps/web/', import.meta.url);
const load = createRequire(new URL('package.json', APP));
type Process = (css: string, o: { from: string }) => Promise<{ css: string }>;
const postcss = load('postcss') as (plugins: unknown[]) => { process: Process };
const autoprefixer = load('autoprefixer') as unknown;

/** Le CSS tel que l'app le reçoit, réglages d'apps/web compris. */
const built = async (css: string): Promise<string> => {
  const from = fileURLToPath(new URL('src/styles.css', APP));
  return (await postcss([autoprefixer]).process(css, { from })).css;
};

describe('CSS des navigateurs promis', () => {
  it('le flou des barres garde sa forme pour les iPhone d’avant iOS 18', async () => {
    const css = '.k-tabbar { -webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px); }';
    expect(await built(css)).toBe(css);
    expect(await built('.a { backdrop-filter: blur(6px); }')).toContain('-webkit-backdrop-filter');
  });

  it.each([
    ['.a { user-select: none; }', '-webkit-user-select: none'], // Safari, toutes versions
    ['.a { mask-image: none; }', '-webkit-mask-image: none'], // Chrome avant 120
    ['.a { hyphens: auto; }', '-webkit-hyphens: auto'], // Safari avant 17
  ])('%s', async (css, prefixed) => {
    expect(await built(css)).toContain(prefixed);
  });
});
