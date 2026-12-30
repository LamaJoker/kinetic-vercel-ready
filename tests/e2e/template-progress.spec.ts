/**
 * tests/e2e/template-progress.spec.ts — « Évolution » d'un modèle (v9.39.0).
 *
 * Avec la démo (8 semaines de PPL) :
 *   1. Historique filtré sur « Tirage B » : carte « Évolution · Tirage B » avec bilan,
 *      courbe et détail par exercice ; mesures Volume / RPE, période 3 mois ;
 *   2. « Tous » : la carte disparaît ;
 *   3. aucune erreur de page ni de CSP.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');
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

test('historique filtré sur un modèle : carte Évolution', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/seances`);
  await waitForApp(page);

  const filters = page.getByRole('group', { name: 'Filtrer par modèle' });
  await filters.getByRole('button', { name: /^Tirage B · \d+/ }).click();

  const card = page.locator('#template-progress');
  await expect(card).toBeVisible();
  await expect(card.getByRole('heading', { name: 'Évolution · Tirage B' })).toBeVisible();
  await expect(card.locator('p.k-stat')).toHaveText(/^[+−]?\d+(,\d)?\s%$/);
  await expect(card.locator('svg')).toHaveCount(1);
  await expect(
    card.getByRole('list', { name: 'Par exercice' }).locator('li').first(),
  ).toContainText('→');

  await card.getByRole('group', { name: 'Mesure' }).getByRole('button', { name: 'Volume' }).click();
  await expect(card.getByText(/^Volume \(kg\s×\sreps\)/)).toBeVisible();
  // Par exercice, la liste suit la mesure : tonnage en kg (retour bêta), reps totales
  // au poids du corps (Tractions).
  const perExercise = card.getByRole('list', { name: 'Par exercice' });
  await expect(
    perExercise.locator('li', { hasText: /\d\skg → [\d ]+\skg · [+−]?[\d,]+\s%/ }).first(),
  ).toBeVisible();
  await expect(perExercise.locator('li', { hasText: 'Tractions' })).toContainText(
    /\d+\sreps → \d+\sreps/,
  );
  await card.getByRole('group', { name: 'Mesure' }).getByRole('button', { name: 'RPE' }).click();
  await expect(card.locator('p.k-stat')).toHaveText(/^[+−]?\d+(,\d)?$|^—$/);
  const period = card
    .getByRole('group', { name: 'Période' })
    .getByRole('button', { name: '3 mois' });
  await period.click();
  await expect(period).toHaveAttribute('aria-pressed', 'true');

  if (info.project.name === 'mobile-chrome') {
    await card
      .getByRole('group', { name: 'Mesure' })
      .getByRole('button', { name: 'Force' })
      .click();
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: info.outputPath('template-progress.png') });
  }

  await filters.getByRole('button', { name: /^Tous · \d+/ }).click();
  await expect(card).toHaveCount(0);
  expect(errors).toEqual([]);
});
