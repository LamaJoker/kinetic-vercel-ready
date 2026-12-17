/**
 * tests/e2e/edit-exercise-from-template.spec.ts — retour bêta (Paul) : modifier un
 * exercice perso depuis son modèle ou sa séance, sans le supprimer ni perdre sa
 * progression.
 *
 * Démo → exercice perso « Press leg horizontal » (Quadriceps) → une séance avec une
 * série → modèle : « Modifier l'exercice » sur la ligne → Ischios en secondaire →
 * retour au modèle (ligne unique) → Séances : « Modifier l'exercice » (menu de
 * l'exercice et feuille Historique) ramène à la séance, l'historique est intact.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';
const NAME = 'Press leg horizontal';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');
test.describe.configure({ timeout: 90_000 });

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(700);
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${BASE}${path}`);
  await waitForApp(page);
}

/** Séance libre avec l'exercice perso (déjà ajouté s'il est dans la séance). */
async function freeSessionWithPress(page: Page): Promise<void> {
  await open(page, '/seances');
  await page.getByRole('button', { name: /^Séance libre Commencer/ }).click();
  await page.getByLabel('Ajouter un exercice').selectOption({ label: NAME });
  const add = page.getByRole('button', { name: 'Ajouter', exact: true }).filter({ visible: true });
  if (await add.isVisible()) await add.click();
  await expect(page.getByRole('button', { name: `Objectif de ${NAME}` })).toBeVisible();
}

test('modifier un exercice perso depuis le modèle et la séance, historique gardé', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await open(page, '/onboarding');
  await clickDemoAndWaitForReload(page);

  // Exercice perso : quadriceps seulement.
  await open(page, '/exercices');
  await page.getByRole('button', { name: 'Nouvel exercice' }).click();
  await page.locator('#ex-name').fill(NAME);
  const primary = page.getByRole('group', { name: 'Muscle principal' });
  const secondary = page.getByRole('group', { name: 'Muscles secondaires' });
  await primary.getByRole('button', { name: 'Quadriceps', exact: true }).click();
  await page.getByRole('button', { name: 'Machine', exact: true }).click();
  await page.getByRole('button', { name: 'Enregistrer l’exercice' }).click();
  await expect(page.locator('.k-card').filter({ hasText: NAME })).toContainText(
    'Quadriceps · Machine',
  );

  // Une séance avec une série : la progression à garder.
  await freeSessionWithPress(page);
  await page.getByRole('button', { name: '+ Série' }).first().click();
  await page.waitForTimeout(300);
  const skip = page.getByRole('button', { name: 'Passer' });
  if (await skip.isVisible()) await skip.click();
  await page.getByRole('button', { name: 'Sauver' }).click();
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeHidden({
    timeout: 5_000,
  });

  // Modèle : « Modifier l'exercice » sur la ligne, Ischios en secondaire, retour au modèle.
  await page.getByRole('button', { name: /^Modèles/ }).click();
  await page.getByRole('button', { name: '+ Nouveau modèle' }).click();
  await page.waitForURL('**/modele');
  await waitForApp(page);
  await page.locator('#tpl-name').fill('Jambes Paul');
  await page.locator('#tpl-search').fill('Press leg');
  await page.getByRole('button', { name: NAME }).click();
  // Exercice du catalogue : pas de « Modifier l'exercice ».
  await page.locator('#tpl-search').fill('Squat');
  await page.locator('#tpl-search ~ div button').first().click();
  const edit = page.getByRole('button', { name: 'Modifier l’exercice' });
  await expect(edit).toHaveCount(1);
  await edit.click();
  await expect(page.getByRole('heading', { name: 'Modifier l’exercice' })).toBeVisible();
  await secondary.getByRole('button', { name: 'Ischios', exact: true }).click();
  await page.getByRole('button', { name: 'Enregistrer l’exercice' }).click();
  await expect(page.getByRole('heading', { name: 'Nouveau modèle' })).toBeVisible();
  await expect(page.locator('#tpl-name')).toHaveValue('Jambes Paul');
  // Une seule ligne pour l'exercice (pas de doublon ajouté à l'enregistrement).
  await expect(
    page.getByRole('spinbutton', { name: `Poids visé pour ${NAME} (kg, facultatif)` }),
  ).toHaveCount(1);
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await page.waitForURL('**/seances');

  await open(page, '/exercices');
  await expect(page.locator('.k-card').filter({ hasText: NAME })).toContainText(
    'Quadriceps (+ Ischios) · Machine',
  );

  // Séances : menu de l'exercice → formulaire → « Annuler » ramène à la séance.
  await freeSessionWithPress(page);
  await page.getByRole('button', { name: "Plus d'options pour cet exercice" }).click();
  await page.getByRole('link', { name: /Modifier l’exercice/ }).click();
  await page.waitForURL(/\/exercices\?modifier=/);
  await waitForApp(page);
  await expect(secondary.getByRole('button', { name: 'Ischios', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Annuler' }).click();
  await page.waitForURL('**/seances');
  await waitForApp(page);
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();

  // Feuille Historique : la séance d'avant est toujours là, avec le lien.
  await page.getByRole('button', { name: new RegExp(`Historique.*${NAME}`) }).click();
  const sheet = page.getByRole('dialog', { name: NAME });
  await expect(sheet.getByRole('list', { name: 'Dernières séances' }).locator('li')).toHaveCount(1);
  await expect(sheet.getByRole('link', { name: 'Modifier l’exercice' })).toBeVisible();

  expect(errors).toEqual([]);
});
