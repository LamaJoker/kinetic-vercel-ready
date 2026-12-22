/**
 * App installée (APK simulé) : la carte « nouvelle version » de l'accueil mène au bon
 * fichier et se reporte ; sur le site, ni carte ni requête.
 */
import { expect, test, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

const API = 'https://api.github.com/**';
const APK = 'https://github.com/LamaJoker/Kinetic/releases/download/v99.0.0/kinetic-v99.0.0.apk';

async function openHome(page: Page, installed: boolean): Promise<() => number> {
  let asked = 0;
  await page.route(API, (route) => {
    asked++;
    return route.fulfill({
      json: { tag_name: 'v99.0.0', assets: [{ browser_download_url: APK }] },
    });
  });
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);
  if (installed)
    await page.addInitScript(() => {
      // `@capacitor/core` réécrit ces fonctions à son chargement : valeurs figées.
      const cap = {};
      Object.defineProperty(cap, 'isNativePlatform', { get: () => () => true, set() {} });
      Object.defineProperty(cap, 'getPlatform', { get: () => () => 'android', set() {} });
      Object.assign(window, { Capacitor: cap });
    });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Séance du jour' })).toBeVisible();
  return () => asked;
}

test('app installée : nouvelle version proposée, puis reportée', async ({ page, browserName }) => {
  // La CSP du site ne vaut pas dans l'app installée ; le serveur local ne l'applique pas.
  test.skip(browserName === 'webkit', 'APK : Android seulement');
  await openHome(page, true);
  const card = page.getByTestId('app-update');
  await expect(card).toContainText('Kinetic 99.0.0 est disponible');
  await expect(card.getByRole('link', { name: 'Télécharger' })).toHaveAttribute('href', APK);
  await card.getByRole('button', { name: 'Plus tard' }).click();
  await expect(card).toHaveCount(0);
  await page.goto('/profile');
  await expect(page.getByText(/^Kinetic \d+\.\d+\.\d+$/)).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Séance du jour' })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(card).toHaveCount(0);
});

test('site : ni carte ni requête', async ({ page }) => {
  const asked = await openHome(page, false);
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('app-update')).toHaveCount(0);
  expect(asked()).toBe(0);
});
