/**
 * tests/e2e/coach-adapt.spec.ts — coach transversal, lot 2 : carte « Adapter la séance ? »
 * de /seances (remplace « Forme basse »).
 *
 *   1. Forme basse déclarée (check-in du jour semé) : la carte s'affiche pendant la séance,
 *      « Pourquoi ? » détaille les constats, les limites et le pied, sans mot interdit ;
 *      « −10 % et une série de moins » est gardé, relu après rechargement ;
 *   2. ancien format du choix (« apply » / « keep ») relu sans planter ;
 *   3. forme déclarée bonne et aucun autre signal croisé : pas de carte.
 *
 * Données : démo (séances, jours santé et check-ins ; depuis le lot 3, démo active, le coach
 * lit ses jours santé `demo: true`), plus un check-in du jour écrit dans IndexedDB (jour local
 * calculé DANS la page) qui remplace celui de la démo.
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

/** Démo chargée, check-in du jour semé, séance en cours reprise ; erreurs relevées. */
async function openSession(
  page: Page,
  checkIn: { sleep: string; energy: number; soreness: string },
): Promise<string[]> {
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
    (c) =>
      new Promise<void>((done, fail) => {
        const p = (n: number) => String(n).padStart(2, '0');
        const d = new Date();
        const today = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
        const req = indexedDB.open('kinetic-guest');
        req.onerror = () => fail(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction('kv', 'readwrite');
          const kv = tx.objectStore('kv');
          const get = kv.get('kinetic:wellness:checkins');
          get.onsuccess = () => {
            const log = (get.result as Record<string, unknown> | undefined) ?? {};
            kv.put({ ...log, [today]: { date: today, ...c } }, 'kinetic:wellness:checkins');
          };
          tx.oncomplete = () => done();
          tx.onerror = () => fail(tx.error);
        };
      }),
    checkIn,
  );
  await page.goto(`${BASE}/seances`);
  await waitForApp(page);
  await page.getByRole('button', { name: /Reprendre la dernière séance/ }).click();
  await expect(page.locator('#f-seances-kg')).toBeVisible();
  return errors;
}

/** Brouillon de la séance en cours présent dans IndexedDB. */
function activeSessionSaved(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      new Promise<boolean>((done) => {
        const req = indexedDB.open('kinetic-guest');
        req.onerror = () => done(false);
        req.onsuccess = () => {
          const get = req.result
            .transaction('kv')
            .objectStore('kv')
            .get('kinetic:training:active-session');
          get.onsuccess = () => done(get.result != null);
          get.onerror = () => done(false);
        };
      }),
  );
}

const LOW = { sleep: 'bad', energy: 1, soreness: 'heavy' };
const FORBIDDEN =
  /surentra[iî]nement|maladie|diagnostic|sympt[oô]me|blessure|danger|alerte|d[ée]tect[ée]|deload recommand/i;

test.describe('Coach : « Adapter la séance ? »', () => {
  test('forme basse déclarée : carte, « Pourquoi ? », choix gardé après rechargement', async ({
    page,
  }) => {
    const errors = await openSession(page, LOW);
    const card = page.getByRole('region', { name: 'Adapter la séance ?' });
    await expect(card).toBeVisible();
    await expect(card).toContainText('Tu as indiqué une forme basse');
    await expect(card.getByRole('button', { name: /^Séance normale/ })).toBeVisible();
    // Ni « Deload recommandé » ni note de périodisation : remplacés par la carte.
    await expect(page.getByText('Deload recommandé')).toHaveCount(0);

    await card.getByRole('button', { name: 'Pourquoi ?' }).click();
    const why = page.getByRole('dialog', { name: 'Pourquoi ?' });
    await expect(why).toBeVisible();
    await expect(why).toContainText('Déclaré · ta forme du jour');
    await expect(why).toContainText('Période : le ');
    await expect(why).toContainText('Limites');
    await expect(why).toContainText('Ce sont des repères, pas un avis médical.');
    expect(await why.innerText()).not.toMatch(FORBIDDEN);
    await why.getByRole('button', { name: 'Fermer' }).click();
    await expect(why).toBeHidden();

    await card.getByRole('button', { name: /^−10 % et une série de moins/ }).click();
    await expect(card).toBeHidden();
    await expect(page.getByText(/séries? · −10\s%/).first()).toBeVisible();
    const stored = await page.evaluate(() => localStorage.getItem('kinetic:form:lighten'));
    expect(JSON.parse(stored!)).toMatchObject({ choice: 'alleger_10', from: 'declaration' });

    await page.reload();
    await waitForApp(page);
    await expect(page.getByText(/séries? · −10\s%/).first()).toBeVisible();
    await expect(page.getByRole('region', { name: 'Adapter la séance ?' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('ancien choix « Forme basse » relu : « keep » = séance normale, « apply » = −10 %', async ({
    page,
  }) => {
    const errors = await openSession(page, LOW);
    const card = page.getByRole('region', { name: 'Adapter la séance ?' });
    await card.getByRole('button', { name: /^Séance normale/ }).click();
    await expect(card).toBeHidden();
    const { sessionId } = JSON.parse(
      (await page.evaluate(() => localStorage.getItem('kinetic:form:lighten')))!,
    ) as { sessionId: string };
    // Brouillon de la séance écrit (délai de 400 ms) avant tout rechargement.
    await expect.poll(() => activeSessionSaved(page)).toBe(true);

    for (const [legacy, lightened] of [
      ['keep', false],
      ['apply', true],
    ] as const) {
      await page.evaluate((v) => localStorage.setItem('kinetic:form:lighten', JSON.stringify(v)), {
        sessionId,
        choice: legacy,
      });
      await page.reload();
      await waitForApp(page);
      await expect(page.locator('#f-seances-kg')).toBeVisible();
      await expect(page.getByRole('region', { name: 'Adapter la séance ?' })).toHaveCount(0);
      // Libellé « n séries · −10 % » sous chaque exercice d'une séance allégée.
      await expect
        .poll(async () => (await page.getByText(/séries? · −10\s%/).count()) > 0)
        .toBe(lightened);
    }
    expect(errors).toEqual([]);
  });

  test('forme déclarée bonne, aucun signal croisé : pas de carte', async ({ page }) => {
    const errors = await openSession(page, { sleep: 'good', energy: 5, soreness: 'none' });
    await page.waitForTimeout(1_000); // lecture du coach (lot à la demande)
    await expect(page.getByRole('region', { name: 'Adapter la séance ?' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
