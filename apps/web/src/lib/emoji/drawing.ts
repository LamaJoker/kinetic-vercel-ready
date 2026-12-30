/**
 * Emojis dessinés par l'app : les mêmes sur tous les téléphones, là où chacun a les siens.
 * Tracés générés (emoji-art.ts, par scripts/generate-emoji-art.mjs), affichés par `x-emoji`.
 */
import { artSvg } from '../art-svg';
import { EMOJI_ART } from './emoji-art';

/** SVG d'un emoji, à la taille du texte qui l'entoure ; '' : pas de dessin. */
export function emojiDrawing(emoji: string): string {
  const art: unknown = EMOJI_ART[emoji.replaceAll('\uFE0F', '')];
  return typeof art === 'string' ? artSvg(art, undefined, '1.25em') : '';
}
