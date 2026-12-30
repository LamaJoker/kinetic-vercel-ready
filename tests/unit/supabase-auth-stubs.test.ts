import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import GoTrueAdminApi from '../../apps/web/src/lib/supabase-stubs/auth-admin';
import * as webauthnStub from '../../apps/web/src/lib/supabase-stubs/auth-webauthn';
import * as web3Stub from '../../apps/web/src/lib/supabase-stubs/auth-web3';
import { parseAst } from 'vite';
import ts from 'typescript';
import {
  GOTRUE_UNUSED_FIELDS,
  GOTRUE_UNUSED_METHODS,
  POSTGREST_UNUSED_METHODS,
  SUPABASE_AUTH_UNUSED_STUBS,
  SUPABASE_CUTS,
  cutLibraryCode,
} from '../../apps/web/vite.config';

const require = createRequire(join(process.cwd(), 'apps/web/package.json'));
const authDir = join(dirname(require.resolve('@supabase/auth-js/package.json')), 'dist/module');
const goTrueSource = readFileSync(join(authDir, 'GoTrueClient.js'), 'utf8');

/** Source d'un fichier de `@supabase/`, tel quel puis après les coupes du build. */
function cutSource(file: string): { source: string; code: string; missing: string[] } {
  const cut = SUPABASE_CUTS.find((c) => c.file === file)!;
  const root = dirname(dirname(require.resolve('@supabase/auth-js/package.json')));
  const source = readFileSync(join(root, file), 'utf8');
  return { source, ...cutLibraryCode(source, parseAst(source), cut) };
}

/** Fichiers TypeScript de l'app et des paquets (sans les coquilles de supabase-js). */
function appSources(): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'supabase-stubs') walk(full);
      } else if (entry.name.endsWith('.ts')) files.push(full);
    }
  };
  for (const root of ['apps/web/src', 'packages/adapter-web/src', 'packages/core/src'])
    walk(join(process.cwd(), root));
  return files;
}

