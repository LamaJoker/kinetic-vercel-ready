import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
// @ts-expect-error — script Node en .mjs sans déclarations de types
import { initialJsFiles, BUDGETS, largestJs } from '../../scripts/check-bundle-size.mjs';
import {
  LAZY_CORE_COMPANIONS,
  LAZY_CORE_MODULES,
  LAZY_TRAINING_MODULES,
} from '../../apps/web/vite.config';

describe('check-bundle-size : JS du chargement initial', () => {
  it("lit le script d'entrée et les modulepreload de index.html", () => {
    const html = `<!doctype html><head>
      <script type="module" crossorigin src="/static/main-abc.js"></script>
      <link rel="modulepreload" crossorigin href="/static/chunks/alpine-1.js">
      <link rel="modulepreload" crossorigin href="/static/chunks/alpine-1.js">
      <link rel="stylesheet" crossorigin href="/static/assets/main.css">
      <link rel="preload" as="font" href="/static/assets/inter.woff2">
      <script src="https://cdn.example.com/x.js" type="module"></script>
      <script>window.x = 1</script></head>`;
    expect((initialJsFiles(html) as string[]).sort()).toEqual([
      'static/chunks/alpine-1.js',
      'static/main-abc.js',
    ]);
  });

  it('classe les plus gros fichiers JS (gzip décroissant, n premiers)', () => {
    const entries = [
      { rel: 'a.js', gz: 10, raw: 30, initial: false },
      { rel: 'b.js', gz: 50, raw: 90, initial: true },
      { rel: 'c.js', gz: 30, raw: 60, initial: false },
      { rel: 'd.js', gz: 30, raw: 40, initial: false },
    ];
    const top = largestJs(entries, 3) as { rel: string }[];
    expect(top.map((e) => e.rel)).toEqual(['b.js', 'c.js', 'd.js']);
    expect(entries[0]!.rel).toBe('a.js'); // entrée non modifiée
  });

  it('budget initial plus serré que le plafond total', () => {
    const b = BUDGETS as Record<string, number>;
    expect(b['initialJsGzip']).toBeLessThan(b['totalJsGzip']!);
  });
});

describe('vite.config : modules sortis du démarrage', () => {
  it('chaque module listé existe', () => {
    for (const m of LAZY_CORE_MODULES) {
      expect(existsSync(resolve(__dirname, `../../packages/core/src/${m}.ts`)), m).toBe(true);
    }
    for (const m of LAZY_TRAINING_MODULES) {
      expect(existsSync(resolve(__dirname, `../../apps/web/src/lib/${m}.ts`)), m).toBe(true);
    }
  });

  it("n'ont pas d'appel au niveau du module non annoté @__PURE__ (sinon importés partout)", () => {
    for (const m of LAZY_CORE_MODULES) {
      const src = readFileSync(resolve(__dirname, `../../packages/core/src/${m}.ts`), 'utf8');
      // Propriété d'un objet de premier niveau initialisée par un appel : `  clé: fn(),`
      const calls = [...src.matchAll(/^ {2}\w+: (\/\* @__PURE__ \*\/ )?[A-Za-z_$][\w$]*\(/gm)];
      for (const c of calls) expect(c[1], `${m} : ${c[0]}`).toBeDefined();
    }
  });

  it('modules rangés avec un module à la demande : existent, hôte listé, sans appel au chargement', () => {
    for (const [m, host] of Object.entries(LAZY_CORE_COMPANIONS)) {
      expect(LAZY_CORE_MODULES, m).toContain(host);
      expect(LAZY_CORE_MODULES, m).not.toContain(m);
      const file = resolve(__dirname, `../../packages/core/src/${m}.ts`);
      expect(existsSync(file), m).toBe(true);
      const src = readFileSync(file, 'utf8');
      expect([...src.matchAll(/^ {2}\w+: [A-Za-z_$][\w$]*\(/gm)], m).toEqual([]);
    }
  });
});
