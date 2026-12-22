/**
 * tests/e2e/garmin.spec.ts — API Personal Garmin (lot G2).
 *
 * Web : la section Garmin du Profil dit « disponible dans l'app », sans champ de clé.
 * App simulée (build E2E seulement) : `window.__kineticTestGarmin` remplace le HTTP natif
 * (lib/garmin/client.ts) par des réponses SYNTHÉTIQUES (valeurs inventées, aucune vraie clé
 * ni donnée). Vérifie : clé refusée non gardée, clé acceptée → synchro → Body Battery et
 * stress dans Récupération, la clé n'apparaît jamais dans la console, « Supprimer la clé ».
 * Les dates sont calculées DANS la page (jour local du navigateur).
 */
import { test, expect, type Page } from '@playwright/test';
import { isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';
/** Clé FACTICE (forme seulement). */
const FAKE_KEY = `kinetic-e2e-fausse-cle.${'A1b2'.repeat(30)}`;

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

/** Erreurs de la page, et TOUT ce qui passe par la console (pour y chercher la clé). */
function watch(page: Page): { errors: string[]; logs: string[] } {
  const errors: string[] = [];
  const logs: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    logs.push(m.text());
    if (m.type() === 'error') errors.push(m.text());
  });
  return { errors, logs };
}

const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/**
 * Simule l'app : HTTP natif remplacé par des réponses synthétiques. `refuse` : la clé
 * `refusee…` reçoit 401 à l'échange. Les appels (méthode, chemin) sont notés dans
 * `window.__garminCalls`, sans les en-têtes.
 */
async function simulateApp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as Window & {
      __kineticSkipOnboarding?: boolean;
      __kineticTestGarmin?: unknown;
      __garminCalls?: string[];
    };
    w.__kineticSkipOnboarding = true;
    w.__garminCalls = [];
    const p = (n: number) => String(n).padStart(2, '0');
    const day = (o: number) => {
      const d = new Date();
      d.setDate(d.getDate() + o);
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    };
    const gmt = (o: number, h: number) => {
      const d = new Date();
      d.setDate(d.getDate() + o);
      d.setHours(h, 0, 0, 0);
      return d.toISOString().slice(0, 19).replace('T', ' ');
    };
    const jwt = 'e2e.jeton.factice';
    w.__kineticTestGarmin = async (r: {
      method: string;
      url: string;
      headers: Record<string, string>;
    }) => {
      const path = new URL(r.url).pathname;
      w.__garminCalls!.push(`${r.method} ${path}`);
      if (r.method === 'POST')
        return (r.headers.Authorization ?? '').startsWith('ApiKey refusee')
          ? { status: 401, data: '' }
          : { status: 200, data: jwt };
      if (r.headers.Authorization !== `Bearer ${jwt}`) return { status: 401, data: '' };
      const days = Array.from({ length: 14 }, (_, i) => day(-13 + i));
      if (path.includes('dailysummaries'))
        return {
          status: 200,
          data: {
            data: days.map((d, i) => ({
              calendarDate: d,
              movement: { steps: { value: 8000 + i * 100, count: null } },
              calories: { burnedActive: 420 },
              heartRate: { restingValue: 55 },
              intensityMinutes: { moderate: 20, vigorous: 10 },
              stress: { avgLevel: i >= 7 ? 31 : 34, qualifier: 'balanced' },
              bodyBattery: { maxValue: i >= 7 ? 72 : 67, minValue: 20 },
            })),
          },
        };
      if (path.includes('dailySleepSummariesByDate'))
        return {
          status: 200,
          data: [
            {
              calendarDate: day(0),
              sleepTimeSeconds: 27000,
              deepSleepSeconds: 5400,
              lightSleepSeconds: 16200,
              remSleepSeconds: 5400,
              awakeSleepSeconds: 600,
            },
            { calendarDate: null, sleepTimeSeconds: null },
          ],
        };
      if (path.includes('hrv-service'))
        return {
          status: 200,
          data: { hrvSummaries: days.map((d) => ({ calendarDate: d, lastNightAvg: 48 })) },
        };
      if (path.includes('activitylist-service'))
        return {
          status: 200,
          data: [
            {
              activityId: 12345678901,
              activityName: 'Nom inventé',
              ownerFullName: 'Personne inventée',
              activityType: { typeKey: 'running' },
              startTimeGMT: gmt(-1, 7),
              endTimeGMT: gmt(-1, 8),
              duration: 3600,
              calories: 520,
              averageHR: 150,
              distance: 10000,
            },
          ],
        };
      if (path.includes('weight-service'))
        return { status: 200, data: { dailyWeightSummaries: [] } };
      return { status: 404, data: '' };
    };
  });
}

