/**
 * tests/e2e/nutrition-reperes.spec.ts — Nutrition : le journal d'abord, réglages repliés.
 */
import { test, expect } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';
import { stored } from './support/stored';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 90_000 });

test('réglages et repères : repliés sous le journal, complets une fois ouverts', async ({
  page,
}) => {
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  // Invitation à installer (Safari) : elle recouvre le bas de l'écran, hors sujet ici.
  await page.evaluate(() =>
    localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now())),
  );
  await page.goto(`${BASE}/nutrition`);
  const fold = page.locator('#nutrition-reperes');
  const meals = fold.getByRole('group', { name: 'Repas par jour' });
  await expect(fold.locator('summary')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Journal du jour' })).toBeVisible();
  await expect(meals).toBeHidden();

  await fold.locator('summary').click();
  for (const name of ['Protéines réparties', 'Objectifs scientifiques', 'Répartition recommandée'])
    await expect(fold.getByRole('heading', { name })).toBeVisible();
  // Un réglage reste utilisable et conservé.
  await meals.getByRole('button', { name: '5', exact: true }).click();
  await expect(meals.getByRole('button', { name: '5', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Écrit juste après le toucher : recharger au même instant couperait l'écriture.
  await expect
    .poll(() => stored<{ mealsPerDay: number }>(page, 'kinetic:nutrition:prefs'))
    .toMatchObject({ mealsPerDay: 5 });
  await page.reload();
  await fold.locator('summary').click();
  await expect(meals.getByRole('button', { name: '5', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
