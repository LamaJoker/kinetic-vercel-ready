import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import GoTrueAdminApi from '../../apps/web/src/lib/supabase-stubs/auth-admin';
import * as webauthnStub from '../../apps/web/src/lib/supabase-stubs/auth-webauthn';
import * as web3Stub from '../../apps/web/src/lib/supabase-stubs/auth-web3';
import { parseAst } from 'vite';
import {
  GOTRUE_UNUSED_METHODS,
  SUPABASE_AUTH_UNUSED_STUBS,
  stubClassMethods,
} from '../../apps/web/vite.config';

const require = createRequire(join(process.cwd(), 'apps/web/package.json'));
const authDir = join(dirname(require.resolve('@supabase/auth-js/package.json')), 'dist/module');
const goTrueSource = readFileSync(join(authDir, 'GoTrueClient.js'), 'utf8');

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

describe('GoTrueClient : méthodes inutilisées vidées au build', () => {
  it('chaque méthode listée existe dans GoTrueClient (sinon le build échoue)', () => {
    const { code, missing } = stubClassMethods(
      goTrueSource,
      parseAst(goTrueSource),
      GOTRUE_UNUSED_METHODS,
      'auth',
    );
    expect(missing).toEqual([]);
    expect(() => parseAst(code)).not.toThrow();
    expect(code.length).toBeLessThan(goTrueSource.length);
    // Ce dont Kinetic se sert reste intact.
    for (const kept of [
      'signInWithOtp',
      'signInWithOAuth',
      'exchangeCodeForSession',
      'getSession',
      'getUser',
      'setSession',
      'refreshSession',
      'signOut',
      'onAuthStateChange',
    ]) {
      expect(code, kept).not.toContain(`auth.${kept} n'est pas inclus`);
    }
  });

  it("Kinetic n'appelle aucune de ces méthodes (ni auth.mfa / oauth / passkey)", () => {
    const roots = ['apps/web/src', 'packages/adapter-web/src', 'packages/core/src'];
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'supabase-stubs') walk(full);
        } else if (entry.name.endsWith('.ts')) files.push(full);
      }
    };
    for (const root of roots) walk(join(process.cwd(), root));
    const publicNames = GOTRUE_UNUSED_METHODS.filter((m) => !m.startsWith('_'));
    const pattern = new RegExp(
      `\\.(${publicNames.join('|')})\\s*\\(|\\.auth\\s*\\.\\s*(mfa|oauth|passkey)\\b`,
    );
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(pattern);
    }
  });

  it('aucune méthode conservée de GoTrueClient ne passe par une méthode vidée', () => {
    // Garde-fou de mise à jour : si une future version de supabase-js faisait
    // appeler `this.getClaims()` par getSession (par ex.), la connexion casserait
    // seulement en production. Seul le constructeur y touche (`.bind(this)`).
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
    const { code } = stubClassMethods(
      goTrueSource,
      parseAst(goTrueSource),
      GOTRUE_UNUSED_METHODS,
      'auth',
    );
    for (const name of oauthPath) expect(code, name).not.toContain(`auth.${name} n'est pas inclus`);
    // Le défi PKCE vient de lib/helpers (jamais remplacé par une coquille).
    expect(goTrueSource).toMatch(/getCodeChallengeAndMethod[^;]*from '\.\/lib\/helpers'/s);
    expect(Object.keys(SUPABASE_AUTH_UNUSED_STUBS)).not.toContain('./lib/helpers');
  });

  it('remplace le corps des seules méthodes nommées (getters intacts)', () => {
    const src = [
      'class A {',
      '  async keep(x) { return x; }',
      '  async drop(x) { if (x) { return 1; } return 2; }',
      '  get drop2() { return 1; }',
      '  other() { this.drop(); }',
      '}',
    ].join('\n');
    const { code, missing } = stubClassMethods(
      src,
      parseAst(src),
      ['drop', 'drop2', 'absent'],
      'x',
    );
    expect(missing).toEqual(['drop2', 'absent']);
    expect(code).toContain('async keep(x) { return x; }');
    expect(code).toContain(
      `async drop(x) { throw new Error("x.drop n'est pas inclus dans Kinetic"); }`,
    );
    expect(code).toContain('get drop2() { return 1; }');
    expect(code).toContain('other() { this.drop(); }');
  });
});
