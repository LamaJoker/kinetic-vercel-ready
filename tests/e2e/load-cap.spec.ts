/**
 * tests/e2e/load-cap.spec.ts — charge max disponible (v9.67.0).
 *
 * Démo, modèle « Poussée A », développé couché : dans « Pourquoi ? », « Je n'ai pas plus
 * lourd » fixe la charge max à la plus lourde déjà notée ; la proposition ne la dépasse
 * plus ; ± change d'un pas ; « Retirer » l'enlève ; gardée après rechargement ; axe.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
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

async function startPushA(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Modèles/ }).click();
  await expect(page.getByRole('heading', { name: 'Modèles', exact: true })).toBeVisible();
  await page
    .getByRole('button', { name: /^Poussée A/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
}

const why = (page: Page) => page.locator('details').filter({ hasText: 'Pourquoi ?' }).first();
const kgOf = (text: string): number =>
  Number((/Proposé\s:\s*([\d,]+)\skg/.exec(text)?.[1] ?? '0').replace(',', '.'));

test('charge max : plafond, ±, retrait, gardée après rechargement', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/seances`);
  await waitForApp(page);
  await startPushA(page);

  const panel = why(page);
  await panel.getByText('Pourquoi ?').click();
  await expect(panel.getByText('Charge max dispo : aucune')).toBeVisible();
  await panel.getByRole('button', { name: 'Je n’ai pas plus lourd' }).click();
  const label = panel.getByText(/^Charge max dispo\s: [\d,]+\skg$/);
  await expect(label).toBeVisible();
  const cap = Number(
    ((await label.textContent()) ?? '').replace(/\D+([\d,]+).*/, '$1').replace(',', '.'),
  );
  expect(cap).toBeGreaterThan(0);
  expect(kgOf((await panel.textContent()) ?? '')).toBeLessThanOrEqual(cap);

  await panel.getByRole('button', { name: 'Charge max : un pas de moins' }).click();
  await expect(panel.getByText(/^Charge max dispo\s: /)).not.toHaveText(
    `Charge max dispo : ${cap} kg`,
  );
  expect(kgOf((await panel.textContent()) ?? '')).toBeLessThan(cap);

  const axe = await new AxeBuilder({ page })
    .include('details[open]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);

  // Gardée après rechargement (séance en cours reprise).
  await page.reload();
  await waitForApp(page);
  const again = why(page);
  await again.getByText('Pourquoi ?').click();
  await expect(again.getByRole('button', { name: 'Retirer' })).toBeVisible();
  await again.getByRole('button', { name: 'Retirer' }).click();
  await expect(again.getByText('Charge max dispo : aucune')).toBeVisible();
  expect(errors).toEqual([]);
});
