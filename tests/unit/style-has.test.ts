/**
 * Sélecteurs `:has()` : jamais de quoi recalculer le style de toute la page.
 *
 * Quand un élément « ancêtre » d'une règle `:has()` est touché (n'importe quel texte modifié
 * sous <body>, à cause des règles `body:has(…)`), Chrome invalide tout ce que ces règles
 * visent. Si la partie droite d'UNE seule règle n'a ni classe, ni identifiant, ni balise
 * (`.k-nav:not(:has(.k-back)) > :has(h1)`), il ne sait pas quoi viser et recalcule la page
 * entière : 1 602 éléments à chaque seconde d'une séance au lieu de 33.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join, resolve } from 'path';

const SRC = resolve(__dirname, '../../apps/web/src');

function filesOf(kind: '.css' | '.html', dir = SRC): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? filesOf(kind, join(dir, e.name))
      : e.name.endsWith(kind)
        ? [join(dir, e.name)]
        : [],
  );
}

/** Balises encore ouvertes à la fin de `html` (attributs compris). */
function stillOpen(html: string): string[] {
  const open: string[] = [];
  const tags = /<(\/?)([a-z][\w-]*)((?:"[^"]*"|[^>"])*)>/g;
  for (const [, close, name, rest] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(tags)) {
    if (close) open.pop();
    else if (!rest!.endsWith('/') && !/^(br|img|input)$/.test(name!)) open.push(name! + rest!);
  }
  return open;
}

/** Découpe `text` sur les caractères de `at` situés hors parenthèses et crochets. */
function splitOutside(text: string, at: RegExp): string[] {
  const parts = [''];
  let depth = 0;
  for (const c of text) {
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth--;
    if (depth === 0 && at.test(c)) parts.push('');
    else parts[parts.length - 1] += c;
  }
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Vrai si `:has()` porte sur un ancêtre ou un frère, et que rien ne nomme l'élément visé. */
function restylesEverything(selector: string): boolean {
  const compounds = splitOutside(selector.replace(/\s*([>~+])\s*/g, ' '), /\s/);
  const target = compounds.pop() ?? '';
  if (!compounds.some((c) => c.includes(':has('))) return false;
  // Ce qui reste sans les pseudo-classes et leurs arguments : classe, identifiant, balise, attribut.
  let named = target;
  while (/\([^()]*\)/.test(named)) named = named.replace(/\([^()]*\)/g, '');
  return named.replace(/::?[\w-]+/g, '').replace('*', '') === '';
}

describe('sélecteurs :has()', () => {
  it('le contrôle reconnaît une règle qui vise toute la page', () => {
    expect(restylesEverything('.k-nav:not(:has(.k-back)) > :has(h1)')).toBe(true);
    expect(restylesEverything('.a:has(.b) *')).toBe(true);
    expect(restylesEverything('.k-nav:not(:has(.k-back)) > span:not(h1)')).toBe(false);
    expect(restylesEverything('.k-nav > :has(h1):not(.k-back ~ *)')).toBe(false);
    expect(restylesEverything("body:has(.x:not([style*='none'])) .k-toast-stack")).toBe(false);
  });

  it('aucune règle de l’app ne fait recalculer toute la page', () => {
    const bad: string[] = [];
    let seen = 0;
    for (const file of filesOf('.css')) {
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [, prelude] of css.matchAll(/([^{};]+)\{/g)) {
        if (!prelude!.includes(':has(') || prelude!.trim().startsWith('@')) continue;
        for (const selector of splitOutside(prelude!, /,/)) {
          seen++;
          if (restylesEverything(selector)) bad.push(selector);
        }
      }
    }
    expect(seen).toBeGreaterThan(20);
    expect(bad).toEqual([]);
  });

  it('sans :has() (Chrome 92 à 104), le titre d’une page passe sous la date ou le retour', () => {
    const css = readFileSync(join(SRC, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/[^{};]*\.k-nav [^{};]*(?=\{)/g)].map(([rule]) => rule.trim());
    expect(rules).toContain('.k-nav > :is(h1, .flex-1)');
    expect(rules.filter((rule) => rule.includes(':has('))).toEqual([]);
    // Le bloc d'un titre se reconnaît donc à sa classe, sur chaque page.
    const headers = filesOf('.html').flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/<div class="k-nav">([\s\S]*?)<h1\b/g)].map((m) => ({
        file: file.slice(SRC.length),
        around: stillOpen(m[1]!),
      })),
    );
    expect(headers.length).toBeGreaterThan(20);
    const wrong = headers.filter(({ around: [block, ...more] }) =>
      block ? !/^div class="flex-1\b/.test(block) || more.length > 0 : false,
    );
    expect(wrong).toEqual([]);
  });

  it('sans :has() (Chrome 92 à 104), notification et « Annuler » restent au-dessus du minuteur', () => {
    const css = readFileSync(join(SRC, 'styles/native-feel.css'), 'utf8');
    const above = (selector: string) =>
      css.split(selector)[1]?.match(/^[^{]*\{\s*bottom: ([^;]+);/)?.[1];
    const timer = "body:has(.k-rest-capsule:not([style*='display: none']))";
    const old = css.split('@supports not selector(:has(*)) {')[1] ?? '';
    const rule = /^\s*body \.k-toast-stack,\s*body \.k-undo-bar \{\s*bottom: ([^;]+);/.exec(old);
    expect(rule?.[1]).toBe(above(`${timer} .k-toast-stack`));
    expect(rule?.[1]).toBe(above(`${timer} .k-undo-bar`));
  });
});
