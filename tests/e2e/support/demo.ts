/**
 * tests/e2e/support/demo.ts — chargement de la démo, partagé par les specs.
 *
 * « Voir la démo » écrit les données puis recharge la page (`fullReload('/')` :
 * écritures attendues, bases fermées, `location.replace`). Attendre l'événement `load` de
 * ce rechargement avant toute navigation : sinon un `goto` peut être interrompu par lui
 * (« Navigation … is interrupted by another navigation to / », vu sous WebKit).
 */
import type { Page } from '@playwright/test';

const BASE = 'http://localhost:3000';

/**
 * Erreur de page sans rapport avec l'app : WebKit signale ainsi une requête annulée par
 * une navigation (catalogue d'exercices préchargé, puis rechargement de la page).
 */
export function isIgnorablePageError(message: string): boolean {
  return /due to access control checks/.test(message);
}

/**
 * « Maintenant » des parcours avec la démo : un mercredi à midi. La démo (8 semaines de
 * séances, repas, pesées) est générée par rapport au jour courant ; sans date fixe, un
 * parcours pouvait échouer seulement le vendredi, le lundi ou vers minuit.
 */
export const DEMO_NOW = new Date('2026-12-16T12:00:00');

/**
 * Clique « Voir la démo » (page d'onboarding affichée) et attend la page rechargée.
 * Horloge de la page installée à `DEMO_NOW` (le temps continue de s'écouler : minuteurs
 * et chronos fonctionnent) ; un parcours peut la régler ensuite (`page.clock`).
 * `ownClock` : le parcours a déjà installé SA propre horloge (ex. 23 h 59 pour minuit),
 * on ne la remplace pas.
 */
export async function clickDemoAndWaitForReload(
  page: Page,
  opts: { ownClock?: boolean } = {},
): Promise<void> {
  if (!opts.ownClock) await page.clock.install({ time: DEMO_NOW });
  await Promise.all([
    page.waitForEvent('load', { timeout: 15_000 }),
    page.getByRole('button', { name: 'Voir la démo' }).click(),
  ]);
  await page.waitForURL(`${BASE}/`, { timeout: 15_000 });
}
