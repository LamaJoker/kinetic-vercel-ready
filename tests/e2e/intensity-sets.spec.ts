/**
 * tests/e2e/intensity-sets.spec.ts — techniques d'intensification (v9.38.0).
 *
 * Avec la démo, modèle « Poussée A » (1er exercice : Développé couché) :
 *   1. bouton « Technique » : la série suivante est notée rest-pause, sans repos
 *      automatique, avec la marque « RP » dans la liste ;
 *   2. la feuille de correction change la technique (rest-pause → aucune) ;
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

async function openDemo(page: Page): Promise<string[]> {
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
  return errors;
}

async function startPushA(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Modèles/ }).click();
  await expect(page.getByRole('heading', { name: 'Modèles', exact: true })).toBeVisible();
  await page
    .getByRole('button', { name: /^Poussée A/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
}

const repsInput = (page: Page) => page.locator('input[x-model\\.number="draft.reps"]').first();
const addSetButton = (page: Page) => page.getByRole('button', { name: '+ Série' }).first();

test('série rest-pause : saisie, marque « RP », sans repos, corrigée ensuite', async ({ page }) => {
  const errors = await openDemo(page);
  await startPushA(page);

  // Série normale : le repos démarre, on le passe.
  await addSetButton(page).click();
  const skip = page.getByRole('button', { name: 'Passer' });
  await expect(skip).toBeVisible();
  await skip.click();

  // « Technique » : dégressive puis rest-pause.
  const technique = page.getByRole('button', { name: /^Technique/ }).first();
  await technique.click();
  await expect(technique).toHaveText('Technique : dégressive ✓');
  await technique.click();
  await expect(technique).toHaveText('Technique : rest-pause ✓');
  await expect(technique).toHaveAttribute('aria-pressed', 'true');

  await repsInput(page).fill('3');
  await addSetButton(page).click();
  await page.waitForTimeout(400);
  await expect(page.getByRole('button', { name: 'Passer' })).toBeHidden();
  const tag = page.locator('span[x-text="intensityTag(s)"]').filter({ hasText: 'RP' });
  await expect(tag).toHaveCount(1);
  await expect(tag).toBeVisible();

  // Correction : rest-pause → aucune.
  await tag.click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  const sheetTechnique = sheet.getByRole('button', { name: /^Technique/ });
  await expect(sheetTechnique).toHaveText('Technique : rest-pause ✓');
  await sheetTechnique.click();
  await expect(sheetTechnique).toHaveText('Technique : aucune');
  await sheet.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(sheet).toBeHidden();
  await expect(
    page.locator('span[x-text="intensityTag(s)"]').filter({ hasText: 'RP' }),
  ).toHaveCount(0);

  expect(errors).toEqual([]);
});
