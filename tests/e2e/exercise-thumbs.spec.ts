/**
 * tests/e2e/exercise-thumbs.spec.ts — Petites images 3D : reconnaître un exercice sans lire.
 *
 *   1. choix d'un exercice : une image par ligne ; la toucher ouvre la fiche, sans rien ajouter ;
 *   2. séance du jour : les muscles à travailler, sur un corps de face et de dos ;
 *   3. en séance, à la place d'un exercice, dans l'historique, les records et la mobilité ;
 *   4. exercice perso : un corps debout, ses muscles en couleur ;
 *   5. thème clair : l'image suit, sans recharger ; appareil sans 3D : aucune case vide.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';
import { expectFigure, refuse3d } from './support/figure';
import { exerciseSearch } from './support/pick-exercise';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 90_000 });

/** Démo ouverte ; erreurs de page et de CSP collectées. */
async function openDemo(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await show(page, '/onboarding');
  await clickDemoAndWaitForReload(page);
  return errors;
}
async function show(page: Page, path: string): Promise<void> {
  await page.goto(BASE + path);
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

/** L'image : part peinte, part en corail (muscles principaux), et clarté moyenne de 0 à 255. */
const tint = (canvas: Locator) =>
  canvas.evaluate((el) => {
    const { width, height } = el as HTMLCanvasElement;
    const pen = (el as HTMLCanvasElement).getContext('2d')!;
    const { data } = pen.getImageData(0, 0, width || 1, height || 1);
    let [painted, coral, light] = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! < 200) continue;
      painted++;
      if (data[i]! - data[i + 2]! > 50) coral++;
      light += (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
    }
    const all = width * height || 1;
    return { painted: painted / all, coral: coral / all, light: light / (painted || 1) };
  });

/** La case montre un corps et ses muscles en couleur. La page peut encore se remplir au-dessus. */
async function expectThumb(box: Locator): Promise<void> {
  const canvas = box.locator('canvas');
  await expect(async () => {
    await box.scrollIntoViewIfNeeded();
    await expect(canvas).toHaveCSS('opacity', '1', { timeout: 1_500 });
  }).toPass({ timeout: 15_000 });
  const { painted, coral } = await tint(canvas);
  expect(painted, 'corps').toBeGreaterThan(0.05);
  expect(coral, 'muscles en couleur').toBeGreaterThan(0.001);
}
const thumbs = (area: Page | Locator) => area.locator('.k-thumb').filter({ visible: true });

test('choix d’un exercice : une image par ligne, la toucher ouvre la fiche', async ({ page }) => {
  const errors = await openDemo(page);
  await show(page, '/seances');
  await page.getByRole('button', { name: /^Séance libre Commencer/ }).click();
  await exerciseSearch(page).fill('tractions');
  const see = page.getByRole('button', { name: 'Voir le geste : Tractions', exact: true });
  await expectThumb(see);
  await see.click();
  await expect(see).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#seances-current article')).toHaveCount(0);

  // La même case, un autre exercice : l'image change.
  const first = thumbs(page.getByTestId('exercise-results').filter({ visible: true })).first();
  await exerciseSearch(page).fill('leg curl');
  await expect(
    page.getByRole('button', { name: /^Voir le geste : Leg curl/ }).first(),
  ).toBeVisible();
  await expectThumb(first);
  expect(errors).toEqual([]);
});

test('séance du jour : les muscles à travailler, puis une image par exercice', async ({ page }) => {
  const errors = await openDemo(page);
  await show(page, '/seances');
  const today = page.getByRole('region', { name: 'Séance du jour' });
  const body = today.getByRole('img', { name: /^Muscles de la séance : \S/ });
  await expectFigure(body);
  expect((await tint(body)).coral).toBeGreaterThan(0.001);
  await today.getByRole('button', { name: /^Commencer la séance/ }).click();

  const see = page.getByRole('button', { name: 'Voir comment exécuter cet exercice' });
  await expectThumb(see.first());
  await see.first().click();
  await expect(page.getByText('Comment exécuter', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Remplacer cet exercice' }).first().click();
  const others = page.locator('.k-row').filter({ hasText: 'Même geste' });
  await expectThumb(thumbs(others.first()));
  expect(errors).toEqual([]);
});

test('historique, records et mobilité : on reconnaît le geste', async ({ page }) => {
  const errors = await openDemo(page);
  await show(page, '/seances');
  await page.locator('[id^="history-"] button').first().click();
  await expectThumb(thumbs(page.locator('[id^="history-"]').first()).first());

  await show(page, '/records');
  await expectThumb(thumbs(page).first());
  await show(page, '/progression?tab=records');
  await expectThumb(thumbs(page).first());

  await show(page, '/mobilite');
  await expectThumb(thumbs(page.locator('a[href*="routine="]')).first());
  await expectThumb(thumbs(page.locator('a[href*="test="]')).first());
  await show(page, '/mobilite?routine=echauffer-squat');
  await expectThumb(thumbs(page).first());
  expect(errors).toEqual([]);
});

test('exercice perso : un corps debout, ses muscles en couleur', async ({ page }) => {
  const errors = await openDemo(page);
  await show(page, '/exercices');
  await page.getByRole('button', { name: 'Nouvel exercice' }).click();
  await page.locator('#ex-name').fill('Développé convergent');
  const primary = page.getByRole('group', { name: 'Muscle principal' });
  await primary.getByRole('button', { name: 'Pectoraux', exact: true }).click();
  await page.getByRole('button', { name: 'Enregistrer l’exercice' }).click();
  const card = page.locator('.k-card').filter({ hasText: 'Développé convergent' });
  await expectThumb(thumbs(card));
  expect(errors).toEqual([]);
});

test('thème changé pendant que la liste est affichée : les images suivent', async ({ page }) => {
  await openDemo(page);
  await show(page, '/records');
  const box = thumbs(page).first();
  await expectThumb(box);
  const dark = await tint(box.locator('canvas'));
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-mode', 'light');
    window.dispatchEvent(new CustomEvent('kinetic:theme-changed'));
  });
  await expect
    .poll(async () => (await tint(box.locator('canvas'))).light)
    .toBeGreaterThan(dark.light + 5);
});

test('appareil sans 3D : l’icône reste sur le bouton, aucune case vide ailleurs', async ({
  page,
}) => {
  await refuse3d(page);
  const errors = await openDemo(page);
  await show(page, '/seances');
  await page.getByRole('button', { name: /^Séance libre Commencer/ }).click();
  await exerciseSearch(page).fill('tractions');
  const see = page.getByRole('button', { name: 'Voir le geste : Tractions', exact: true });
  await expect(see.locator('svg')).toBeVisible();
  await see.click();
  await expect(see).toHaveAttribute('aria-expanded', 'true');

  await show(page, '/records');
  await expect(
    page
      .locator('a.k-card')
      .filter({ has: page.locator('.k-stat') })
      .first(),
  ).toBeVisible();
  await expect(thumbs(page.locator('.k-card').first())).toHaveCount(0);
  expect(errors).toEqual([]);
});
