/**
 * tests/e2e/bodyweight.spec.ts — page Poids : pesées justes et complètes.
 *
 *   1. 31 pesées injectées, période Tout : 10 puis « Tout afficher (21) » → les 31 visibles ;
 *   2. 776 kg (virgule oubliée) refusé avec un message clair, 77,6 accepté ;
 *   3. « + Pesée » amène le champ Poids, −/+ partent de la dernière pesée ;
 *   4. période sans pesée : message et « Tout afficher », pas de courbe vide ;
 *   5. champ en cours de frappe sans cadre, en sombre comme en clair ;
 *   6. Mensurations : 845 cm de tour de taille signalé sous son groupe, à l'écran.
 *
 * Les dates sont calculées DANS la page (jour local du navigateur).
 */
import { test, expect, type Page } from '@playwright/test';
import { isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');
test.describe.configure({ timeout: 60_000 });

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(700);
}

/** Erreurs de page / CSP collectées. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  return errors;
}

/** /bodyweight avec `count` pesées, une tous les `everyDays` jours jusqu'à `endOffset` (jours). */
async function openWithWeights(
  page: Page,
  count: number,
  everyDays = 1,
  endOffset = 0,
): Promise<void> {
  await page.addInitScript(() => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
  });
  await page.goto(`${BASE}/bodyweight`);
  await waitForApp(page);
  await page.evaluate(
    ({ count, everyDays, endOffset }) =>
      new Promise<void>((done, fail) => {
        const p = (n: number) => String(n).padStart(2, '0');
        const entries = Array.from({ length: count }, (_, i) => {
          const d = new Date();
          d.setDate(d.getDate() - endOffset - (count - 1 - i) * everyDays);
          return {
            date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
            weight: Math.round((80 - i * 0.1) * 10) / 10,
            bodyFatPct: null,
            note: null,
          };
        });
        const req = indexedDB.open('kinetic-guest');
        req.onerror = () => fail(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(entries, 'kinetic:bodyweight:entries');
          tx.oncomplete = () => done();
          tx.onerror = () => fail(tx.error);
        };
      }),
    { count, everyDays, endOffset },
  );
  await page.reload();
  await waitForApp(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Poids corporel' })).toBeVisible();
}

const historyRows = (page: Page) => page.locator('section ul.k-list > li.k-row');

