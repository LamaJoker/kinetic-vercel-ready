/**
 * Cartes facultatives de l'accueil (core : home-cards.domain.ts).
 *
 * Masquage en CSS (styles.css) : <html data-home-hide="water muscles"> cache chaque
 * `[data-home-card]` listé, sans toucher à la logique des cartes (même principe que le
 * mode Simple / Avancé). Appliqué au démarrage, avant le premier affichage.
 */
import {
  STORAGE_KEYS,
  hiddenHomeCardsAttr,
  parseHiddenHomeCards,
  toggleHiddenHomeCard,
  type HomeCardId,
} from '@kinetic/core';

export function getHiddenHomeCards(): HomeCardId[] {
  try {
    return parseHiddenHomeCards(localStorage.getItem(STORAGE_KEYS.HOME_HIDDEN_CARDS));
  } catch {
    return [];
  }
}

export function applyHiddenHomeCards(hidden: readonly HomeCardId[]): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-home-hide', hiddenHomeCardsAttr(hidden));
}

/** Masque / affiche une carte, enregistre et applique ; renvoie la nouvelle liste. */
export function toggleHomeCard(id: HomeCardId | string): HomeCardId[] {
  const next = toggleHiddenHomeCard(getHiddenHomeCards(), id);
  try {
    localStorage.setItem(STORAGE_KEYS.HOME_HIDDEN_CARDS, JSON.stringify(next));
  } catch {
    /* stockage indisponible : appliqué pour cette session seulement */
  }
  applyHiddenHomeCards(next);
  return next;
}

export function initHomeCards(): void {
  applyHiddenHomeCards(getHiddenHomeCards());
}
