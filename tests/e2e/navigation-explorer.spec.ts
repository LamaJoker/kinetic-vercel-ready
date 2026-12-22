/**
 * tests/e2e/navigation-explorer.spec.ts — navigation après tous les ajouts.
 *
 * Demande utilisateur : « améliorer la navigation en général […] que ce soit plus
 * intuitif » et « que le premier tour nous guide vers les fonctionnalités phares ».
 *
 *   1. « Tout Kinetic » (bouton en haut de l'accueil, profil) : recherche, ouverture ;
 *   2. « Retour » revient à l'écran d'où l'on vient (Profil › Programmes › Retour) ;
 *      ouvert directement, il suit son lien habituel ;
 *   3. visite guidée : chaque onglet et les fonctionnalités phares, jusqu'à « Tout Kinetic » ;
 *   4. accessibilité (axe), 320 px sans défilement horizontal, CSP.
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
  await page.waitForTimeout(500);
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
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  await waitForApp(page);
  return errors;
}

async function expectNoSeriousAxe(page: Page, include = '#app-outlet'): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .include(include)
    .analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3)}`);
  expect(serious).toEqual([]);
}

const outlet = (page: Page) => page.locator('#app-outlet');

test.describe('Navigation', () => {
  test('« Tout Kinetic » : depuis l’accueil, recherche, ouverture, retour', async ({ page }) => {
    const errors = await openDemo(page);
    await outlet(page)
      .getByRole('link', { name: /^Tout Kinetic/ })
      .click();
    await page.waitForURL(`${BASE}/explorer`);
    await expect(page.getByRole('heading', { level: 1, name: 'Tout Kinetic' })).toBeVisible();
    await expect(page.getByText(/^\d+ fonctionnalités$/)).toBeVisible();
    for (const s of ['Entraînement', 'Nutrition', 'Corps', 'Récupération'])
      await expect(page.getByRole('heading', { level: 2, name: s })).toBeVisible();
    await expectNoSeriousAxe(page);

    // Thèmes fermés, contenu annoncé ; ouvert sur place, et encore ouvert au retour.
    const plates = outlet(page).getByRole('link', { name: /^Chargement de barre/ });
    await expect(plates).toBeHidden();
    await page.getByRole('heading', { level: 2, name: 'Entraînement' }).click();
    await expectNoSeriousAxe(page);
    await plates.click();
    await page.waitForURL(`${BASE}/plates`);
    await page.goBack();
    await page.waitForURL(`${BASE}/explorer`);
    await expect(plates).toBeVisible();

    const search = page.getByRole('searchbox', { name: 'Chercher une fonctionnalité' });
    await search.fill('etirement');
    await expect(page.getByText('1 fonctionnalité')).toBeVisible();
    const mobility = outlet(page).getByRole('link', { name: /^Mobilité/ });
    await expect(mobility).toContainText('Récup › Mobilité');
    await search.fill('zzz');
    await expect(page.getByText('Rien trouvé')).toBeVisible();
    await page.getByRole('button', { name: 'Tout afficher' }).click();
    await search.fill('mobilite');
    await outlet(page)
      .getByRole('link', { name: /^Mobilité/ })
      .first()
      .click();
    await page.waitForURL(`${BASE}/mobilite`);
    await waitForApp(page);
    // Mobilité vit dans l'onglet Récup : son sélecteur Routine | Mobilité est là.
    await expect(page.getByRole('navigation', { name: 'Récupération' })).toBeVisible();

    // Une fonctionnalité secondaire : son « Retour » ramène à « Tout Kinetic ».
    await page.goto(`${BASE}/explorer`);
    await waitForApp(page);
    await search.fill('records');
    await outlet(page)
      .getByRole('link', { name: /^Records/ })
      .click();
    await page.waitForURL(`${BASE}/records`);
    await waitForApp(page);
    await outlet(page).getByRole('link', { name: 'Retour' }).first().click();
    await page.waitForURL(`${BASE}/explorer`);

    // 320 px : rien ne déborde.
    await page.setViewportSize({ width: 320, height: 720 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  test('« Retour » : à l’écran d’où l’on vient ; ouvert directement, son lien habituel', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    await page.goto(`${BASE}/profile`);
    await waitForApp(page);
    await outlet(page)
      .getByRole('link', { name: /^Glossaire/ })
      .click();
    await page.waitForURL(`${BASE}/glossaire`);
    await waitForApp(page);
    await outlet(page).getByRole('link', { name: 'Retour' }).first().click();
    await page.waitForURL(`${BASE}/profile`);

    // Accueil › Mobilité (nouvelle tuile) : l'onglet Récup et son sélecteur.
    await page
      .getByRole('navigation', { name: 'Navigation principale' })
      .getByRole('link', { name: 'Accueil' })
      .click();
    await page.waitForURL(`${BASE}/`);
    await waitForApp(page);
    await outlet(page).locator('a.k-tile[href="/mobilite"]').click();
    await page.waitForURL(`${BASE}/mobilite`);
    await waitForApp(page);
    await expect(page.getByRole('navigation', { name: 'Récupération' })).toBeVisible();

    // Ouvert directement : le lien du bouton (Programmes → son onglet, Séances).
    await page.goto(`${BASE}/programs`);
    await waitForApp(page);
    await outlet(page).getByRole('link', { name: 'Retour' }).first().click();
    await page.waitForURL(`${BASE}/seances`);
    expect(errors).toEqual([]);
  });

  test('visite guidée : fonctionnalités phares, chaque onglet, puis « Tout Kinetic »', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    await page.goto(`${BASE}/explorer`);
    await waitForApp(page);
    await page.getByRole('button', { name: 'Revoir la visite guidée' }).click();
    await page.waitForURL(`${BASE}/`);

    const bubble = page.getByRole('dialog', { name: 'Bienvenue sur Kinetic' });
    await expect(bubble).toBeVisible({ timeout: 5_000 });
    await expect(bubble).toContainText('1 / 10');
    await expectNoSeriousAxe(page, '.k-tour-bubble');

    const titles = [
      'Ta séance du jour',
      'Forme du jour',
      'Séances',
      'Nutrition',
      'Corps',
      'Récupération',
      'Progression et records',
      'Gestes utiles',
      'Tout retrouver',
    ];
    const tour = page.locator('.k-tour-bubble');
    for (const [i, t] of titles.entries()) {
      await tour.getByRole('button', { name: 'Suivant' }).click();
      await expect(tour.locator('#k-tour-title')).toHaveText(t);
      await expect(tour).toContainText(`${i + 2} / 10`);
    }
    // Onglet mis en lumière : la découpe entoure le lien de la barre.
    await expect(tour).toContainText('Une fonctionnalité introuvable');
    await expect(page.locator('.k-tour-spot')).not.toHaveClass(/is-empty/);
    await tour.getByRole('button', { name: 'C’est parti' }).click();
    await expect(page.locator('.k-tour')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
