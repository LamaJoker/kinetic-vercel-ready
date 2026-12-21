/**
 * tests/e2e/overlay-back.spec.ts — le retour ferme ce qui est ouvert par-dessus la page.
 *
 * Avant : retour avec « Ajouter un aliment » ouvert = départ vers l'écran précédent et
 * saisie perdue. Joué aussi sur WebKit (Safari).
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 90_000 });

async function openNutritionFromHome(page: Page): Promise<void> {
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/`);
  await page.locator('a[href="/nutrition"]:visible').first().click();
  await expect(page).toHaveURL(`${BASE}/nutrition`);
  await expect(
    page.getByRole('button', { name: 'Ajouter un aliment au repas Matin' }),
  ).toBeVisible();
}

test('retour : ferme la feuille, puis seulement quitte la page', async ({ page }) => {
  await openNutritionFromHome(page);
  const add = page.getByRole('button', { name: 'Ajouter un aliment au repas Matin' });
  const sheet = page.getByRole('dialog');

  // Deux fois de suite : le premier retour ne doit pas dérégler l'historique.
  for (let i = 0; i < 2; i++) {
    await add.click();
    await expect(sheet).toBeVisible();
    await page.evaluate(() => window.history.back());
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(`${BASE}/nutrition`);
    await expect(add).toBeVisible();
  }

  await page.evaluate(() => window.history.back());
  await expect(page).toHaveURL(`${BASE}/`);
  await expect(add).toHaveCount(0);

  // Suivant : la page revient normalement.
  await page.evaluate(() => window.history.forward());
  await expect(page).toHaveURL(`${BASE}/nutrition`);
  await expect(add).toBeVisible();
});
