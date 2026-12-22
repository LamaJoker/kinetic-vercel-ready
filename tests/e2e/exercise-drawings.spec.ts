/**
 * tests/e2e/exercise-drawings.spec.ts — schémas des exercices dans une séance.
 *
 *   1. vignette du choix d'exercice : une seule pose, jamais les deux superposées ;
 *   2. fiche « Comment exécuter » : départ et arrivée en fondu alterné, bon exercice ;
 *   3. mouvement réduit : pose d'arrivée seule, immobile.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 90_000 });

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
}

/** Séance de la démo, exercice ajouté, fiche ouverte. */
async function openGuide(page: Page, id: string) {
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/seances`);
  await waitForApp(page);

  await page.getByRole('button', { name: /^Séance libre Commencer/ }).click();
  await page.locator('#f-seances-add').selectOption(id, { timeout: 10_000 });
  const thumb = page.locator('.k-ill-thumb');
  await expect(thumb.locator('g.k-fb')).toBeVisible();
  await expect(thumb.locator('g.k-fa')).toBeHidden();

  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await page
    .getByRole('button', { name: 'Voir comment exécuter cet exercice' })
    .filter({ visible: true })
    .last()
    .click();
  const guide = page.locator('.k-ill-frame .k-ill').filter({ visible: true });
  await expect(guide).toHaveCount(1);
  await expect(guide.locator('svg')).toBeVisible();
  await guide.scrollIntoViewIfNeeded();
  return guide;
}

const poses = (page: Page) =>
  page.evaluate(
    () =>
      document
        .getAnimations()
        .filter((a) => (a as CSSAnimation).animationName === 'k-pose' && a.playState === 'running')
        .length,
  );

test('schéma d’un exercice : vignette fixe, fiche en deux poses', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  const guide = await openGuide(page, 'tire_flip');
  await expect(guide.locator('svg title')).toHaveText('Retournement de pneu');
  await expect(guide).toHaveAttribute('role', 'img');
  await expect(guide).toHaveAttribute('aria-label', /^Schéma : .+/);
  expect(await poses(page)).toBe(2);
  expect(errors).toEqual([]);
});

test('mouvement réduit : pose d’arrivée seule, immobile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const guide = await openGuide(page, 'bike');
  await expect(guide.locator('g.k-fb')).toBeVisible();
  await expect(guide.locator('g.k-fa')).toBeHidden();
  expect(await poses(page)).toBe(0);
});
