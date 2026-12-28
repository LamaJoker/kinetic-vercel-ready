/**
 * tests/e2e/notch.spec.ts — iPhone à encoche : rien ne se pose sur les boutons d'une feuille.
 *
 * Une feuille haute montait jusque sous l'encoche. « Annuler », affiché six secondes après un
 * ajout rapide, tombait alors sur la croix : fermer la feuille retirait l'aliment. Un message de
 * deux lignes cachait la croix aussi (first-days.spec.ts). Une bande reste libre au-dessus.
 */
import { expect, test, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';
import { simulateNotch } from './support/notch';
import { covers } from './support/room';

/** Un doigt au milieu du bouton : il touche ce qui est affiché là, bouton ou non. */
async function tapMiddle(page: Page, box: { x: number; y: number; width: number; height: number }) {
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

for (const [width, height] of [
  [390, 844],
  [375, 667],
] as const)
  test(`${width} × ${height} : après un ajout rapide, la croix ferme et l’aliment reste`, async ({
    page,
  }) => {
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
    const cross = sheet.getByRole('button', { name: 'Fermer' });
    await expect.poll(() => covers(undo, cross)).toBe(false);
    await tapMiddle(page, (await cross.boundingBox())!);
    await expect(sheet).toBeHidden();
    await expect(eaten).toHaveCount(before + 1);

    // La feuille fermée, « Annuler » retire encore l'aliment.
    await undo.getByRole('button', { name: 'Annuler' }).click();
    await expect(eaten).toHaveCount(before);
  });
