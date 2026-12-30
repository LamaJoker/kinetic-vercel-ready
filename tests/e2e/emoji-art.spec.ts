/**
 * tests/e2e/emoji-art.spec.ts — Emojis dessinés par l'app (10.20) : les mêmes sur tous les
 * téléphones, à la taille du texte ; celui qu'on tape au clavier, sans dessin, reste tel quel.
 * Un dessin pour chacun : tests/unit/emoji-art.test.ts. Plus un seul en texte dans les pages :
 * page-names.spec.ts. Bilan : recap-story.spec.ts. Amis : friends-connected.spec.ts.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';
import { drawnEmoji } from './support/emoji';
import { settled } from './support/settled';
import { stored } from './support/stored';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 60_000 });

async function openDemo(page: Page, path: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  await page.goto(BASE + path);
  await settled(page);
}

/** Côtés du dessin, et taille du texte autour. */
const size = (place: Locator) =>
  place.evaluate((el) => {
    const { width, height } = el.querySelector('svg')!.getBoundingClientRect();
    return { width, height, text: parseFloat(getComputedStyle(el).fontSize) };
  });

test('Vitalité : icône d’une tâche, choisie parmi les dessins ou tapée au clavier', async ({
  page,
}) => {
  await openDemo(page, '/vitalite');
  await page.getByRole('button', { name: 'Ajouter une tâche personnalisée' }).click();
  const sheet = page.getByRole('dialog', { name: 'Nouvelle tâche' });
  const chosen = sheet.locator('[x-emoji="$store.vitalite.newTaskIcon"]');
  await expect.poll(() => drawnEmoji(chosen)).toBe('⭐');

  await sheet.getByRole('button', { name: '🎸', exact: true }).click();
  await expect.poll(() => drawnEmoji(chosen)).toBe('🎸');
  const { width, height, text } = await size(chosen);
  expect(width).toBeCloseTo(text * 1.25, 0);
  expect(height).toBeCloseTo(width, 1);

  const typed = sheet.getByLabel('Ou tape un emoji');
  await typed.fill('🥑');
  await expect(chosen).toHaveText('🥑');
  await expect(chosen.locator('svg')).toHaveCount(0);
  await typed.fill('☀️'); // avec le signe « en couleur » qu'ajoute le clavier
  await expect.poll(() => drawnEmoji(chosen)).toBe('☀');

  // La tâche garde l'emoji choisi ; son dessin revient où elle se montre.
  await sheet.getByLabel('Titre').fill('Jouer un morceau');
  await sheet.getByRole('button', { name: '🎸', exact: true }).click();
  await sheet.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(sheet).toBeHidden();
  type Task = { title: string; icon: string };
  await expect
    .poll(async () => {
      const tasks = await stored<Task[]>(page, 'kinetic:vitalite:custom-tasks');
      return tasks?.find((t) => t.title === 'Jouer un morceau')?.icon;
    })
    .toBe('🎸');
});

test('niveau gagné : la récompense débloquée a son dessin', async ({ page }) => {
  await openDemo(page, '/vitalite');
  await stored(page, 'kinetic:xp', { xp: 3_499 });
  await page.reload();
  await settled(page);
  await page.locator('.k-swipe').first().getByRole('button').first().click();
  const card = page.locator('.k-cel-card');
  await expect(card).toContainText('Récompense débloquée');
  await expect.poll(() => drawnEmoji(card.locator('.k-cel-reward-ico'))).toBe('🧊');
});