test.describe('Page Poids', () => {
  test('31 pesées : « Tout afficher (21) » montre toutes les pesées', async ({ page }) => {
    const errors = watchErrors(page);
    await openWithWeights(page, 31);
    await page.getByRole('button', { name: 'Tout', exact: true }).click();
    await expect(page.getByText('31 pesées', { exact: true })).toBeVisible();
    await expect(historyRows(page)).toHaveCount(10);
    const more = page.getByRole('button', { name: 'Tout afficher (21)' });
    await more.scrollIntoViewIfNeeded();
    await more.click();
    await expect(historyRows(page)).toHaveCount(31);
    await expect(more).toBeHidden();
    // La plus ancienne (80,0 kg) est bien là, en bas de liste.
    await expect(historyRows(page).last()).toContainText('80,0 kg');
    expect(errors).toEqual([]);
  });

  test('776 kg refusé avec un message clair, 77,6 accepté', async ({ page }) => {
    const errors = watchErrors(page);
    await openWithWeights(page, 5);
    const weight = page.locator('#f-bodyweight-1');
    const save = page.getByRole('button', { name: 'Enregistrer', exact: true });
    await page.getByRole('button', { name: '+ Pesée' }).click();
    await weight.fill('776');
    const alert = page.locator('#bw-weight-error');
    await expect(alert).toBeVisible();
    await expect(alert).toHaveText("776 kg, c'est beaucoup : vérifie la virgule (77,6 ?)");
    await expect(alert).toHaveAttribute('role', 'alert');
    await expect(weight).toHaveAttribute('aria-invalid', 'true');
    await expect(save).toBeDisabled();
    // + sur une valeur absurde : repart de la dernière pesée (79,6), pas de 300 kg silencieux.
    await page.getByRole('button', { name: 'Ajouter 0,1 kg' }).click();
    await expect(weight).toHaveValue('79.7');
    await expect(alert).toBeHidden();
    await weight.fill('77.6');
    await expect(alert).toBeHidden();
    await expect(save).toBeEnabled();
    expect(errors).toEqual([]);
  });

  test('« + Pesée » amène le champ, −/+ partent de la dernière pesée', async ({ page }) => {
    const errors = watchErrors(page);
    await openWithWeights(page, 5);
    const weight = page.locator('#f-bodyweight-1');
    // Dernière pesée : 79,6 kg (placeholder au format local).
    await expect(weight).toHaveAttribute('placeholder', '79,6');
    await expect(weight).toBeHidden(); // repliée : la page montre d'abord la courbe
    await page.getByRole('button', { name: '+ Pesée' }).click();
    await expect(weight).toBeFocused();
    await expect(weight).toBeInViewport();
    // « Fermer la saisie » la replie, « + Pesée » la rouvre.
    await page.getByRole('button', { name: 'Fermer la saisie' }).click();
    await expect(weight).toBeHidden();
    await page.getByRole('button', { name: '+ Pesée' }).click();
    await page.getByRole('button', { name: 'Ajouter 0,1 kg' }).click();
    await expect(weight).toHaveValue('79.7');
    await page.getByRole('button', { name: 'Retirer 0,1 kg' }).click();
    await page.getByRole('button', { name: 'Retirer 0,1 kg' }).click();
    await expect(weight).toHaveValue('79.5');
    // Une pesée existe déjà aujourd'hui : confirmation avant de la remplacer.
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.getByRole('button', { name: 'Remplacer' }).click();
    await expect(historyRows(page).first()).toContainText('79,5 kg');
    await expect(page.locator('section.k-hero .k-stat')).toContainText('79,5');
    expect(errors).toEqual([]);
  });

  test('champ en cours de frappe : aucun cadre, en sombre comme en clair', async ({ page }) => {
    await openWithWeights(page, 3);
    for (const theme of ['dark', 'light']) {
      await page.evaluate((mode) => localStorage.setItem('kinetic:theme-mode', mode), theme);
      await page.goto(`${BASE}/bodyweight?saisie=1`);
      await waitForApp(page);
      await expect(page.locator('html')).toHaveAttribute('data-mode', theme);
      await page.locator('#f-bodyweight-1').click();
      await expect(page.locator('#f-bodyweight-1')).toBeFocused();
      await expect(page.locator('#f-bodyweight-1')).toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');
      // Au clavier, un bouton garde son anneau.
      await page.keyboard.press('Tab');
      const button = page.getByRole('button', { name: 'Ajouter 0,1 kg' });
      await expect(button).toBeFocused();
      await expect(button).toHaveCSS('outline-style', 'solid');
      await expect(button).not.toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');
    }
  });

  test('période sans pesée : message et « Tout afficher »', async ({ page }) => {
    const errors = watchErrors(page);
    // 3 pesées il y a 200 jours et plus : rien dans les 90 derniers jours.
    await openWithWeights(page, 3, 7, 200);
    await expect(page.getByText('Aucune pesée sur 90 j')).toBeVisible();
    await expect(page.getByText(/^depuis le/)).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Courbe de poids' })).toBeHidden();
    // Historique : ni « 0 pesée », ni « Modifier », ni liste vide réduite à un trait.
    await expect(page.getByText('0 pesée')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Modifier', exact: true })).toBeHidden();
    await expect(historyRows(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Tout afficher', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Tout', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('heading', { name: 'Courbe de poids' })).toBeVisible();
    await expect(page.getByText('Aucune pesée sur 90 j')).toBeHidden();
    await expect(historyRows(page)).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'Modifier', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('Mensurations : 845 cm signalé sous le groupe, champ marqué invalide', async ({ page }) => {
    const errors = watchErrors(page);
    await page.addInitScript(() => {
      (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
    });
    await page.goto(`${BASE}/mensurations`);
    await waitForApp(page);
    const waist = page.locator('#f-mensurations-6');
    await waist.fill('845');
    const alert = page.locator('#m-issue-trunk');
    await expect(alert).toBeVisible();
    await expect(alert).toHaveText(
      "Tour de taille — 845 cm, c'est beaucoup : vérifie la virgule (84,5 ?)",
    );
    await expect(waist).toHaveAttribute('aria-invalid', 'true');
    // Consigne (où placer le ruban) puis message d'erreur du groupe.
    await expect(waist).toHaveAttribute('aria-describedby', 'f-mensurations-6-hint m-issue-trunk');
    // Le message est juste sous le groupe du champ (pas tout en bas du formulaire) : sous
    // la liste qui contient le champ, collé à elle (les consignes de mesure font varier la
    // hauteur du groupe selon la largeur de l'écran).
    const groupBox = (await waist
      .locator('xpath=ancestor::div[contains(concat(" ", @class, " "), " k-list ")][1]')
      .boundingBox())!;
    const fieldBox = (await waist.boundingBox())!;
    const alertBox = (await alert.boundingBox())!;
    expect(alertBox.y - fieldBox.y).toBeGreaterThan(0);
    const gap = alertBox.y - (groupBox.y + groupBox.height);
    expect(gap).toBeGreaterThanOrEqual(-1);
    expect(gap).toBeLessThan(24);
    await waist.fill('84.5');
    await expect(alert).toBeHidden();
    await expect(waist).toHaveAttribute('aria-invalid', 'false');
    // Plus que la consigne.
    await expect(waist).toHaveAttribute('aria-describedby', 'f-mensurations-6-hint');
    expect(errors).toEqual([]);
  });
});
