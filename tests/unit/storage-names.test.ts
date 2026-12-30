/**
 * Noms de stockage écrits sur place à la construction (apps/web/storage-names.ts) : le même nom
 * qu'avant, au caractère près (sinon des données ne seraient plus lues), et plus aucune trace de
 * la liste entière dans l'app.
 */
import { STORAGE_KEYS } from '@kinetic/core';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAst, transformWithEsbuild } from 'vite';
import { inlineStorageNames } from '../../apps/web/storage-names';
import viteConfig from '../../apps/web/vite.config';

const IMPORT = "import { STORAGE_KEYS } from '@kinetic/core';\n";
const inline = (code: string): { code: string; left: string[] } =>
  inlineStorageNames(code, parseAst(code));
/** Ce que devient une ligne, sans son import. */
const line = (code: string): string => {
  const out = inline(IMPORT + code);
  expect(out.left).toEqual([]);
  return out.code.slice(IMPORT.length);
};

describe('écriture sur place', () => {
  it('nom simple, nom avec une date, nom passé à une boucle', () => {
    expect(line('get(STORAGE_KEYS.XP);')).toBe('get("kinetic:xp");');
    expect(line('get(STORAGE_KEYS.XP_EARNED(day(0)));')).toBe(
      'get(("kinetic:xp:earned:"+(day(0))));',
    );
    expect(line('days.map(STORAGE_KEYS.XP_EARNED);')).toBe(
      'days.map((v=>"kinetic:xp:earned:"+v));',
    );
    expect(line('STORAGE_KEYS.ITEM_TOMBSTONES(STORAGE_KEYS.XP);')).toBe(
      '("kinetic:deleted:"+("kinetic:xp"));',
    );
    expect(line('({ [STORAGE_KEYS.XP]: a ? STORAGE_KEYS.STATS : 1 });')).toBe(
      '({ ["kinetic:xp"]: a ? "kinetic:stats" : 1 });',
    );
  });

  it('liste renommée, dans tout le module ou à l’import', () => {
    expect(line('const f = () => K.XP; const K = STORAGE_KEYS;')).toBe(
      'const f = () => "kinetic:xp"; const K = STORAGE_KEYS;',
    );
    const code = "import { STORAGE_KEYS as S } from '@kinetic/core';\nget(S.XP);";
    expect(inline(code).code).toContain('get("kinetic:xp");');
  });

  it('ne touche à rien d’autre', () => {
    for (const code of [
      'x.STORAGE_KEYS;',
      '({ STORAGE_KEYS: 1 });',
      'y.K.XP; const K = STORAGE_KEYS;',
    ])
      expect(line(code)).toBe(code);
    // Module sans la liste : un objet du même nom n'est pas le nôtre.
    expect(inline('const STORAGE_KEYS = { XP: 1 }; STORAGE_KEYS.XP;')).toEqual({
      code: 'const STORAGE_KEYS = { XP: 1 }; STORAGE_KEYS.XP;',
      left: [],
    });
  });

  it('signale ce qu’il ne sait pas écrire, sans le changer', () => {
    for (const code of [
      'Object.keys(STORAGE_KEYS);',
      'STORAGE_KEYS[name];',
      'STORAGE_KEYS.TYPO;',
    ]) {
      const out = inline(IMPORT + code);
      expect(out.code).toBe(IMPORT + code);
      expect(out.left, code).toHaveLength(1);
    }
  });

  it('chaque nom de la liste, tel que le code le donne', () => {
    for (const [name, value] of Object.entries(STORAGE_KEYS)) {
      const fixed = typeof value === 'string';
      const out = line(fixed ? `STORAGE_KEYS.${name};` : `STORAGE_KEYS.${name}(x);`);
      const text = /^\(?("[^"]*")(?:\+\(x\)\))?;$/.exec(out)?.[1] ?? '""';
      expect(JSON.parse(text) + (fixed ? '' : '2026-12-28'), name).toBe(
        fixed ? value : value('2026-12-28'),
      );
    }
  });
});

describe('dans l’app', () => {
  it('aucun usage n’y ramène la liste entière', async () => {
    const root = resolve(__dirname, '../..');
    const files = ['apps/web/src', 'packages/core/src', 'packages/adapter-web/src'].flatMap((dir) =>
      readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
        .filter((f) => f.endsWith('.ts') && !/\.d\.ts$|storage-keys\.ts$|^index\.ts$/.test(f))
        .map((f) => join(root, dir, f)),
    );
    const left: string[] = [];
    let uses = 0;
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      if (!source.includes('STORAGE_KEYS')) continue;
      const { code } = await transformWithEsbuild(source, file, { sourcemap: false });
      const out = inline(code);
      uses += Number(out.code !== code);
      left.push(...out.left.map((text) => `${file} : ${text}`));
    }
    expect(left).toEqual([]);
    expect(uses).toBeGreaterThan(80);
  });

  it('fait partie de la construction', () => {
    const plugins = (viteConfig.plugins ?? []).flat() as { name?: string; apply?: unknown }[];
    expect(plugins.find((p) => p.name === 'storage-names')?.apply).toBe('build');
  });
});
