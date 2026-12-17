/**
 * Inclusions dans les gabarits de pages (`src/pages/*.html`) : une ligne
 * `<!-- @include seances/parts/historique.html -->` est remplacée par le contenu du
 * fichier, chemin relatif au fichier qui l'inclut. Sert à découper les très gros
 * gabarits (seances.html) sans rien changer au HTML servi.
 *
 * Utilisé par vite.config.ts (build ET dev) et par les tests qui lisent les gabarits
 * (`tests/helpers/page-html.ts`) : tous voient la page complète.
 *
 * Une inclusion introuvable fait ÉCHOUER le build : `compactHtml` retire les
 * commentaires, un bloc oublié disparaîtrait sinon en silence.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const INCLUDE_RE = /^([ \t]*)<!--\s*@include\s+(\S+?)\s*-->[ \t]*$/gm;
const MAX_DEPTH = 4;

/** Fichiers inclus (chemins absolus) par `file`, inclusions imbriquées comprises. */
export function includedFiles(file: string, source = readFileSync(file, 'utf8')): string[] {
  const out: string[] = [];
  expand(source, file, 0, out, [file]);
  return out;
}

/** Gabarit `file` avec ses inclusions résolues. */
export function expandIncludes(source: string, file: string): string {
  return expand(source, file, 0, [], [file]);
}

/** Lit un gabarit de page et résout ses inclusions. */
export function readPageHtml(file: string): string {
  return expandIncludes(readFileSync(file, 'utf8'), file);
}

function expand(
  source: string,
  file: string,
  depth: number,
  seen: string[],
  stack: string[],
): string {
  if (depth > MAX_DEPTH) {
    throw new Error(`[page-includes] inclusions trop imbriquées : ${stack.join(' → ')}`);
  }
  return source.replace(INCLUDE_RE, (_line, indent: string, rel: string) => {
    const target = resolve(dirname(file), rel);
    if (stack.includes(target)) {
      throw new Error(`[page-includes] inclusion circulaire : ${[...stack, target].join(' → ')}`);
    }
    let text: string;
    try {
      text = readFileSync(target, 'utf8');
    } catch {
      throw new Error(`[page-includes] ${rel} introuvable (inclus par ${file})`);
    }
    seen.push(target);
    const body = expand(text, target, depth + 1, seen, [...stack, target]).replace(/\n+$/, '');
    // Indentation de la ligne d'inclusion conservée (lisibilité en dev).
    return body
      .split('\n')
      .map((l) => (l ? indent + l : l))
      .join('\n');
  });
}
