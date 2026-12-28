/**
 * tests/e2e/notch.spec.ts — iPhone à encoche : ce qui se pose en haut d'une feuille ouverte.
 *
 * Une feuille haute montait jusque sous l'encoche. « Annuler », affiché six secondes après un
 * ajout rapide, tombait alors sur la croix : fermer la feuille retirait l'aliment. Un message de
 * deux lignes cachait la croix aussi (first-days.spec.ts). Une bande reste libre au-dessus ;
 * message et « Annuler » s'y posent tous les deux, le message devant.
 */
import { expect, test, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';
import { simulateNotch } from './support/notch';
import { covers } from './support/room';

/** Nutrition, feuille ouverte sous l'encoche, ajout rapide d'un aliment récent. */
async function quickAdd(page: Page, width: number, height: number) {
  // « Annuler » part après six secondes, un message après trois et demie : une minute ici, un
  // navigateur chargé les laisserait partir avant la mesure.
  await page.addInitScript(() => {
    const later = window.setTimeout;
    const slow = (run: TimerHandler, ms?: number, ...args: unknown[]): number =>
      later(run, ms === 6000 || ms === 3500 ? 60_000 : ms, ...args);
    Object.assign(window, { setTimeout: slow });
  });
  await page.setViewportSize({ width, height });
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);
  await page.goto('/nutrition');
  await page.getByRole('button', { name: 'Ajouter un aliment au repas Matin' }).click();
  await simulateNotch(page);
  const sheet = page.getByRole('dialog', { name: 'Ajouter un aliment' });
  // Montée : touchée en route, la feuille serait défilée par le navigateur d'essai.
  await sheet.evaluate((el) => Promise.all(el.getAnimations().map((move) => move.finished)));
  const quick = sheet.getByRole('button', { name: /^Ajouter .*kcal/ }).first();
  const food = (await quick.getAttribute('aria-label'))!.replace(/^Ajouter (.*?), .*$/, '$1');
  const eaten = page.locator(`[aria-label="Retirer ${food}"]`);
  const before = await eaten.count();
  await quick.click();

  const undo = page.getByRole('status').filter({ hasText: `${food} ajouté` });
  await expect(undo).toBeVisible();
  await expect(eaten).toHaveCount(before + 1);
  return { sheet, undo, eaten, before };
}

for (const [width, height] of [
  [390, 844],
  [375, 667],
] as const)
  test(`${width} × ${height} : après un ajout rapide, la croix ferme et l’aliment reste`, async ({
    page,
  }) => {
    const { sheet, undo, eaten, before } = await quickAdd(page, width, height);
    const cross = sheet.getByRole('button', { name: 'Fermer' });
    await expect.poll(() => covers(undo, cross)).toBe(false);
    // Un doigt au milieu de la croix : il touche ce qui est affiché là, croix ou non.
    const box = (await cross.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(sheet).toBeHidden();
    await expect(eaten).toHaveCount(before + 1);

    // La feuille fermée, « Annuler » retire encore l'aliment.
    await undo.getByRole('button', { name: 'Annuler' }).click();
    await expect(eaten).toHaveCount(before);
  });

test('un message pendant « Annuler » se lit, puis « Annuler » sert encore', async ({ page }) => {
  const { sheet, undo, eaten, before } = await quickAdd(page, 390, 844);
  await sheet.getByRole('button', { name: 'Chercher', exact: true }).click();
  const code = sheet.getByRole('textbox', { name: 'Code-barres (OpenFoodFacts)' });
  await code.fill('123');
  await code.press('Enter');

  const message = page.locator('.k-toast-stack > .k-toast').filter({ hasText: /^\s*Code-barres/ });
  await expect(message).toBeVisible();
  await expect(undo).toBeVisible();
  const inFront = (): Promise<boolean> =>
    message.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    });
  await expect.poll(inFront).toBe(true);

  await message.getByRole('button', { name: 'Fermer la notification' }).click();
  await expect(message).toHaveCount(0);
  await undo.getByRole('button', { name: 'Annuler' }).click();
  await expect(eaten).toHaveCount(before);
});
