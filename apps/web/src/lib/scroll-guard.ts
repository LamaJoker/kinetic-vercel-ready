/**
 * Défilements fiables quand la page bouge encore.
 *
 * 1. Le routeur remet la nouvelle page en haut pendant un moment calme (requestIdleCallback,
 *    jusqu'à 300 ms après l'affichage, davantage sur un téléphone chargé). Si la personne a
 *    déjà touché l'écran entre-temps (« + Mesures » tapé dès l'arrivée), ce retour en haut
 *    annulait son geste : `userActedSince()` permet au routeur de s'en abstenir.
 * 2. Un défilement doux calcule sa cible au départ ; si du contenu au-dessus finit de se
 *    charger pendant qu'il roule (courbes, cartes), il s'arrête à côté. Depuis Safari 27, une
 *    hauteur qui change au-dessus l'arrête net : « Modifier » une pesée ne montrait plus le
 *    formulaire. `bringIntoView()` part une fois la page redessinée, puis `revealAfterScroll()`
 *    vérifie à la fin et amène l'élément à l'écran sans animation si besoin.
 * 3. « Retour » rouvre la page à la hauteur quittée : `pageFilling()` dit jusqu'à quand la
 *    tenir, le temps que ses cartes soient toutes arrivées.
 * 4. Un bouton touché en bas de l'écran ouvre sa section sous la barre du bas, et l'appui paraît
 *    sans effet ; ou une autre section se referme plus haut, et la page saute ailleurs :
 *    `revealOpened()` garde le bouton sous le doigt, et montre ce qu'il vient d'ouvrir.
 *
 * Cause observée : tests/e2e/mensurations-history.spec.ts échouait par intermittence
 * (champ « Cou » focalisé mais hors de l'écran) pour ces deux raisons.
 */
import { prefersReducedMotion } from './nav-motion';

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

/** Page complète : sa hauteur ne change plus pendant ce temps ET ce nombre d'images. */
const SETTLED_MS = 1000;
const SETTLED_FRAMES = 10;
/** Attente au plus d'une page qui se remplit encore, ou trop courte pour la place à retrouver. */
const FILLING_MS = 6000;

/**
 * Page rouverte là où on l'avait laissée : ses cartes arrivent après l'affichage, et chacune
 * décale ce qui est dessous. La fonction renvoyée, appelée à chaque image, dit s'il faut encore
 * tenir la place. Compter depuis l'affichage ne suffit pas : sur un téléphone lent, une carte
 * arrivée après la seconde décalait la page de toute sa hauteur.
 */
