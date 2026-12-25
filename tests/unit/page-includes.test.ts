/**
 * Inclusions dans les gabarits de pages (apps/web/page-includes.ts) : seances.html est
 * découpé en blocs (`pages/seances/*.html`) recollés au build comme en dev.
 */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { expandIncludes, includedFiles, INCLUDE_RE } from '../../apps/web/page-includes';
import { PAGES_DIR, pageHtml } from '../helpers/page-html';

function tmp(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'kinetic-inc-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

describe('expandIncludes', () => {
  it('remplace la ligne par le fichier, indentation gardée, imbrication suivie', () => {
    const dir = tmp({
      'a.html': '<div>\n  <!-- @include b.html -->\n</div>\n',
      'b.html': '<p>B</p>\n<!-- @include c.html -->\n',
      'c.html': '<i>C</i>\n',
    });
    const out = expandIncludes(readFileSync(join(dir, 'a.html'), 'utf8'), join(dir, 'a.html'));
    expect(out).toBe('<div>\n  <p>B</p>\n  <i>C</i>\n</div>\n');
    expect(includedFiles(join(dir, 'a.html'))).toEqual([join(dir, 'b.html'), join(dir, 'c.html')]);
  });

  it('inclusion introuvable : erreur (jamais un bloc disparu en silence)', () => {
    const dir = tmp({ 'a.html': '<!-- @include absent.html -->\n' });
    expect(() => includedFiles(join(dir, 'a.html'))).toThrow(/absent\.html introuvable/);
  });

  it('inclusion circulaire : erreur', () => {
    const dir = tmp({
      'a.html': '<!-- @include b.html -->\n',
      'b.html': '<!-- @include a.html -->\n',
    });
    expect(() => includedFiles(join(dir, 'a.html'))).toThrow(/circulaire/);
  });

  it('un commentaire ordinaire n’est pas une inclusion', () => {
    const src = '<!-- inclure plus tard -->\n<p>x</p>';
    expect(expandIncludes(src, '/nulle/part.html')).toBe(src);
  });
});

describe('seances.html découpé', () => {
  const pages = readdirSync(PAGES_DIR).filter((f) => f.endsWith('.html'));
  const parts = readdirSync(resolve(PAGES_DIR, 'seances')).filter((f) => f.endsWith('.html'));

  it('sept blocs, chacun inclus une seule fois, aucun orphelin', () => {
    expect(parts.sort()).toEqual(
      [
        'exercises.html',
        'gym-mode.html',
        'history.html',
        'modals.html',
        'progress.html',
        'today.html', // séance du jour (v9.99.7)
        'training-links.html',
      ].sort(),
    );
    const uses = pages.flatMap((p) => includedFiles(resolve(PAGES_DIR, p)));
    for (const part of parts) {
      expect(
        uses.filter((u) => u === resolve(PAGES_DIR, 'seances', part)),
        part,
      ).toHaveLength(1);
    }
  });

  it('page complète : plus aucune directive, blocs présents, balises équilibrées', () => {
    const html = pageHtml('seances.html');
    expect(html.match(INCLUDE_RE)).toBeNull();
    expect(html).toContain('x-for="group in calm ? progressExerciseGroups : []"'); // progress.html
    expect(html).toContain('data-space-full'); // reste dans la page
    const bare = html.replace(/<!--[\s\S]*?-->/g, '');
    for (const tag of ['div', 'template', 'section']) {
      const open = bare.match(new RegExp(`<${tag}[\\s>]`, 'g'))?.length ?? 0;
      const close = bare.match(new RegExp(`</${tag}>`, 'g'))?.length ?? 0;
      expect(close, tag).toBe(open);
    }
  });

  it('gabarit principal lisible : moins de 1 000 lignes', () => {
    const lines = readFileSync(resolve(PAGES_DIR, 'seances.html'), 'utf8').split('\n').length;
    expect(lines).toBeLessThan(1000);
  });
});
