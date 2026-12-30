/**
 * Schémas d'exercices et de gestes de mobilité : ils remplacent le mannequin 3D sur un appareil
 * qui ne peut pas l'afficher. Tous dans un fichier, exercise-illustrations.json (généré par
 * scripts/generate-exercise-illustrations.mjs), téléchargé au premier affichage puis gardé en
 * mémoire. Rien dans le JS initial : ce module n'est importé que par la fiche d'un exercice et la
 * Mobilité.
 *
 * Le SVG est inséré dans la page (directive x-svg, liste fermée d'éléments)
 * pour que exercise-illustrations.css (.k-ill) lui applique les couleurs du thème.
 */
import './exercise-illustrations.css';
import drawingsUrl from './exercise-illustrations.json?url';

type Fetcher = (url: string) => Promise<Response>;

/** Formes à nombres : lettre de l'écriture courte → balise et attributs, dans l'ordre. */
const SHAPES: Readonly<Record<string, readonly string[]>> = {
  O: ['circle', 'cx', 'cy', 'r'],
  E: ['ellipse', 'cx', 'cy', 'rx', 'ry'],
  R: ['rect', 'x', 'y', 'width', 'height', 'rx'],
};

/**
 * « Titre;forme;forme… » → SVG. Une forme : sa classe et l'épaisseur de son trait, puis un tracé
 * (`b8 M…`), un cercle (`b O x y r`), une ellipse et son inclinaison (`m E x y rx ry 45`) ou un
 * rectangle (`g R x y l h r`). `{a`, `{b` : pose de départ, pose d'arrivée ; `{0.45` : opacité ;
 * `{translate(…)` : déplacement ; `}` ferme.
 */
export function drawIllustration(packed: string): string {
  const [title, ...shapes] = packed.split(';');
  const tags = shapes.map((shape) => {
    if (shape === '}') return '</g>';
    const inside = shape.slice(1);
    if (shape.startsWith('{')) {
      if (inside.length === 1) return `<g class="k-f${inside}">`;
      return `<g ${/^\d/.test(inside) ? 'opacity' : 'transform'}="${inside}">`;
    }
    const [, cls, width, letter = '', rest = ''] = /^([a-z]+)(\S*) (.)(.*)$/.exec(shape) ?? [];
    const line = width ? ` stroke-width="${width}"` : '';
    const [tag, ...names] = SHAPES[letter] ?? [];
    if (!tag) return `<path class="${cls}" d="${letter}${rest}"${line}/>`;
    const n = rest.split(' ');
    const turn = n[names.length];
    return `<${tag} class="${cls}"${names.map((name, i) => ` ${name}="${n[i]}"`).join('')}${line}${
      turn ? ` transform="rotate(${turn} ${n[0]} ${n[1]})"` : ''
    }/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="8.4"><title>${title}</title>${tags.join('')}</svg>`;
}

let drawings: Promise<Record<string, string>> | null = null;

/** SVG d'un schéma. Le fichier n'est lu qu'une fois ; un échec permet un nouvel essai. */
export async function loadIllustration(
  name: string,
  fetcher: Fetcher = (url) => fetch(url),
): Promise<string> {
  drawings ??= fetcher(drawingsUrl).then((res) => {
    // Page de repli du site (réécriture SPA) à la place d'un fichier disparu.
    if (!res.ok || /text\/html/i.test(res.headers.get('content-type') ?? ''))
      throw new Error('Schémas indisponibles');
    return res.json() as Promise<Record<string, string>>;
  });
  drawings.catch(() => (drawings = null));
  const packed = (await drawings)[name];
  if (!packed) throw new Error(`Schéma inconnu : ${name}`);
  return drawIllustration(packed);
}

/** Vide la mémoire (tests). */
export function clearIllustrationCache(): void {
  drawings = null;
}
