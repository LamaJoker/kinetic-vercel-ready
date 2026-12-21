/**
 * Défilements fiables quand la page bouge encore.
 *
 * 1. Le routeur remet la nouvelle page en haut pendant un moment calme (requestIdleCallback,
 *    jusqu'à 300 ms après l'affichage, davantage sur un téléphone chargé). Si la personne a
 *    déjà touché l'écran entre-temps (« + Mesures » tapé dès l'arrivée), ce retour en haut
 *    annulait son geste : `userActedSince()` permet au routeur de s'en abstenir.
 * 2. Un défilement doux calcule sa cible au départ ; si du contenu au-dessus finit de se
 *    charger pendant qu'il roule (courbes, cartes), il s'arrête à côté. `revealAfterScroll()`
 *    vérifie à la fin et amène l'élément à l'écran sans animation si besoin.
 *
 * Cause observée : tests/e2e/mensurations-history.spec.ts échouait par intermittence
 * (champ « Cou » focalisé mais hors de l'écran) pour ces deux raisons.
 */

let lastInteraction = Number.NEGATIVE_INFINITY;
let tracking = false;

const INTERACTION_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** Écoute (une seule fois) les gestes de la personne : toucher, clavier, molette. */
export function trackUserInteraction(target: Pick<Window, 'addEventListener'> = window): void {
  if (tracking) return;
  tracking = true;
  const mark = (): void => {
    lastInteraction = now();
  };
  for (const type of INTERACTION_EVENTS) {
    target.addEventListener(type, mark, { capture: true, passive: true });
  }
}

/** Vrai si la personne a touché l'écran (ou le clavier) après l'instant `since`. */
export function userActedSince(since: number): boolean {
  return lastInteraction > since;
}

/** Horloge partagée avec `userActedSince` (performance.now). */
export function interactionClock(): number {
  return now();
}

export function _resetScrollGuardForTesting(): void {
  lastInteraction = Number.NEGATIVE_INFINITY;
  tracking = false;
}

/** Élément visible, même partiellement, dans la fenêtre. */
export function isInViewport(el: Element, viewportHeight: number = window.innerHeight): boolean {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < viewportHeight && r.height >= 0;
}

/** Délai maximal d'un défilement doux (secours si `scrollend` n'existe pas, iOS < 18). */
const SCROLL_SETTLE_MS = 900;

/**
 * Après un `scrollIntoView` doux : à la fin du défilement, si l'élément n'est toujours pas
 * à l'écran (contenu chargé au-dessus pendant le trajet), l'y amène sans animation.
 * Résout vrai si une correction a été nécessaire.
 */
export function revealAfterScroll(
  el: Element,
  opts: { win?: Window; settleMs?: number; block?: ScrollLogicalPosition } = {},
): Promise<boolean> {
  const win = opts.win ?? window;
  const settleMs = opts.settleMs ?? SCROLL_SETTLE_MS;
  return new Promise((resolve) => {
    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (): void => {
      if (done) return;
      done = true;
      win.removeEventListener('scrollend', finish);
      if (timer !== null) clearTimeout(timer);
      if (!el.isConnected || isInViewport(el, win.innerHeight)) {
        resolve(false);
        return;
      }
      el.scrollIntoView({ block: opts.block ?? 'center', behavior: 'auto' });
      resolve(true);
    };
    win.addEventListener('scrollend', finish, { once: true });
    timer = setTimeout(finish, settleMs);
  });
}
