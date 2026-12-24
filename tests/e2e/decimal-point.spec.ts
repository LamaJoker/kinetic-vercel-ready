/**
 * « 72.5 » tapé avec la touche point sur un téléphone en français : le navigateur lit
 * « 72. » comme vide un instant, et la liaison du champ effaçait alors le texte. Il ne
 * restait que « 5 », enregistré tel quel.
 */
import { expect, test, type Page } from '@playwright/test';

// Chrome lit les nombres dans la langue du système, Safari dans celle du contexte.
test.use({
  locale: 'fr-FR',
  launchOptions: { env: { ...process.env, LANGUAGE: 'fr-FR' } },
});

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.waitForFunction(() => 'Alpine' in window);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

/** Remplace le contenu du champ touche par touche, comme au clavier du téléphone. */
async function type(page: Page, id: string, text: string): Promise<void> {
  const field = page.locator(id);
  await expect(field).toBeVisible();
  await field.focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(text);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
    localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
  });
});

test('point ou virgule : la charge et la pesée gardent tous leurs chiffres', async ({ page }) => {
  await open(page, '/plates');
  for (const text of ['72.5', '72,5']) {
    await type(page, '#f-plates-1', text);
    await expect(page.locator('#f-plates-1'), text).toHaveValue('72.5');
    await expect(page.getByText('Total 72,5 kg')).toBeVisible();
  }

  await open(page, '/bodyweight?saisie=1');
  await type(page, '#f-bodyweight-1', '72.5');
  await expect(page.locator('#f-bodyweight-1')).toHaveValue('72.5');
  await type(page, '#f-bodyweight-3', '70.5');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.locator('.k-hero')).toContainText('72,5');
  await expect(page.locator('.k-hero')).toContainText('Encore 2,0 kg');
});

test('frappe illisible : en quittant le champ, il montre la valeur gardée', async ({ page }) => {
  await open(page, '/bodyweight?saisie=1');
  const goal = page.locator('#f-bodyweight-3');
  await type(page, '#f-bodyweight-3', '70.5');
  await goal.blur();
  for (const [text, kept] of [
    ['-', '70.5'],
    ['68.', '68'],
  ] as const) {
    await type(page, '#f-bodyweight-3', text);
    await goal.blur();
    await expect(goal, text).toHaveValue(kept);
  }
  await open(page, '/bodyweight?saisie=1');
  await expect(goal).toHaveValue('68');
});
