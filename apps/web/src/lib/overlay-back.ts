/**
 * Retour (bouton ou geste Android, retour du navigateur) avec une superposition ouverte :
 * il ferme la superposition au lieu de quitter la page et de perdre la saisie.
 *
 * Chaque superposition se ferme par son propre code : le fond des feuilles réagit au
 * clic (`@click.self`), la visite guidée, le menu contextuel, la visionneuse de photos et
 * l'histoire du Bilan à Échap. Le lecteur de mobilité, plein écran mais sans fermeture,
 * n'est pas concerné : le retour y garde son comportement.
 */
const SHEET = '.k-backdrop';
const ESCAPABLE = '.k-tour:not(.is-leaving), .k-cm:not(.is-closing), [data-k-escape]';

/** Superposition visible la plus haute (menu et visite passent au-dessus des feuilles). */
function topOverlay(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  for (const selector of [ESCAPABLE, SHEET]) {
    const open = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(
      (n) => n.getClientRects().length > 0,
    );
    if (open.length > 0) return open[open.length - 1]!;
  }
  return null;
}

export function overlayIsOpen(): boolean {
  return topOverlay() !== null;
}

/** Demande la fermeture de la superposition du dessus. Faux si rien n'est ouvert. */
export function closeTopOverlay(): boolean {
  const top = topOverlay();
  if (!top) return false;
  if (top.matches(SHEET)) {
    top.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  } else {
    // Depuis <body> : atteint les écouteurs posés sur document comme sur window.
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  }
  return true;
}
