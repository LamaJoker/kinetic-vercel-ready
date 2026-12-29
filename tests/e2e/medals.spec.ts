/**
 * tests/e2e/medals.spec.ts — succès et défis (10.17) : des dessins de l'app à la place des emojis,
 * les mêmes sur tous les téléphones, et des badges verrouillés qui se reconnaissent.
 * Données et fichiers générés : tests/unit/medal-art.test.ts.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

const BASE = 'http://localhost:3000';
/** Médailles du catalogue ; les défis ont les leurs, plus haut dans la page. */
const BADGES = '.k-stagger .k-medal';

test.describe.configure({ timeout: 60_000 });

async function openDemo(page: Page, path: string): Promise<void> {
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  await page.goto(BASE + path);
}

async function allBadges(page: Page): Promise<Locator> {
  await openDemo(page, '/achievements');
  await page.getByRole('button', { name: /^Tout afficher \(\d+\)$/ }).click();
  const badges = page.locator(BADGES);
  await expect(badges).toHaveCount(39);
  return badges;
}

/** Dessins vides, ou qui sortent de leur médaille. */
const misdrawn = (medals: Locator): Promise<string[]> =>
  medals.evaluateAll((all) =>
    all.flatMap((medal) => {
      const face = medal.querySelector('.k-medal-face')!.getBoundingClientRect();
      const boxes = [...medal.querySelectorAll('.k-medal-face path')].map((p) =>
        p.getBoundingClientRect(),
      );
      const inside = (b: DOMRect): boolean =>
        b.width + b.height > 4 &&
        b.left >= face.left &&
        b.right <= face.right &&
        b.top >= face.top &&
        b.bottom <= face.bottom;
      return boxes.length > 0 && boxes.every(inside)
        ? []
        : [`${medal.parentElement?.textContent?.trim().slice(0, 30)} : ${boxes.length} tracés`];
    }),
  );

/**
 * Part de chaque médaille qui se détache nettement de son fond (contraste d'au moins 3, la règle
 * des images), sur l'image de l'écran : ce que l'on voit, pas ce que dit la feuille de style.
 */
async function clearParts(page: Page, medals: Locator): Promise<number[]> {
  const faces = await medals.evaluateAll((all) =>
    all.map((m) => {
      const { x, y, width, height } = m.querySelector('.k-medal-face')!.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );
  const png = (await page.screenshot({ scale: 'css' })).toString('base64');
  return page.evaluate(
    async ({ png, faces }) => {
      const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [image.width, image.height];
      const screen = canvas.getContext('2d', { willReadFrequently: true })!;
      screen.drawImage(image, 0, 0);
      const channel = (v: number): number =>
        v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
      return faces.map(({ x, y, width, height }) => {
        const px = screen.getImageData(x, y, width, height).data;
        const light: number[] = [];
        for (let i = 0; i < px.length; i += 4)
          light.push(
            0.2126 * channel(px[i]!) + 0.7152 * channel(px[i + 1]!) + 0.0722 * channel(px[i + 2]!),
          );
        const ground = [...light].sort((a, b) => a - b)[light.length >> 1]! + 0.05;
        const clear = light.filter(
          (l) => Math.max(l + 0.05, ground) / Math.min(l + 0.05, ground) >= 3,
        );
        return clear.length / light.length;
      });
    },
    { png, faces },
  );
}

test('Succès : chaque badge a son dessin, entier dans sa médaille, et plus aucun emoji', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  // Quitté en plein chargement, l'accueil s'en plaint dans Safari : seule compte la page Succès.
  page.on('framenavigated', () => (errors.length = 0));
  const badges = await allBadges(page);
  expect(await misdrawn(badges)).toEqual([]);
  const drawn = await badges.evaluateAll(
    (all) => new Set(all.map((m) => m.querySelector('path:last-child')!.getAttribute('d'))).size,
  );
  expect(drawn, '21 badges différents et 3 mouvements de force').toBe(24);
  expect(await page.locator('#app-outlet').textContent()).not.toMatch(/\p{Emoji_Presentation}/u);
  expect(errors, 'un tracé mal écrit se signale dans la console').toEqual([]);
});

for (const mode of ['dark', 'light'] as const) {
  test(`badges verrouillés : dessin bien visible, mode ${mode === 'dark' ? 'sombre' : 'clair'}`, async ({
    page,
  }) => {
    await page.addInitScript((m) => localStorage.setItem('kinetic:theme-mode', m), mode);
    await allBadges(page);
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
    // Toute la page d'un coup : une seule image pour tous les badges. Une carte hors écran n'est
    // dessinée qu'en y arrivant (content-visibility), d'où l'attente.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: 390, height });
    const locked = page.locator(`${BADGES}.is-locked`);
    expect(await locked.count()).toBeGreaterThan(10);
    await expect
      .poll(async () => (await clearParts(page, locked)).filter((part) => part < 0.04), {
        message: 'une silhouette noire sur fond sombre donnait 0',
        timeout: 15_000,
      })
      .toEqual([]);
  });
}

test('défis : dessins dans les anneaux, à relever, réussis et sur l’accueil', async ({ page }) => {
  await openDemo(page, '/');
  const home = page.locator('[data-home-card="challenge"] .k-medal');
  await expect(home.locator('svg')).toBeVisible();
  expect(await misdrawn(home)).toEqual([]);

  await page.goto(`${BASE}/achievements`);
  const challenges = page.locator('#defis .k-medal');
  await expect(challenges.first().locator('svg')).toBeVisible();
  expect(await challenges.count()).toBeGreaterThan(6);
  expect(await misdrawn(challenges)).toEqual([]);
  // La pastille reste dans son anneau, même en très grand texte sur un très petit écran.
  await page.evaluate(() => document.documentElement.setAttribute('data-text-size', 'xl'));
  await page.setViewportSize({ width: 320, height: 568 });
  expect(await misdrawn(challenges)).toEqual([]);
  const ring = page.locator('#defis .k-ring-box').first();
  const [outer, inner] = [await ring.boundingBox(), await ring.locator('.k-medal').boundingBox()];
  expect(inner!.width / outer!.width).toBeCloseTo(0.64, 1);
  expect(inner!.x + inner!.width / 2).toBeCloseTo(outer!.x + outer!.width / 2, 0);
});

test('« Défi réussi ! » montre le dessin du défi', async ({ page }) => {
  await openDemo(page, '/achievements');
  await page.getByRole('button', { name: 'Créer un défi' }).click();
  await page.getByLabel('Cible').fill('2'); // la démo a déjà plus de deux séances ce mois-ci
  await page.getByRole('button', { name: 'Créer le défi' }).click();
  const card = page.locator('.k-cel-card');
  await expect(card).toContainText('Défi réussi !');
  await expect(card.locator('.k-cel-art svg path').last()).toBeVisible();
  await expect(card.locator('.k-cel-medal b')).toBeHidden();
  await expect(card).not.toContainText('svg');
});
