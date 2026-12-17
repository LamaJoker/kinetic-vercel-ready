/**
 * tests/e2e/nutrition-unloggable.spec.ts — repas pris dehors.
 *
 * Demande utilisateur : « les jours où l'on ne peut pas noter la nutrition parce qu'on mange
 * à l'extérieur […] mettre qu'il est impossible de noter, et que ce ne soit pas pris en
 * compte dans la moyenne » et « améliorer la base des plats […] pour savoir
 * approximativement à combien de calories on est ».
 *
 *   1. journée « impossible à noter » : marquée depuis le journal, sortie des moyennes de
 *      l'historique (« Non comptée »), puis comptée de nouveau ;
 *   2. base d'aliments : plats et boulangerie trouvés sans accents ni nom exact, calories
 *      d'une portion affichées, ajout au journal ;
 *   3. accessibilité (axe), 320 px sans défilement horizontal, CSP.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');
test.describe.configure({ timeout: 90_000 });

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(500);
}

async function openDemo(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  return errors;
}

async function go(page: Page, path: string): Promise<void> {
  await page.goto(`${BASE}${path}`);
  await waitForApp(page);
}

async function localDay(page: Page, offset: number): Promise<string> {
  return page.evaluate((o) => {
    const d = new Date();
    d.setDate(d.getDate() + o);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }, offset);
}

async function expectNoSeriousAxe(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .include('#app-outlet')
    .analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3)}`);
  expect(serious).toEqual([]);
}

const loggedCount = async (page: Page): Promise<number> => {
  const text = (await page.locator('[data-nh-logged]').textContent()) ?? '';
  return Number(/^(\d+)/.exec(text.trim())?.[1] ?? NaN);
};

test.describe('Nutrition : repas pris dehors', () => {
  test('journée impossible à noter : hors moyennes, « Non comptée », puis comptée de nouveau', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    const yesterday = await localDay(page, -1);

    await go(page, '/nutrition-historique');
    await expect(page.locator('[data-nh-logged]')).toContainText('jours renseignés');
    const before = await loggedCount(page);
    expect(before).toBeGreaterThan(0);
    await expect(page.locator('[data-nh-unloggable]')).toBeHidden();

    await go(page, `/nutrition?date=${yesterday}`);
    const mark = page.getByRole('button', { name: 'Journée impossible à noter' });
    await expect(mark).toBeVisible();
    await expect(page.locator('[data-nutrition-unloggable]')).toBeHidden();
    await mark.click();
    const card = page.locator('[data-nutrition-unloggable]');
    await expect(card).toContainText('Journée non comptée');
    await expect(card).toContainText('elle n’entre pas dans tes moyennes');
    await expect(mark).toBeHidden();
    await expectNoSeriousAxe(page);

    // Jour à venir : rien à marquer (il ne compte pas encore).
    await go(page, `/nutrition?date=${await localDay(page, 1)}`);
    await expect(page.getByRole('heading', { name: 'Repas prévus' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Journée impossible à noter' })).toBeHidden();

    await go(page, '/nutrition-historique');
    await expect(page.locator('[data-nh-unloggable]')).toHaveText(
      '1 jour impossible à noter, hors moyennes',
    );
    expect(await loggedCount(page)).toBe(before - 1);
    await expect(page.locator('[data-nh-days]').getByText('Non comptée')).toHaveCount(1);
    await expectNoSeriousAxe(page);

    // Rechargé : le choix est gardé.
    await go(page, `/nutrition?date=${yesterday}`);
    await expect(page.locator('[data-nutrition-unloggable]')).toBeVisible();
    await page.getByRole('button', { name: 'La compter' }).click();
    await expect(page.getByRole('button', { name: 'Journée impossible à noter' })).toBeVisible();

    await go(page, '/nutrition-historique');
    expect(await loggedCount(page)).toBe(before);
    await expect(page.locator('[data-nh-unloggable]')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('base d’aliments : plats trouvés sans accents, calories d’une portion, ajout au journal', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    await go(page, '/nutrition');
    await page.getByRole('button', { name: 'Ajouter un aliment au repas Matin' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'Chercher', exact: true }).click();
    const search = sheet.getByRole('textbox', { name: 'Rechercher un aliment' });
    await expect(search).toHaveAttribute('placeholder', 'Aliment ou plat : pizza, croissant…');

    await search.fill('chocolatine');
    await expect(sheet.getByRole('button', { name: /^Pain au chocolat/ })).toBeVisible();

    await search.fill('pizza');
    await expect(sheet.getByRole('button', { name: /^Pizza/ })).toHaveCount(4);

    await search.fill('pain d epices');
    const result = sheet.getByRole('button', { name: /^Pain d'épices/ });
    await expect(result).toContainText('1 tranche · 83 kcal');
    await expectNoSeriousAxe(page);
    await result.click();
    await sheet.getByRole('button', { name: 'Ajouter au journal' }).click();
    await expect(sheet).toBeHidden();
    await expect(
      page.locator('#app-outlet [data-k-menu]').filter({ hasText: "Pain d'épices" }),
    ).toBeVisible();

    // 320 px : ni le bouton ni la carte ne débordent.
    await page.setViewportSize({ width: 320, height: 720 });
    await page.getByRole('button', { name: 'Journée impossible à noter' }).click();
    await expect(page.locator('[data-nutrition-unloggable]')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
});
