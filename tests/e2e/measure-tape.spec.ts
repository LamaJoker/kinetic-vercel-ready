/**
 * tests/e2e/measure-tape.spec.ts — Mensurations : où passer le mètre ruban, montré en 3D.
 *
 *   1. une image par mesure, avec le ruban ; la toucher ouvre la même en grand, une à la fois ;
 *   2. en haut de la page, celle de la mesure choisie ;
 *   3. mouvement réduit : le ruban entier, immobile ;
 *   4. appareil sans 3D : la consigne écrite reste, sans case vide ;
 *   5. lecteur d'écran et contrastes, figure ouverte, en sombre et en clair.
 */
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';
import {
  difference,
  expectFigure,
  expectThumb,
  outline,
  picture,
  refuse3d,
  still,
  thumbs,
  tint,
} from './support/figure';

const BASE = 'http://localhost:3000';
const MEASURES = [
  ...['Cou', 'Épaules', 'Poitrine', 'Bras gauche', 'Bras droit', 'Taille', 'Hanches'],
  ...['Cuisse gauche', 'Cuisse droite', 'Mollet gauche', 'Mollet droit'],
];

test.describe.configure({ timeout: 90_000 });

/** Mensurations de la démo, saisie ouverte ; erreurs de page et de CSP collectées. */
async function openForm(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await show(page, '/onboarding');
  await clickDemoAndWaitForReload(page);
  await show(page, '/mensurations');
  await page.getByRole('button', { name: '+ Mesures' }).click();
  await expect(page.getByRole('heading', { name: 'Nouvelle mesure' })).toBeVisible();
  return errors;
}
async function show(page: Page, path: string): Promise<void> {
  await page.goto(BASE + path);
  await page.waitForFunction(() => 'Alpine' in window, null, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

const see = (page: Page, measure: string) =>
  page.getByRole('button', { name: `Où placer le ruban : ${measure}`, exact: true });
const large = (page: Page, measure: string) =>
  page.getByRole('img', { name: `Où placer le ruban : ${measure}`, exact: true });

test('chaque mesure a son image ; gauche et droite, chacun son côté', async ({ page }) => {
  const errors = await openForm(page);
  for (const measure of MEASURES) await expectThumb(see(page, measure));
  for (const part of ['Bras', 'Cuisse', 'Mollet']) {
    const [left, right] = [`${part} gauche`, `${part} droit${part === 'Cuisse' ? 'e' : ''}`].map(
      (measure) => see(page, measure).locator('canvas'),
    );
    const seen = await outline(left!);
    expect(difference(seen, await outline(right!, true)), part).toBeLessThan(0.03);
    expect(difference(seen, await outline(right!)), part).toBeGreaterThan(0.05);
  }
  expect(errors).toEqual([]);
});

test('toucher l’image : la même en grand, le ruban se déroule ; une seule à la fois', async ({
  page,
}) => {
  const errors = await openForm(page);
  await see(page, 'Taille').click();
  await expect(see(page, 'Taille')).toHaveAttribute('aria-expanded', 'true');
  const waist = large(page, 'Taille');
  await waist.scrollIntoViewIfNeeded();
  await expectFigure(waist);
  // Il fait le tour du corps : plus de ruban à l'arrivée que pendant le trajet.
  await expect.poll(async () => (await tint(waist)).coral).toBeGreaterThan(0.01);
  const { print } = await picture(waist);
  await expect.poll(async () => (await picture(waist)).print).not.toBe(print);
  await page.getByRole('button', { name: 'Mettre en pause' }).click();
  const paused = await still(waist);
  await page.getByRole('button', { name: 'Tourner la vue' }).click();
  await expect.poll(async () => (await picture(waist)).print).not.toBe(paused);
  await expect(page.getByText('Glisse pour tourner', { exact: true })).toBeVisible();

  await see(page, 'Hanches').click();
  await expectFigure(large(page, 'Hanches'));
  await expect(waist).toHaveCount(0);
  await expect(see(page, 'Taille')).toHaveAttribute('aria-expanded', 'false');
  await see(page, 'Hanches').click();
  await expect(large(page, 'Hanches')).toHaveCount(0);

  // Toucher une image ne change ni la saisie ni la mesure affichée en haut.
  await expect(page.locator('#f-mensurations-6')).toHaveValue('');
  await expect(page.locator('#mens-active-title')).toHaveText('Poitrine');
  expect(errors).toEqual([]);
});

test('en haut : l’image de la mesure choisie, jamais au détriment de la valeur', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = await openForm(page);
  const hero = page.locator('.k-hero').first();
  const box = thumbs(hero);
  await expectThumb(box);
  const chest = await outline(box.locator('canvas'));
  await page.getByRole('button', { name: /^Mollet G/ }).click();
  await expect(page.locator('#mens-active-title')).toHaveText('Mollet G');
  await expect
    .poll(async () => difference(await outline(box.locator('canvas')), chest))
    .toBeGreaterThan(0.1);
  // « 102,6 cm » sur une ligne, à toutes les largeurs ; sans la place, pas d'image.
  await page.getByRole('button', { name: /^Poitrine/ }).click();
  const value = hero.locator('.k-stat').first();
  await expect(value).toContainText('102,6');
  for (const width of [320, 341, 360, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const [lines, image] = await value.evaluate((p) => {
      const line = Number.parseFloat(getComputedStyle(p).lineHeight);
      const picture = p.closest('.k-hero')!.querySelector('.k-thumb')!;
      return [p.clientHeight / line, picture.clientWidth];
    });
    expect(lines, `${width} px`).toBeLessThan(1.5);
    expect(image === 0 || image >= 48, `${width} px : ${image}`).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('mouvement réduit : le ruban entier, immobile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = await openForm(page);
  await see(page, 'Poitrine').click();
  const chest = large(page, 'Poitrine');
  await chest.scrollIntoViewIfNeeded();
  await expectFigure(chest);
  await still(chest);
  expect((await tint(chest)).coral).toBeGreaterThan(0.01);
  await expect(page.getByRole('button', { name: 'Lancer le mouvement' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('appareil sans 3D : la consigne écrite reste, sans case vide', async ({ page }) => {
  await refuse3d(page);
  const errors = await openForm(page);
  const hint = page.getByText('Au nombril, en fin d’expiration, ventre relâché.');
  // Une case ne se retire qu'à l'approche de l'écran, et la page descend d'elle-même à la
  // saisie : on va à chaque endroit une fois ce trajet fini.
  await expect(async () => {
    await hint.scrollIntoViewIfNeeded();
    await expect(see(page, 'Taille')).toBeHidden({ timeout: 1_500 });
  }).toPass({ timeout: 15_000 });
  await expect(hint).toBeVisible();
  await expect(async () => {
    await page.getByRole('heading', { name: 'Mensurations' }).scrollIntoViewIfNeeded();
    await expect(thumbs(page.locator('.k-hero').first())).toHaveCount(0, { timeout: 1_500 });
  }).toPass({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

for (const theme of ['dark', 'light'] as const) {
  test(`${theme === 'dark' ? 'sombre' : 'clair'} : lisible, et dit aux lecteurs d’écran`, async ({
    page,
  }) => {
    await page.addInitScript((mode) => localStorage.setItem('kinetic:theme-mode', mode), theme);
    const errors = await openForm(page);
    await expect(page.locator('html')).toHaveAttribute('data-mode', theme);
    await see(page, 'Épaules').click();
    await expectFigure(large(page, 'Épaules'));
    // La consigne du champ est lue avec lui ; l'image du haut est un décor.
    await expect(page.getByLabel(/^Épaules/)).toHaveAccessibleDescription(
      /Au plus large des épaules/,
    );
    await expect(page.locator('.k-hero .k-thumb').first()).toHaveAttribute('aria-hidden', 'true');
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .include('#mens-form-body')
      .analyze();
    expect(violations.map((v) => `${v.id} : ${v.nodes[0]!.target.join(' ')}`)).toEqual([]);
    expect(errors).toEqual([]);
  });
}
