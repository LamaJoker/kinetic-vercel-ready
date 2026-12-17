/** scripts/bundle-why.mjs : répartition du gzip des lots entre fichiers sources. */
import { describe, expect, it } from 'vitest';
// @ts-expect-error script .mjs sans déclaration de types
import { attribute, shortName } from '../../scripts/bundle-why.mjs';

describe('bundle-why', () => {
  it('noms courts : dépôt ou paquet', () => {
    expect(shortName('/w/kinetic/apps/web/src/main.ts')).toBe('apps/web/src/main.ts');
    expect(shortName('/w/kinetic/packages/core/src/x.ts?commonjs')).toBe('packages/core/src/x.ts');
    expect(shortName('/w/node_modules/.pnpm/alpinejs@3.14.0/node_modules/alpinejs/dist/a.js')).toBe(
      'node_modules/alpinejs/dist/a.js',
    );
  });

  it('gzip du lot réparti au prorata, sommé entre lots, trié', () => {
    const rows = attribute(
      [
        { file: 'a.js', code: 0, modules: { '/r/apps/a.ts': 300, '/r/apps/b.ts': 100 } },
        { file: 'b.js', code: 0, modules: { '/r/apps/b.ts': 50 } },
        { file: 'vide.js', code: 0, modules: {} },
      ],
      (f: string) => ({ 'a.js': 400, 'b.js': 100 })[f] ?? 0,
    ) as [string, number][];
    expect(rows).toEqual([
      ['apps/a.ts', 300],
      ['apps/b.ts', 200],
    ]);
  });
});
