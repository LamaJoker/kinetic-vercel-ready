/**
 * tests/e2e/nutrition-stall.spec.ts — Nutrition : poids qui stagne.
 *
 * Démo chargée, puis profil « perte de poids » (72,7 kg), 28 jours notés à 1 750 kcal et
 * des pesées stables écrits dans IndexedDB (jours locaux calculés DANS la page). La carte
 * « Ton poids ne baisse pas » propose un objectif plus bas ; « Passer à … kcal » l'applique,
 * l'objectif tient après rechargement, « Revenir au calcul standard » le rend.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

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
  await page.waitForTimeout(700);
}

test('poids stable sous l’objectif : nouvel objectif proposé, appliqué, annulable', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.addInitScript(() => {
    try {
      localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
    } catch {
      /* noop */
    }
  });
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  await page.evaluate(
    () =>
      new Promise<void>((done, fail) => {
        const p = (n: number) => String(n).padStart(2, '0');
        const day = (offset: number) => {
          const d = new Date();
          d.setDate(d.getDate() + offset);
          return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
        };
        const req = indexedDB.open('kinetic-guest');
        req.onerror = () => fail(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction('kv', 'readwrite');
          const kv = tx.objectStore('kv');
          const get = kv.get('kinetic:userProfile');
          get.onsuccess = () => {
            const prof = (get.result as Record<string, unknown> | undefined) ?? {};
            kv.put(
              {
                ...prof,
                sex: 'male',
                ageYears: 28,
                heightCm: 178,
                weightKg: 72.7,
                bodyFatPct: null,
                activity: 'moderate',
                goal: 'lose_fat',
              },
              'kinetic:userProfile',
            );
          };
          kv.delete('kinetic:nutrition:prefs');
          const food = {
            name: 'Repas',
            kcalPer100: 100,
            proteinPer100: 8,
            carbsPer100: 10,
            fatPer100: 3,
          };
          for (let i = 1; i <= 28; i++)
            kv.put(
              [
                {
                  id: `s${i}`,
                  mealName: 'Déjeuner',
                  loggedAt: 'x',
                  items: [{ food, grams: 1750 }],
                },
              ],
              `kinetic:nutrition:log:${day(-i)}`,
            );
          const weights = [];
          for (let d = -28; d <= 0; d += 3) weights.push({ date: day(d), weight: 72.7 });
          kv.put(weights, 'kinetic:bodyweight:entries');
          tx.oncomplete = () => done();
          tx.onerror = () => fail(tx.error);
        };
      }),
  );
  await page.goto(`${BASE}/nutrition`);
  await waitForApp(page);

  const card = page.getByRole('region', { name: 'Ton poids ne baisse pas' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('ton poids est resté stable');
  await expect(card).toContainText('ta maintenance réelle est d’environ 1');
  const apply = card.getByRole('button', { name: /^Passer à .+ kcal$/ });
  await apply.click();
  await expect(card).toBeHidden();
  const calibrated = page.getByText(/^Objectif calculé sur ta maintenance mesurée/);
  // Détail du calcul : dans « Réglages et repères », replié sous le journal.
  const reperes = page.locator('#nutrition-reperes > summary');
  await reperes.click();
  await expect(calibrated).toBeVisible();

  // Gardé après rechargement, et pas de nouvelle carte (3 semaines d'attente).
  await page.reload();
  await waitForApp(page);
  await reperes.click();
  await expect(calibrated).toBeVisible();
  await expect(page.getByRole('region', { name: 'Ton poids ne baisse pas' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Revenir au calcul standard' }).click();
  await expect(calibrated).toBeHidden();
  expect(errors).toEqual([]);
});
