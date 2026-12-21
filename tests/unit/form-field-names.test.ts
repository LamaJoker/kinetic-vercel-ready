/**
 * Chaque champ de formulaire des gabarits a un `id` ou un `name`.
 *
 * Sans l'un ni l'autre, Chrome signale « A form field element should have an id or name
 * attribute » (panneau Problèmes, compté par Lighthouse « Bonnes pratiques ») et le
 * remplissage automatique fonctionne mal. 54 champs étaient concernés (v9.84.0).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const SRC = join(ROOT, 'apps', 'web', 'src');

function htmlFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return htmlFiles(p);
    return p.endsWith('.html') ? [p] : [];
  });
}

const FIELD = /<(input|select|textarea)\b([^>]*?)\/?>/gs;
const ID_OR_NAME = /(?<![\w-])(?::|x-bind:)?(?:id|name)\s*=/;

describe('champs de formulaire nommés', () => {
  const files = [...htmlFiles(SRC), join(ROOT, 'apps', 'web', 'index.html')];

  it('les gabarits sont bien trouvés', () => {
    expect(files.length).toBeGreaterThan(30);
  });

  it('aucun input / select / textarea sans id ni name', () => {
    const missing: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(FIELD)) {
        const attrs = m[2] ?? '';
        if (/type="hidden"/.test(attrs) || ID_OR_NAME.test(attrs)) continue;
        const line = src.slice(0, m.index).split('\n').length;
        missing.push(`${relative(ROOT, file)}:${line} <${m[1]}>`);
      }
    }
    expect(missing).toEqual([]);
  });
});
