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

/** Clique « Voir la démo » (page d'onboarding affichée) et attend la page rechargée. */
export async function clickDemoAndWaitForReload(page: Page): Promise<void> {
  await Promise.all([
    page.waitForEvent('load', { timeout: 15_000 }),
    page.getByRole('button', { name: 'Voir la démo' }).click(),
  ]);
  await page.waitForURL(`${BASE}/`, { timeout: 15_000 });
}
