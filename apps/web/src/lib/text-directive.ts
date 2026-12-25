import { glueSpaces } from './typography';

/**
 * x-text, comme celui d'Alpine, sauf trois points :
 *
 *   - un texte inchangé n'est pas réécrit. Un minuteur relit tous ses textes cinq fois par
 *     seconde, et chaque écriture refaisait la mise en page pour rien ;
 *   - un texte qui change est modifié sur place, son nœud reste. Safari oublie un clic de souris
 *     quand le texte du bouton est remplacé entre l'appui et le relâchement : « Suivant »
 *     restait sans effet pendant une routine guidée ;
 *   - ni ponctuation ni unité seule en début de ligne (typography.ts).
 */
interface AlpineLike {
  directive(
    name: string,
    cb: (
      el: Element,
      binding: { expression: string },
      utils: {
        effect: (fn: () => void) => void;
        evaluateLater: (expr: string) => (cb: (value: unknown) => void) => void;
      },
    ) => void,
  ): unknown;
  mutateDom(cb: () => void): void;
}

const TEXT_NODE = 3;

export function registerTextDirective(Alpine: AlpineLike): void {
  Alpine.directive('text', (el, { expression }, { effect, evaluateLater }) => {
    const read = evaluateLater(expression);
    // Grand chiffre d'une tuile : s'il manque de place, l'unité passe dessous sans déborder.
    const glue = el.classList.contains('k-stat') ? String : glueSpaces;
    let last: string | null = null;
    effect(() => {
      read((value) => {
        const next = value === null || value === undefined ? '' : glue(String(value));
        // Les deux : x-count anime ce même texte, une valeur neuve doit lui parvenir même si
        // l'écran affiche déjà ces chiffres.
        if (next === last && el.textContent === next) return;
        last = next;
        const node = el.firstChild;
        if (node?.nodeType === TEXT_NODE && node === el.lastChild) node.nodeValue = next;
        else
          Alpine.mutateDom(() => {
            el.textContent = next;
          });
      });
    });
  });
}
