/**
 * Dessins de l'app (aliments, repas, emojis) : leurs tracés, générés par
 * scripts/generate-food-art.mjs et generate-emoji-art.mjs, deviennent ici un SVG en couleurs,
 * affiché par `x-svg` ou `x-emoji`.
 */

/** Couleur de chaque lettre ; `d`, `f` et `w` ombrent ou éclairent ce qu'elles recouvrent. */
const COLORS: Readonly<Record<string, string>> = {
  r: '#F2614F', // rouge
  p: '#E56A74', // viande
  k: '#FF9FA6', // rose
  m: '#C2508F', // betterave, vin
  o: '#FF9A45', // orange
  y: '#FFC94A', // jaune
  t: '#EDBE84', // blond
  a: '#DB9150', // doré
  b: '#B06F47', // brun
  h: '#8A563C', // brun foncé
  c: '#FFF0D9', // crème
  l: '#A9D66C', // vert clair
  g: '#5DBB6B', // vert
  n: '#3A9A66', // vert foncé
  u: '#6FB9F5', // bleu
  v: '#9B84F2', // violet
  s: '#AAB4D4', // métal
  e: '#40303A', // encre : yeux, museaux, touches noires
};
const VEIL: Readonly<Record<string, string>> = {
  d: 'fill="#000" fill-opacity=".16"',
  f: 'fill="#000" fill-opacity=".09"',
  w: 'fill="#fff" fill-opacity=".45"',
  q: 'fill="#CBD8FF" fill-opacity=".45"',
};

/** « O x y rx ry » → deux arcs ; « U », tracé dans l'autre sens, fait un trou. */
function rounds(path: string): string {
  return path.replace(/([OU])([^A-Za-z]+)/g, (_, kind: string, numbers: string) => {
    const [x = 0, y = 0, rx = 0, ry = rx] = (numbers.match(/\d*\.\d+|\d+/g) ?? []).map(Number);
    const half = `a${rx} ${ry} 0 1 ${kind === 'O' ? 0 : 1}`;
    return `M${x - rx} ${y}${half} ${2 * rx} 0${half} ${-2 * rx} 0z`;
  });
}

function shape(layer: string, swap: ReadonlyMap<string, string>): string {
  const [, letter = '', width = '', path = ''] = /^(.)([\d.]*)(.+)$/.exec(layer) ?? [];
  const color = swap.get(letter) ?? letter;
  const paint = VEIL[color] ?? `fill="${COLORS[color]}"`;
  const d = `<path d="${rounds(path)}" `;
  if (width)
    return `${d}${paint.replaceAll('fill', 'stroke')} fill="none" stroke-width="${width}"/>`;
  // Le crème se perdrait sur une carte blanche : un filet, dessous, le détache.
  const edge =
    color === 'c' ? `${d}stroke="#7A6A5A" stroke-opacity=".32" stroke-width="1.4"/>` : '';
  return `${edge}${d}${paint}/>`;
}

const NONE: ReadonlyMap<string, string> = new Map();

/** Calques séparés par « ; » → SVG. `swap` change des couleurs, `size` donne largeur et hauteur. */
export function artSvg(art: string, swap = NONE, size = ''): string {
  return `<svg viewBox="0 0 48 48"${size && ` width="${size}" height="${size}"`} stroke-linecap="round" stroke-linejoin="round">${art
    .split(';')
    .filter(Boolean)
    .map((layer) => shape(layer, swap))
    .join('')}</svg>`;
}
