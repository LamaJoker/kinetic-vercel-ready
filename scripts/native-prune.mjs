/**
 * native-prune.mjs — retire de l'app installée les copies de index.html (records.html, …)
 * créées par spa-entrypoints.mjs. Elles ne servent qu'à Vercel (`cleanUrls`) : dans l'app,
 * Capacitor renvoie index.html pour toute adresse sans extension (~550 Ko en moins).
 *
 * Lancé par la CLI Capacitor après chaque copie du site (`capacitor:copy:after`,
 * apps/web/package.json). Seules les copies IDENTIQUES à index.html sont retirées.
 */
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const PUBLIC_DIRS = { android: 'android/app/src/main/assets/public', ios: 'ios/App/App/public' };

/** Copies de index.html dans `dir` (chemins relatifs). */
export function entryCopies(dir) {
  const index = readFileSync(join(dir, 'index.html'));
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.html'))
    .map((e) => relative(dir, join(e.parentPath, e.name)))
    .filter((f) => f !== 'index.html' && readFileSync(join(dir, f)).equals(index));
}

export function prune(dir) {
  const copies = entryCopies(dir);
  for (const f of copies) rmSync(join(dir, f));
  return copies;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const target = PUBLIC_DIRS[process.env.CAPACITOR_PLATFORM_NAME ?? ''];
  const dir = target && resolve(process.env.CAPACITOR_ROOT_DIR ?? '.', target);
  if (dir && existsSync(join(dir, 'index.html'))) {
    console.log(`[native-prune] ${prune(dir).length} copies de index.html retirées`);
  }
}
