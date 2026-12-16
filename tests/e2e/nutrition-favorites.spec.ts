/**
 * tests/e2e/nutrition-favorites.spec.ts — favoris par repas.
 *
 * L'huile d'olive épinglée au dîner n'apparaît pas dans les favoris du petit-déjeuner :
 * elle y est rangée sous « Voir le favori des autres repas » (étoile vide, pas favori ici).
 * Modelé sur nutrition-portions.spec.ts (démo chargée, feuille « Ajouter »).
 */
import { test, expect, type Page } from '@playwright/test';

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

async function openAdd(page: Page, meal: string): Promise<void> {
  await page.getByRole('button', { name: `Ajouter un aliment au repas ${meal}` }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

test.describe('Nutrition — favoris par repas', () => {
  test('huile épinglée au dîner : absente des favoris du matin', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => {
      // WebKit signale ainsi une requête annulée par une navigation (catalogue d'exercices
      // préchargé, puis rechargement de la page) ; même filtre que coach-adapt.spec.ts.
      if (!/due to access control checks/.test(err.message)) errors.push(err.message);
    });
    page.on('console', (msg) => {
      if (/Alpine (Expression )?(Error|Warning)|CSP/i.test(msg.text())) errors.push(msg.text());
    });
    await page.goto(`${BASE}/onboarding`);
    await waitForApp(page);
    // La démo écrite, l'app recharge la page (`location.replace('/')`) : attendre ce
    // chargement, sinon le `goto` suivant peut être interrompu par lui (vu sous WebKit).
    await Promise.all([
      page.waitForEvent('load', { timeout: 15_000 }),
      page.getByRole('button', { name: 'Voir la démo' }).click(),
    ]);
    await page.waitForURL(`${BASE}/`, { timeout: 15_000 });
    await page.goto(`${BASE}/nutrition`);
    await waitForApp(page);

    // Dîner : chercher l'huile et l'épingler.
    await openAdd(page, 'Dîner');
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'Chercher', exact: true }).click();
    await sheet.getByRole('textbox', { name: 'Rechercher un aliment' }).fill('huile d');
    await sheet.getByRole('button', { name: /^Huile d'olive/ }).click();
    const star = sheet.getByRole('button', { name: 'Épingler cet aliment en favori' });
    await star.click();
    await expect(star).toHaveAttribute('aria-pressed', 'true');
    await sheet.getByRole('button', { name: 'Favoris', exact: true }).click();
    await expect(sheet.getByRole('button', { name: /^Ajouter Huile d'olive/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    // Matin : pas dans la liste ; rangée sous « autres repas », étoile vide.
    await openAdd(page, 'Matin');
    await sheet.getByRole('button', { name: 'Favoris', exact: true }).click();
    const oil = sheet.getByRole('button', { name: /^Ajouter Huile d'olive/ });
    await expect(oil).toBeHidden();
    const others = sheet.getByRole('button', { name: /favoris? des autres repas$/ });
    await expect(others).toBeVisible();
    await expect(others).toHaveAttribute('aria-expanded', 'false');
    await others.click();
    await expect(oil).toBeVisible();
    await expect(
      sheet.getByRole('button', { name: "Favori de ce repas : Huile d'olive" }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(errors).toEqual([]);
  });
});
