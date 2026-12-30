/**
 * tests/e2e/avatar.spec.ts — Photo de profil (10.20) : la choisir, la cadrer du doigt, la revoir
 * partout, la changer, la retirer. Une vraie image passe par le vrai décodage du navigateur ;
 * ce qui est écrit et les réglages du cadre : tests/unit/avatar-sheet.test.ts et avatar-crop.test.ts.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { isIgnorablePageError } from './support/demo';
import { twoColors, withExif } from './support/pictures';
import { settled } from './support/settled';
import { stored } from './support/stored';

const BASE = 'http://localhost:3000';
const RED = [224, 32, 32];
const BLUE = [32, 64, 224];

test.describe.configure({ timeout: 60_000 });

/** Profil ouvert par un invité, sans prénom : l'avatar montre une silhouette. */
async function openProfile(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  await page.addInitScript(() => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
  });
  await page.goto(`${BASE}/profile`);
  await settled(page);
  return errors;
}

const avatar = (page: Page) => page.getByRole('button', { name: 'Photo de profil', exact: true });
const sheet = (page: Page) => page.locator('[data-avatar-sheet] [role=dialog]');
const frame = (page: Page) => page.getByTestId('avatar-frame');
const homeAvatar = (page: Page) =>
  page.locator('#app-outlet').getByRole('link', { name: 'Profil', exact: true });

async function choose(page: Page, buffer: Buffer, name = 'moi.jpg'): Promise<void> {
  await avatar(page).click();
  await expect(sheet(page)).toBeVisible();
  const mimeType = 'image/jpeg';
  await page.locator('input[name=avatarFile]').setInputFiles({ name, mimeType, buffer });
}

/** Taille d'origine et couleurs, à gauche, au milieu et à droite de l'image affichée. */
const look = (image: Locator) =>
  image.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const canvas = document.createElement('canvas');
    const [w, h] = [img.naturalWidth, img.naturalHeight];
    [canvas.width, canvas.height] = [w, h];
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const at = (x: number) =>
      [...ctx.getImageData(Math.round(x * w), h / 2, 1, 1).data].slice(0, 3);
    return { size: [w, h], left: at(0.1), middle: at(0.5), right: at(0.9) };
  });

function near(color: number[], expected: number[]): void {
  color.forEach((v, i) => expect(Math.abs(v - expected[i]!), String(color)).toBeLessThan(24));
}

/**
 * Milieu et largeur du cadre, une fois la feuille en place. Elle monte en 380 ms : mesuré avant,
 * le cadre est jusqu'à 300 px trop bas, et le doigt tombait sur le curseur de zoom.
 */
async function frameCentre(page: Page): Promise<{ x: number; y: number; width: number }> {
  await frame(page).hover(); // attend que le cadre ne bouge plus et prenne les appuis
  const { x, y, width, height } = (await frame(page).boundingBox())!;
  return { x: x + width / 2, y: y + height / 2, width };
}

async function drag(page: Page, dx: number): Promise<void> {
  const { x, y, width } = await frameCentre(page);
  await page.mouse.down();
  await page.mouse.move(x + dx * width, y, { steps: 5 });
  await page.mouse.up();
}

test('choisie, cadrée du doigt, revue sur l’accueil après un redémarrage, puis retirée', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const errors = await openProfile(page);
  await expect(avatar(page).locator('img')).toHaveCount(0);

  const secret = 'GPS 48.8583 N 2.2945 E';
  const photo = withExif(await twoColors(page), secret);
  expect(photo.includes(secret)).toBe(true);
  await choose(page, photo);
  await expect(sheet(page)).toHaveAccessibleName('Cadre ta photo');
  // Sans profil d'ami, personne à qui la montrer : l'interrupteur n'est pas proposé.
  await expect(sheet(page).getByText('Montrer à mes amis')).toBeHidden();
  await drag(page, 0.6); // vers la droite : seule la moitié gauche, rouge, reste dans le rond
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await sheet(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(sheet(page)).toBeHidden();

  const shown = await look(avatar(page).locator('img'));
  expect(shown.size).toEqual([256, 256]);
  for (const color of [shown.left, shown.middle, shown.right]) near(color, RED);

  // Ce qui est gardé : une petite image redessinée, sans le lieu de prise de vue.
  const kept = (await stored<{ src: string; shared: boolean }>(page, 'kinetic:avatar'))!;
  expect(kept.shared).toBe(false);
  expect(kept.src.length).toBeLessThanOrEqual(40_000);
  const bytes = Buffer.from(kept.src.split(',')[1]!, 'base64');
  expect(bytes.includes('Exif')).toBe(false);
  expect(bytes.includes(secret)).toBe(false);

  await page.goto(`${BASE}/`);
  await settled(page);
  near((await look(homeAvatar(page).locator('img'))).middle, RED);

  await page.goto(`${BASE}/profile`);
  await avatar(page).click();
  await expect(sheet(page).getByText('Montrer à mes amis')).toBeHidden();
  await sheet(page).getByRole('button', { name: 'Retirer la photo' }).click();
  await expect(avatar(page).locator('img')).toHaveCount(0);
  await expect(avatar(page).locator('.k-avatar-icon')).toBeVisible();
  await page.goto(`${BASE}/`);
  await settled(page);
  await expect(homeAvatar(page).locator('img')).toHaveCount(0);
  await expect(homeAvatar(page).locator('.k-avatar-icon')).toBeVisible();
  expect(errors).toEqual([]);
});

