/** Schémas d'exercices et de mobilité, tels que l'app les affiche. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drawIllustration } from '../../apps/web/src/lib/exercise-illustrations';

/** exercise-illustrations.json, tel que livré. */
export const PACKED_DRAWINGS = readFileSync(
  resolve(__dirname, '../../apps/web/src/lib/exercise-illustrations.json'),
  'utf8',
);

/** Nom du schéma → SVG inséré dans la page. */
export const DRAWINGS = Object.fromEntries(
  Object.entries(JSON.parse(PACKED_DRAWINGS) as Record<string, string>).map(([name, packed]) => [
    name,
    drawIllustration(packed),
  ]),
);
