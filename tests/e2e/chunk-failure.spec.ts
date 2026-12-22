/**
 * tests/e2e/chunk-failure.spec.ts — un fichier de l'app qui ne se charge pas (Safari en rate
 * parfois un, déploiement, réseau) ne fait pas disparaître l'écran utilisé ; l'app repart à
 * neuf au changement de page, et la page demandée s'ouvre.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

const BASE = 'http://localhost:3000';

test.use({ serviceWorkers: 'block' });
test.describe.configure({ timeout: 90_000 });

/** Repère perdu si la page est rechargée. */
const mark = (page: Page) =>
  page.evaluate(() => void ((window as Window & { __same?: boolean }).__same = true));
const isSame = (page: Page) =>
  page.evaluate(() => (window as Window & { __same?: boolean }).__same === true);

const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name });

async function openHome(page: Page): Promise<void> {
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  await expect(page.locator('#app-outlet h1').first()).toBeVisible();
}

test('page demandée dont un fichier a échoué : elle s’ouvre quand même', async ({ page }) => {
  let broken = true;
  let failures = 0;
  await page.route(/\/static\/chunks\/nutrition\.page-/, (route) => {
    if (!broken) return route.continue();
    failures++;
    return route.fulfill({ status: 503, body: 'Offline' });
  });
  await openHome(page);
  await expect.poll(() => failures).toBeGreaterThan(0); // préchargement raté
  broken = false;
  await tab(page, 'Nutrition').click();
  await expect(page.getByRole('heading', { name: 'Journal du jour' })).toBeVisible();
  await expect(page).toHaveURL(`${BASE}/nutrition`);
});

test('échec en arrière-plan : écran conservé, app à neuf au changement de page', async ({
  page,
}) => {
  await openHome(page);
  await mark(page);
  await page.evaluate(() => void window.dispatchEvent(new Event('vite:preloadError')));
  await page.waitForTimeout(1000);
  expect(await isSame(page)).toBe(true);

  await tab(page, 'Corps').click();
  await expect.poll(() => isSame(page).catch(() => true), { timeout: 15_000 }).toBe(false);
  await expect(page).toHaveURL(`${BASE}/bodyweight`);
  await expect(page.locator('#app-outlet h1').first()).toBeVisible();
});
