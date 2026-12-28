/**
 * Dessins des succès et des défis : les mêmes sur tous les téléphones, contrairement aux emojis.
 *
 * Les tracés sont générés (badge-art.ts et challenge-art.ts, par scripts/generate-medal-art.mjs) ;
 * ils deviennent ici un SVG d'une seule couleur, celle du texte, affiché par `x-svg`.
 */

/** Épaisseur du trait par genre ; sur un plein (f), il ne fait qu'arrondir les angles. */
const WIDTH: Readonly<Record<string, number>> = { f: 1.2, s: 3.2, b: 4.4, t: 2 };

/** Un tracé, « f » + chemin : la lettre dit le genre. */
function shape(layer: string, paint: string): string {
  const kind = layer.charAt(0).toLowerCase();
  const fill = kind === 'f' ? ` fill="${paint}" fill-rule="evenodd"` : '';
  return `<path d="${layer.slice(1)}" stroke="${paint}" stroke-width="${WIDTH[kind]}"${fill}/>`;
}

/**
 * SVG d'un dessin. `relief` : ombre nette sous le premier plan, pour une médaille gagnée. C'est
 * le même tracé décalé, pas un filtre CSS : 39 filtres sur la page Succès coûtaient trop cher.
 */
export function drawing(art: string | undefined, relief = false): string {
  if (!art) return '';
  const layers = art.split(';');
  const draw = (back: boolean, paint = 'currentColor'): string =>
    layers
      .filter((l) => l.charAt(0) < 'a' === back)
      .map((l) => shape(l, paint))
      .join('');
  const shadow = relief
    ? `<g opacity=".28" transform="translate(0 1.4)">${draw(false, '#000')}</g>`
    : '';
  return `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round"><g opacity=".58">${draw(true)}</g>${shadow}${draw(false)}</svg>`;
}
