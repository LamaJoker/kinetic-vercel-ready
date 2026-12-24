/**
 * Les gabarits sont réécrits au build (compactHtml : commentaires, espaces, ordre des
 * attributs) : pour le navigateur, chaque page doit rester la même que son source.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { compactHtml, readPageHtml } from '../../apps/web/page-includes';

const DIR = resolve(__dirname, '../../apps/web/src/pages');

test('pages livrées identiques à leur source, balises, attributs et textes', async ({ page }) => {
  const pairs = readdirSync(DIR)
    .filter((f) => f.endsWith('.html'))
    .map((f) => {
      const source = readPageHtml(join(DIR, f));
      return { name: f, source, built: compactHtml(source) };
    });
  const shell = readFileSync(resolve(DIR, '../../index.html'), 'utf8');
  pairs.push({ name: 'index.html', source: shell, built: compactHtml(shell) });
  expect(pairs.length).toBeGreaterThan(26);
  const results = await page.evaluate((all) => {
    /** Une ligne par nœud ; attributs triés, suites d'espaces réduites (hors pre/textarea). */
    const describe = (html: string): { tags: number; text: string } => {
      const box = document.createElement('template');
      box.innerHTML = html;
      // Page de démarrage : document entier, avec <html>, <head> et <body>.
      const whole = /^<!doctype/i.test(html);
      const root = whole ? new DOMParser().parseFromString(html, 'text/html') : box.content;
      let tags = 0;
      const walk = (parent: Node): string => {
        let out = '';
        let text = '';
        const flush = () => {
          const el = parent instanceof Element ? parent : null;
          if (text) out += `«${el?.closest('pre, textarea') ? text : text.replace(/\s+/g, ' ')}»`;
          text = '';
        };
        for (const n of parent.childNodes) {
          if (n instanceof Text) text += n.data;
          if (!(n instanceof Element)) continue;
          flush();
          tags++;
          // Expression sur plusieurs lignes : seul le retrait des lignes est retiré.
          const attrs = [...n.attributes].map(
            (a) => `${a.name}=${JSON.stringify(a.value.replace(/\n\s+/g, '\n'))}`,
          );
          const inner = walk(n instanceof HTMLTemplateElement ? n.content : n);
          out += `\n<${n.namespaceURI} ${n.localName} ${attrs.sort().join(' ')}>${inner}</>`;
        }
        flush();
        return out;
      };
      return { text: walk(root), tags };
    };
    return all.map(({ name, source, built }) => {
      const a = describe(source);
      const b = describe(built);
      const at = [...a.text].findIndex((c, i) => c !== b.text[i]);
      const same = a.text === b.text;
      return { name, tags: a.tags, diff: same ? '' : b.text.slice(Math.max(0, at - 80), at + 80) };
    });
  }, pairs);
  expect(results.filter((r) => r.diff)).toEqual([]);
  expect(results.reduce((n, r) => n + r.tags, 0)).toBeGreaterThan(3000); // vraiment lu
});
