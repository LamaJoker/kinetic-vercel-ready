#!/usr/bin/env node
/**
 * Génère le mannequin 3D des fiches d'exercice, dans apps/web/src/lib/mannequin/ :
 *   body.bin    corps articulé (scripts/mannequin/body.mjs), une dizaine de secondes ;
 *   moves.json  mouvement de chaque exercice du catalogue, geste de mobilité et test d'amplitude
 *               (scripts/mannequin/moves/).
 *
 *   node scripts/generate-mannequin.mjs          les deux
 *   node scripts/generate-mannequin.mjs moves    les mouvements seulement
 *
 * Node 22.18 ou plus : les réglages lisent les calculs de l'app (pose.ts). Vérifié par
 * tests/unit/mannequin.test.ts.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MOBILITY_DRILLS, ROM_TESTS } from '../packages/core/src/domain/mobility-library.domain.ts';
import { buildBody } from './mannequin/body.mjs';
import { MOBILITY, MOVES, ROM, STILL } from './mannequin/moves.mjs';
import { pack } from './mannequin/pack.mjs';

export { MUSCLES } from './mannequin/sculpt.mjs';
export { SKELETON } from './mannequin/skeleton.mjs';

const path = (p) => new URL(`../apps/web/${p}`, import.meta.url);

const drills = MOBILITY_DRILLS.map(({ id, name, regions }) => ({ id, name, muscles: regions }));
/** Muscles d'un test : ceux du premier geste conseillé pour progresser. */
const worked = (test) => drills.find((d) => d.id === test.correctiveDrillIds[0]).muscles;
/** Ce que montre le mannequin : catalogue, gestes de mobilité, puis tests d'amplitude. */
export const SHOWN = [
  ...JSON.parse(readFileSync(path('public/exercises.v1.json'), 'utf8')),
  ...drills,
  ...ROM_TESTS.map((t) => ({ id: t.id, name: t.name, muscles: worked(t) })),
];

/** Contenu de moves.json. */
export const movesFile = () =>
  `${JSON.stringify(pack({ ...MOVES, ...MOBILITY, ...ROM }, SHOWN, STILL))}\n`;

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
