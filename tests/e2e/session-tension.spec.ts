/**
 * tests/e2e/session-tension.spec.ts — pour chaque muscle, un exercice en étirement et un en
 * contraction.
 *
 *   1. modèle : chaque exercice dit où il force, « À compléter » propose ce qui manque ;
 *   2. exercice perso : tension devinée d'après le nom, ou choisie ; la recherche la connaît ;
 *   3. fiche d'un exercice : la même étiquette, expliquée en une phrase.
 */
import { test, expect, type Page } from '@playwright/test';
import { isIgnorablePageError } from './support/demo';
import { exerciseSearch, pickExercise } from './support/pick-exercise';
import { stored } from './support/stored';

const BASE = 'http://localhost:3000';

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine (Expression )?(Error|Warning)|is not defined/i.test(m.text()))
      errors.push(m.text());
  });
  await open(page, '/onboarding');
  await page.getByRole('button', { name: 'Créer mon profil' }).click();
  await expect(page).not.toHaveURL(/onboarding/);
});
test.afterEach(() => expect(errors).toEqual([]));

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${BASE}${path}`);
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

const label = (page: Page, text: string) =>
  page.getByText(text, { exact: true }).filter({ visible: true });

test('modèle : ce qui manque est proposé, et ajouté à sa place', async ({ page }) => {
  await open(page, '/modele');
  await page.locator('#tpl-name').fill('Haut perso');
  await pickExercise(page, 'développé couché', 'bp');
  await pickExercise(page, 'tirage vertical', 'lat');
  const lines = page.locator('#app-outlet').getByRole('button', { name: 'Retirer', exact: true });
  await expect(lines).toHaveCount(2);

  // Deux exercices en étirement : il manque une contraction à chacun des deux muscles.
  const missing = page.locator('.k-card').filter({
    has: page.getByRole('heading', { name: 'À compléter' }),
  });
  await expect(missing.getByText('Pectoraux · en contraction')).toBeVisible();
  await expect(missing.getByText('Dos · en contraction')).toBeVisible();
  await missing
    .getByRole('button', { name: /^Ajouter / })
    .first()
    .click();
  await expect(lines).toHaveCount(3);
  await expect(missing.getByText('Pectoraux · en contraction')).toBeHidden();
  await expect(missing.getByText('Dos · en contraction')).toBeVisible();
  await missing
    .getByRole('button', { name: /^Ajouter / })
    .first()
    .click();
  await expect(lines).toHaveCount(4);
  await expect(missing).toBeHidden();
  await expect(label(page, 'En étirement')).toHaveCount(2);
  await expect(label(page, 'En contraction')).toHaveCount(2);

  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await expect(page).toHaveURL(/\/seances$/);
  const saved = await stored<{ name: string; exercises: { exerciseId: string }[] }[]>(
    page,
    'kinetic:training:templates',
  );
  const ids = saved!.find((t) => t.name === 'Haut perso')!.exercises.map((e) => e.exerciseId);
  // Chaque ajout suit l'exercice du même muscle.
  expect([ids.length, ids[0], ids[2]]).toEqual([4, 'bp', 'lat']);
});

test('exercice perso : tension devinée, modifiable, connue de la recherche', async ({ page }) => {
  await open(page, '/exercices');
  await page.getByRole('button', { name: 'Nouvel exercice' }).click();
  const tension = page.getByRole('group', { name: 'Où le muscle force le plus' });
  const stretch = tension.getByRole('button', { name: 'En étirement' });
  const contraction = tension.getByRole('button', { name: 'En contraction' });
  await expect(stretch).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#ex-name').fill('Curl incliné maison');
  await expect(stretch).toHaveAttribute('aria-pressed', 'true');
  await contraction.click();
  await expect(contraction).toHaveAttribute('aria-pressed', 'true');
  await expect(stretch).toHaveAttribute('aria-pressed', 'false');
  // Retoucher le choix revient à ce que dit le nom.
  await contraction.click();
  await expect(stretch).toHaveAttribute('aria-pressed', 'true');

  await page
    .getByRole('group', { name: 'Muscle principal' })
    .getByRole('button', { name: 'Biceps', exact: true })
    .click();
  await page.getByRole('button', { name: 'Enregistrer l’exercice' }).click();
  await expect(page.locator('.k-card').filter({ hasText: 'Curl incliné maison' })).toContainText(
    'En étirement',
  );

  await open(page, '/modele');
  await exerciseSearch(page).fill('biceps étirement');
  const results = page.getByTestId('exercise-results').filter({ visible: true });
  await expect(results.getByText('Curl incliné maison')).toBeVisible();
  await expect(results.getByText(/En contraction/)).toHaveCount(0);
});

test('fiche d’un exercice : où le muscle force le plus', async ({ page }) => {
  await open(page, '/modele');
  await exerciseSearch(page).fill('développé couché');
  const results = page.getByTestId('exercise-results').filter({ visible: true });
  await expect(results.locator('[data-exercise="bp"]')).toContainText('En étirement');
  await page
    .getByRole('button', { name: /^Voir le geste/ })
    .filter({ visible: true })
    .first()
    .click();
  await expect(results.getByText('Le muscle force le plus quand il est étiré.')).toBeVisible();
});
