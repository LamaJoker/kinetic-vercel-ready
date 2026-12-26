/**
 * tests/e2e/data-safety.spec.ts — carte « Tes données » de l'accueil (v9.69.0).
 *
 *   1. sans compte, premier lancement il y a 40 jours et jamais d'export : la carte
 *      « Sauvegarde tes données » s'affiche ; « Sauvegarder » mène à Profil › Données ;
 *   2. « Plus tard » la masque, et elle reste masquée au rechargement ;
 *   3. export récent : pas de carte ;
 *   4. axe sans violation grave sur l'accueil avec la carte ;
 *   5. pendant la démo : la carte dit que tout est fictif et mène à la sortie, sans rappel de
 *      sauvegarde (ailleurs, la démo passe ici pour de vraies données).
 */
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import {
  clickDemoAndWaitForReload,
  DEMO_NOW,
  demoAsRealData,
  isIgnorablePageError,
} from './support/demo';

const BASE = 'http://localhost:3000';
const DAY = 86_400_000;

test.describe.configure({ timeout: 90_000 });

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(700);
}

/**
 * Données de la démo prises pour de vraies (`real`), premier lancement il y a 40 jours ;
 * `backupDaysAgo` : dernier export.
 */
async function loadDemo(page: Page, backupDaysAgo: number | null, real = true): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  const firstSeen = new Date(DEMO_NOW.getTime() - 40 * DAY).toISOString();
  const backup =
    backupDaysAgo === null
      ? null
      : new Date(DEMO_NOW.getTime() - backupDaysAgo * DAY).toISOString();
  await page.addInitScript(
    ([seen, last]) => {
      try {
        localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
        localStorage.setItem('kinetic:firstSeenAt', seen as string);
        if (last) localStorage.setItem('kinetic:backup:lastAt', last);
      } catch {
        /* noop */
      }
    },
    [firstSeen, backup],
  );
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  if (real) await demoAsRealData(page);
  await waitForApp(page);
  return errors;
}

test('sans export depuis 40 jours : carte de sauvegarde, vers Profil › Données', async ({
  page,
}) => {
  const errors = await loadDemo(page, null);
  const card = page.getByTestId('data-safety');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Sauvegarde tes données');
  await expect(card).toContainText('Aucune sauvegarde depuis 40 jours.');

  await card.getByRole('link', { name: 'Sauvegarder' }).click();
  await expect(page).toHaveURL(/\/profile\?vue=donnees$/);
  await expect(page.locator('[data-profile-focus="donnees"]')).toBeInViewport();
  expect(errors).toEqual([]);
});

test('« Plus tard » masque la carte, même après rechargement', async ({ page }) => {
  const errors = await loadDemo(page, 35);
  const card = page.getByTestId('data-safety');
  await expect(card).toContainText('Dernière sauvegarde il y a 35 jours.');
  await card.getByRole('button', { name: 'Plus tard' }).click();
  await expect(card).toHaveCount(0);

  await page.reload();
  await waitForApp(page);
  await expect(page.getByRole('region', { name: 'Séance du jour' })).toBeVisible();
  await expect(page.getByTestId('data-safety')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('export récent : pas de carte', async ({ page }) => {
  const errors = await loadDemo(page, 3);
  await expect(page.getByRole('region', { name: 'Séance du jour' })).toBeVisible();
  await expect(page.getByTestId('data-safety')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('axe sans violation grave sur l’accueil avec la carte', async ({ page }) => {
  await loadDemo(page, null);
  await expect(page.getByTestId('data-safety')).toBeVisible();
  const results = await new AxeBuilder({ page })
    .include('[data-testid="data-safety"]')
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(serious.map((v) => v.id)).toEqual([]);
});

test('pendant la démo : « tout est fictif », vers la sortie, sans rappel de sauvegarde', async ({
  page,
}) => {
  const errors = await loadDemo(page, null, false);
  const card = page.getByTestId('data-safety');
  await expect(card).toContainText('Tu explores la démo');
  await expect(card).toContainText('Ces séances et ces chiffres sont fictifs.');
  await expect(card).not.toContainText('Sauvegarde');
  await expect(card.getByRole('button', { name: 'Plus tard' })).toHaveCount(0);

  await card.getByRole('link', { name: 'Quitter la démo' }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(
    page.getByRole('button', { name: 'Effacer la démo et créer mon profil' }),
  ).toBeInViewport();
  expect(errors).toEqual([]);
});