test('photo illisible : c’est dit ; au clavier : cadrer, zoomer, annuler, changer', async ({
  page,
}) => {
  const errors = await openProfile(page);
  await choose(page, Buffer.from('pas une image'));
  await expect(sheet(page).getByRole('alert')).toContainText('Photo illisible ici');
  expect(await stored(page, 'kinetic:avatar')).toBeUndefined();

  const photo = { name: 'moi.jpg', mimeType: 'image/jpeg', buffer: await twoColors(page) };
  await page.locator('input[name=avatarFile]').setInputFiles(photo);
  await expect(frame(page)).toBeVisible();
  await expect(sheet(page).getByRole('alert')).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).include('[data-avatar-sheet]').analyze();
  expect(violations.map((v) => v.id)).toEqual([]);

  // « Annuler » : retour au choix, rien d'enregistré.
  await sheet(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(sheet(page)).toHaveAccessibleName('Photo de profil');
  expect(await stored(page, 'kinetic:avatar')).toBeUndefined();

  // Clavier : la flèche gauche amène la moitié droite, bleue ; le curseur rapproche.
  await page.locator('input[name=avatarFile]').setInputFiles(photo);
  await frame(page).focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowLeft');
  const zoom = sheet(page).getByRole('slider', { name: 'Zoom' });
  const width = () => frame(page).evaluate((el) => el.querySelector('img')!.offsetWidth);
  const before = await width();
  await zoom.focus();
  await page.keyboard.press('PageUp');
  await expect.poll(async () => (await width()) / before).toBeGreaterThan(1.05);
  await sheet(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(sheet(page)).toBeHidden();
  const shown = await look(avatar(page).locator('img'));
  for (const color of [shown.left, shown.middle, shown.right]) near(color, BLUE);
  await expect(avatar(page)).toBeFocused(); // le focus revient au bouton qui a ouvert la feuille

  // Une autre photo remplace la première.
  await choose(page, await twoColors(page));
  await drag(page, 0.6);
  await sheet(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(sheet(page)).toBeHidden();
  near((await look(avatar(page).locator('img'))).middle, RED);
  expect(errors).toEqual([]);
});

test('deux doigts qui s’écartent zooment, sans fermer la feuille ni zoomer la page', async ({
  page,
  browserName,
  isMobile,
}) => {
  test.skip(browserName !== 'chromium' || !isMobile, 'Doigts simulés par Chrome seulement.');
  await openProfile(page);
  await choose(page, await twoColors(page));
  const { x: cx, y: cy } = await frameCentre(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, gap: number | null, down = 0) =>
    cdp.send('Input.dispatchTouchEvent', {
      type: type as 'touchStart',
      touchPoints:
        gap === null
          ? []
          : [
              { x: cx - gap, y: cy + down, id: 1 },
              { x: cx + gap, y: cy + down, id: 2 },
            ],
    });
  await touch('touchStart', 20);
  for (let gap = 25; gap <= 60; gap += 5) await touch('touchMove', gap);
  for (let down = 10; down <= 120; down += 10) await touch('touchMove', 60, down);
  await touch('touchEnd', null);
  const zoom = sheet(page).getByRole('slider', { name: 'Zoom' });
  expect(Number(await zoom.inputValue())).toBeCloseTo(3, 0); // écart triplé
  await expect(sheet(page)).toBeVisible();
  expect(await page.evaluate(() => window.visualViewport!.scale)).toBe(1);
});
