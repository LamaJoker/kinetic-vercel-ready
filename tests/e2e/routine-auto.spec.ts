/**
 * tests/e2e/routine-auto.spec.ts — tâches de la routine qui se cochent toutes seules.
 *
 *   1. « Atteindre ton objectif de protéines » suit le journal du jour : cochée par l'aliment qui
 *      fait passer l'objectif, décochée s'il est retiré, recochée par « Annuler » ;
 *   2. « Boire … d'eau » nomme l'objectif de la personne : le même sur l'accueil, en Nutrition et
 *      dans la routine (autrefois « 2 L » pour tout le monde).
 */
import { expect, test, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

// Longs parcours (démo, rechargements, une dizaine d'appuis) : 11 s sur Safari seul, trois fois plus
// quand la machine est chargée.
test.describe.configure({ timeout: 90_000 });

const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|Content Security|is not defined/i.test(m.text()) && m.type() !== 'log')
      errors.push(m.text());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() =>
    localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now())),
  );
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);
});
test.afterEach(() => expect(errors).toEqual([]));

/** Change d'onglet sans recharger : ce que l'app affiche doit déjà avoir suivi. */
const tab = (page: Page, name: RegExp) =>
  page.getByRole('link', { name }).filter({ visible: true }).first().click();
const task = (page: Page, title: string) =>
  page.locator('.k-list.k-stagger > *').filter({ hasText: title });
const ticked = (page: Page, title: string) =>
  task(page, title).getByRole('button', { name: 'Annuler la complétion de cette tâche' });

test('protéines : la tâche suit le journal du jour', async ({ page }) => {
  const PROTEIN = 'Atteindre ton objectif de protéines';
  await tab(page, /^Récup/);
  await expect(task(page, PROTEIN)).toBeVisible();
  await expect(ticked(page, PROTEIN)).toBeHidden();

  await tab(page, /^Nutrition/);
  await page.getByRole('button', { name: 'Ajouter un aliment au repas Dîner' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Chercher', exact: true }).click();
  await sheet.getByRole('textbox', { name: 'Rechercher un aliment' }).fill('blanc de poulet');
  await sheet
    .getByRole('button', { name: /^Blanc de poulet/ })
    .first()
    .click();
  await sheet.getByRole('button', { name: 'En grammes' }).click();
  await sheet.getByRole('spinbutton', { name: /Quantité/ }).fill('400');
  await sheet.getByRole('button', { name: 'Ajouter au journal' }).click();
  await expect(sheet).toBeHidden();
  // Démo au niveau 5 : 50 points et le bonus de 20 %, annoncés ensemble.
  await expect(page.getByText(`+60 XP — ${PROTEIN} ✓`)).toBeVisible();

  await tab(page, /^Récup/);
  await expect(ticked(page, PROTEIN)).toBeVisible();
  await page.reload();
  await expect(ticked(page, PROTEIN)).toBeVisible();

  // Retiré : l'objectif n'est plus atteint. « Annuler » : il l'est de nouveau.
  await tab(page, /^Nutrition/);
  await page
    .getByRole('region', { name: 'Dîner' })
    .getByRole('button', { name: 'Retirer Blanc de poulet' })
    .click();
  await expect(page.getByText(`Tâche « ${PROTEIN} » annulée : 60 XP retirés`)).toBeVisible();
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await tab(page, /^Récup/);
  await expect(ticked(page, PROTEIN)).toBeVisible();
});

test('eau : un seul objectif, sur l’accueil, en Nutrition et dans la routine', async ({ page }) => {
  await tab(page, /^Récup/);
  await expect(task(page, "Boire 2,75 L d'eau")).toBeVisible(); // d'après le poids de la démo

  const settings = page.getByRole('button', {
    name: "Régler l'objectif d'eau et la taille du verre",
  });
  await tab(page, /^Accueil/);
  await settings.click();
  const sheet = page.getByRole('dialog', { name: 'Eau' });
  await expect(sheet.getByText("L'objectif atteint coche « Boire 2,75 L d'eau »")).toBeVisible();
  await sheet.getByRole('button', { name: 'Objectif : 250 ml de plus' }).click();
  await expect(sheet.getByText("L'objectif atteint coche « Boire 3 L d'eau »")).toBeVisible();
  await sheet.getByRole('button', { name: 'OK', exact: true }).click();

  await tab(page, /^Nutrition/);
  await page.locator('#nutrition-reperes > summary').click();
  await expect(page.getByText('Eau par jour').locator('..')).toContainText(/Eau par jour\s*3\s*L/);

  await tab(page, /^Récup/);
  await expect(task(page, "Boire 3 L d'eau")).toBeVisible();
  await page.reload();
  await expect(task(page, "Boire 3 L d'eau")).toBeVisible();
  await expect(task(page, "Boire 2,75 L d'eau")).toHaveCount(0);
  await expect(ticked(page, "Boire 3 L d'eau")).toBeHidden();

  // Baissé jusqu'aux trois verres déjà bus : la tâche se coche en refermant la feuille.
  await tab(page, /^Accueil/);
  await settings.click();
  const less = sheet.getByRole('button', { name: 'Objectif : 250 ml de moins' });
  for (let ml = 3000; ml > 750; ml -= 250) await less.click();
  await expect(sheet.getByText("L'objectif atteint coche « Boire 750 ml d'eau »")).toBeVisible();
  await sheet.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page.getByText("XP — Boire 750 ml d'eau ✓")).toBeVisible();
  await tab(page, /^Récup/);
  await expect(ticked(page, "Boire 750 ml d'eau")).toBeVisible();
});
