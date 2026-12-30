/**
 * Schéma SVG → écriture courte, une ligne par schéma dans exercise-illustrations.json : les mêmes
 * balises, répétées six mille fois, pesaient deux fois plus que les tracés. L'app les remet à
 * l'affichage (drawIllustration, apps/web/src/lib/exercise-illustrations.ts, qui dit le format).
 */
const NUMBER = '(-?[\\d.]+)';
const attributes = (names) => names.map((name) => ` ${name}="${NUMBER}"`).join('');
const WIDTH = `(?: stroke-width="${NUMBER}")?`;

/** Chaque forme que dessine le kit, et ses nombres après sa lettre. */
const SHAPES = [
  [new RegExp(`^<path class="(\\w+)" d="([^"]*)"${WIDTH}/>$`), (d, width) => [width, d]],
  [
    new RegExp(`^<circle class="(\\w+)"${attributes(['cx', 'cy', 'r'])}${WIDTH}/>$`),
    (cx, cy, r, width) => [width, `O${cx} ${cy} ${r}`],
  ],
  [
    new RegExp(
      `^<ellipse class="(\\w+)"${attributes(['cx', 'cy', 'rx', 'ry'])}(?: transform="rotate\\(${NUMBER} \\2 \\3\\)")?/>$`,
    ),
    (cx, cy, rx, ry, turn) => ['', `E${[cx, cy, rx, ry, turn].filter(Boolean).join(' ')}`],
  ],
  [
    new RegExp(`^<rect class="(\\w+)"${attributes(['x', 'y', 'width', 'height', 'rx'])}/>$`),
    (...numbers) => ['', `R${numbers.join(' ')}`],
  ],
];

function packTag(tag) {
  if (tag === '</g>') return '}';
  const group = /^<g (?:class="k-f([ab])"|opacity="([\d.]+)"|transform="([^"]+)")>$/.exec(tag);
  if (group) return `{${group[1] ?? group[2] ?? group[3]}`;
  for (const [form, write] of SHAPES) {
    const found = form.exec(tag);
    if (!found) continue;
    const [width = '', drawn] = write(...found.slice(2));
    return `${found[1]}${width} ${drawn}`;
  }
  throw new Error(`Forme inconnue de l'écriture courte : ${tag}`);
}

/** @param {string} svg schéma du kit */
export function packDrawing(svg) {
  const [, title, body] = /^<svg [^>]*><title>([^<;]*)<\/title>(.*)<\/svg>$/.exec(svg) ?? [];
  if (!title || !body) throw new Error(`Schéma illisible : ${svg.slice(0, 80)}`);
  return [title, ...(body.match(/<[^>]*>/g) ?? []).map(packTag)].join(';');
}
