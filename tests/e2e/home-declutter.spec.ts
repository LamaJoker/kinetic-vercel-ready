/**
 * tests/e2e/home-declutter.spec.ts — accueil et Profil allégés.
 *
 *   1. accueil : série sur une ligne, plus de carte Niveau ; « Personnaliser l'accueil »
 *      masque l'Eau et les Muscles, gardé au rechargement, puis réaffichés ;
 *   2. Profil : Explorer en tête, récompenses repliées (la prochaine seulement, puis les 8),
 *      couleur d'accent dans Préférences ; « Accueil › Personnaliser » ouvre la feuille ;
 *   3. accueil simplifié (v9.51.0) : un seul compteur de séances, objectifs et série dans
 *      « Cette semaine », raccourcis dans une seule carte.
 *
 * Données : démo (invité).
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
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
  await page.waitForTimeout(600);
}

async function openDemo(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Bannière « Installer Kinetic » (Safari iOS) écartée : elle recouvre le bas de l'écran.
  await page.addInitScript(() => {
    try {
      localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
    } catch {
      /* noop */
    }
  });
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  await waitForApp(page);
  return errors;
}

async function expectNoSeriousAxe(page: Page, include: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .include(include)
    .analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3)}`);
  expect(serious).toEqual([]);
}

const water = (page: Page) => page.locator('[data-home-card="water"]');
const muscles = (page: Page) => page.locator('[data-home-card="muscles"]');

test.describe('Accueil et Profil allégés', () => {
  test('accueil simplifié : un compteur de séances, objectifs et série dans la semaine', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    const outlet = page.locator('#app-outlet');
    const week = page.locator('[data-home-week]');
    await expect(week).toBeVisible();
    await expect(outlet.getByText('Objectifs semaine')).toHaveCount(0);
    await expect(week.locator('[data-home-streak]')).toContainText('Série en cours');
    await expect(week.locator('[data-home-week-target]')).toHaveText(
      /^(ton objectif|prévues par ton programme)$/,
    );

    // Réglage des objectifs : dans la carte de la semaine.
    await expect(page.locator('#f-dashboard-1')).toBeHidden();
    await week.getByRole('button', { name: 'Régler les objectifs' }).click();
    await expect(page.locator('#f-dashboard-1')).toBeVisible();
    await expect(page.locator('#f-dashboard-2')).toBeVisible();
    await week.getByRole('button', { name: 'Fermer' }).click();
    await expect(page.locator('#f-dashboard-1')).toBeHidden();

    // Raccourcis : une carte, 4 pastilles, chacune mène à sa page.
    const shortcuts = page.getByRole('navigation', { name: 'Raccourcis' });
    await expect(shortcuts.locator('a')).toHaveCount(4);
    await expectNoSeriousAxe(page, '[data-home-week]');
    await expectNoSeriousAxe(page, '[data-home-shortcuts]');
    await shortcuts.getByRole('link', { name: 'Records' }).click();
    await expect(page).toHaveURL(/\/records$/);
    expect(errors).toEqual([]);
  });

  test('accueil : doublons retirés, cartes masquées puis réaffichées', async ({ page }) => {
    const errors = await openDemo(page);
    const outlet = page.locator('#app-outlet');
    // Série sur une ligne (record à droite), plus de carte Niveau ni « Meilleure série ».
    await expect(page.locator('[data-home-streak]')).toContainText('Série en cours');
    await expect(page.locator('[data-home-streak]')).toContainText('Record');
    await expect(outlet.getByText('Meilleure série')).toHaveCount(0);
    await expect(outlet.getByText(/^XP du niveau \d+$/)).toBeVisible();
    await expect(water(page)).toBeVisible();
    await expect(muscles(page)).toBeVisible();

    await page.locator('[data-home-customize]').click();
    const sheet = page.getByRole('dialog', { name: /Personnaliser l.accueil/ });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText('Toutes les cartes affichées')).toBeVisible();
    await expectNoSeriousAxe(page, '[aria-labelledby="home-customize-title"]');
    await sheet.getByText('Eau', { exact: true }).click();
    await sheet.getByText('Muscles', { exact: true }).click();
    await expect(sheet.getByText('2 cartes masquées')).toBeVisible();
    await expect(sheet.getByRole('checkbox', { name: 'Eau' })).not.toBeChecked();
    await sheet.getByRole('button', { name: 'OK' }).click();
    await expect(sheet).toBeHidden();
    await expect(water(page)).toBeHidden();
    await expect(muscles(page)).toBeHidden();

    // Gardé au rechargement, appliqué dès l'affichage.
    await page.reload();
    await waitForApp(page);
    await expect(page.locator('[data-home-streak]')).toBeVisible();
    await expect(water(page)).toBeHidden();
    await expect(muscles(page)).toBeHidden();

    await page.locator('[data-home-customize]').click();
    await sheet.getByText('Eau', { exact: true }).click();
    await sheet.getByText('Muscles', { exact: true }).click();
    await expect(sheet.getByText('Toutes les cartes affichées')).toBeVisible();
    await sheet.getByRole('button', { name: 'OK' }).click();
    await expect(water(page)).toBeVisible();
    await expect(muscles(page)).toBeVisible();

    // Plus petit écran : pas de défilement horizontal.
    await page.setViewportSize({ width: 320, height: 640 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  });

  test('Profil : Explorer en tête, récompenses repliées, accueil personnalisable', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    await page.goto(`${BASE}/profile`);
    await waitForApp(page);
    const outlet = page.locator('#app-outlet');
    const explorer = outlet.getByRole('heading', { name: 'Explorer', exact: true });
    const rewards = outlet.getByRole('heading', { name: 'Récompenses', exact: true });
    const yOf = async (l: typeof explorer) => (await l.boundingBox())!.y;
    expect(await yOf(explorer)).toBeLessThan(await yOf(rewards));

    // Repliées : la prochaine récompense seulement, puis les 8.
    const list = page.locator('[data-profile-rewards]');
    await expect(outlet.getByText(/^\d+ \/ 8 débloquées$/)).toBeVisible();
    await expect(list.locator('.k-row').filter({ hasText: /Niv\. \d/ })).toHaveCount(1);
    await list.getByRole('button', { name: 'Voir les 8 récompenses' }).click();
    await expect(list.locator('.k-row').filter({ hasText: 'App débloquée' })).toBeVisible();
    await expect(list.getByRole('button', { name: 'Replier' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await list.getByRole('button', { name: 'Replier' }).click();
    await expect(list.locator('.k-row').filter({ hasText: 'App débloquée' })).toHaveCount(0);

    // Vue « Réglages » : couleur d'accent sous Préférences.
    await page.getByRole('button', { name: 'Réglages', exact: true }).click();
    const prefs = outlet.getByRole('heading', { name: 'Préférences', exact: true });
    await expect(prefs).toBeVisible(); // la vue s'affiche juste après le clic
    const accent = outlet.getByText('Couleur d’accent').or(outlet.getByText("Couleur d'accent"));
    if (await accent.count()) expect(await yOf(accent.first())).toBeGreaterThan(await yOf(prefs));

    // Préférences › Accueil › Personnaliser : la feuille de l'accueil s'ouvre.
    await page.locator('[data-profile-home-cards]').click();
    await page.waitForURL(`${BASE}/`, { timeout: 10_000 });
    await expect(page.getByRole('dialog', { name: /Personnaliser l.accueil/ })).toBeVisible();
    await expectNoSeriousAxe(page, '#app-outlet');
    expect(errors).toEqual([]);
  });
});
