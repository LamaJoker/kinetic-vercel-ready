#!/usr/bin/env node
/**
 * scripts/bundle-why.mjs — d'où vient le poids du JS ?
 *
 * Utilisation : pnpm size:why [nombre]   (40 par défaut)
 *
 * Lit apps/web/dist/bundle-why.json (build avec KINETIC_BUNDLE_WHY=1, plugin
 * `bundleWhyReport` de apps/web/vite.config.ts) et classe les fichiers sources par poids
 * gzip estimé : la taille gzip de chaque lot répartie au prorata de la taille minifiée de
 * ses modules. Une estimation, pas une mesure au fichier près, mais l'ordre est fiable :
 * c'est par le haut de la liste qu'il faut chercher des économies quand un budget de
 * scripts/check-bundle-size.mjs approche.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST = join(process.cwd(), 'apps', 'web', 'dist');
const top = Number(process.argv[2]) || 40;

/** Chemin lisible : relatif au dépôt, ou au paquet pour node_modules. */
export function shortName(id) {
  const clean = id.replace(/\0/g, '').replace(/\?.*$/, '');
  const nm = clean.lastIndexOf('node_modules/');
  if (nm >= 0) return clean.slice(nm).replace(/\.pnpm\/[^/]+\/node_modules\//, '');
  const repo = clean.indexOf('/apps/') >= 0 ? clean.indexOf('/apps/') : clean.indexOf('/packages/');
  return repo >= 0 ? clean.slice(repo + 1) : clean;
}

/** Poids gzip estimé par fichier source, trié du plus lourd au plus léger. */
export function attribute(chunks, gzipOf) {
  const total = new Map();
  for (const chunk of chunks) {
    const gz = gzipOf(chunk.file);
    const sum = Object.values(chunk.modules).reduce((a, b) => a + b, 0);
    if (!sum || !gz) continue;
    for (const [id, len] of Object.entries(chunk.modules)) {
      const key = shortName(id);
      total.set(key, (total.get(key) ?? 0) + (len / sum) * gz);
    }
  }
  return [...total.entries()].sort((a, b) => b[1] - a[1]);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let chunks;
  try {
    chunks = JSON.parse(readFileSync(join(DIST, 'bundle-why.json'), 'utf8'));
  } catch {
    console.error('dist/bundle-why.json absent : lancer « pnpm size:why ».');
    process.exit(1);
  }
  const gzipOf = (file) => {
    try {
      return gzipSync(readFileSync(join(DIST, file))).length;
    } catch {
      return 0;
    }
  };
  const rows = attribute(chunks, gzipOf);
  const all = rows.reduce((a, [, v]) => a + v, 0);
  console.log(`Poids gzip estimé par fichier source (total ${(all / 1024).toFixed(1)} KiB)\n`);
  for (const [name, bytes] of rows.slice(0, top)) {
    const pct = ((bytes / all) * 100).toFixed(1).padStart(5);
    console.log(`${(bytes / 1024).toFixed(1).padStart(7)} KiB ${pct} %  ${name}`);
  }
}
