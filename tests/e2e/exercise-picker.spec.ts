/**
 * tests/e2e/exercise-picker.spec.ts — renseigner un exercice ou un aliment facilement.
 *
 *   1. séance : recherche tolérante, filtre par muscle, ajout en une touche ;
 *   2. absent du catalogue : créé et ajouté sur place, retrouvé ensuite ;
 *   3. modèle : la liste reste ouverte pour enchaîner ;
 *   4. nutrition : aliment absent créé avec les valeurs de l'assiette ; marques à la demande.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';
import { exerciseSearch, pickExercise } from './support/pick-exercise';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 90_000 });

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${BASE}${path}`);
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
}

async function demo(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine (Expression )?(Error|Warning)|is not defined/i.test(m.text()))
      errors.push(m.text());
  });
  await open(page, '/onboarding');
  await clickDemoAndWaitForReload(page);
  return errors;
}

/** Contrastes lus une fois les fondus terminés (une animation en boucle ne finit jamais). */
async function violations(page: Page): Promise<string[]> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const { violations: found } = await new AxeBuilder({ page }).include('#app-outlet').analyze();
  return found.map((v) => v.id);
}

test('séance : chercher, filtrer, ajouter en une touche', async ({ page }) => {
  const errors = await demo(page);
  await open(page, '/seances');
  await page.getByRole('button', { name: /^Séance libre Commencer/ }).click();
  const results = page.getByTestId('exercise-results').filter({ visible: true });
  const search = exerciseSearch(page);

  await search.click();
  await expect(results).toBeVisible();
  // Faute de frappe et mots dans le désordre.
  await search.fill('incline devloppe');
  await expect(results.locator('[data-exercise="ibp"]')).toBeVisible();
  // Filtre par muscle : seulement les mollets et autres jambes.
  await search.fill('machine');
  await page.getByRole('button', { name: 'Triceps', exact: true }).click();
  await expect(results.locator('[data-exercise="tri_mach"]')).toBeVisible();
  await expect(results.locator('[data-exercise="chest_mach"]')).toHaveCount(0);
  expect(await violations(page)).toEqual([]);

  await results.locator('[data-exercise="tri_mach"]').click();
  await expect(
    page.getByRole('button', { name: 'Objectif de Extension triceps machine' }),
  ).toBeVisible();
  // Déjà dans la séance : plus proposé.
  await search.fill('extension triceps machine');
  await expect(results.locator('[data-exercise="tri_mach"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('séance : exercice absent, créé et ajouté sur place', async ({ page }) => {
  const errors = await demo(page);
  await open(page, '/seances');
  await page.getByRole('button', { name: /^Séance libre Commencer/ }).click();
  await exerciseSearch(page).fill('Presse mollets de ma salle');
  await page.getByRole('button', { name: 'Créer « Presse mollets de ma salle »' }).click();
  const form = page.getByTestId('exercise-create').filter({ visible: true });
  // Muscle et matériel déjà devinés d'après le nom.
  await expect(form.getByRole('button', { name: 'Mollets', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(form.getByRole('button', { name: 'Machine', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await violations(page)).toEqual([]);
  await form.getByRole('button', { name: 'Créer et ajouter' }).click();
  await expect(
    page.getByRole('button', { name: 'Objectif de Presse mollets de ma salle' }),
  ).toBeVisible();
  await open(page, '/exercices');
  await expect(
    page.locator('.k-card').filter({ hasText: 'Presse mollets de ma salle' }),
  ).toContainText('Mollets · Machine');
  expect(errors).toEqual([]);
});

test('modèle : plusieurs exercices ajoutés à la suite', async ({ page }) => {
  const errors = await demo(page);
  await open(page, '/modele');
  await pickExercise(page, 'curl barre ez', 'curl_ez');
  await pickExercise(page, 'tirage prise neutre', 'lat_neutral');
  await expect(page.getByRole('spinbutton', { name: /^Poids visé pour/ })).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('nutrition : aliment absent, valeurs de l’assiette, puis retrouvé', async ({ page }) => {
  const errors = await demo(page);
  await open(page, '/nutrition');
  const add = page.getByRole('button', { name: 'Ajouter un aliment au repas Matin' });
  await add.click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Chercher', exact: true }).click();
  const search = sheet.getByRole('textbox', { name: 'Rechercher un aliment' });
  await search.fill('gratin de mamie');
  await expect(sheet.getByText('Aucun aliment trouvé.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Créer « gratin de mamie »' }).click();
  await sheet.getByRole('button', { name: 'Pour ce que je mange' }).click();
  await sheet.locator('#f-nutrition-5').fill('250');
  await sheet.locator('#f-nutrition-2').fill('20');
  await sheet.locator('#f-nutrition-3').fill('30');
  await sheet.locator('#f-nutrition-4').fill('10');
  // Calories laissées vides : 4 × 20 + 4 × 30 + 9 × 10.
  await sheet
    .getByRole('button', { name: /^Ajouter/ })
    .last()
    .click();
  const line = page.locator('#app-outlet').getByText('Gratin de mamie').first();
  await expect(line).toBeVisible();
  await expect(page.locator('#app-outlet')).toContainText('290 kcal');

  await add.click();
  await sheet.getByRole('button', { name: 'Chercher', exact: true }).click();
  await search.fill('gratin mamie');
  await expect(
    sheet.getByTestId('food-results').getByRole('button', { name: /^Gratin de mamie/ }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('réponse simulée', () => {
  // Sous WebKit, le service worker ferait la requête à la place de la page : route() ignoré.
  test.use({ serviceWorkers: 'block' });
  test('nutrition : produits de marque seulement à la demande', async ({ page }) => {
    const brands = 'https://search.openfoodfacts.org/';
    let calls = 0;
    page.on('request', (request) => {
      if (request.url().startsWith(brands)) calls++;
    });
    const errors = await demo(page);
    await open(page, '/nutrition');
    // Réponse simulée posée une fois la page ouverte : changer de page pendant que des requêtes
    // sont interceptées arrête parfois le processus réseau de WebKit (« This is a WebKit bug »),
    // et la page suivante ne s'ouvre jamais.
    await page.route(`${brands}**`, (route) =>
      route.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: {
          hits: [
            {
              code: '3033490001100',
              product_name: 'Skyr nature',
              brands: ['Marque Test'],
              nutriments: {
                'energy-kcal_100g': 57,
                proteins_100g: 10,
                carbohydrates_100g: 3.8,
                fat_100g: 0.2,
              },
            },
          ],
        },
      }),
    );
    await page.getByRole('button', { name: 'Ajouter un aliment au repas Matin' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'Chercher', exact: true }).click();
    await sheet.getByRole('textbox', { name: 'Rechercher un aliment' }).fill('skyr');
    await expect(sheet.getByTestId('food-results')).toBeVisible();
    expect(calls).toBe(0);
    await sheet.getByRole('button', { name: 'Chercher dans les marques' }).click();
    await sheet.getByRole('button', { name: /^Skyr nature \(Marque Test\)/ }).click();
    await expect(sheet.getByText('57 kcal · P 10', { exact: false })).toBeVisible();
    await expect(sheet.getByText('Skyr nature (Marque Test)').first()).toBeVisible();
    expect(calls).toBe(1);
    expect(errors).toEqual([]);
  });
});
