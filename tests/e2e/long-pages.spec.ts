/**
 * Pages longues tenues courtes, avec un an de données de démo : Succès (7,4 écrans avant),
 * Mensurations (4,1) et « Tout Kinetic » (3,6). Le détail reste à une touche.
 */
import { expect, test, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

const screens = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollHeight / window.innerHeight);

test('Succès, Mensurations et Tout Kinetic : longueur bornée, détail à la demande', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);

  await page.goto('/achievements');
  const all = page.getByRole('button', { name: /^Tout afficher \(\d+\)$/ });
  await expect(all).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Défis', exact: true })).toBeVisible();
  // Les badges à portée d'abord : leur barre de progression est affichée.
  await expect(page.locator('.k-medal-progress').first()).toBeVisible();
  expect(await screens(page)).toBeLessThan(3.8);
  await all.click();
  await expect.poll(() => page.locator('.k-medal-lock').count()).toBeGreaterThan(30);
  await expect(all).toBeHidden();

  await page.goto('/mensurations');
  const tiles = page.getByRole('heading', { name: 'Toutes les mesures' });
  const fat = page.getByRole('heading', { name: 'Masse grasse estimée' });
  await expect(fat).toBeVisible();
  await expect(page.getByText(/^\d+ entrées$/)).toBeVisible();
  expect((await tiles.boundingBox())!.y).toBeLessThan((await fat.boundingBox())!.y);
  expect(await screens(page)).toBeLessThan(3.6);

  await page.goto('/explorer');
  await expect(page.getByText(/^\d+ fonctionnalités$/)).toBeVisible();
  expect(await screens(page)).toBeLessThan(1.5);
});
