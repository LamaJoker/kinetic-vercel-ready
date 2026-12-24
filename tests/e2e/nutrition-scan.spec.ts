/**
 * tests/e2e/nutrition-scan.spec.ts — code-barres alimentaire de bout en bout (P4).
 *
 * Sur le site, le code est saisi à la main (le scan à l'appareil photo n'existe que dans
 * l'application, testé en unitaire : tests/unit/barcode-camera*.test.ts). Ici, la requête
 * Open Food Facts est interceptée (aucun appel réseau réel) :
 *   1. produit trouvé : formulaire pré-rempli (nom, kcal, portion), ajouté au journal,
 *      gardé au rechargement ;
 *   2. produit inconnu (404), panne réseau, code trop court : message clair, rien d'ajouté,
 *      aucune erreur de page.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';
const OFF = 'https://world.openfoodfacts.org/api/v2/product/**';
const CODE = '3017620422003';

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

async function openNutrition(page: Page): Promise<string[]> {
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
  await page.goto(`${BASE}/nutrition`);
  await waitForApp(page);
  return errors;
}

/** Ouvre la feuille d'ajout (repas Matin), onglet « Chercher », et lance le code. */
async function lookUp(page: Page, code: string) {
  await page.getByRole('button', { name: 'Ajouter un aliment au repas Matin' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Chercher', exact: true }).click();
  await sheet.getByRole('textbox', { name: 'Code-barres (OpenFoodFacts)' }).fill(code);
  await sheet.getByRole('textbox', { name: 'Code-barres (OpenFoodFacts)' }).press('Enter');
  return sheet;
}

const journalRow = (page: Page, text: string) =>
  page.locator('#app-outlet [data-k-menu]').filter({ hasText: text });

test.describe('Scan alimentaire (code-barres → Open Food Facts)', () => {
  test('produit trouvé : pré-rempli, ajouté au journal, gardé au rechargement', async ({
    page,
  }) => {
    const requested: string[] = [];
    await page.route(OFF, (route) => {
      requested.push(route.request().url());
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 1,
          product: {
            product_name: 'Pâte à tartiner test',
            brands: 'Marque E2E',
            serving_quantity: 15,
            nutriments: {
              'energy-kcal_100g': 539,
              proteins_100g: 6.3,
              carbohydrates_100g: 57.5,
              fat_100g: 30.9,
            },
          },
        }),
      });
    });
    const errors = await openNutrition(page);
    const sheet = await lookUp(page, CODE);
    // Site : pas de bouton appareil photo (aucune autorisation caméra demandée).
    await expect(sheet.getByRole('button', { name: "Scanner avec l'appareil photo" })).toBeHidden();

    await expect(
      page.getByRole('status').filter({ hasText: 'Pâte à tartiner test (Marque E2E) trouvé' }),
    ).toBeVisible();
    expect(requested).toHaveLength(1);
    expect(requested[0]).toContain(`/${CODE}.json`);
    // Portion connue (15 g) proposée par défaut, pas 100 g.
    // Portion connue (15 g) proposée par défaut : 539 kcal / 100 g × 15 g = 81 kcal.
    await expect(sheet.getByText(/15\s?g/).first()).toBeVisible();
    await sheet.getByRole('button', { name: 'Ajouter au journal' }).click();
    await expect(sheet).toBeHidden();
    await expect(journalRow(page, 'Pâte à tartiner test').first()).toContainText(/\b81\s?kcal/);

    await page.reload();
    await waitForApp(page);
    await expect(journalRow(page, 'Pâte à tartiner test').first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('produit inconnu, panne réseau, code trop court : message clair, rien ajouté', async ({
    page,
  }) => {
    let mode: 'notfound' | 'offline' = 'notfound';
    let calls = 0;
    await page.route(OFF, (route) => {
      calls++;
      return mode === 'offline'
        ? route.abort('internetdisconnected')
        : route.fulfill({
            status: 404,
            contentType: 'application/json',
            body: '{"status":0,"status_verbose":"product not found"}',
          });
    });
    const errors = await openNutrition(page);
    const sheet = await lookUp(page, CODE);
    const notFound = page
      .getByRole('status')
      .filter({ hasText: 'Produit introuvable dans OpenFoodFacts.' });
    await expect(notFound.first()).toBeVisible();
    expect(calls).toBe(1);

    mode = 'offline';
    const field = sheet.getByRole('textbox', { name: 'Code-barres (OpenFoodFacts)' });
    await field.fill('5449000000996');
    await field.press('Enter');
    await expect.poll(() => calls).toBe(2);
    // Une panne ne fait pas croire que le produit est inconnu.
    await expect(
      page.getByRole('status').filter({ hasText: 'Open Food Facts ne répond pas.' }).first(),
    ).toBeVisible();
    // Le bouton redevient utilisable après l'échec (pas bloqué sur « … »).
    await expect(sheet.getByRole('button', { name: 'Chercher ce code-barres' })).toBeEnabled();
    // Un seul bouton « Chercher » (l'onglet) : le bouton du code-barres a son propre nom,
    // un lecteur d'écran ne les confond plus (et le sélecteur des tests non plus).
    await expect(sheet.getByRole('button', { name: 'Chercher', exact: true })).toHaveCount(1);

    await field.fill('123');
    await field.press('Enter');
    await expect(
      page.getByRole('status').filter({ hasText: 'Code-barres invalide (8 chiffres minimum).' }),
    ).toBeVisible();
    expect(calls).toBe(2); // aucun appel pour un code trop court

    // Rien n'a été pré-rempli : le formulaire n'a pas pris de nom de produit.
    await expect(journalRow(page, 'introuvable')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
