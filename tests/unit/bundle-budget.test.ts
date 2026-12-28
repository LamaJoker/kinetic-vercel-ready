import ts from 'typescript';
import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  emptyImports,
  initialJsFiles,
  BUDGETS,
  largestJs,
  margin,
  isContentChunk,
  missingInitial,
  serverSettingsShare,
  unexpectedInitial,
} from '../../scripts/check-bundle-size.mjs';
import { STARTUP_CHUNKS } from '../../scripts/startup-chunks.mjs';
import viteConfig, {
  CONTENT_CORE_CHUNKS,
  LAZY_CORE_COMPANIONS,
  LAZY_CORE_MODULES,
  LAZY_TRAINING_MODULES,
  SMALL_COMPANIONS,
  preloadedWith,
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

  it('compte l’adresse du serveur, absente d’un build de travail', () => {
    // 10.7.2 : 86 octets de marge ici, 592 de trop sur GitHub.
    expect(serverSettingsShare("connect-src 'self' https://api.github.com")).toBeGreaterThan(678);
    expect(serverSettingsShare("connect-src 'self' https://abcd1234.supabase.co")).toBe(0);
  });

  it('prévient avant la limite, pas une fois dépassée', () => {
    const max = 3 * 1024 * 1024;
    expect(margin(max - 206_100, max)).toEqual({ left: 206_100, tight: false });
    expect(margin(max - 5_013, max)).toEqual({ left: 5_013, tight: true }); // 10.7.2
    expect(margin(max, max)).toEqual({ left: 0, tight: true });
    expect(margin(max + 592, max)).toEqual({ left: -592, tight: false });
  });

  it('signale un lot à la demande parti au démarrage', () => {
    // Vu en 10.7 : un `Array.from` au chargement de programs-catalog l'envoyait au démarrage.
    const expected = ['static/main-DSoz8ZvU.js', 'static/chunks/kinetic-core-DtsD_-_y.js'];
    expect(unexpectedInitial(expected)).toEqual([]);
    const late = 'static/chunks/core-programs-catalog-CeaHWvQY.js';
    expect(unexpectedInitial([...expected, late])).toEqual([late]);
  });

  it('un lot à la demande ne redemande pas ceux du démarrage', () => {
    const own = 'static/chunks/mobility.page-JIGLa-m5.js';
    const other = 'static/chunks/core-mobility-DuelpVPs.js';
    const imports = [own, 'static/chunks/stores-DVvV6hH8.js', other, 'static/main-CvDYt7QS.js'];
    const host = 'static/main-CvDYt7QS.js';
    expect(preloadedWith(own, imports, { hostType: 'js' })).toEqual([own, other]);
    expect(preloadedWith(host, imports, { hostType: 'html' })).toEqual(imports); // index.html
    expect(viteConfig.build?.modulePreload).toMatchObject({ resolveDependencies: preloadedWith });
  });

  it('signale un lot attendu au démarrage mais parti à la demande', () => {
    // Ignoré de la liste ci-dessus, il ne serait plus préchargé nulle part.
    const names = missingInitial([]);
    const files = names.map((n) => `static/chunks/${n}-DSoz8ZvU.js`);
    expect(names).toContain('stores');
    expect(missingInitial(files)).toEqual([]);
    expect(missingInitial(files.filter((f) => !f.includes('/stores-')))).toEqual(['stores']);
  });

  it('accepte un lot de démarrage vide (build sans serveur)', () => {
    // Copie publique et demandes Dependabot : VITE_SUPABASE_URL y est vide. Un lot qui n'a plus
    // de code est quand même écrit par Rollup, d'un octet, et rien ne le charge.
    const files = missingInitial([]).map((n) => `static/chunks/${n}-DSoz8ZvU.js`);
    const empty = files.filter((f) => f.includes('/vendor-'));
    const initial = files.filter((f) => !empty.includes(f));
    expect(empty).toHaveLength(1);
    expect(missingInitial(initial)).toEqual(['vendor']);
    expect(missingInitial(initial, empty)).toEqual([]);
    expect(missingInitial(initial.slice(1), empty)).toHaveLength(1);
  });

  it('signale un lot importé pour rien, et packages/core se déclare sans effet de bord', () => {
    const real =
      'import{K as e}from"./kinetic-core-D_iQ2vKW.js";const p=()=>import("./a-DSoz8ZvU.js");';
    expect(emptyImports(real)).toEqual([]);
    expect(emptyImports(`import"./core-text-search-ppk7IbfU.js";${real}`)).toEqual([
      'core-text-search',
    ]);
    // Sans cette ligne, un seul calcul au niveau d'un module recopiait son lot partout.
    const core = JSON.parse(
      readFileSync(new URL('../../packages/core/package.json', import.meta.url), 'utf8'),
    ) as { sideEffects?: unknown };
    expect(core.sideEffects).toBe(false);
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

describe('vite.config : très petits modules regroupés (un fichier de 200 octets coûte autant en en-tête)', () => {
  const output = (
    viteConfig as { build: { rollupOptions: { output: { manualChunks(id: string): unknown } } } }
  ).build.rollupOptions.output;
  const root = resolve(__dirname, '../..');

  it('chacun existe et part avec le lot qu’il demande de toute façon', () => {
    for (const [m, host] of Object.entries(SMALL_COMPANIONS)) {
      expect(existsSync(resolve(root, `${m}.ts`)), m).toBe(true);
      expect(output.manualChunks(resolve(root, `${m}.ts`)), m).toBe(host);
    }
    // Hôtes venus de packages/core : toujours nommés ainsi.
    const core = (m: string) => output.manualChunks(resolve(root, `packages/core/src/${m}.ts`));
    expect(core('sync/domain-merge')).toBe('core-domain-merge');
    expect(core('domain/recap.domain')).toBe('core-recap');
  });

  it('ce qui est toujours demandé ensemble tient dans un seul fichier (10.17)', () => {
    const core = (m: string) => output.manualChunks(resolve(root, `packages/core/src/${m}.ts`));
    for (const m of ['coach', 'plateau', 'exercise-target', 'gym-mode', 'exercise-decision'])
      expect(core(`domain/${m}.domain`), m).toBe('core-coach');
    expect(core('sync/merge-strategies')).toBe(core('sync/domain-merge'));
    expect(core('domain/pdf-writer.domain')).toBe(core('domain/progress-report.domain'));
  });

  it('démarrage : le cœur avec le stockage, les stores avec l’entraînement, les bibliothèques', () => {
    const lot = (file: string) => {
      const path = resolve(root, file);
      expect(existsSync(path), file).toBe(true);
      return output.manualChunks(path);
    };
    expect(lot('packages/core/src/index.ts')).toBe('kinetic-core');
    expect(lot('packages/core/src/domain/superset.domain.ts')).toBe('kinetic-core');
    expect(lot('packages/adapter-web/src/index.ts')).toBe('kinetic-core');
    expect(lot('apps/web/src/stores/xp.ts')).toBe('stores');
    expect(lot('apps/web/src/lib/training/storage.ts')).toBe('stores');
    expect(lot('apps/web/src/lib/device-store.ts')).toBe('stores');
    const library = (name: string) => output.manualChunks(`/x/node_modules/${name}/dist/index.js`);
    for (const name of ['@supabase/supabase-js', '@supabase/auth-js', '@capacitor/core'])
      expect(library(name), name).toBe('vendor');
    expect(library('@alpinejs/csp')).toBe('alpine');
    expect(STARTUP_CHUNKS).toEqual(['main', 'alpine', 'kinetic-core', 'stores', 'vendor']);
    // Le moteur de synchro, après le premier écran seulement.
    expect(lot('packages/adapter-web/src/sync/engine.ts')).toBe('kinetic-sync-engine');
  });

  it('plugins de la coque ensemble ; jamais les notifications, demandées par des pages web', () => {
    const plugin = (name: string) =>
      output.manualChunks(`/x/node_modules/@${name}/dist/esm/index.js`);
    for (const name of ['app', 'browser', 'haptics', 'splash-screen', 'status-bar'])
      expect(plugin(`capacitor/${name}`), name).toBe('capacitor-plugins');
    expect(plugin('capgo/capacitor-health')).toBe('capacitor-plugins');
    expect(plugin('capacitor/core')).toBe('vendor');
    for (const name of ['local-notifications', 'filesystem', 'share'])
      expect(plugin(`capacitor/${name}`), name).toBeUndefined();
  });
});

describe('vite.config : tendance du poids (body-trend) hors du démarrage', () => {
  const output = (
    viteConfig as { build: { rollupOptions: { output: { manualChunks(id: string): unknown } } } }
  ).build.rollupOptions.output;
  const chunkOf = (rel: string) =>
    output.manualChunks(resolve(__dirname, '../../packages/core/src', rel));

  it('body-trend est rangé avec la composition corporelle, pas dans kinetic-core', () => {
    expect(LAZY_CORE_COMPANIONS['domain/body-trend.domain']).toBe('domain/body-composition.domain');
    expect(chunkOf('domain/body-trend.domain.ts')).toBe('core-body-composition');
    expect(chunkOf('domain/body-composition.domain.ts')).toBe('core-body-composition');
    // nutrition-history le réexporte mais reste dans son lot (bibliothèque nutrition).
    expect(chunkOf('domain/nutrition-history.domain.ts')).toBe('core-nutrition-library');
    expect(chunkOf('index.ts')).toBe('kinetic-core');
  });

  it('montée en charge (load-progression) rangée avec les objectifs de séance, hors démarrage', () => {
    expect(chunkOf('domain/load-progression.domain.ts')).toBe('core-coach');
    expect(chunkOf('domain/exercise-target.domain.ts')).toBe('core-coach');
  });

  it('Apple Santé via Raccourcis (health-import) : lot à la demande, hors démarrage', () => {
    expect(LAZY_CORE_MODULES).toContain('domain/health-import.domain');
    expect(chunkOf('domain/health-import.domain.ts')).toBe('core-health-import');
  });

  it('Health Connect et API Garmin : rangés avec l’import Santé commun, hors démarrage', () => {
    for (const m of ['domain/hc-import.domain', 'domain/garmin-import.domain']) {
      expect(LAZY_CORE_COMPANIONS[m]).toBe('domain/health-import.domain');
      expect(chunkOf(`${m}.ts`)).toBe('core-health-import');
    }
  });

  it('muscles principal / secondaires rangés avec la carte des muscles, hors démarrage', () => {
    expect(LAZY_CORE_COMPANIONS['domain/exercise-muscles.domain']).toBe('domain/muscle-map.domain');
    expect(chunkOf('domain/exercise-muscles.domain.ts')).toBe('core-muscle-map');
  });
});

/**
 * Appels exécutés au chargement d'un module (hors corps de fonction) : appels, `new`,
 * gabarits étiquetés, instructions isolées — lus dans l'arbre syntaxique, quelle que
 * soit la mise en forme (`let`, appel à la ligne suivante, littéral étalé…).
 */
function moduleLevelCalls(src: string): string[] {
  const file = ts.createSourceFile('m.ts', src, ts.ScriptTarget.ES2022, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return; // exécuté plus tard
    if (
      ts.isCallExpression(node) ||
      ts.isNewExpression(node) ||
      ts.isTaggedTemplateExpression(node)
    ) {
      found.push(node.getText(file).slice(0, 60));
      return;
    }
    ts.forEachChild(node, visit);
  };
  for (const st of file.statements) {
    if (ts.isExpressionStatement(st)) found.push(st.getText(file).slice(0, 60));
    else if (!ts.isImportDeclaration(st) && !ts.isExportDeclaration(st)) visit(st);
  }
  return found;
}

describe('moduleLevelCalls : garde-fou des modules du lot à la demande', () => {
  it('voit les appels quelle que soit leur forme, ignore les corps de fonction', () => {
    expect(
      moduleLevelCalls(`
        import { x } from './x.js';
        export const A = { ...Object.fromEntries([]) };
        let b = 1;
        b = f
          (2);
        console.log(b);
        const C = new Map();
        const D = tag\`x\`;
        export function ok() { return g(); }
        const E = () => h();
        const F = [1, 2] as const;
      `),
    ).toEqual([
      'Object.fromEntries([])',
      'b = f\n          (2);',
      'console.log(b);',
      'new Map()',
      'tag`x`',
    ]);
  });
});

describe('vite.config : coach transversal hors du démarrage', () => {
  const output = (
    viteConfig as { build: { rollupOptions: { output: { manualChunks(id: string): unknown } } } }
  ).build.rollupOptions.output;
  const chunkOf = (rel: string) =>
    output.manualChunks(resolve(__dirname, '../../packages/core/src', rel));

  it('moteur et textes dans le lot core-coach, sans appel au chargement du module', () => {
    expect(LAZY_CORE_MODULES).toContain('domain/coach.domain');
    expect(LAZY_CORE_COMPANIONS['domain/coach-text.domain']).toBe('domain/coach.domain');
    expect(chunkOf('domain/coach.domain.ts')).toBe('core-coach');
    expect(chunkOf('domain/coach-text.domain.ts')).toBe('core-coach');
    for (const m of ['coach.domain', 'coach-text.domain']) {
      const src = readFileSync(
        resolve(__dirname, `../../packages/core/src/domain/${m}.ts`),
        'utf8',
      );
      expect(moduleLevelCalls(src), m).toEqual([]);
      // N'importe que des types du lot de l'import Santé (sinon tout ce lot serait chargé).
      expect(src).not.toMatch(/^import \{[^}]*\} from '\.\/health-import\.domain\.js'/m);
    }
  });
});

describe('vite.config : photos de progrès (poses, EXIF) hors du démarrage', () => {
  const output = (
    viteConfig as { build: { rollupOptions: { output: { manualChunks(id: string): unknown } } } }
  ).build.rollupOptions.output;

  it('rangé avec la composition corporelle, sans aucun appel au niveau du module', () => {
    expect(LAZY_CORE_COMPANIONS['domain/progress-photos.domain']).toBe(
      'domain/body-composition.domain',
    );
    expect(
      output.manualChunks(
        resolve(__dirname, '../../packages/core/src/domain/progress-photos.domain.ts'),
      ),
    ).toBe('core-body-composition');
    // Un appel (même dans un littéral : `...Object.fromEntries(...)`) rend le module « à
    // effets de bord » : Rollup importerait alors tout le lot Corps au démarrage (+5 Kio).
    const src = readFileSync(
      resolve(__dirname, '../../packages/core/src/domain/progress-photos.domain.ts'),
      'utf8',
    );
    expect(moduleLevelCalls(src)).toEqual([]);
  });
});

describe('pas de nouveau lot partagé cité par main (JS initial)', () => {
  // Un module de lib importé par une seule page reste DANS le lot de cette page. Dès
  // qu'une seconde page l'importe, Vite en fait un lot partagé dont le nom s'ajoute à
  // la table __vite__mapDeps de main.js : quelques dizaines d'octets de JS initial
  // (lot 1 Corps : stepper-values importé par bodyweight → +54 o gz).
  // Page Séances découpée en tranches (pages/seances/*.ts) : même lot que la page.
  const PAGE_ONLY_LIBS: Record<string, string> = {
    'lib/stepper-values': 'seances/draft-steppers.ts',
  };
  const pagesDir = resolve(__dirname, '../../apps/web/src/pages');

  it('stepper-values n’est importé que par la page Séances', () => {
    const pageFiles = readdirSync(pagesDir, { recursive: true, encoding: 'utf8' })
      .map((f) => f.replaceAll('\\', '/'))
      .filter((f) => f.endsWith('.ts'));
    for (const [lib, owner] of Object.entries(PAGE_ONLY_LIBS)) {
      const importers = pageFiles.filter((f) => {
        const src = readFileSync(resolve(pagesDir, f), 'utf8');
        return src.includes(`'../${lib}'`) || src.includes(`'../../${lib}'`);
      });
      expect(importers, lib).toEqual([owner]);
    }
  });
});

describe('contenu rédigé : lots `data-…` mesurés à part du code (v9.77.0)', () => {
  const output = (
    viteConfig as { build: { rollupOptions: { output: { manualChunks(id: string): unknown } } } }
  ).build.rollupOptions.output;
  const chunkOf = (rel: string) =>
    output.manualChunks(resolve(__dirname, '../../packages/core/src', rel));

  it('reconnaît un lot de contenu à son nom, pas un lot de code', () => {
    expect(isContentChunk('static/chunks/data-mobility-Cu_h6Ouf.js')).toBe(true);
    expect(isContentChunk('static/chunks/data-exercise-moves-o5vfL--O.js')).toBe(true);
    expect(isContentChunk('static/chunks/core-mobility-BPTm8Tjp.js')).toBe(false);
    expect(isContentChunk('static/chunks/lib-data-safety-AbCdEf12.js')).toBe(false);
    expect(isContentChunk('static/chunks/data-mobility-Cu_h6Ouf.css')).toBe(false);
  });

  it('budget du contenu séparé, plus petit que celui du code', () => {
    const b = BUDGETS as Record<string, number>;
    expect(b['contentJsGzip']).toBeGreaterThan(0);
    expect(b['contentJsGzip']).toBeLessThan(b['totalJsGzip']!);
  });

  it('chaque module de contenu existe, part dans son lot data-…, sans appel au chargement', () => {
    for (const [m, chunk] of Object.entries(CONTENT_CORE_CHUNKS)) {
      const file = resolve(__dirname, `../../packages/core/src/${m}.ts`);
      expect(existsSync(file), m).toBe(true);
      expect(chunk, m).toMatch(/^data-[a-z0-9-]+$/);
      expect(chunkOf(`${m}.ts`), m).toBe(chunk);
      expect(LAZY_CORE_COMPANIONS[m], m).toBeUndefined();
      expect(moduleLevelCalls(readFileSync(file, 'utf8')), m).toEqual([]);
    }
  });

  it('Mobilité : contenu dans data-mobility, logique toujours dans core-mobility', () => {
    expect(chunkOf('domain/mobility-library.domain.ts')).toBe('data-mobility');
    expect(chunkOf('domain/mobility.domain.ts')).toBe('core-mobility');
    expect(chunkOf('domain/mobility-tests.domain.ts')).toBe('core-mobility');
  });
});
