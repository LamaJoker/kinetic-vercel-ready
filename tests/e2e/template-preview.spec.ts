/**
 * tests/e2e/template-preview.spec.ts — aperçu de la prochaine séance (v9.75.0).
 *
 * Avec la démo (8 semaines de PPL) : depuis « Modèles », l'œil d'un modèle ouvre
 * une feuille qui montre, exercice par exercice, la cible proposée par le coach
 * et la référence de la dernière fois, plus l'échéance de la semaine allégée.
 * « Commencer cette séance » lance le modèle ; Échap referme sans rien lancer.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(700);
}

async function openPreview(page: Page): Promise<string[]> {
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
  await page.getByRole('button', { name: /^Modèles/ }).click();
  await expect(page.getByRole('heading', { name: 'Modèles', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Aperçu de la prochaine séance Poussée A' }).click();
  return errors;
}

test.describe('Aperçu de la prochaine séance', () => {
  test.describe.configure({ timeout: 60_000 });

  test('cibles par exercice, échéance de l’allègement, puis démarrage', async ({ page }) => {
    const errors = await openPreview(page);
    const dialog = page.getByRole('dialog', { name: 'Prochaine séance : Poussée A' });
    await expect(dialog).toBeVisible();
    const rows = dialog.getByTestId('preview-rows');
    await expect(rows.locator('li').first()).toBeVisible();
    await expect(rows).toContainText(/\d+(,\d+)?\skg\s×\s\d+/);
    await expect(rows).toContainText('Dernière fois :');
    await expect(dialog.getByTestId('preview-deload')).toContainText(/allégée/);

    const axe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);

    await dialog.getByRole('button', { name: 'Commencer cette séance' }).click();
    await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
    await expect(page.locator('#seances-current')).toBeFocused();
    expect(errors).toEqual([]);
  });

  test('Échap referme l’aperçu sans lancer de séance', async ({ page }) => {
    const errors = await openPreview(page);
    const dialog = page.getByRole('dialog', { name: 'Prochaine séance : Poussée A' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Séance en cours' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
