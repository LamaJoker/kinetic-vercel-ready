import { gzipSync } from 'node:zlib';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { joinPages, pageFile, PAGE_GROUPS } from '../../apps/web/page-groups';
import { compactHtml, readPageHtml } from '../../apps/web/page-includes';
import { pageTemplate } from '../../apps/web/src/lib/page-template';
// @ts-expect-error — script Node en .mjs sans déclarations de types
import { prune } from '../../scripts/native-prune.mjs';

const PAGES_DIR = resolve(__dirname, '../../apps/web/src/pages');
const pages = readdirSync(PAGES_DIR)
  .filter((f) => f.endsWith('.html'))
  .map((f) => f.slice(0, -5));
const source = (page: string) => readPageHtml(join(PAGES_DIR, `${page}.html`));

describe('groupes de pages', () => {
  it('chaque page groupée existe, une seule fois', () => {
    const grouped = Object.values(PAGE_GROUPS).flat();
    expect(new Set(grouped).size).toBe(grouped.length);
    for (const page of grouped) expect(pages).toContain(page);
    for (const name of Object.keys(PAGE_GROUPS)) expect(pages).not.toContain(name);
  });

  it('pages du démarrage et pages lourdes seules', () => {
    for (const page of [
      ...['dashboard', 'onboarding', 'login', 'auth-callback'],
      ...['seances', 'nutrition', 'profile'],
    ]) {
      expect(pageFile(page)).toEqual({ name: page, pages: [page], index: 0 });
    }
  });

  it.each(Object.entries(PAGE_GROUPS))('%s : 16 Kio gzip au plus', (_name, group) => {
    const file = joinPages(group.map((p) => compactHtml(source(p))));
    expect(gzipSync(file).length).toBeLessThanOrEqual(16 * 1024);
  });

  it('deux pages du même fichier : un seul téléchargement, chacune sa page', async () => {
    const text = joinPages(['<p>a</p>', '<p>b</p>']);
    const fetchMock = vi.fn(
      async () => new Response(text, { headers: { 'content-type': 'text/plain' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const load = (i: number) => pageTemplate('/static/assets/groupe-1.txt', i)();
      expect(await Promise.all([load(0), load(1)])).toEqual(['<p>a</p>', '<p>b</p>']);
      await expect(load(2)).rejects.toThrow('page 2 absente');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('séparateur dans une page : le build échoue', () => {
    expect(() => joinPages(['a\fb'])).toThrow('séparateur');
  });
});

describe('app installée : copies de index.html', () => {
  it('retire les copies identiques, garde tout le reste', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kinetic-prune-'));
    mkdirSync(join(dir, 'auth'));
    for (const f of ['index.html', 'records.html', 'auth/callback.html']) {
      writeFileSync(join(dir, f), '<app>');
    }
    writeFileSync(join(dir, 'offline.html'), '<hors ligne>');
    expect(prune(dir).sort()).toEqual([join('auth', 'callback.html'), 'records.html']);
    expect(existsSync(join(dir, 'index.html'))).toBe(true);
    expect(existsSync(join(dir, 'offline.html'))).toBe(true);
  });

  it('branché sur la copie de Capacitor', () => {
    const pkg = JSON.parse(readFileSync(resolve(PAGES_DIR, '../../package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts['capacitor:copy:after']).toBe('node ../../scripts/native-prune.mjs');
  });
});
