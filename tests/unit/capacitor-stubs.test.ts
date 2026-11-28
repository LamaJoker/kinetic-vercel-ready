import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import * as webStub from '../../apps/web/src/lib/capacitor-stubs/web';
import { CAPACITOR_NATIVE_ONLY_PLUGINS, capacitorWebStub } from '../../apps/web/vite.config';

const require = createRequire(join(process.cwd(), 'apps/web/package.json'));
const pluginIndex = (pkg: string): string =>
  join(dirname(require.resolve(`${pkg}/package.json`)), 'dist/esm/index.js');

describe('capacitor-stubs : implémentations web des plugins natifs seulement', () => {
  it.each(CAPACITOR_NATIVE_ONLY_PLUGINS)('%s : ./web remplacé, classe attendue exportée', (pkg) => {
    const index = pluginIndex(pkg);
    const source = readFileSync(index, 'utf8');
    expect(source).toMatch(/from '\.\/web'|import\('\.\/web'\)/);
    expect(capacitorWebStub('./web', index)).toMatch(/capacitor-stubs[\\/]web\.ts$/);
    // `new m.CameraWeb()` ou `import { CameraWeb } from './web'`
    const names = [
      ...source.matchAll(/new m\.(\w+)\(/g),
      ...source.matchAll(/import \{ (\w+) \} from '\.\/web'/g),
    ].map((m) => m[1]!);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(typeof (webStub as Record<string, unknown>)[name], name).toBe('function');
    }
  });

  it('ne touche ni aux autres plugins, ni aux autres imports', () => {
    expect(capacitorWebStub('./web', pluginIndex('@capacitor/browser'))).toBeNull();
    // Connexion GitHub / Google : Browser.open / Browser.close doivent rester réels.
    expect(CAPACITOR_NATIVE_ONLY_PLUGINS as readonly string[]).not.toContain('@capacitor/browser');
    expect(capacitorWebStub('./web', pluginIndex('@capgo/capacitor-health'))).toBeNull();
    expect(capacitorWebStub('./definitions', pluginIndex('@capacitor/camera'))).toBeNull();
    expect(capacitorWebStub('./web', undefined)).toBeNull();
    expect(capacitorWebStub('./web', '/app/src/lib/web/index.js')).toBeNull();
  });

  it("chaque appel de ces plugins dans l'app est réservé à l'app native", () => {
    // Fichiers qui importent un de ces plugins : chacun doit tester la plateforme
    // native (isNativePlatform) avant de s'en servir — sauf autotest.ts, chargé
    // seulement par initMobile() (lib/mobile.ts), qui sort d'emblée hors natif.
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.ts')) files.push(full);
      }
    };
    walk(join(process.cwd(), 'apps/web/src'));
    walk(join(process.cwd(), 'packages/adapter-web/src'));
    const importRe = new RegExp(
      `(from|import\\()\\s*'(${CAPACITOR_NATIVE_ONLY_PLUGINS.join('|')})'`,
    );
    const users = files.filter((f) => importRe.test(readFileSync(f, 'utf8')));
    expect(users.length).toBeGreaterThan(0);
    for (const file of users) {
      const src = readFileSync(file, 'utf8');
      if (file.endsWith(join('lib', 'autotest.ts'))) {
        const mobile = readFileSync(join(dirname(file), 'mobile.ts'), 'utf8');
        expect(mobile).toMatch(
          /if \(!Capacitor\.isNativePlatform\(\)\) return;[\s\S]*import\('\.\/autotest'\)/,
        );
        continue;
      }
      expect(src, file).toMatch(/isNativePlatform\(\)/);
    }
  });

  it('classes vides : Capacitor signale lui-même une méthode absente', () => {
    expect(Object.getOwnPropertyNames(webStub.CameraWeb.prototype)).toEqual(['constructor']);
    expect(new webStub.FilesystemWeb()).toBeInstanceOf(webStub.FilesystemWeb);
  });
});
