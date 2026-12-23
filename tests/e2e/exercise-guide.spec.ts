/**
 * tests/e2e/exercise-guide.spec.ts — voir le geste, remplacer un exercice.
 *
 *   1. fiche ouverte depuis la recherche, avant d'ajouter : schéma et étapes ;
 *   2. remplacer après une série : la série reste sur l'exercice fait, le nouveau suit.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';
import { exerciseSearch, pickExercise } from './support/pick-exercise';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 90_000 });

async function freeSession(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  const ready = async () => {
    await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  };
  await page.goto(`${BASE}/onboarding`);
  await ready();
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/seances`);
  await ready();
  await page.getByRole('button', { name: /^Séance libre Commencer/ }).click();
  return errors;
}

test('recherche : la fiche s’ouvre sous la ligne, sans ajouter l’exercice', async ({ page }) => {
  const errors = await freeSession(page);
  await exerciseSearch(page).fill('nordic');
  const see = page.getByRole('button', { name: 'Voir le geste : Nordic ischios' });
  await see.click();
  await expect(see).toHaveAttribute('aria-expanded', 'true');
  const results = page.getByTestId('exercise-results').filter({ visible: true });
  await expect(results.getByText('Laisse-toi descendre vers l’avant')).toBeVisible();
  await expect(results.locator('.k-ill svg')).toBeVisible();
  await see.click();
  await expect(results.locator('.k-ill')).toHaveCount(0);
  await pickExercise(page, 'nordic', 'nordicham');
  await expect(
    page.getByRole('button', { name: 'Voir comment exécuter cet exercice' }).last(),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('remplacer après une série : elle reste sur l’exercice fait', async ({ page }) => {
  const errors = await freeSession(page);
  await pickExercise(page, 'developpe couche barre', 'bp');
  await page
    .getByRole('button', { name: /^Ajouter la série|^\+ Série|^Valider/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Remplacer cet exercice' }).first().click();
  const choice = page.getByRole('button', { name: /Même geste/ });
  await expect(choice.first()).toBeVisible();
  const name = (await choice.first().locator('span span').first().innerText()).trim();
  await choice.first().click();
  const entries = await page.evaluate(() => {
    const el = document.querySelector('[x-data="seances"]')!;
    const data = (
      window as unknown as {
        Alpine: {
          $data(e: Element): {
            currentSession: { entries: Array<{ exerciseId: string; sets: unknown[] }> };
            exerciseName(id: string): string;
          };
        };
      }
    ).Alpine.$data(el);
    return data.currentSession.entries.map((e) => [data.exerciseName(e.exerciseId), e.sets.length]);
  });
  expect(entries).toEqual([
    ['Développé couché', 1],
    [name, 0],
  ]);
  expect(errors).toEqual([]);
});
