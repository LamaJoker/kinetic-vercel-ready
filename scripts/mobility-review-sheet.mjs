/**
 * Génère la fiche de relecture du contenu Mobilité (docs/mobilite-relecture/) depuis le
 * contenu réel de l'application (@kinetic/core, construit). Usage :
 *   pnpm mobility:review-sheet
 * tests/domain/mobility-review.domain.test.ts échoue si la fiche n'est plus à jour.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  mobilityReviewSheetCsv,
  mobilityReviewSheetMarkdown,
  mobilityReviewSheetRows,
} from '../packages/core/dist/index.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'docs', 'mobilite-relecture');
mkdirSync(dir, { recursive: true });
const rows = mobilityReviewSheetRows();
writeFileSync(join(dir, 'fiche-relecture.csv'), mobilityReviewSheetCsv(rows));
writeFileSync(join(dir, 'fiche-relecture.md'), mobilityReviewSheetMarkdown(rows));
console.log(`Fiche de relecture : ${rows.length} éléments → docs/mobilite-relecture/`);
