/**
 * iOS 15 est la version minimale de l'app (IPHONEOS_DEPLOYMENT_TARGET) et son moteur ne connaît
 * pas « (?<= » ni « (?<! » (il a fallu attendre 16.4) : une seule de ces expressions est une
 * erreur de syntaxe pour tout le lot de code, donc une page qui ne s'ouvre plus.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');

it('le code livré n’a aucune expression régulière illisible par iOS 15', () => {
  const files = ['apps/web/src', 'packages/core/src', 'packages/adapter-web/src'].flatMap((dir) =>
    readdirSync(resolve(ROOT, dir), { recursive: true })
      .map((f) => `${dir}/${String(f)}`)
      .filter((f) => f.endsWith('.ts')),
  );
  expect(files.length).toBeGreaterThan(200);
  const bad = files.filter((f) => /\(\?<[=!]/.test(readFileSync(resolve(ROOT, f), 'utf8')));
  expect(bad).toEqual([]);
});
