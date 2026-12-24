#!/usr/bin/env node
/**
 * Génère le mannequin 3D des fiches d'exercice, dans apps/web/src/lib/mannequin/ :
 *   body.bin    corps articulé (scripts/mannequin/body.mjs), une dizaine de secondes ;
 *   moves.json  mouvement de chaque exercice du catalogue (scripts/mannequin/moves/).
 *
 *   node scripts/generate-mannequin.mjs          les deux
 *   node scripts/generate-mannequin.mjs moves    les mouvements seulement
 *
 * Node 22.18 ou plus : les réglages lisent les calculs de l'app (pose.ts). Vérifié par
 * tests/unit/mannequin.test.ts.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildBody } from './mannequin/body.mjs';
import { MOVES } from './mannequin/moves.mjs';
import { pack } from './mannequin/pack.mjs';

export { SKELETON } from './mannequin/skeleton.mjs';

const path = (p) => new URL(`../apps/web/${p}`, import.meta.url);

/** Contenu de moves.json : un mouvement par exercice du catalogue. */
export function movesFile() {
  const catalogue = JSON.parse(readFileSync(path('public/exercises.v1.json'), 'utf8'));
  return `${JSON.stringify(pack(MOVES, catalogue))}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const moves = movesFile();
  writeFileSync(path('src/lib/mannequin/moves.json'), moves);
  console.log(`moves.json : ${moves.length} octets`);
  if (process.argv[2] !== 'moves') {
    const { bytes } = buildBody();
    writeFileSync(path('src/lib/mannequin/body.bin'), bytes);
    console.log(`body.bin : ${bytes.length} octets`);
  }
}
