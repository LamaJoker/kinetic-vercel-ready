/**
 * tests/e2e/health-connect.spec.ts — Health Connect élargi (lot G1), vu depuis le web.
 *
 * Les données importées par Health Connect sur Android arrivent sur le web par la synchro :
 * elles sont injectées ici directement dans IndexedDB (clés synchronisées), comme après une
 * synchro. Vérifie : étiquette de source des pesées (« Health Connect », « Garmin »), une
 * activité vue par deux sources affichée une seule fois (avec la distance), jour marqué
 * `by: 'hc'` affiché dans Récupération, Profil web sans les lignes Android, 320 px sans
 * défilement horizontal. Les dates sont calculées DANS la page (jour local du navigateur).
 */
import { test, expect, type Page } from '@playwright/test';
import { isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(500);
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

/** Ouvre `path` après avoir écrit des clés dans IndexedDB (valeurs calculées dans la page). */
async function openWith(page: Page, path: string): Promise<void> {
  await page.addInitScript(() => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
  });
  await page.goto(`${BASE}${path}`);
  await waitForApp(page);
  await page.evaluate(
    () =>
      new Promise<void>((done, fail) => {
        const p = (n: number) => String(n).padStart(2, '0');
        const day = (o: number) => {
          const d = new Date();
          d.setDate(d.getDate() + o);
          return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
        };
        const at = new Date().toISOString();
        const values: Record<string, unknown> = {
          'kinetic:bodyweight:entries': [
            {
              date: day(-2),
              weight: 80.4,
              bodyFatPct: null,
              note: null,
              source: 'hc',
              healthAt: `${day(-2)}T07:30`,
            },
            {
              date: day(-1),
              weight: 80.2,
              bodyFatPct: 15.2,
              note: null,
              source: 'garmin',
              healthAt: `${day(-1)}T07:30`,
            },
          ],
          // Même course vue par Health Connect et par Garmin (fusion de deux appareils).
          'kinetic:health:activities': [
            {
              id: 'hc:3f2a9c1e-0000-4000-8000-000000000001',
              start: `${day(-1)}T07:00`,
              end: `${day(-1)}T07:42`,
              type: 'course',
              kcal: 370,
            },
            {
              id: 'garmin:12345678901',
              start: `${day(-1)}T07:01`,
              end: `${day(-1)}T07:43`,
              type: 'course',
              kcal: 380,
              km: 6.1,
            },
          ],
          'kinetic:health:days': Object.fromEntries(
            [0, -1, -2, -3].map((o) => [
              day(o),
              { steps: 9000 + o * 100, kcal: 450, rhr: 56, by: 'hc', at },
            ]),
          ),
        };
        const req = indexedDB.open('kinetic-guest');
        req.onerror = () => fail(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction('kv', 'readwrite');
          for (const [k, v] of Object.entries(values)) tx.objectStore('kv').put(v, k);
          tx.oncomplete = () => done();
          tx.onerror = () => fail(tx.error);
        };
      }),
  );
  await page.reload();
  await waitForApp(page);
}

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe('Health Connect et Garmin (données synchronisées)', () => {
  test('Pesées : source affichée, « (Garmin) » pour la masse grasse', async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await openWith(page, '/bodyweight');
    await expect(page.getByRole('heading', { level: 1, name: 'Poids corporel' })).toBeVisible();
    const badges = page.locator('.k-badge');
    await expect(badges.filter({ hasText: 'Health Connect' })).toHaveCount(1);
    await expect(badges.filter({ hasText: 'Garmin' })).toHaveCount(1);
    await expect(page.getByText('15,2 % de masse grasse (Garmin)')).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('Récupération : activité vue par deux sources affichée une fois, avec la distance', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await openWith(page, '/vitalite');
    const run = page.getByText(/Course · 42\u00a0min · 6,1\u00a0km · 380\u00a0kcal/);
    await run.scrollIntoViewIfNeeded();
    await expect(run).toHaveCount(1);
    await expect(page.getByText(/· Course ·/)).toHaveCount(1);
    // Jour marqué `by: 'hc'` : lu comme avant (pas du jour).
    await expect(page.getByText(/^9.000\u00a0pas/).first()).toBeVisible();
    // Note neutre : les activités viennent aussi de Health Connect (Android) ou de Garmin.
    await expect(page.getByText(/Données importées de ta montre\./)).toBeVisible();
    await expect(page.getByText(/Données d.Apple Santé/)).toHaveCount(0);
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('Profil web : ni « Importer maintenant » ni « Autoriser les nouvelles données »', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await openWith(page, '/profile?vue=reglages');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // Bouton (le guide Garmin, masqué, cite aussi « Importer maintenant »).
    await expect(page.getByRole('button', { name: /Importer maintenant/ })).toBeHidden();
    await expect(page.getByText('Autoriser les nouvelles données')).toBeHidden();
    await expect(page.getByText('Relier ta montre Garmin')).toBeHidden();
    expect(errors).toEqual([]);
  });
});
