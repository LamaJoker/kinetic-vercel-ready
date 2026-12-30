/**
 * tests/e2e/coach-home-recovery.spec.ts — coach transversal, lot 3 : coach du jour sur
 * l'accueil (carte de la séance) et carte « Lecture croisée » de /vitalite.
 *
 *   1. accueil : démo chargée (cas « piste ») → « Séance normale » et ce que feront les
 *      exercices (v9.99.6, coach du jour) ; check-in du jour bas → « Estimation Kinetic » sous
 *      le score, « Séance allégée conseillée », et la séance démarre déjà adaptée ; « Pourquoi ? » ouvre la feuille partagée
 *      (constats, limites, pied), sans mot interdit, et se ferme ;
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
  test('accueil : une décision du jour, suivie par la séance, « Pourquoi ? »', async ({ page }) => {
    const errors = await loadDemo(page);
    const line = page.getByRole('region', { name: 'Avis du coach' });
    // Cas « piste » de la démo : rien à changer à la séance, le coach dit ce qu'elle contient.
    await expect(page.locator('section[aria-labelledby="form-title"]')).toBeVisible({
      timeout: 10_000,
    });
    await expect(line).toContainText('Séance normale', { timeout: 10_000 });
    await expect(line).toContainText(/Au programme\s: \d+/);
    await expect(page.getByRole('button', { name: 'Garder la séance normale' })).toBeHidden();

    // Forme basse déclarée : le coach propose d'adapter → la ligne apparaît.
    await page
      .getByRole('group', { name: 'Qualité du sommeil' })
      .getByRole('button', { name: 'Mauvais' })
      .click();
    await page
      .getByRole('group', { name: /^Énergie/ })
      .getByRole('button', { name: '1' })
      .click();
    await page
      .getByRole('group', { name: 'Courbatures' })
      .getByRole('button', { name: 'Fortes' })
      .click();
    await expect(page.getByText('Estimation Kinetic', { exact: true })).toBeVisible();
    await expect(line).toBeVisible({ timeout: 10_000 });
    await expect(line).toContainText(/Tu as indiqué une forme basse|Plusieurs signaux/);
    expect(await line.innerText()).not.toMatch(FORBIDDEN);
    await line.getByRole('button', { name: 'Pourquoi ?' }).click();
    await checkWhy(page);

    // Suivre le conseil : la séance est déjà adaptée, la question n'est pas reposée.
    await expect(page.getByRole('button', { name: 'Garder la séance normale' })).toBeVisible();
    await page.getByRole('button', { name: 'Commencer la séance allégée' }).click();
    // Dite deux fois : bandeau des notifications et mode salle ouvert derrière.
    await expect(
      page.getByLabel('Notifications').getByText('Séance adaptée pour aujourd’hui.'),
    ).toBeVisible();
    await expect(page.getByRole('region', { name: 'Adapter la séance ?' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('Récupération : carte « Lecture croisée », « Pourquoi ? »', async ({ page }) => {
    const errors = await loadDemo(page);
    await page.goto(`${BASE}/vitalite`);
    await waitForApp(page);
    const card = page.getByRole('region', { name: 'Lecture croisée' });
    await expect(card).toBeVisible({ timeout: 10_000 });
    // La conclusion d'abord ; ce qui l'explique, à la demande.
    await expect(card.getByText('Interprétation de Kinetic')).toBeVisible();
    await expect(card.getByText('Quelques signaux à garder en tête')).toBeVisible();
    await expect(card.getByText('Charges', { exact: true })).toBeHidden();
    await card.getByRole('heading', { name: 'Ce que Kinetic a lu' }).click();
    for (const t of ['Charges', 'Mesures de la montre', 'Sommeil', 'Ressenti', 'Contexte'])
      await expect(card.getByText(t, { exact: true })).toBeVisible();
    await expect(card).toContainText('Déclaré · ta forme du jour');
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
    await expect(page.getByText(/^réf\. 4 sem\.\s: /)).toHaveCount(0); // 14 jours seulement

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
    await expect(page.getByText(/^réf\. 4 sem\.\s: \d+\sms$/)).toBeVisible();
    expect(errors).toEqual([]);
  });
});
