/**
 * Directive Alpine `x-emoji` : un emoji montré par un dessin de l'app, le même sur tous les
 * téléphones (lib/emoji/drawing.ts, chargé à la demande).
 *
 *   <span aria-hidden="true" x-emoji="tache.icon"></span>
 *
 * L'emoji reste la donnée : c'est lui qui est enregistré et envoyé aux amis. Sans dessin (emoji
 * tapé au clavier du téléphone), ou si le fichier manque, il s'affiche tel quel. La photo de profil
 * d'un ami, montrée à la place de son emoji, remplit le rond.
 */
import { isAvatarImage } from './avatar';
import { renderSvgMarkup, type AlpineLike } from './svg-directive';

type Draw = (emoji: string) => string;

/** Tant que les dessins ne sont pas là : la place, vide. */
const BLANK = '<svg viewBox="0 0 48 48" width="1.25em" height="1.25em"/>';
let draw: Draw | undefined;

function photo(src: string): HTMLImageElement {
  const img = document.createElement('img');
  img.className = 'w-full h-full rounded-full object-cover';
  img.alt = '';
  img.src = src;
  return img;
}

export function registerEmojiDirective(
  Alpine: AlpineLike,
  load: () => Promise<{ emojiDrawing: Draw }> = () => import('./emoji/drawing'),
  render: (markup: unknown) => unknown = renderSvgMarkup,
): void {
  Alpine.directive('emoji', (el, { expression }, { effect, evaluateLater }) => {
    const read = evaluateLater(expression);
    let shown: unknown;
    /** `svg` : son dessin ; '' s'il n'en a pas, l'emoji lui-même le remplace. */
    const show = (value: string, svg: string): void =>
      el.replaceChildren((svg && (render(svg) as Node | null)) || value);
    effect(() => {
      read((raw) => {
        const value = typeof raw === 'string' ? raw : '';
        if (value === shown) return;
        shown = value;
        if (isAvatarImage(value)) return el.replaceChildren(photo(value));
        if (draw || !value) return show(value, draw?.(value) ?? '');
        show(value, BLANK);
        void load()
          .then((art) => (draw = art.emojiDrawing))
          .catch(() => undefined)
          .then(() => {
            if (shown === value) show(value, draw?.(value) ?? '');
          });
      });
    });
  });
}