export function pageFilling(): (height: number, inPlace: boolean) => boolean {
  const start = now();
  let last = -1;
  let since = start;
  let frames = 0;
  return (height, inPlace) => {
    const t = now();
    if (height !== last) {
      last = height;
      since = t;
      frames = 0;
    } else frames++;
    const settled = inPlace && frames >= SETTLED_FRAMES && t - since >= SETTLED_MS;
    return !settled && t - start < FILLING_MS;
  };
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
 * à l'écran (contenu chargé au-dessus pendant le trajet), l'y amène sans animation, sauf si
 * la personne a repris la main entre-temps. Résout vrai si une correction a été nécessaire.
 */
export function revealAfterScroll(
  el: Element,
  opts: { win?: Window; settleMs?: number; block?: ScrollLogicalPosition } = {},
): Promise<boolean> {
  const win = opts.win ?? window;
  const settleMs = opts.settleMs ?? SCROLL_SETTLE_MS;
  const since = now();
  return new Promise((resolve) => {
    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (): void => {
      if (done) return;
      done = true;
      win.removeEventListener('scrollend', finish);
      if (timer !== null) clearTimeout(timer);
      if (!el.isConnected || userActedSince(since) || isInViewport(el, win.innerHeight)) {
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

/** Amène un élément à l'écran, en douceur si l'appareil anime, et vérifie à l'arrivée. */
export function glideTo(el: Element, block: ScrollLogicalPosition = 'start'): void {
  const smooth = !prefersReducedMotion();
  el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block });
  if (smooth) void revealAfterScroll(el, { block });
}

/**
 * Une fois la page redessinée. Alpine n'affiche une zone `x-show` (séance en cours, liste de
 * l'historique) qu'à l'image suivante ; masquée, elle ne défilerait pas et refuserait le focus.
 * D'où deux images.
 */
export function afterShow(cb: () => void): void {
  if (typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => requestAnimationFrame(cb));
}

/**
 * `glideTo` après un changement de la page (formulaire ouvert, liste filtrée…), sauf si la
 * personne a déjà touché autre chose : sur un téléphone chargé, deux images peuvent tarder.
 */
export function bringIntoView(id: string, block?: ScrollLogicalPosition): void {
  const since = now();
  afterShow(() => {
    const el = document.getElementById(id);
    if (el && !userActedSince(since)) glideTo(el, block);
  });
}

/** Ce qui ouvre une section de la page : un repli, ou un bouton qui dit s'il est ouvert. */
const OPENERS = '#app-outlet :is(summary, [aria-expanded]:not([aria-haspopup]))';
/** Barres posées en bas de l'écran : onglets, séance en cours, minuteur de repos. */
const BOTTOM_BARS = '.k-tabbar, .k-session-banner, .k-rest-capsule';

/**
 * Section ouverte par le bouton touché : s'il n'en paraît presque rien au-dessus de la barre du bas,
 * la page monte juste assez pour la lire, le bouton restant à l'écran. Une feuille défile à part, et un
 * formulaire qui s'ouvre amène lui-même son premier champ (`bringIntoView`, après celui-ci).
 * Liste où une seule ligne reste ouverte : la précédente se referme plus haut, et le bouton filerait
 * hors de l'écran ; il est remis sous le doigt avant que cela se voie.
 */
export function revealOpened(ev: Event): void {
  const button = (ev.target as Element).closest?.(OPENERS);
  if (!button || button.closest('.k-sheet, .k-stage')) return;
  const fold = button.matches('summary') ? button.closest('details') : null;
  const since = now();
  const { top } = button.getBoundingClientRect();
  let spot = top + scrollY; // place dans la page : un défilement ne la change pas
  const hold = (): void => {
    const at = button.getBoundingClientRect();
    if (!at.height) return; // bouton retiré par son propre appui : plus rien à tenir
    const next = at.top + scrollY;
    if (next < spot - 2 && !userActedSince(since)) window.scrollBy(0, at.top - top);
    spot = next;
  };
  const resized = new ResizeObserver(hold); // appelé avant que l'image soit montrée
  resized.observe(button.closest('#app-outlet')!);
  afterShow(() => {
    resized.disconnect();
    hold();
    const opened = fold ? fold.open : button.getAttribute('aria-expanded') === 'true';
    const at = button.getBoundingClientRect();
    // Bouton descendu : ce qui s'est ouvert est au-dessus de lui, donc à l'écran.
    if (!opened || Math.abs(at.top - top) > 2 || userActedSince(since)) return;
    const section =
      fold ??
      document.getElementById(button.getAttribute('aria-controls') ?? '') ??
      button.parentElement!.closest('.k-item, .k-card, .k-hero, .k-list, section, #app-outlet')!;
    const box = section.getBoundingClientRect();
    const bars = [...document.querySelectorAll(BOTTOM_BARS)];
    const tops = bars.map((bar) => bar.getBoundingClientRect().top || innerHeight);
    const floor = Math.min(innerHeight, ...tops);
    const little = innerHeight / 5;
    const by = Math.min(box.bottom + 16 - floor, at.top - little);
    if (by <= 0 || box.bottom <= floor || floor - Math.max(at.bottom, box.top) >= little) return;
    window.scrollBy({ top: by, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  });
}