function namedImports(mod: string): string[] {
  const re = new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*'${mod.replace(/[./]/g, '\\$&')}'`);
  const match = goTrueSource.match(re);
  if (!match?.[1]) return [];
  return match[1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

describe('supabase-stubs (auth-js) : contrat avec GoTrueClient', () => {
  it('remplace exactement les imports relatifs prévus, vers des fichiers existants', () => {
    expect(Object.keys(SUPABASE_AUTH_UNUSED_STUBS).sort()).toEqual([
      './GoTrueAdminApi',
      './lib/web3/ethereum',
      './lib/webauthn',
    ]);
    for (const [spec, file] of Object.entries(SUPABASE_AUTH_UNUSED_STUBS)) {
      expect(goTrueSource, spec).toContain(`from '${spec}'`);
      expect(existsSync(file)).toBe(true);
    }
  });

  it.each([
    ['./lib/webauthn', webauthnStub],
    ['./lib/web3/ethereum', web3Stub],
  ] as const)('exporte tout ce que GoTrueClient importe de %s', (mod, stub) => {
    const names = namedImports(mod);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(stub, name).toHaveProperty(name);
  });

  it("WebAuthnApi expose les méthodes de l'original", () => {
    const real = readFileSync(join(authDir, 'lib/webauthn.js'), 'utf8');
    const bound = [...real.matchAll(/this\.(\w+) = this\._\w+\.bind\(this\)/g)].map((m) => m[1]!);
    expect(bound.length).toBeGreaterThan(0);
    const api = new webauthnStub.WebAuthnApi({});
    for (const m of bound)
      expect(typeof (api as unknown as Record<string, unknown>)[m], m).toBe('function');
  });
});

describe('supabase-stubs (auth-js) : comportement', () => {
  it('se construisent sans effet et lèvent une erreur explicite à l’usage', () => {
    const admin = new GoTrueAdminApi({ url: 'x' }) as unknown as Record<string, () => unknown>;
    expect(() => admin['deleteUser']!()).toThrow(/Auth admin n'est pas inclus/);
    expect(webauthnStub.browserSupportsWebAuthn()).toBe(false);
    expect(() => new webauthnStub.WebAuthnApi({}).register()).toThrow(/WebAuthn/);
    expect(() => webauthnStub.webAuthnAbortService.createNewAbortSignal()).toThrow(/WebAuthn/);
    expect(() => web3Stub.getAddress('0x0')).toThrow(/Web3/);
  });
});

describe('supabase-js : code inutilisé retiré au build', () => {
  it.each(SUPABASE_CUTS.map((c) => c.file))(
    '%s : tout ce qui est listé existe (sinon le build échoue) et le reste est lisible',
    (file) => {
      const { source, code, missing } = cutSource(file);
      expect(missing).toEqual([]);
      expect(() => parseAst(code)).not.toThrow();
      expect(code.length).toBeLessThan(source.length);
    },
  );

  it('GoTrueClient garde ce dont Kinetic se sert', () => {
    const { code } = cutSource('auth-js/dist/module/GoTrueClient.js');
    for (const kept of [
      'signInWithOtp',
      'verifyOtp',
      'signInWithOAuth',
      'exchangeCodeForSession',
      'getSession',
      'getUser',
      'setSession',
      'refreshSession',
      'signOut',
      'onAuthStateChange',
      'startAutoRefresh',
      'stopAutoRefresh',
    ]) {
      expect(code, kept).toMatch(new RegExp(`\\n\\s+(?:async\\s+)?${kept}\\(`));
    }
  });

  it("Kinetic n'appelle aucune de ces méthodes (ni auth.mfa / oauth / passkey)", () => {
    const publicNames = GOTRUE_UNUSED_METHODS.filter((m) => !m.startsWith('_'));
    const pattern = new RegExp(
      `\\.(${publicNames.join('|')})\\s*\\(|\\.auth\\s*\\.\\s*(${GOTRUE_UNUSED_FIELDS.join('|')})\\b`,
    );
    for (const file of appSources()) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(pattern);
    }
  });

  it("les requêtes de Kinetic n'enchaînent que des méthodes conservées de PostgREST", () => {
    // Suit chaque chaîne partie de `.from('table')` ou `.rpc('fonction')`, y compris reprise par
    // une variable (`let q = client.from(…)` puis `q = q.gte(…)`).
    const used = new Set<string>();
    for (const file of appSources()) {
      const text = readFileSync(file, 'utf8');
      if (!/\.(from|rpc)\(/.test(text)) continue;
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true);
      const queries = new Set<string>();
      const isQuery = (node: ts.Expression): boolean => {
        if (ts.isIdentifier(node)) return queries.has(node.text);
        if (ts.isAwaitExpression(node) || ts.isParenthesizedExpression(node))
          return isQuery(node.expression);
        if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression))
          return false;
        const { name, expression } = node.expression;
        const arg = node.arguments[0];
        if (name.text === 'rpc') return true;
        if (name.text === 'from' && arg && ts.isStringLiteralLike(arg)) return true;
        return isQuery(expression);
      };
      const visit = (node: ts.Node): void => {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
          if (!ts.isAwaitExpression(node.initializer) && isQuery(node.initializer))
            queries.add(node.name.text);
        }
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
          if (isQuery(node.expression.expression)) used.add(node.expression.name.text);
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    expect([...used].sort()).toEqual([
      'delete',
      'eq',
      'gte',
      'maybeSingle',
      'order',
      'range',
      'select',
      'upsert',
    ]);
    const cut = new Set<string>(POSTGREST_UNUSED_METHODS);
    expect([...used].filter((m) => cut.has(m))).toEqual([]);
    const { code } = cutSource('postgrest-js/dist/index.mjs');
    for (const kept of [...used, 'from', 'rpc', 'then', 'processResponse', 'cloneRequestState'])
      expect(code, kept).toMatch(new RegExp(`\\n\\s+(?:async\\s+)?${kept}\\(`));
    for (const file of appSources())
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/\.schema\(|tracePropagation/);
  });

  it('plus rien de conservé ne cite une méthode ou un champ retiré, constructeurs compris', () => {
    for (const cut of SUPABASE_CUTS) {
      const { code } = cutSource(cut.file);
      const names = [...(cut.methods ?? []), ...(cut.fields ?? [])]
        // `this.schema`, `this.retry`… : options du même nom, pas des appels.
        .map((n) => `this\\.${n}\\s*\\(|this\\.${n}\\.bind`);
      if (names.length === 0) continue; // coupe faite de seuls corps de fonctions
      const uncommented = code.replace(/\/\*[\s\S]*?\*\//g, '');
      expect(uncommented, cut.file).not.toMatch(new RegExp(names.join('|')));
    }
  });

  it('journal de mise au point : appels retirés, le reste du code intact', () => {
    const sample = `class A { m(x) { if (x) this._debug('a', x); else this.b(); return this._debug('c'); } }`;
    const cut = cutLibraryCode(sample, parseAst(sample), { calls: ['_debug'] });
    expect(cut.missing).toEqual([]);
    expect(cut.code).toBe(`class A { m(x) { if (x) ; else this.b(); return this._debug('c'); } }`);
    expect(() => parseAst(cut.code)).not.toThrow();
    expect(cutLibraryCode(sample, parseAst(sample), { calls: ['_autre'] }).missing).toEqual([
      '_autre',
    ]);
    // Il recopiait la session enregistrée : jetons compris, si quelqu'un activait l'option.
    const { source, code } = cutSource('auth-js/dist/module/GoTrueClient.js');
    expect(source).toMatch(/^\s*this\._debug\(/m);
    expect(code).not.toMatch(/^\s*this\._debug\(/m);
  });

  it('aucune méthode conservée de GoTrueClient ne passe par une méthode retirée', () => {
    // Garde-fou de mise à jour : si une future version de supabase-js faisait
    // appeler `this.getClaims()` par getSession (par ex.), la connexion casserait
    // seulement en production. Le constructeur est vérifié plus haut, une fois ses champs retirés.
    const stubbed = new Set<string>(GOTRUE_UNUSED_METHODS);
    const offenders: string[] = [];
    const visit = (node: unknown): void => {
      if (Array.isArray(node)) {
        node.forEach(visit);
        return;
      }
      if (typeof node !== 'object' || node === null) return;
      const n = node as { type?: unknown; kind?: unknown; key?: { name?: unknown } };
      const name = n.key?.name;
      if (n.type === 'MethodDefinition' && typeof name === 'string') {
        if (n.kind === 'constructor' || stubbed.has(name)) return;
        const { start, end } = node as { start: number; end: number };
        for (const m of goTrueSource.slice(start, end).matchAll(/this\.(\w+)\b/g)) {
          if (stubbed.has(m[1]!)) offenders.push(`${name} -> ${m[1]!}`);
        }
        return;
      }
      for (const [k, child] of Object.entries(node)) {
        if (k !== 'type' && typeof child === 'object') visit(child);
      }
    };
    visit(parseAst(goTrueSource));
    expect(offenders).toEqual([]);
  });

  it('le parcours OAuth / PKCE / lien magique reste entier, y compris en interne', () => {
    // Méthodes (publiques et internes) traversées par : signInWithOAuth →
    // _handleProviderSignIn → _getUrlForProvider (code_challenge PKCE),
    // signInWithOtp (lien magique), exchangeCodeForSession → _exchangeCodeForSession,
    // initialize → _initialize → _isPKCECallback / _getSessionFromURL, setSession,
    // getSession, refreshSession, onAuthStateChange.
    const oauthPath = [
      'signInWithOAuth',
      '_handleProviderSignIn',
      '_getUrlForProvider',
      'signInWithOtp',
      'exchangeCodeForSession',
      '_exchangeCodeForSession',
      'initialize',
      '_initialize',
      '_isPKCECallback',
      '_getSessionFromURL',
      '_isImplicitGrantCallback',
      'setSession',
      '_setSession',
      'getSession',
      '_useSession',
      '__loadSession',
      '_saveSession',
      '_removeSession',
      '_callRefreshToken',
      '_refreshAccessToken',
      'refreshSession',
      'onAuthStateChange',
      '_notifyAllSubscribers',
      'getUser',
      '_getUser',
      'signOut',
      '_acquireLock',
    ];
    const stubbed = new Set<string>(GOTRUE_UNUSED_METHODS);
    for (const name of oauthPath) {
      expect(stubbed.has(name), name).toBe(false);
      // La méthode existe toujours dans cette version de GoTrueClient.
      expect(goTrueSource, name).toMatch(new RegExp(`\\n\\s+(?:async\\s+)?${name}\\(`));
    }
    const { code } = cutSource('auth-js/dist/module/GoTrueClient.js');
    for (const name of oauthPath)
      expect(code, name).toMatch(new RegExp(`\\n\\s+(?:async\\s+)?${name}\\(`));
    // Le défi PKCE vient de lib/helpers (jamais remplacé par une coquille).
    expect(goTrueSource).toMatch(/getCodeChallengeAndMethod[^;]*from '\.\/lib\/helpers'/s);
    expect(Object.keys(SUPABASE_AUTH_UNUSED_STUBS)).not.toContain('./lib/helpers');
  });

  it('ne retire que ce qui est nommé (getters et homonymes intacts)', () => {
    const src = [
      'function aide(x) { return x + 1; }',
      'function autre(x) { return x; }',
      'class A {',
      '  constructor() { this.mfa = { drop: 1 }; this.reste = 2; other.mfa = 3; }',
      '  async keep(x) { return x; }',
      '  async drop(x) { if (x) { return 1; } return 2; }',
      '  get drop2() { return 1; }',
      '}',
    ].join('\n');
    const { code, missing } = cutLibraryCode(src, parseAst(src), {
      methods: ['drop', 'drop2', 'absent'],
      fields: ['mfa', 'inconnu'],
      functions: { aide: '{ return null; }', perdue: '{}' },
    });
    expect(missing).toEqual(['drop2', 'absent', 'inconnu', 'perdue']);
    expect(code).toContain('async keep(x) { return x; }');
    expect(code).not.toContain('async drop(');
    expect(code).toContain('get drop2() { return 1; }');
    expect(code).toContain('this.reste = 2; other.mfa = 3;');
    expect(code).not.toContain('this.mfa');
    expect(code).toContain('function aide(x) { return null; }');
    expect(code).toContain('function autre(x) { return x; }');
  });

  it('la copie d’objet remplacée donne le même résultat que celle de supabase-js', () => {
    const body = SUPABASE_CUTS.find((c) => c.file.startsWith('postgrest'))!.functions![
      '_objectSpread2'
    ]!;
    const spread = new Function(`return function (e) ${body}`)() as (...a: unknown[]) => unknown;
    expect(spread(spread({}, { a: 1, b: 2 }), {}, { b: 3 })).toEqual({ a: 1, b: 3 });
    expect(spread({}, undefined, null, { c: 4 })).toEqual({ c: 4 });
  });
});
