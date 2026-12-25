/**
 * tests/e2e/muscle-map.spec.ts — Carte des muscles, sur le mannequin 3D.
 *
 *   1. Progression › Muscles : de face et de dos ; toucher un muscle ouvre son détail, à côté du
 *      corps rien ; « Récupération » change les couleurs ;
 *   2. accueil : l'aperçu est dessiné et mène au détail ; bilan : le muscle le plus travaillé ;
 *   3. thème clair : les couleurs suivent, sans recharger la page ;
 *   4. appareil sans 3D : la silhouette à plat, qui se touche aussi.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';
import { expectFigure, picture, refuse3d } from './support/figure';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 90_000 });

/** Une page de la démo ; erreurs de page et de CSP collectées. */
async function openDemo(page: Page, path: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.goto(`${BASE}/onboarding`);
  await ready(page);
  await clickDemoAndWaitForReload(page);
  await show(page, path);
  return errors;
}
async function show(page: Page, path: string): Promise<void> {
  await page.goto(`${BASE}/${path}`);
  await ready(page);
}
async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

const map = (page: Page) => page.getByRole('region', { name: 'Carte des muscles' });
/** Touche la carte à cette place, en parts de sa largeur et de sa hauteur. */
async function touch(body: Locator, x: number, y: number): Promise<void> {
  const { width, height } = (await body.boundingBox())!;
  await body.click({ position: { x: width * x, y: height * y } });
}

test('Progression : toucher un muscle, de face ou de dos, ouvre son détail', async ({ page }) => {
  const errors = await openDemo(page, 'progression?tab=muscles');
  const card = map(page);
  const body = card.getByRole('img', { name: /^Carte des muscles sur 7 jours\. Plus travaillés/ });
  await expectFigure(body);
  const detail = card.getByRole('status');
  await expect(detail).toHaveCount(0);
  const { print } = await picture(body);

  await touch(body, 0.2, 0.24);
  await expect(detail).toContainText('Pectoraux');
  // Les autres muscles s'effacent : l'image a changé.
  await expect.poll(async () => (await picture(body)).print).not.toBe(print);
  await touch(body, 0.72, 0.61);
  await expect(detail).toContainText('Ischios');
  await touch(body, 0.5, 0.05); // entre les deux têtes
  await expect(detail).toContainText('Ischios');
  await touch(body, 0.72, 0.61);
  await expect(detail).toHaveCount(0);
  await expect.poll(async () => (await picture(body)).print).toBe(print);

  await card.getByRole('button', { name: 'Récupération' }).click();
  const recovery = card.getByRole('img', { name: /^Carte de récupération des muscles/ });
  await expect.poll(async () => (await picture(recovery)).print).not.toBe(print);
  await expect(card.getByText('Récupéré', { exact: true })).toBeVisible();
  await touch(recovery, 0.15, 0.57);
  await expect(detail).toContainText('Quadriceps');
  expect(errors).toEqual([]);
});

test('accueil et bilan : le corps est dessiné ; de l’accueil, il mène au détail', async ({
  page,
}) => {
  const errors = await openDemo(page, '');
  const card = page.locator('[data-home-card="muscles"]');
  await card.scrollIntoViewIfNeeded();
  await expectFigure(card.locator('canvas'));
  await card.locator('canvas').click();
  await expect(page).toHaveURL(/\/progression\?tab=muscles/);
  await expectFigure(map(page).locator('canvas'));

  await show(page, 'bilan');
  const favorite = page.getByRole('region', { name: 'Exercice favori' });
  await favorite.scrollIntoViewIfNeeded();
  await expectFigure(favorite.getByRole('img', { name: /^Muscles travaillés : .+ en tête$/ }));
  expect(errors).toEqual([]);
});

test('thème changé pendant que la carte est affichée : ses couleurs suivent', async ({ page }) => {
  await openDemo(page, 'progression?tab=muscles');
  const body = map(page).locator('canvas');
  await expectFigure(body);
  /** Clarté du corps, au milieu du front (jamais en couleur). */
  const light = () =>
    body.evaluate((el) => {
      const canvas = el as HTMLCanvasElement;
      const pen = canvas.getContext('2d')!;
      return pen.getImageData(canvas.width * 0.25, canvas.height * 0.08, 1, 1).data[0]!;
    });
  const dark = await light();
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-mode', 'light');
    window.dispatchEvent(new CustomEvent('kinetic:theme-changed'));
  });
  await expect.poll(light).toBeGreaterThan(dark + 20);
});

test('appareil sans 3D : la silhouette à plat, qui se touche aussi', async ({ page }) => {
  await refuse3d(page);
  const errors = await openDemo(page, 'progression?tab=muscles');
  const card = map(page);
  await expect(card.locator('canvas')).toHaveCount(0);
  await expect(card.getByRole('img', { name: /^Carte des muscles sur 7 jours/ })).toBeVisible();
  await card.locator('.mm-r-chest').first().click();
  await expect(card.getByRole('status')).toContainText('Pectoraux');
  await expect(card.locator('.mm-r-chest.k-mm-on')).toHaveCount(2);
  expect(errors).toEqual([]);
});
