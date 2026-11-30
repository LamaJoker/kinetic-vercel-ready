/**
 * Appui maintenu = répétition accélérée — directive Alpine `x-hold`.
 *
 *   <button type="button" x-hold="bumpWeight(1)" aria-label="Augmenter la charge">+</button>
 *
 * - Toucher bref : UNE exécution, au relâcher — même si le doigt a un peu
 *   bougé (tolérance HOLD_MOVE_CANCEL_PX). Un défilement qui commence sur le
 *   bouton n'incrémente rien : le doigt part loin, ou le navigateur annule le
 *   pointeur (pointercancel).
 * - Appui maintenu : première exécution après HOLD_DELAY_MS, puis répétitions
 *   de plus en plus rapprochées (holdInterval), jusqu'au relâcher.
 * - Le `click` qui suit un geste au pointeur est absorbé (pas de double
 *   incrément) ; un `click` seul (clavier Entrée / Espace, VoiceOver, ou un
 *   toucher dont iOS a perdu les évènements pointeur) exécute une fois.
 * - La vibration reste à la charge de l'expression (bumpWeight, bumpReps… font
 *   déjà hapticLight ; l'anti-rafale de haptics.ts limite les répétitions).
 *
 * Correctif iOS (toucher bref sans effet) : le garde-fou « relâcher hors du
 * bouton » écoutait `pointerup` sur la fenêtre en phase de CAPTURE, donc AVANT
 * le bouton : il annulait le geste et le relâcher du bouton n'exécutait rien.
 * Seul l'appui long (≥ HOLD_DELAY_MS) modifiait la valeur. La fenêtre écoute
 * désormais en phase de bouillonnement, après le bouton.
 *
 * Chargé à la demande (stub dans lazy-directives.ts).
 */

export const HOLD_DELAY_MS = 380;
export const HOLD_FIRST_INTERVAL_MS = 170;
export const HOLD_MIN_INTERVAL_MS = 45;
/**
 * Tolérance de mouvement d'un toucher : un pouce posé sur un bouton bouge
 * souvent de 5 à 10 px. Au-delà, c'est un défilement (iOS l'annule lui-même).
 */
export const HOLD_MOVE_CANCEL_PX = 16;
/** Fenêtre pendant laquelle le `click` qui suit un geste au pointeur est absorbé. */
export const HOLD_CLICK_SWALLOW_MS = 800;
/** Garde-fou : jamais plus de N répétitions pour un même appui (≈ 10 s). */
export const HOLD_MAX_REPEATS = 220;

/** Intervalle avant la répétition n° `n` (0, 1, 2…) : accélère puis plafonne. */
export function holdInterval(n: number): number {
  return Math.max(HOLD_MIN_INTERVAL_MS, Math.round(HOLD_FIRST_INTERVAL_MS * Math.pow(0.86, n)));
}

const now = (): number => Date.now();

/**
 * Branche l'appui maintenu sur `el` ; `step` exécute une fois l'expression.
 * Retourne la fonction de nettoyage.
 */
