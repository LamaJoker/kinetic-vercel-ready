/**
 * tests/e2e/dom-budget.spec.ts — taille du DOM des pages principales, données de démo.
 *
 * Chaque élément construit coûte au rendu Alpine, même caché. Séances construisait le
 * détail de chaque séance de l'historique (x-show) : 6 500 éléments dont 5 700 cachés,
 * ~1 s de blocage à chaque visite sur un téléphone moyen. Progression construisait ses six
 * onglets : 2 250 éléments, 0,4 s. Détails et onglets sont désormais construits à
 * l'ouverture (x-if). Budgets ≈ 1,6 × la mesure actuelle : une régression nette échoue.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

const BASE = 'http://localhost:3000';

/** Mesure (v9.83.0, démo) → budget. */
const BUDGETS: Record<string, number> = {
  '/': 900, // 523
  '/seances': 2300, // 1 422 (avant : 6 528)
  '/progression': 800, // 471 (avant : 2 245)
  '/nutrition': 1000, // 625
  '/vitalite': 850, // 510
  '/profile': 1100, // 683
  '/mobilite': 1150, // 700
  '/mensurations': 1300, // 815
  '/achievements': 1800, // 1 132
  '/nutrition-historique': 2100, // 1 304
};

async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(800);
}

test.skip(({ browserName }) => browserName !== 'chromium', 'Mesure faite sur Chromium.');

test('pages principales : DOM sous le budget, rien de lourd construit pour rien', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto(`${BASE}/onboarding`);
  await settle(page);
  await clickDemoAndWaitForReload(page);
  await settle(page);
  const over: string[] = [];
  for (const [path, budget] of Object.entries(BUDGETS)) {
    await page.goto(`${BASE}${path}`);
    await settle(page);
    const n = await page.evaluate(() => document.querySelectorAll('#app-outlet *').length);
    if (n > budget) over.push(`${path} : ${n} éléments (budget ${budget})`);
  }
  expect(over).toEqual([]);
});

test('Séances : le détail d’une séance n’est construit qu’à l’ouverture', async ({ page }) => {
  await page.goto(`${BASE}/onboarding`);
  await settle(page);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/seances`);
  await settle(page);
  const row = page.locator('[id^="history-"]').first();
  const toggle = row.locator('> button[aria-expanded]');
  const size = () => row.evaluate((el) => el.querySelectorAll('*').length);
  const closed = await size();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(row.locator('.k-enter')).toBeVisible();
  expect(await size()).toBeGreaterThan(closed + 20);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(size).toBe(closed);
});

test('Progression : seul l’onglet affiché est construit', async ({ page }) => {
  await page.goto(`${BASE}/onboarding`);
  await settle(page);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/progression`);
  await settle(page);
  const tabs = ['Volume', 'Records', 'Muscles', 'Activité', 'Comparer', 'Force'];
  for (const name of tabs) {
    const button = page
      .getByRole('group', { name: 'Onglets de progression' })
      .getByRole('button', { name, exact: true });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    // Un seul bloc d'onglet dans la page (les autres ne sont pas construits).
    await expect(page.locator('#app-outlet .k-fade')).toHaveCount(1);
  }
});
