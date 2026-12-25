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
import { glueSpaces } from './src/lib/typography';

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

/**
 * Compacte au build le HTML des pages, embarqué dans les chunks JS via `?raw`
 * (cf. router.ts) : retire les commentaires et l'indentation. Environ 10 KiB
 * gzip de moins au total. Sûr : les espaces entre balises sont réduits par le
 * navigateur de toute façon, et le seul <pre> des pages est rempli par x-text.
 * Dans le texte, l'espace devant « : » ou « kg » devient insécable (lib/typography.ts).
 */
export function compactHtml(source: string): string {
  // Retrait répété jusqu'à stabilité : un commentaire imbriqué ou reformé par
  // un premier passage (« <!<!---->-- ») ne peut pas survivre.
  let html = source;
  let previous: string;
  do {
    previous = html;
    html = html.replace(/<!--[\s\S]*?-->/g, '');
  } while (html !== previous);
  html = html.replace(/\n[ \t]+/g, '\n').replace(/\n{2,}/g, '\n');
  // Sauts de ligne → espaces (−3 KiB gzip sur les gabarits : gzip retrouve mieux les
  // classes répétées sur une seule ligne). Identique pour le navigateur, SAUF dans une
  // valeur d'attribut (une expression Alpine sur plusieurs lignes peut compter sur le
  // saut de ligne comme fin d'instruction), <pre> et <textarea> : laissés tels quels.
  html = html.replace(/(<(pre|textarea)\b[\s\S]*?<\/\2>)|("[^"]*")|\n/g, (m, keep, _t, attr) =>
    keep || attr ? m : ' ',
  );
  return html
    .replace(TAG_RE, tidyTag)
    .replace(NOT_TEXT_RE, (m, markup) => (markup ? m : glueSpaces(m)));
}

/** Balises et blocs laissés tels quels (groupe 1), ou texte entre deux balises. */
const NOT_TEXT_RE =
  /(<(pre|textarea|script|style)\b[\s\S]*?<\/\2>|<[^>"]*(?:"[^"]*"[^>"]*)*>)|[^<]+/g;

const ATTR = String.raw`[^\s"'=<>/]+(?:="[^"]*")?`;
const TAG_RE = new RegExp(String.raw`<([a-z][\w-]*)((?:\s+${ATTR})+)\s*(/?)>`, 'gi');

/**
 * Balise réécrite sans espace inutile, `class` en premier : le même élément pour le
 * navigateur, mais gzip retrouve mieux les débuts de balise répétés (~1 KiB de moins).
 */
function tidyTag(_tag: string, name: string, attributes: string, close: string): string {
  const list = attributes.match(new RegExp(ATTR, 'g')) ?? [];
  const isClass = (a: string) => a.startsWith('class=');
  const sorted = [...list.filter(isClass), ...list.filter((a) => !isClass(a))];
  return `<${[name, ...sorted].join(' ')}${close}>`;
}