export function bindHoldRepeat(el: HTMLElement, step: () => void): () => void {
  let pointerId: number | null = null;
  let pointerType = '';
  let timer: ReturnType<typeof setTimeout> | null = null;
  let repeats = 0;
  let startX = 0;
  let startY = 0;
  /** Jusqu'à quand le `click` suivant appartient au geste déjà traité. */
  let swallowClickUntil = 0;

  const stopTimer = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  // Garde-fous : le relâcher peut se perdre (doigt levé hors du bouton sans
  // capture, bouton retiré ou désactivé par le rendu, app mise en arrière-plan).
  const abort = (): void => {
    stopTimer();
    if (pointerId !== null) swallowClickUntil = now() + HOLD_CLICK_SWALLOW_MS;
    pointerId = null;
    el.classList.remove('is-holding');
    unwatch();
  };
  // Phase de bouillonnement : le bouton traite son propre relâcher d'abord ;
  // la fenêtre ne voit ici qu'un relâcher survenu ailleurs (ou non transmis).
  const onWindowUp = (e: PointerEvent): void => {
    if (e.pointerId === pointerId) abort();
  };
  const onHidden = (): void => {
    if (doc && doc.visibilityState !== 'visible') abort();
  };
  const win = typeof window === 'undefined' ? null : window;
  const doc = typeof document === 'undefined' ? null : document;
  const watch = (): void => {
    win?.addEventListener('pointerup', onWindowUp);
    win?.addEventListener('pointercancel', onWindowUp);
    win?.addEventListener('blur', abort);
    doc?.addEventListener('visibilitychange', onHidden);
  };
  function unwatch(): void {
    win?.removeEventListener('pointerup', onWindowUp);
    win?.removeEventListener('pointercancel', onWindowUp);
    win?.removeEventListener('blur', abort);
    doc?.removeEventListener('visibilitychange', onHidden);
  }

  const tick = (): void => {
    if (
      el.isConnected === false ||
      (el as HTMLButtonElement).disabled ||
      repeats >= HOLD_MAX_REPEATS
    ) {
      abort();
      return;
    }
    repeats++;
    step();
    timer = setTimeout(tick, holdInterval(repeats - 1));
  };

  const onDown = (e: PointerEvent): void => {
    if (pointerId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((el as HTMLButtonElement).disabled) return;
    pointerId = e.pointerId;
    pointerType = e.pointerType;
    startX = e.clientX;
    startY = e.clientY;
    repeats = 0;
    swallowClickUntil = 0;
    el.classList.add('is-holding');
    timer = setTimeout(tick, HOLD_DELAY_MS);
    watch();
  };

  const finish = (e: PointerEvent, commit: boolean): void => {
    if (e.pointerId !== pointerId) return;
    pointerId = null;
    // Toucher bref (la répétition n'avait pas commencé) : une exécution.
    const tap = repeats === 0;
    stopTimer();
    unwatch();
    el.classList.remove('is-holding');
    // Le clic éventuel qui suit appartient à ce geste (exécuté, répété ou annulé).
    swallowClickUntil = now() + HOLD_CLICK_SWALLOW_MS;
    if (commit && tap) step();
  };

  const onUp = (e: PointerEvent): void => finish(e, true);
  const onCancel = (e: PointerEvent): void => finish(e, false);
  // Souris / stylet : quitter le bouton annule. Au doigt, seule la distance
  // compte (WebKit iOS peut émettre pointerleave pour un doigt resté dessus).
  const onLeave = (e: PointerEvent): void => {
    if (pointerType !== 'touch') finish(e, false);
  };
  const onMove = (e: PointerEvent): void => {
    if (e.pointerId !== pointerId) return;
    if (
      Math.abs(e.clientX - startX) > HOLD_MOVE_CANCEL_PX ||
      Math.abs(e.clientY - startY) > HOLD_MOVE_CANCEL_PX
    )
      finish(e, false);
  };
  const onClick = (e: MouseEvent): void => {
    // Clic alors que le relâcher n'est jamais arrivé (perdu par la WebView) :
    // le geste s'achève ici, comme un toucher bref s'il n'a pas encore répété.
    if (pointerId !== null) {
      const tap = repeats === 0;
      abort();
      swallowClickUntil = 0;
      if (tap) step();
      return;
    }
    // detail = 0 : clic clavier, jamais issu du geste précédent.
    const fromGesture = e.detail !== 0 && now() <= swallowClickUntil;
    swallowClickUntil = 0;
    if (fromGesture) return;
    // Clavier, lecteur d'écran, ou toucher dont les évènements pointeur ont été perdus.
    if (!(el as HTMLButtonElement).disabled) step();
  };
  const onContextMenu = (e: Event): void => e.preventDefault(); // appui long iOS/Android

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onCancel);
  el.addEventListener('pointerleave', onLeave);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('click', onClick);
  el.addEventListener('contextmenu', onContextMenu);

  return () => {
    abort();
    el.removeEventListener('pointerdown', onDown);
    el.removeEventListener('pointerup', onUp);
    el.removeEventListener('pointercancel', onCancel);
    el.removeEventListener('pointerleave', onLeave);
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('click', onClick);
    el.removeEventListener('contextmenu', onContextMenu);
  };
}
