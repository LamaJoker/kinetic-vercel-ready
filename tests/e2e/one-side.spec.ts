/**
 * tests/e2e/one-side.spec.ts — « Un côté à la fois » (v10.5.0) : au choix en séance et dans
 * un modèle, reps par côté, volume des deux côtés, historique à part, retour possible.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';
test.describe.configure({ timeout: 90_000 });

async function startPullA(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/seances`);
  await page.getByRole('button', { name: /^Modèles/ }).click();
  await page
    .getByRole('button', { name: /^Pull A \d+ ex/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
  return errors;
}

const side = (page: Page) => page.getByRole('button', { name: 'Un côté à la fois', exact: true });
const active = (page: Page) => page.locator('article:has(#seances-add-set)');
const volume = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ id: string; sets: number }[]>((done, fail) => {
        const req = indexedDB.open('kinetic-guest');
        req.onerror = () => fail(req.error);
        req.onsuccess = () => {
          const get = req.result
            .transaction('kv')
            .objectStore('kv')
            .get('kinetic:training:active-session');
          get.onsuccess = () =>
            done(
              (get.result?.session?.entries ?? []).map(
                (e: { exerciseId: string; sets: unknown[] }) => ({
                  id: e.exerciseId,
                  sets: e.sets.length,
                }),
              ),
            );
        };
      }),
  );

test('en séance : le choix suit les séries, compte les deux côtés et s’annule', async ({
  page,
}) => {
  const errors = await startPullA(page);
  // Barre : toujours les deux bras, rien à choisir.
  await expect(active(page)).toContainText('Rowing');
  await expect(side(page)).toBeHidden();

  const pulldown = page.getByRole('button', { name: /^Tirage vertical/ }).first();
  await pulldown.click();
  await expect(side(page)).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#f-seances-kg').fill('20');
  await page.locator('#f-seances-reps').fill('10');
  await page.getByRole('button', { name: '+ Série', exact: true }).click();
  await expect.poll(() => volume(page)).toContainEqual({ id: 'lat', sets: 1 });

  await side(page).click();
  await expect(side(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(active(page)).toContainText('(unilatéral)');
  await expect(page.getByLabel('Reps par côté', { exact: true })).toBeVisible();
  await expect.poll(() => volume(page)).toContainEqual({ id: 'lat__uni', sets: 1 });

  await side(page).click();
  await expect(page.getByLabel('Reps', { exact: true })).toBeVisible();
  await expect.poll(() => volume(page)).toContainEqual({ id: 'lat', sets: 1 });
  expect(errors).toEqual([]);
});

test('mode salle et rechargement : toujours un côté à la fois', async ({ page }) => {
  const errors = await startPullA(page);
  await page
    .getByRole('button', { name: /^Tirage vertical/ })
    .first()
    .click();
  const kg = page.locator('#f-seances-kg');
  await expect(kg).toHaveValue('62.5');
  await side(page).click();
  await expect(side(page)).toHaveAttribute('aria-pressed', 'true');
  // Première fois à la poulie : la moitié, jamais la charge des deux bras.
  await expect(kg).toHaveValue('30');
  await expect.poll(() => volume(page)).toContainEqual({ id: 'lat__uni', sets: 0 });
  await page.getByRole('button', { name: 'Mode salle' }).click();
  await expect(page.getByText('Reps par côté', { exact: true }).last()).toBeVisible();
  await page.getByRole('button', { name: 'Quitter le mode salle' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Tirage vertical.*unilatéral/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('modèle : le choix est gardé et retrouvé dans les exercices', async ({ page }) => {
  const errors = await startPullA(page);
  await page.goto(`${BASE}/modele`);
  await page.locator('#tpl-name').fill('Dos un bras');
  await page.locator('#tpl-search').fill('Tirage vertical');
  await page.locator('#tpl-search ~ div button').first().click();
  await side(page).click();
  await expect(side(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByText('Tirage vertical (unilatéral)', { exact: true }).first(),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await page.waitForURL('**/seances');
  const saved = await page.evaluate(
    () =>
      new Promise<string>((done, fail) => {
        const req = indexedDB.open('kinetic-guest');
        req.onerror = () => fail(req.error);
        req.onsuccess = () => {
          const get = req.result.transaction('kv').objectStore('kv').getAll();
          get.onsuccess = () => done(JSON.stringify(get.result));
        };
      }),
  );
  expect(saved).toContain('lat__uni');
  // Retrouvé avec les exercices perso, donc sauvegardé et synchronisé.
  await page.goto(`${BASE}/exercices`);
  await expect(page.locator('.k-card')).toContainText(['Tirage vertical (unilatéral)']);
  expect(errors).toEqual([]);
});
