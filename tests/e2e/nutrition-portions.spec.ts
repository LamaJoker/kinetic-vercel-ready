/**
 * tests/e2e/nutrition-portions.spec.ts — ajouter un aliment en portions.
 *
 * « Pain complet » : le formulaire propose directement « 1 tranche · 35 g » (pas de
 * grammage à taper), + passe à 2 tranches, les kcal suivent, l'ajout arrive dans le
 * journal en « 2 tranches · 70 g », et l'on peut basculer en grammes puis revenir.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => typeof (window as any).Alpine !== 'undefined', {
    timeout: 10_000,
  });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
}

/** Démo chargée (profil + plan nutritionnel), puis page Nutrition, feuille « Ajouter » ouverte. */
async function openAddSheet(page: Page): Promise<void> {
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/nutrition`);
  await waitForApp(page);
  await page.getByRole('button', { name: 'Ajouter un aliment au repas Matin' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Chercher', exact: true }).click();
}

async function choosePainComplet(page: Page): Promise<void> {
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('textbox', { name: 'Rechercher un aliment' }).fill('pain compl');
  await sheet.getByRole('button', { name: /^Pain complet/ }).click();
}

test.describe('Nutrition — portions usuelles', () => {
  test('pain complet : 1 tranche proposée, + → 2 tranches, ajouté au journal', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      if (!isIgnorablePageError(err.message)) errors.push(err.message);
    });
    page.on('console', (msg) => {
      if (/Alpine (Expression )?(Error|Warning)|CSP/i.test(msg.text())) errors.push(msg.text());
    });

    await openAddSheet(page);
    await choosePainComplet(page);
    const sheet = page.getByRole('dialog');
    const label = sheet.getByTestId('serving-label');

    // Proposé directement, sans grammage à taper.
    await expect(label).toHaveText('1 tranche · 35 g');
    await expect(sheet.getByRole('spinbutton', { name: /Quantité/ })).toHaveCount(0);
    // Aperçu des macros (non annoncé en portions : le libellé l'est déjà).
    const kcal = sheet.locator('[aria-live].grid p').first();
    await expect(sheet.locator('[aria-live].grid')).toHaveAttribute('aria-live', 'off');
    await expect(kcal).toHaveText('86');

    await sheet.getByRole('button', { name: 'Ajouter ½ tranche' }).click();
    await expect(label).toHaveText('1 ½ tranche · 52,5 g');
    await sheet.getByRole('button', { name: 'Ajouter ½ tranche' }).click();
    await expect(label).toHaveText('2 tranches · 70 g');
    await expect(kcal).toHaveText('173');

    // Clavier : le bouton − se déclenche avec Entrée.
    await sheet.getByRole('button', { name: 'Retirer ½ tranche' }).focus();
    await page.keyboard.press('Enter');
    await expect(label).toHaveText('1 ½ tranche · 52,5 g');
    await sheet.getByRole('button', { name: 'Ajouter ½ tranche' }).click();
    await expect(label).toHaveText('2 tranches · 70 g');

    // Cibles tactiles ≥ 44 px.
    for (const name of ['Retirer ½ tranche', 'Ajouter ½ tranche', 'En grammes']) {
      const box = await sheet.getByRole('button', { name }).boundingBox();
      expect(box!.height, name).toBeGreaterThanOrEqual(44);
    }

    await sheet.getByRole('button', { name: 'Ajouter au journal' }).click();
    await expect(sheet).toBeHidden();
    const line = page
      .locator('#app-outlet')
      .getByText(/^2 tranches · 70\sg\s· P\s6\s· G\s30\s· L\s2\sg$/);
    await expect(line).toBeVisible();
    // Ligne entière visible (pas de « L … » coupé sur mobile).
    expect(await line.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

    expect(errors).toEqual([]);
  });

  test('bascule en grammes puis retour aux portions ; axe sans violation sérieuse', async ({
    page,
  }) => {
    await openAddSheet(page);
    await choosePainComplet(page);
    const sheet = page.getByRole('dialog');

    await sheet.getByRole('button', { name: 'En grammes' }).click();
    const grams = sheet.getByRole('spinbutton', { name: /Quantité/ });
    await expect(grams).toHaveValue('35');
    // Le focus suit la bascule (clavier, lecteur d'écran).
    await expect(grams).toBeFocused();
    await grams.fill('100');
    await expect(sheet.locator('[aria-live="polite"].grid p').first()).toHaveText('247');

    await sheet.getByRole('button', { name: 'En portions (tranche)' }).click();
    // 100 g ≈ 2,9 tranches → 3 tranches.
    await expect(sheet.getByTestId('serving-label')).toHaveText('3 tranches · 105 g');
    await expect(sheet.getByRole('button', { name: 'Ajouter ½ tranche' })).toBeFocused();

    // Une demi-tranche en grammes reste une valeur valide du champ.
    await sheet.getByRole('button', { name: 'Ajouter ½ tranche' }).click();
    await sheet.getByRole('button', { name: 'En grammes' }).click();
    await expect(grams).toHaveValue('122.5');
    expect(await grams.evaluate((el) => (el as HTMLInputElement).validity.valid)).toBe(true);
    await sheet.getByRole('button', { name: 'En portions (tranche)' }).click();

    const results = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .disableRules(['color-contrast'])
      .analyze();
    const serious = results.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious',
    );
    expect(serious.map((v) => v.id)).toEqual([]);
  });

  test('plusieurs portions (œufs) : choix par pastilles', async ({ page }) => {
    await openAddSheet(page);
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('textbox', { name: 'Rechercher un aliment' }).fill('œufs entiers');
    await sheet.getByRole('button', { name: /^Œufs entiers/ }).click();
    // La démo a un récent « Œufs entiers · 180 g » (sans portions) : 180 g = 3 gros œufs
    // (60 g), reproposés tels quels.
    const label = sheet.getByTestId('serving-label');
    await expect(label).toHaveText('3 gros œufs · 180 g');
    const group = sheet.getByRole('group', { name: 'Portion' });
    const egg = group.getByRole('button', { name: 'œuf', exact: true });
    const bigEgg = group.getByRole('button', { name: 'gros œuf', exact: true });
    await expect(bigEgg).toHaveAttribute('aria-pressed', 'true');
    await egg.click();
    await expect(egg).toHaveAttribute('aria-pressed', 'true');
    await expect(label).toHaveText('3 œufs · 150 g');
    await sheet.getByRole('button', { name: 'Retirer ½ œuf' }).click();
    await expect(label).toHaveText('2 ½ œufs · 125 g');
    await bigEgg.click();
    await sheet.getByRole('button', { name: 'Retirer ½ gros œuf' }).click();
    await expect(label).toHaveText('2 gros œufs · 120 g');
  });

  test('récent de la démo enregistré sans portion (Banane 120 g) : proposé en portions', async ({
    page,
  }) => {
    await openAddSheet(page);
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'Récents', exact: true }).click();
    await sheet.getByRole('button', { name: 'Choisir la quantité : Banane' }).click();
    await expect(sheet.getByTestId('serving-label')).toHaveText('1 banane moyenne · 120 g');
  });
});