test.describe('Garmin Connect (clé API Personal)', () => {
  test('Profil web : « disponible dans l’app », aucun champ de clé', async ({ page }) => {
    const { errors } = watch(page);
    await page.addInitScript(() => {
      (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
    });
    await page.goto(`${BASE}/profile?vue=reglages`);
    await waitForApp(page);
    const title = page.getByRole('heading', { name: 'Garmin Connect' });
    await title.scrollIntoViewIfNeeded();
    await expect(title).toBeVisible();
    await expect(
      page.getByText('Disponible dans l’app Kinetic (Android ou iPhone).'),
    ).toBeVisible();
    await expect(page.locator('#f-garmin-key')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('App simulée : clé refusée non gardée, puis clé acceptée → Body Battery et stress', async ({
    page,
  }) => {
    const { errors, logs } = watch(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await simulateApp(page);
    await page.goto(`${BASE}/profile?vue=reglages`);
    await waitForApp(page);

    const key = page.locator('#f-garmin-key');
    await key.scrollIntoViewIfNeeded();
    await expect(key).toHaveAttribute('type', 'password');
    await expect(page.getByText('Disponible dans l’app Kinetic (Android ou iPhone).')).toBeHidden();
    // Sans clé : guide déplié, lien direct vers Garmin Connect.
    await expect(page.getByRole('link', { name: 'Ouvrir connect.garmin.com' })).toBeVisible();

    // Champ vide : message clair, aucun appel.
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Colle d’abord ta clé.')).toBeVisible();

    // Clé refusée par Garmin (401) : rien n'est gardé, champ vidé.
    await key.fill(`refusee${FAKE_KEY}`);
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText(/Garmin refuse cette clé/)).toBeVisible();
    await expect(key).toHaveValue('');
    expect(await page.evaluate(() => localStorage.getItem('kinetic:garmin:key'))).toBeNull();

    // Clé acceptée : gardée sur l'appareil, champ masqué, synchro lancée.
    await key.fill(`  ${FAKE_KEY}\n`);
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    const sync = page.getByRole('button', { name: /Synchroniser maintenant/ });
    await expect(sync).toBeVisible();
    await expect(page.getByText(/Garmin synchronisé/)).toBeVisible({ timeout: 10_000 });
    await expect(key).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('kinetic:garmin:key'))).toBe(FAKE_KEY);
    const calls = await page.evaluate(
      () => (window as Window & { __garminCalls?: string[] }).__garminCalls ?? [],
    );
    expect(calls.filter((c) => c.startsWith('POST'))).toHaveLength(2);
    expect(calls.some((c) => c.includes('dailysummaries'))).toBe(true);
    // Le jeton n'est jamais écrit.
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    expect(stored).not.toContain('e2e.jeton.factice');
    expect(await noHorizontalScroll(page)).toBe(true);
    // « Remplacer la clé » réaffiche le champ (l'ancienne clé reste tant que rien n'est accepté).
    await page.getByRole('button', { name: 'Remplacer la clé' }).click();
    await expect(key).toBeVisible();

    // Récupération : lignes Body Battery et Stress moyen ; activité sans nom ni personne.
    await page.goto(`${BASE}/vitalite`);
    await waitForApp(page);
    const bb = page.getByText('72/100 · +5 vs semaine d’avant');
    await bb.scrollIntoViewIfNeeded();
    await expect(bb).toBeVisible();
    await expect(page.getByText('Body Battery max · 7 j')).toBeVisible();
    await expect(page.getByText('31/100 · −3 vs semaine d’avant')).toBeVisible();
    await expect(page.getByText(/Course · 60\u00a0min · 10\u00a0km · 520\u00a0kcal/)).toHaveCount(
      1,
    );
    await expect(page.getByText('Nom inventé')).toHaveCount(0);
    await expect(page.getByText('Personne inventée')).toHaveCount(0);
    expect(await noHorizontalScroll(page)).toBe(true);

    // « Supprimer la clé » : les 3 clés de l'appareil vidées, données gardées.
    await page.goto(`${BASE}/profile?vue=reglages`);
    await waitForApp(page);
    page.once('dialog', (d) => void d.accept());
    const remove = page.getByRole('button', { name: 'Supprimer la clé' });
    await remove.scrollIntoViewIfNeeded();
    await remove.click();
    await expect(page.locator('#f-garmin-key')).toBeVisible();
    expect(
      await page.evaluate(() =>
        ['key', 'key-expires', 'state'].map((k) => localStorage.getItem(`kinetic:garmin:${k}`)),
      ),
    ).toEqual([null, null, null]);

    // Jamais la clé ni le jeton dans la console.
    for (const line of logs) {
      expect(line).not.toContain(FAKE_KEY.slice(0, 30));
      expect(line).not.toContain('e2e.jeton.factice');
    }
    expect(errors).toEqual([]);
  });
});
