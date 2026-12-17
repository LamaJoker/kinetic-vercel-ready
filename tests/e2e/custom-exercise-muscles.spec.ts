/**
 * tests/e2e/custom-exercise-muscles.spec.ts — Mes exercices : un muscle principal
 * (choix unique) et des muscles secondaires (choix multiple, cochés « ✓ »).
 *
 * Démo chargée → /exercices → nouvel exercice (Pectoraux + Épaules et Triceps) →
 * résumé « Pectoraux (+ Épaules, Triceps) · Barre », gardé après rechargement →
 * Modifier : Triceps devient principal (il quitte les secondaires).
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');
test.describe.configure({ timeout: 60_000 });

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(700);
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${BASE}${path}`);
  await waitForApp(page);
}

test('exercice perso : muscle principal et secondaires', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await open(page, '/onboarding');
  await clickDemoAndWaitForReload(page);

  await open(page, '/exercices');
  await page.getByRole('button', { name: 'Nouvel exercice' }).click();
  await page.locator('#ex-name').fill('Développé convergent');

  const primary = page.getByRole('group', { name: 'Muscle principal' });
  const secondary = page.getByRole('group', { name: 'Muscles secondaires' });
  await primary.getByRole('button', { name: 'Pectoraux', exact: true }).click();
  await expect(primary.getByRole('button', { name: 'Pectoraux', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Le principal n'est pas proposé en secondaire.
  await expect(secondary.getByRole('button', { name: 'Pectoraux', exact: true })).toHaveCount(0);
  await secondary.getByRole('button', { name: 'Triceps', exact: true }).click();
  await secondary.getByRole('button', { name: 'Épaules', exact: true }).click();
  const triceps = secondary.getByRole('button', { name: 'Triceps', exact: true });
  await expect(triceps).toHaveAttribute('aria-pressed', 'true');
  await expect(triceps).toContainText('✓');
  await expect(page.getByText('comptent pour une demi-série')).toBeVisible();

  // Contraste mesuré une fois les transitions des puces terminées : en plein fondu du
  // bouton tout juste coché, axe lisait une couleur intermédiaire (échec desktop).
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
  );
  const a11y = await new AxeBuilder({ page }).include('#app-outlet').analyze();
  expect(a11y.violations.map((v) => v.id)).toEqual([]);

  await page.getByRole('button', { name: 'Barre', exact: true }).click();
  await page.getByRole('button', { name: 'Enregistrer l’exercice' }).click();
  const card = page.locator('.k-card').filter({ hasText: 'Développé convergent' });
  await expect(card).toContainText('Pectoraux (+ Épaules, Triceps) · Barre');

  await page.reload();
  await waitForApp(page);
  await expect(card).toContainText('Pectoraux (+ Épaules, Triceps) · Barre');

  // Triceps devient principal : il quitte les secondaires, Pectoraux redevient proposé.
  await card.getByRole('button', { name: 'Modifier' }).click();
  await expect(secondary.getByRole('button', { name: 'Triceps', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await primary.getByRole('button', { name: 'Triceps', exact: true }).click();
  await expect(secondary.getByRole('button', { name: 'Triceps', exact: true })).toHaveCount(0);
  await expect(secondary.getByRole('button', { name: 'Pectoraux', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.getByRole('button', { name: 'Enregistrer l’exercice' }).click();
  await expect(card).toContainText('Triceps (+ Épaules) · Barre');

  // Limite de 5 secondaires : message visible juste sous la rangée, pas près du bouton.
  await card.getByRole('button', { name: 'Modifier' }).click();
  for (const m of ['Pectoraux', 'Biceps', 'Trapèzes', 'Abdos'])
    await secondary.getByRole('button', { name: m, exact: true }).click();
  await secondary.getByRole('button', { name: 'Lombaires', exact: true }).click();
  const limit = page.getByRole('alert').filter({ hasText: 'Au plus 5 muscles secondaires.' });
  await expect(limit).toBeVisible();
  await expect(limit).toBeInViewport();
  await expect(secondary.getByRole('button', { name: 'Lombaires', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  expect(errors).toEqual([]);
});
