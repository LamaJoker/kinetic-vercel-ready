/**
 * Séances (v9.99.7) : la séance du jour en tête, la même que l'accueil ; après « Sauver »,
 * ce qui a progressé et la suite, égale à ce que l'aperçu du modèle propose ensuite.
 */
import { expect, test } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

test('séance du jour en tête, puis résumé de fin de séance', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);
  await page.goto('/');
  const title = page.locator('#today-session-title');
  await expect(title).toBeVisible();
  const name = (await title.textContent())!.trim();
  const advice = page.getByRole('region', { name: 'Avis du coach' });
  await expect(advice).toBeVisible();
  const homeText = await advice.innerText();

  await page.goto('/seances');
  const today = page.getByRole('region', { name: 'Séance du jour' });
  await expect(today.getByRole('heading', { name })).toBeVisible();
  // Même décision que l'accueil.
  const verdict = today.locator('[data-today-coach]');
  await expect(verdict).toHaveText(/\S/);
  expect(homeText).toContain((await verdict.innerText()).trim());
  // Le bouton principal est dans le premier écran.
  await expect(today.getByRole('button', { name: /^Commencer la séance/ })).toBeInViewport();
  await today.getByRole('button', { name: /^Commencer la séance/ }).click();

  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
  await expect(today).toBeHidden();
  await page.getByRole('button', { name: '+ Série', exact: true }).first().click();
  await page.getByRole('button', { name: 'Sauver' }).click();

  const done = page.getByRole('region', { name: 'Séance terminée' });
  const wrap = done.locator('[data-session-wrap]');
  await expect(wrap).toBeVisible();
  await expect(wrap.locator('li')).toHaveCount(1);
  await expect(wrap.locator('li')).toContainText(/Prochaine fois\s: \d/);
  // Entraîné aujourd'hui : plus de « Séance du jour », les autres façons de commencer restent.
  await expect(today).toBeHidden();
  await expect(page.getByRole('button', { name: /Séance libre/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('corps de la séance du jour impossible à charger', () => {
  test.use({ serviceWorkers: 'block' });

  test('la séance se lit et se lance, sans erreur', async ({ page }) => {
    const errors: string[] = [];
    let refused = 0;
    await page.goto('/onboarding');
    await clickDemoAndWaitForReload(page);
    page.on('pageerror', (e) => {
      if (!isIgnorablePageError(e.message)) errors.push(e.message);
    });
    await page.route(/\/static\/(chunks\/body-figure|assets\/visual-views)-/, (route) => {
      refused++;
      return route.abort();
    });

    await page.goto('/seances');
    const today = page.getByRole('region', { name: 'Séance du jour' });
    const start = today.getByRole('button', { name: /^Commencer la séance/ });
    await expect(start).toBeVisible();
    await expect.poll(() => refused).toBeGreaterThan(0);
    await start.click();
    await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
    expect(errors).toEqual([]);
  });
});
