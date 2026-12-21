/**
 * tests/e2e/profile-views.spec.ts — Profil rangé en trois vues : Moi | Réglages | Données.
 *
 * Avant : une seule page de près de cinq écrans, réglages, compte et données mélangés.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 90_000 });

const view = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Vue du profil' }).getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) =>
  page.locator('#app-outlet').getByRole('heading', { name, exact: true });

test('chaque vue montre ses rubriques ; retour et onglet gardent un repère clair', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/profile`);
  await expect(view(page, 'Moi')).toHaveAttribute('aria-pressed', 'true');
  await expect(heading(page, 'Ton objectif')).toBeVisible();
  await expect(heading(page, 'Préférences')).toBeHidden();
  await expect(heading(page, 'Compte')).toBeHidden();

  await view(page, 'Données').click();
  await expect(heading(page, 'Compte')).toBeVisible();
  await expect(heading(page, 'Données')).toBeVisible();
  await expect(heading(page, 'Ton objectif')).toBeHidden();

  await view(page, 'Réglages').click();
  await expect(page).toHaveURL(`${BASE}/profile?vue=reglages`);
  await expect(heading(page, 'Préférences')).toBeVisible();
  await expect(heading(page, 'Compte')).toBeHidden();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  // « Personnaliser » ouvre l'accueil ; le retour ramène aux réglages, pas à « Moi ».
  await page.locator('[data-profile-home-cards]').click();
  await expect(page).toHaveURL(new RegExp(`^${BASE}/(\\?|$)`));
  await expect(heading(page, 'Préférences')).toHaveCount(0);
  const sheet = page.getByRole('dialog', { name: /Personnaliser l.accueil/ });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(`${BASE}/profile?vue=reglages`);
  await expect(heading(page, 'Préférences')).toBeVisible();

  // L'onglet Profil de la barre : toujours « Moi ».
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Profil' })
    .click();
  await expect(page).toHaveURL(`${BASE}/profile`);
  await expect(heading(page, 'Ton objectif')).toBeVisible();
});
