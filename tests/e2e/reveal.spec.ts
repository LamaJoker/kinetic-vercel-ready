/**
 * Toucher un bouton qui montre autre chose plus haut dans la page : on y arrive, et son titre
 * se lit sous la barre du haut. Depuis Safari 27, une hauteur qui change au-dessus de l'écran
 * arrête le défilement : « Modifier » une pesée ouvrait un formulaire resté hors de l'écran.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';
const EDIT = { name: 'Modifier', exact: true };

test.describe.configure({ timeout: 60_000 });

async function show(page: Page, path: string): Promise<void> {
  await page.goto(BASE + path);
  await page.waitForFunction(() => 'Alpine' in window, null, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

/** Page ouverte avec la démo ; erreurs de page collectées. */
async function openWithDemo(page: Page, path: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  await show(page, '/onboarding');
  await clickDemoAndWaitForReload(page);
  await show(page, path);
  return errors;
}

/** Touché comme avec le doigt : amené à l'écran, page immobile, puis toucher. */
async function tapFarDown(target: Locator, title: Locator): Promise<void> {
  await expect(async () => {
    await target.scrollIntoViewIfNeeded();
    // Le titre à montrer n'est pas déjà à l'écran : sinon l'essai ne prouverait rien.
    await expect(title).not.toBeInViewport({ timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await target.click();
}

/** Le titre est à l'écran, et rien ne le couvre (barre du haut comprise). */
async function expectReadable(title: Locator): Promise<void> {
  await expect(title).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      title.evaluate((h) => {
        const text = document.createRange();
        text.selectNodeContents(h);
        const r = text.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!hit && h.contains(hit);
      }),
    )
    .toBe(true);
}

test('Poids : « Modifier » une pesée ancienne montre son formulaire', async ({ page }) => {
  const errors = await openWithDemo(page, '/bodyweight');
  await page.getByRole('button', EDIT).click();
  const title = page.getByRole('heading', { name: /^Modifier la pesée/ });
  await tapFarDown(page.getByRole('button', { name: /^Modifier la pesée du / }).nth(5), title);
  await expectReadable(title);
  await expect(page.locator('#f-bodyweight-1')).toBeInViewport();
  expect(errors).toEqual([]);
});

test('Mensurations : « Modifier » une date montre son formulaire', async ({ page }) => {
  const errors = await openWithDemo(page, '/mensurations');
  await page.getByRole('button', EDIT).click();
  const title = page.getByRole('heading', { name: /^Modifier la mesure/ });
  await tapFarDown(page.getByRole('button', { name: /^Modifier les mesures du / }).nth(2), title);
  await expectReadable(title);
  await expect(page.locator('#f-mensurations-1')).toBeInViewport();
  expect(errors).toEqual([]);
});

test('Mensurations, saisie ouverte : une mesure touchée plus bas montre son résultat', async ({
  page,
}) => {
  const errors = await openWithDemo(page, '/mensurations');
  await page.getByRole('button', { name: '+ Mesures' }).click();
  const title = page.locator('#mens-active-title');
  // Jamais mesuré dans la démo : le haut de la page perd sa courbe, donc change de hauteur.
  await tapFarDown(page.getByRole('button', { name: /^Mollet G/ }), title);
  await expect(title).toHaveText('Mollet G');
  await expectReadable(title);
  expect(errors).toEqual([]);
});
