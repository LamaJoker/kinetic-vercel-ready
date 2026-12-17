/**
 * QA-11 : la page Séances est découpée en tranches (apps/web/src/pages/seances/*.ts),
 * étalées dans `seances()`. Ce test garde le découpage : chaque méthode d'une tranche
 * arrive telle quelle sur la page (rien n'est écrasé par une autre tranche ni par la
 * page), et la page elle-même reste de taille raisonnable.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: vi.fn(async () => ({
    storage: {
      get: vi.fn(async () => null),
      set: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
      keys: vi.fn(async () => []),
    },
  })),
}));

import { seances } from '../../apps/web/src/pages/seances.page.js';
import { createDerivedCache } from '../../apps/web/src/lib/derived-cache.js';

const PAGES = resolve(__dirname, '../../apps/web/src/pages');
const SLICE_DIR = resolve(PAGES, 'seances');
const sliceFiles = readdirSync(SLICE_DIR).filter((f) => f.endsWith('.ts') && f !== 'shared.ts');

beforeEach(() => {
  vi.stubGlobal('window', {
    dispatchEvent: () => true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});
afterEach(() => vi.unstubAllGlobals());

async function slices(): Promise<Array<{ file: string; methods: Record<string, unknown> }>> {
  const out = [];
  for (const file of sliceFiles) {
    const mod = (await import(/* @vite-ignore */ resolve(SLICE_DIR, file))) as Record<
      string,
      unknown
    >;
    const factory = Object.entries(mod).find(
      ([name, v]) => name.endsWith('Slice') && typeof v === 'function',
    )?.[1] as (records: unknown) => Record<string, unknown>;
    expect(factory, file).toBeTypeOf('function');
    out.push({ file, methods: factory(createDerivedCache()) });
  }
  return out;
}

describe('Séances : découpage en tranches (QA-11)', () => {
  it('toutes les tranches sont étalées dans seances()', () => {
    const page = readFileSync(resolve(PAGES, 'seances.page.ts'), 'utf8');
    for (const file of sliceFiles) {
      expect(page, file).toContain(`from './seances/${file.replace(/\.ts$/, '')}'`);
    }
  });

  it('chaque méthode d’une tranche arrive telle quelle sur la page, sans doublon', async () => {
    const page = seances() as unknown as Record<string, unknown>;
    const owner = new Map<string, string>();
    for (const { file, methods } of await slices()) {
      for (const [name, fn] of Object.entries(methods)) {
        expect(
          owner.get(name),
          `${name} défini dans ${owner.get(name)} et ${file}`,
        ).toBeUndefined();
        owner.set(name, file);
        expect(typeof page[name], name).toBe('function');
        expect(String(page[name]), `${name} écrasé dans seances()`).toBe(String(fn));
      }
    }
    expect(owner.size).toBeGreaterThan(200);
  });

  it('la page reste sous 2 000 lignes, chaque tranche sous 600', () => {
    const lines = (f: string) => readFileSync(f, 'utf8').split('\n').length;
    expect(lines(resolve(PAGES, 'seances.page.ts'))).toBeLessThan(2000);
    // Tranches TypeScript ; les blocs de gabarit (*.html) : page-includes.test.ts.
    for (const file of readdirSync(SLICE_DIR).filter((f) => f.endsWith('.ts'))) {
      expect(lines(resolve(SLICE_DIR, file)), file).toBeLessThan(600);
    }
  });
});
