/**
 * tests/e2e/mobility-sensor.spec.ts — Récup › Mobilité › tests en degrés.
 *
 * L'accéléromètre est simulé par des événements « devicemotion » (gravité inclinée de
 * 33°) : « Mesurer à gauche avec le téléphone » affiche l'angle en direct, le retient une
 * fois stable, le copie dans le champ « Gauche (°) » avec le repère publié ; le test
 * s'enregistre et apparaît dans « Mes résultats ».
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = 'http://localhost:3000';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couvert sur Chromium.');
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

test('angle du tibia mesuré au téléphone, enregistré', async ({ page, context }) => {
  // Chromium demande, comme iOS, l'accès aux capteurs (accordé d'office sur téléphone).
  await context.grantPermissions(['accelerometer', 'gyroscope']);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await page.getByRole('button', { name: 'Voir la démo' }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 15_000 });
  await waitForApp(page);
  await page.goto(`${BASE}/mobilite?test=fente-angle-tibia`);
  await waitForApp(page);

  const form = page.getByRole('form', { name: 'Noter mon résultat' });
  await expect(form).toBeVisible();
  await expect(form.getByText('Gauche (°)')).toBeVisible();

  // Gravité vue par un téléphone incliné de 33° (axes iOS : y négatif).
  await page.evaluate(() => {
    const r = (33 * Math.PI) / 180;
    const g = { x: 0, y: -9.81 * Math.cos(r), z: 9.81 * Math.sin(r) };
    (window as unknown as { __motion: number }).__motion = window.setInterval(() => {
      window.dispatchEvent(
        new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: g, interval: 50 }),
      );
    }, 50);
  });
  await form.getByRole('button', { name: 'Mesurer à gauche avec le téléphone' }).click();
  const status = form.locator('#mob-measure');
  await expect(status).toContainText('33°');
  await expect(status).toContainText(
    'Mesuré : 33°. Dans la moyenne des jeunes adultes en bonne santé (≈ 30°).',
    { timeout: 15_000 },
  );
  await expect(form.getByLabel('Gauche (°)')).toHaveValue('33');
  await page.evaluate(() =>
    window.clearInterval((window as unknown as { __motion: number }).__motion),
  );

  await form.getByLabel('Droite (°)').fill('29');
  await form.getByRole('button', { name: 'Enregistrer' }).click();
  // Dans « Mes résultats » (la liste des tests, cachée, ajoute la date).
  await expect(page.getByText('G 33° · D 29° · écart 4°', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('sans capteur : message et saisie à la main', async ({ page, context }) => {
  await context.grantPermissions(['accelerometer', 'gyroscope']);
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await page.getByRole('button', { name: 'Voir la démo' }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 15_000 });
  await page.goto(`${BASE}/mobilite?test=flexion-epaule-angle`);
  await waitForApp(page);
  const form = page.getByRole('form', { name: 'Noter mon résultat' });
  await form.getByRole('button', { name: 'Mesurer à droite avec le téléphone' }).click();
  await expect(form.locator('#mob-measure')).toContainText('Bras droit tendu le long du corps');
  await expect(form.locator('#mob-measure')).toContainText('Pas de capteur de mouvement', {
    timeout: 10_000,
  });
});
