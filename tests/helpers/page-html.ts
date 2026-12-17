/**
 * Gabarit de page tel qu'il est servi : inclusions (`<!-- @include … -->`) résolues,
 * comme au build et en dev (apps/web/page-includes.ts). À utiliser dans les tests qui
 * lisent un gabarit, sinon ils ne verraient pas les blocs inclus.
 */
import { resolve } from 'node:path';
import { readPageHtml } from '../../apps/web/page-includes';

export const PAGES_DIR = resolve(__dirname, '../../apps/web/src/pages');

/** `name` : fichier de `apps/web/src/pages` (ex. « seances.html »). */
export function pageHtml(name: string): string {
  return readPageHtml(resolve(PAGES_DIR, name));
}
