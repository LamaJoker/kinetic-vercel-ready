/**
 * tests/e2e/coach-home-recovery.spec.ts — coach transversal, lot 3 : ligne du coach sur
 * l'accueil (sous « Forme du jour ») et carte « Lecture croisée » de /vitalite.
 *
 *   1. accueil : démo chargée → ligne « Quelques signaux à garder en tête » (cas « piste » de
 *      la démo) ; « Pourquoi ? » ouvre la feuille partagée (constats, limites, pied), sans mot
 *      interdit, et se ferme ; check-in du jour (forme bonne) → « Estimation Kinetic » sous le
 *      score et ligne relue (« À surveiller » : un seul signal) ;
 *   2. Récupération : carte « Lecture croisée » (une ligne par famille + interprétation de
 *      Kinetic, nature et source), « Pourquoi ? » ;
 *   3. références sur 4 semaines : absentes avec les 14 jours santé de la démo, affichées une
 *      fois 35 jours semés dans IndexedDB (jour local calculé DANS la page).
 *
 * Modelé sur coach-adapt.spec.ts (attente de l'app, erreurs CSP / Alpine relevées).
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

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

/** Démo chargée depuis l'onboarding ; erreurs relevées. */
async function loadDemo(page: Page): Promise<string[]> {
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
  await waitForApp(page);
  return errors;
}

const FORBIDDEN =
  /surentra[iî]nement|maladie|diagnostic|sympt[oô]me|blessure|danger|alerte|d[ée]tect[ée]|deload recommand/i;

async function checkWhy(page: Page): Promise<void> {
  const why = page.getByRole('dialog', { name: 'Pourquoi ?' });
  await expect(why).toBeVisible();
  await expect(why).toContainText('Charges');
  await expect(why).toContainText('Limites');
  await expect(why).toContainText('Ce sont des repères, pas un avis médical.');
  expect(await why.innerText()).not.toMatch(FORBIDDEN);
  await why.getByRole('button', { name: 'Fermer' }).click();
  await expect(why).toBeHidden();
}

test.describe('Coach : accueil et Récupération', () => {
  test('accueil : ligne du coach sous « Forme du jour », « Pourquoi ? »', async ({ page }) => {
    const errors = await loadDemo(page);
    const line = page.getByRole('region', { name: 'Lecture du coach' });
    await expect(line).toBeVisible({ timeout: 10_000 });
    await expect(line).toContainText('Quelques signaux à garder en tête');
    await expect(line).toContainText('Pas assez net pour changer ta séance.');
    expect(await line.innerText()).not.toMatch(FORBIDDEN);
    await line.getByRole('button', { name: 'Pourquoi ?' }).click();
    await checkWhy(page);

    // Pas de check-in du jour dans la démo : on le fait (3 touches, enregistré tout seul).
    await page
      .getByRole('group', { name: 'Qualité du sommeil' })
      .getByRole('button', { name: 'Bon' })
      .click();
    await page
      .getByRole('group', { name: /^Énergie/ })
      .getByRole('button', { name: '4' })
      .click();
    await page.getByRole('group', { name: 'Courbatures' }).getByRole('button').first().click();
    await expect(page.getByText('Estimation Kinetic', { exact: true })).toBeVisible();
    await expect(line).toContainText('À surveiller');
    expect(errors).toEqual([]);
  });

  test('Récupération : carte « Lecture croisée », « Pourquoi ? »', async ({ page }) => {
    const errors = await loadDemo(page);
    await page.goto(`${BASE}/vitalite`);
    await waitForApp(page);
    const card = page.getByRole('region', { name: 'Lecture croisée' });
    await expect(card).toBeVisible({ timeout: 10_000 });
    for (const t of ['Charges', 'Mesures de la montre', 'Sommeil', 'Ressenti', 'Contexte'])
      await expect(card).toContainText(t);
    await expect(card).toContainText('Interprétation de Kinetic');
    await expect(card).toContainText('Quelques signaux à garder en tête');
    await expect(card).toContainText('Déclaré · ton check-in');
    await expect(card).toContainText('non compté');
    expect(await card.innerText()).not.toMatch(FORBIDDEN);
    await card.getByRole('button', { name: 'Pourquoi ?' }).click();
    await checkWhy(page);
    expect(errors).toEqual([]);
  });

  test('références sur 4 semaines : seulement avec assez de jours mesurés', async ({ page }) => {
    const errors = await loadDemo(page);
    await page.goto(`${BASE}/vitalite`);
    await waitForApp(page);
    await expect(page.getByText('FC au repos · 7 j')).toBeVisible();
    await expect(page.getByText(/^réf\. 4 sem\. : /)).toHaveCount(0); // 14 jours seulement

    await page.evaluate(
      () =>
        new Promise<void>((done, fail) => {
          const p = (n: number) => String(n).padStart(2, '0');
          const req = indexedDB.open('kinetic-guest');
          req.onerror = () => fail(req.error);
          req.onsuccess = () => {
            const tx = req.result.transaction('kv', 'readwrite');
            const kv = tx.objectStore('kv');
            const get = kv.get('kinetic:health:days');
            get.onsuccess = () => {
              const days = { ...((get.result as Record<string, unknown> | undefined) ?? {}) };
              for (let i = 14; i < 35; i++) {
                const d = new Date();
                d.setDate(d.getDate() - i);
                const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
                days[day] = {
                  rhr: 60,
                  hrv: 44,
                  bb: 64,
                  stress: 34,
                  at: d.toISOString(),
                  demo: true,
                };
              }
              kv.put(days, 'kinetic:health:days');
            };
            tx.oncomplete = () => done();
            tx.onerror = () => fail(tx.error);
          };
        }),
    );
    await page.reload();
    await waitForApp(page);
    await expect(page.getByText('réf. 4 sem. : 60 bpm')).toBeVisible();
    await expect(page.getByText(/^réf\. 4 sem\. : \d+ ms$/)).toBeVisible();
    expect(errors).toEqual([]);
  });
});
