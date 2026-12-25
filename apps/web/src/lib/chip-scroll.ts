/**
 * Rangée de pastilles défilante — directive Alpine `x-chip-scroll`.
 *
 * Pour un contrôle segmenté trop chargé (5-6 choix : onglets Progression,
 * filtres Succès), le conteneur `.k-seg.k-seg-scroll` devient une rangée de
 * pastilles qui défile horizontalement (styles/finitions.css). La directive :
 *   - amène le choix actif ([aria-pressed|aria-selected="true"] ou .on) dans
 *     la zone visible — au chargement sans animation, puis en glissant doux à
 *     chaque changement (y compris programmatique : MutationObserver) ;
 *   - pose data-fade-start / data-fade-end selon qu'il reste du contenu à
 *     gauche / à droite, pour le fondu des bords (masque CSS).
 *
 * Aucune expression (`<div class="k-seg k-seg-scroll" x-chip-scroll>`).
 * Mouvement réduit : défilement immédiat.
 */

import { prefersReducedMotion } from './nav-motion';

/** Marge laissée autour du choix actif quand on le ramène à l'écran (px). */
export const CHIP_SCROLL_MARGIN = 24;

/**
 * Position de défilement qui rend l'élément [itemLeft, itemLeft+itemWidth]
 * visible avec une marge, en bougeant le moins possible (comme iOS). Toutes
 * les mesures sont relatives au début du contenu défilant.
 */
export function chipScrollTarget(
  viewport: number,
  contentWidth: number,
  scrollLeft: number,
  itemLeft: number,
  itemWidth: number,
  margin: number = CHIP_SCROLL_MARGIN,
): number {
  const max = Math.max(0, contentWidth - viewport);
  let next = scrollLeft;
  if (itemLeft - margin < scrollLeft) next = itemLeft - margin;
  else if (itemLeft + itemWidth + margin > scrollLeft + viewport)
    next = itemLeft + itemWidth + margin - viewport;
  return Math.round(Math.min(max, Math.max(0, next)));
}

/** Fondus des bords : contenu caché à gauche / à droite (tolérance 2 px). */
export function chipFades(
  viewport: number,
  contentWidth: number,
  scrollLeft: number,
): { start: boolean; end: boolean } {
  return {
    start: scrollLeft > 2,
    end: scrollLeft + viewport < contentWidth - 2,
  };
}

const ACTIVE_SELECTOR = ":scope > :is(.on, [aria-pressed='true'], [aria-selected='true'])";

type Write = () => void;

/** Rangées à mettre à jour à la prochaine image : mesure de chacune, qui rend ses écritures. */
const pending = new Map<HTMLElement, () => Write>();
let scheduled = false;

/**
 * Toutes les mesures d'abord, toutes les écritures ensuite : mêlées, chaque rangée obligeait
 * le navigateur à recalculer la mise en page entière (Séances et Mobilité en ont plusieurs).
 */
function queue(el: HTMLElement, measure: () => Write): void {
  pending.set(el, measure);
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    const measures = [...pending.values()];
    pending.clear();
    for (const write of measures.map((m) => m())) write();
  });
}

/** Branche la rangée ; renvoie la fonction de nettoyage. */
export function bindChipScroll(el: HTMLElement): () => void {
  const measureFades = (left = el.scrollLeft): Write => {
    const f = chipFades(el.clientWidth, el.scrollWidth, left);
    return () => {
      el.toggleAttribute('data-fade-start', f.start);
      el.toggleAttribute('data-fade-end', f.end);
    };
  };

  // Choix actif déjà ramené à l'écran une fois. Tant que non : la rangée était
  // cachée (x-show, largeur nulle) et sera révélée dès qu'elle prend une taille.
  let revealed = false;
  const measureReveal = (smooth: boolean): Write => {
    const active = el.querySelector<HTMLElement>(ACTIVE_SELECTOR);
    if (!active || el.clientWidth === 0) return measureFades();
    revealed = true;
    // offsetLeft des pastilles relatif au conteneur : il doit être positionné.
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    const target = chipScrollTarget(
      el.clientWidth,
      el.scrollWidth,
      el.scrollLeft,
      active.offsetLeft, // repère : le conteneur (positionné), indépendant du défilement
      active.offsetWidth,
    );
    if (target === Math.round(el.scrollLeft)) return measureFades();
    const behavior: ScrollBehavior = smooth && !prefersReducedMotion() ? 'smooth' : 'auto';
    // Glissement doux : les fondus suivent l'événement `scroll`.
    const fades = measureFades(behavior === 'auto' ? target : el.scrollLeft);
    return () => {
      if (typeof el.scrollTo === 'function') el.scrollTo({ left: target, behavior });
      else el.scrollLeft = target;
      fades();
    };
  };

  queue(el, () => measureReveal(false));
  const mo = new MutationObserver(() => queue(el, () => measureReveal(revealed)));
  mo.observe(el, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-pressed', 'aria-selected', 'class'],
  });
  // Rangée affichée après coup (ex. /progression?tab=compare : onglets cachés tant
  // que les séances ne sont pas chargées) : l'onglet actif est amené à l'écran.
  const onResize = (): void => {
    if (!pending.has(el)) queue(el, () => (revealed ? measureFades() : measureReveal(false)));
  };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;
  ro?.observe(el);
  const onScroll = (): void => measureFades()();
  el.addEventListener('scroll', onScroll, { passive: true });

  return () => {
    pending.delete(el);
    mo.disconnect();
    ro?.disconnect();
    el.removeEventListener('scroll', onScroll);
  };
}

interface AlpineDirectiveHost {
  directive(
    name: string,
    cb: (el: Element, binding: unknown, utils: { cleanup: (fn: () => void) => void }) => void,
  ): void;
}

export function registerChipScrollDirective(Alpine: AlpineDirectiveHost): void {
  Alpine.directive('chip-scroll', (el, _binding, { cleanup }) => {
    cleanup(bindChipScroll(el as HTMLElement));
  });
}
