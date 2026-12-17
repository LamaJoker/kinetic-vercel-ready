/**
 * tests/e2e/photos.spec.ts — Photos de progrès (onglet Corps).
 *
 * Avec la démo (3 photos de face, 1 de profil) :
 *   1. deux boutons d'ajout : appareil photo (capture) et galerie (plusieurs photos) ;
 *   2. deux JPEG datés par leur EXIF choisis dans la galerie : feuille de validation
 *      (type de chaque photo, date de prise de vue), « Ajouter 2 photos » ;
 *   3. comparaison pose par pose, galerie filtrée, modification de pose et de date ;
 *   4. tout est relu après rechargement ; Annuler n'enregistre rien ;
 *   5. accessibilité (axe), 320 px sans défilement horizontal, aucune erreur CSP.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');
test.describe.configure({ timeout: 120_000 });

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(700);
}

async function openDemoPhotos(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  await waitForApp(page);
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Corps' })
    .click();
  await page.waitForURL(`${BASE}/bodyweight`);
  await page
    .getByRole('navigation', { name: 'Corps' })
    .getByRole('link', { name: 'Photos' })
    .click();
  await page.waitForURL(`${BASE}/photos`);
  await expect(page.getByRole('heading', { level: 1, name: 'Photos de progrès' })).toBeVisible();
  await expect(page.locator('#app-outlet')).toBeFocused();
  return errors;
}

/** Segment APP1 « Exif » avec DateTimeOriginal (big ou little endian). */
function exifSegment(dateTime: string, le: boolean): Buffer {
  const tiff = Buffer.alloc(64);
  const u16 = (v: number, o: number) => (le ? tiff.writeUInt16LE(v, o) : tiff.writeUInt16BE(v, o));
  const u32 = (v: number, o: number) => (le ? tiff.writeUInt32LE(v, o) : tiff.writeUInt32BE(v, o));
  tiff.write(le ? 'II' : 'MM', 0, 'latin1');
  u16(42, 2);
  u32(8, 4);
  u16(1, 8);
  u16(0x8769, 10);
  u16(4, 12);
  u32(1, 14);
  u32(26, 18);
  u16(1, 26);
  u16(0x9003, 28);
  u16(2, 30);
  u32(20, 32);
  u32(44, 36);
  tiff.write(dateTime, 44, 'latin1');
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

/** JPEG de 300 × 400 (dessiné par le navigateur) daté par son EXIF. */
async function testJpeg(page: Page, color: string, dateTime: string, le: boolean) {
  const b64 = await page.evaluate((c) => {
    const cv = document.createElement('canvas');
    cv.width = 300;
    cv.height = 400;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 300, 400);
    return cv.toDataURL('image/jpeg', 0.8).split(',')[1]!;
  }, color);
  const jpeg = Buffer.from(b64, 'base64');
  return Buffer.concat([jpeg.subarray(0, 2), exifSegment(dateTime, le), jpeg.subarray(2)]);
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

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Nouvelles photos' });
const galleryInput = (page: Page) => page.locator('#app-outlet input[type=file][multiple]');

test('galerie : deux photos datées par leur EXIF, types choisis, comparaison par pose, modification, rechargement', async ({
  page,
}) => {
  const errors = await openDemoPhotos(page);

  // Deux façons d'ajouter, et le type de photo bien visible au-dessus
  await expect(page.getByText('Prendre une photo')).toBeVisible();
  await expect(page.getByText('Depuis la galerie')).toBeVisible();
  const poseRow = page.getByRole('group', { name: 'Type de photo' }).first();
  await expect(poseRow.getByRole('button', { name: 'Face', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#app-outlet input[capture]')).toHaveAttribute(
    'capture',
    'environment',
  );

  // Annuler n'enregistre rien
  await galleryInput(page).setInputFiles([
    {
      name: 'x.jpg',
      mimeType: 'image/jpeg',
      buffer: await testJpeg(page, '#888', '2026:01:05 08:00:00', false),
    },
  ]);
  await expect(sheet(page)).toBeVisible();
  await sheet(page).getByRole('button', { name: 'Annuler' }).last().click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByText('4 photos', { exact: true })).toBeVisible();

  // Deux photos du même jour : Face puis Profil gauche proposés, triées par date EXIF
  await galleryInput(page).setInputFiles([
    {
      name: 'b.jpg',
      mimeType: 'image/jpeg',
      buffer: await testJpeg(page, '#5c5', '2026:03:14 09:31:00', true),
    },
    {
      name: 'a.jpg',
      mimeType: 'image/jpeg',
      buffer: await testJpeg(page, '#c55', '2026:03:14 09:30:00', false),
    },
  ]);
  await expect(sheet(page)).toBeVisible();
  const photo1 = sheet(page).getByRole('group', { name: 'Photo 1 sur 2' });
  const photo2 = sheet(page).getByRole('group', { name: 'Photo 2 sur 2' });
  await expect(photo1.getByRole('button', { name: 'Face', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(photo2.getByRole('button', { name: 'Profil gauche' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(photo1.locator('input[type=date]')).toHaveValue('2026-03-14');
  // La seconde est en fait une photo de dos
  await photo2.getByRole('button', { name: 'Dos', exact: true }).click();
  await expect(photo2.getByRole('button', { name: 'Dos', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expectNoSeriousAxe(page);
  await sheet(page).getByRole('button', { name: 'Ajouter 2 photos' }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByText('6 photos', { exact: true })).toBeVisible();

  // Comparaison : une pose à la fois, la plus ancienne et la plus récente de face
  const comparePoses = page.getByRole('group', { name: 'Pose comparée' });
  await expect(comparePoses.getByRole('button')).toHaveText(['Face', 'Profil', 'Dos']);
  await expect(comparePoses.getByRole('button', { name: 'Face' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#f-photos-before option')).toHaveCount(4);
  await expect(page.locator('#f-photos-before option:checked')).toHaveText('14 mars 2026');
  await comparePoses.getByRole('button', { name: 'Dos' }).click();
  await expect(page.getByText('Ajoute une 2e photo « Dos » pour comparer.')).toBeVisible();

  // Galerie filtrée par pose
  const filter = page.getByRole('group', { name: 'Filtrer par pose' });
  await filter.getByRole('button', { name: 'Dos' }).click();
  await expect(page.getByText('1 photo', { exact: true })).toBeVisible();

  // Modifier la photo de dos : Profil droit, le 10 mars
  await page.getByRole('button', { name: /^Modifier la photo du 14 mars 2026 \(Dos\)$/ }).click();
  const edit = page.getByRole('dialog', { name: 'Modifier la photo' });
  await expect(edit).toBeVisible();
  await edit.getByRole('button', { name: 'Profil droit' }).click();
  await edit.locator('input[type=date]').fill('2026-03-10');
  await edit.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(edit).toBeHidden();
  await expect(
    page.getByRole('button', { name: /^Modifier la photo du 10 mars 2026 \(Profil droit\)$/ }),
  ).toBeVisible();

  // Relu après rechargement
  await page.reload();
  await waitForApp(page);
  await expect(page.getByText('6 photos', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^Modifier la photo du 10 mars 2026 \(Profil droit\)$/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^Modifier la photo du 14 mars 2026 \(Face\)$/ }),
  ).toBeVisible();
  await expect(page.getByRole('group', { name: 'Pose comparée' }).getByRole('button')).toHaveText([
    'Face',
    'Profil droit',
    'Profil',
  ]);
  await expectNoSeriousAxe(page);
  expect(errors).toEqual([]);
});

test('320 px : rien ne déborde, mode clair sans violation grave', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const errors = await openDemoPhotos(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await galleryInput(page).setInputFiles([
    {
      name: 'a.jpg',
      mimeType: 'image/jpeg',
      buffer: await testJpeg(page, '#c55', '2026:03:14 09:30:00', false),
    },
  ]);
  await expect(sheet(page)).toBeVisible();
  const box = (await sheet(page).locator('.k-sheet').or(sheet(page)).first().boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await sheet(page).getByRole('button', { name: 'Annuler' }).last().click();
  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));
  await page.waitForTimeout(300);
  await expectNoSeriousAxe(page);
  expect(errors).toEqual([]);
});

test('lot sans EXIF : la pose choisie pour toutes, image abîmée écartée, pied fixe, suppression confirmée', async ({
  page,
}) => {
  const errors = await openDemoPhotos(page);
  const plain = async (color: string) =>
    Buffer.from(
      await page.evaluate((c) => {
        const cv = document.createElement('canvas');
        cv.width = 300;
        cv.height = 400;
        const ctx = cv.getContext('2d')!;
        ctx.fillStyle = c;
        ctx.fillRect(0, 0, 300, 400);
        return cv.toDataURL('image/jpeg', 0.8).split(',')[1]!;
      }, color),
      'base64',
    );
  const files = [];
  for (let i = 0; i < 5; i++) {
    files.push({ name: `recue-${i}.jpg`, mimeType: 'image/jpeg', buffer: await plain('#68a') });
  }
  // JPEG abîmé : en-tête valide, image tronquée
  files.push({
    name: 'abimee.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xda]),
  });
  await galleryInput(page).setInputFiles(files);
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).getByText('Image illisible : elle ne sera pas ajoutée.')).toBeVisible();
  // Aucun aperçu cassé : seules les 5 photos lisibles ont une vignette (réduite)
  const thumbs = sheet(page).locator('img');
  await expect(thumbs).toHaveCount(5);
  const sizes = await thumbs.evaluateAll((imgs) =>
    imgs.map((i) =>
      Math.max((i as HTMLImageElement).naturalWidth, (i as HTMLImageElement).naturalHeight),
    ),
  );
  expect(Math.max(...sizes)).toBeLessThanOrEqual(320);
  // Même jour (date du fichier), sans EXIF : toutes en « Face », pas de rotation des poses
  for (let i = 1; i <= 5; i++) {
    await expect(
      sheet(page)
        .getByRole('group', { name: `Photo ${i} sur 6` })
        .getByRole('button', { name: 'Face', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
  }
  const all = sheet(page).getByRole('group', { name: 'Type pour toutes' });
  await all.getByRole('button', { name: 'Dos', exact: true }).click();
  await expect(all.getByRole('button', { name: 'Dos', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Pied fixe : le bouton d'ajout est visible sans faire défiler la feuille
  const add = sheet(page).getByRole('button', { name: 'Ajouter 5 photos' });
  await expect(add).toBeInViewport();
  await expectNoSeriousAxe(page);
  await add.click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByText('9 photos', { exact: true })).toBeVisible();
  // Le type choisi en haut n'a pas bougé
  await expect(
    page
      .getByRole('group', { name: 'Type de photo' })
      .first()
      .getByRole('button', { name: 'Face', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');

  // Pas de croix sur les vignettes : suppression depuis « Modifier la photo », en deux touches
  await expect(page.getByRole('button', { name: 'Supprimer la photo' })).toHaveCount(0);
  await page
    .getByRole('button', { name: /^Modifier la photo du .+\(Dos\)$/ })
    .first()
    .click();
  const edit = page.getByRole('dialog', { name: 'Modifier la photo' });
  await edit.getByRole('button', { name: 'Supprimer la photo' }).click();
  await expect(page.getByText('9 photos', { exact: true })).toBeVisible();
  await edit.getByRole('button', { name: 'Confirmer la suppression' }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByText('8 photos', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
