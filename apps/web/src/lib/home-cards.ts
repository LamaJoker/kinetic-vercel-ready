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
import { readDevice, writeDevice } from './device-store';

export function getHiddenHomeCards(): HomeCardId[] {
  return parseHiddenHomeCards(readDevice(STORAGE_KEYS.HOME_HIDDEN_CARDS));
}

export function applyHiddenHomeCards(hidden: readonly HomeCardId[]): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-home-hide', hiddenHomeCardsAttr(hidden));
}

/** Masque / affiche une carte, enregistre et applique ; renvoie la nouvelle liste. */
export function toggleHomeCard(id: HomeCardId | string): HomeCardId[] {
  const next = toggleHiddenHomeCard(getHiddenHomeCards(), id);
  writeDevice(STORAGE_KEYS.HOME_HIDDEN_CARDS, JSON.stringify(next));
  applyHiddenHomeCards(next);
  return next;
}

/**
 * Haut de l'accueil (séance du jour, bilan) : sa place, celle de la dernière fois, est prise avant
 * que les données soient lues. Sinon la carte, en arrivant, poussait le reste sous le doigt.
 */
export function homeTopPlace(): string {
  const height = readDevice(STORAGE_KEYS.HOME_TOP);
  return `min-height: ${height ? `${height}px` : '23.875rem'}`;
}

export function keepHomeTop(height: number): void {
  writeDevice(STORAGE_KEYS.HOME_TOP, String(height));
}

export function initHomeCards(): void {
  applyHiddenHomeCards(getHiddenHomeCards());
}
