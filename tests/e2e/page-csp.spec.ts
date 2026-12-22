/**
 * Liste de serveurs inscrite dans la page (apps/web/csp.ts), la seule protection de ce type
 * dans l'app installée : aucun écran ne doit la heurter, et un serveur inconnu est refusé.
 */
import { expect, test, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

const ROUTES = [
  '/',
  '/seances',
  '/vitalite',
  '/nutrition',
  '/profile',
  '/progression',
  '/records',
  '/bodyweight',
  '/mensurations',
  '/achievements',
  '/programs',
  '/plates',
  '/program',
  '/bilan',
  '/nutrition-historique',
  '/mobilite',
  '/legal/confidentialite',
  '/login',
];

async function watchViolations(page: Page): Promise<string[]> {
  const seen: string[] = [];
  await page.exposeFunction('__cspSeen', (v: string) => void seen.push(v));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      const w = window as unknown as { __cspSeen: (v: string) => void };
      w.__cspSeen(`${location.pathname} : ${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  return seen;
}

test('tous les écrans restent dans la liste autorisée', async ({ page }) => {
  test.slow();
  const seen = await watchViolations(page);
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);
  for (const route of ROUTES) {
    await page.goto(route);
    await expect(page.locator('#app-outlet > *').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
  }
  expect(seen).toEqual([]);
});

test('un serveur inconnu est refusé, GitHub (nouvelle version) accepté', async ({ page }) => {
  const seen = await watchViolations(page);
  await page.route(/exemple\.test|api\.github\.com/, (r) =>
    r.fulfill({ json: {}, headers: { 'access-control-allow-origin': '*' } }),
  );
  await page.goto('/login');
  const reach = (url: string) =>
    page.evaluate(
      (u) =>
        fetch(u).then(
          () => 'reçu',
          () => 'refusé',
        ),
      url,
    );
  expect(await reach('https://exemple.test/vol')).toBe('refusé');
  expect(await reach('https://api.github.com/repos/LamaJoker/Kinetic/releases/latest')).toBe(
    'reçu',
  );
  expect(seen).toHaveLength(1);
  expect(seen[0]).toContain('connect-src');
});
