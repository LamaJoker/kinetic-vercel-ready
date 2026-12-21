/**
 * tests/e2e/mobility-sensor-headers.spec.ts — capteur de mouvement avec les en-têtes du site.
 *
 * mobility-sensor.spec.ts simule les événements : il passait alors que le site publié
 * interdisait l'accéléromètre (Permissions-Policy de vercel.json) et n'en recevait aucun.
 * Ici le capteur est émulé par Chromium, et la page servie avec la vraie politique.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

const BASE = 'http://localhost:3000';

test.skip(({ browserName }) => browserName !== 'chromium', 'Capteur émulé par Chromium (CDP).');
test.use({ serviceWorkers: 'block' });
test.describe.configure({ timeout: 90_000 });

function permissionsPolicy(): string {
  const vercel = JSON.parse(readFileSync(resolve(__dirname, '../../vercel.json'), 'utf8')) as {
    headers: { headers: { key: string; value: string }[] }[];
  };
  const header = vercel.headers
    .flatMap((h) => h.headers)
    .find((h) => h.key === 'Permissions-Policy');
  if (!header) throw new Error('Permissions-Policy introuvable dans vercel.json');
  return header.value;
}

test('angle mesuré par le capteur sous la politique du site publié', async ({ page, context }) => {
  await context.grantPermissions(['accelerometer', 'gyroscope']);
  const policy = permissionsPolicy();
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'permissions-policy': policy },
    });
  });

  // Téléphone incliné de 33° par rapport à la verticale.
  const r = (33 * Math.PI) / 180;
  const gravity = { x: 0, y: 9.81 * Math.cos(r), z: 9.81 * Math.sin(r) };
  const still = { x: 0, y: 0, z: 0 };
  const cdp = await context.newCDPSession(page);
  for (const [type, xyz] of [
    ['accelerometer', gravity],
    ['gravity', gravity],
    ['linear-acceleration', still],
    ['gyroscope', still],
  ] as const) {
    await cdp.send('Emulation.setSensorOverrideEnabled', {
      enabled: true,
      type,
      metadata: { available: true },
    });
    await cdp.send('Emulation.setSensorOverrideReadings', { type, reading: { xyz } });
  }

  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/mobilite?test=fente-angle-tibia`);
  const form = page.getByRole('form', { name: 'Noter mon résultat' });
  await form.getByRole('button', { name: 'Mesurer à gauche avec le téléphone' }).click();
  await expect(form.getByLabel('Gauche (°)')).toHaveValue('33', { timeout: 15_000 });
});
