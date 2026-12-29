/** tests/e2e/nutrition-sentence.spec.ts — un repas entier écrit en une phrase. */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 90_000 });

/** Démo, page Nutrition, feuille d'ajout au repas du matin : son champ de recherche. */
async function searching(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  await page.goto(`${BASE}/onboarding`);
  await ready(page);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/nutrition`);
  await ready(page);
  await page.getByRole('button', { name: 'Ajouter un aliment au repas Matin' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Chercher', exact: true }).click();
  return errors;
}

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

test('« 2 œufs, 150 g de riz et une banane » : compris, corrigé, ajouté, annulable', async ({
  page,
}) => {
  const errors = await searching(page);
  const sheet = page.getByRole('dialog');
  const field = sheet.getByRole('textbox', { name: 'Rechercher un aliment' });
  await field.fill('2 œufs, 150 g de riz, une banane, 30 g de xyzwv');

  const lines = sheet.getByTestId('meal-lines');
  await expect(lines.getByRole('spinbutton')).toHaveCount(3);
  await expect(lines.getByRole('spinbutton', { name: 'Grammes : 2 œufs' })).toHaveValue('100');
  await expect(lines.getByText('Non trouvé : à ajouter à part')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Ajouter au journal' })).toBeHidden();

  // Corriger : autre aliment, autre poids, une ligne en moins.
  const rice = lines.getByRole('combobox', { name: 'Aliment pour 150 g de riz' });
  await rice.selectOption({ label: 'Riz complet cuit' });
  await lines.getByRole('spinbutton', { name: 'Grammes : 150 g de riz' }).fill('200');
  await lines.getByRole('button', { name: 'Retirer une banane' }).click();
  const add = lines.getByRole('button', { name: /^Ajouter 2 aliments · \d+ kcal$/ });
  await add.click();

  await expect(sheet).toBeHidden();
  const journal = (food: string) => page.getByRole('button', { name: `Retirer ${food}` });
  await expect(journal('Œufs entiers')).toBeVisible();
  await expect(journal('Riz complet cuit')).toBeVisible();
  await expect(page.getByText('2 aliments ajoutés')).toBeVisible();
  await page.getByRole('button', { name: 'Annuler', exact: true }).last().click();
  // Le journal revient en arrière ; les récents, eux, gardent l'aliment à portée de main.
  await expect(journal('Riz complet cuit')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('nom de produit lu comme plusieurs aliments : à chercher dans les marques, ou à créer', async ({
  page,
}) => {
  const errors = await searching(page);
  const sheet = page.getByRole('dialog');
  const field = sheet.getByRole('textbox', { name: 'Rechercher un aliment' });
  const lines = sheet.getByTestId('meal-lines');
  const brands = sheet.getByRole('button', { name: 'Chercher dans les marques' });

  // Une énumération : seulement les aliments compris.
  await field.fill('poulet, riz, banane');
  await expect(lines.getByRole('spinbutton')).toHaveCount(3);
  await expect(brands).toBeHidden();

  await field.fill('barre protéinée chocolat noisette');
  await expect(lines).toBeVisible();
  await expect(brands).toBeVisible();
  await expect(sheet.getByText('Aucun aliment trouvé.')).toBeHidden();
  await sheet.getByRole('button', { name: 'Créer « barre protéinée chocolat noisette »' }).click();
  await expect(lines).toHaveCount(0);
  await expect(sheet.locator('#f-nutrition-1')).toBeFocused();
  expect(errors).toEqual([]);
});
