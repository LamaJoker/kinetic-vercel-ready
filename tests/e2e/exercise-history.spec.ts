/**
 * tests/e2e/exercise-history.spec.ts — historique en direct pendant la séance.
 *
 * Avec la démo (8 semaines de PPL) : on lance le modèle « Push A », puis on
 * vérifie le raccourci « Précédent » (recopie charge et reps sans valider), le
 * « Préc. » de chaque série faite, la feuille « Historique » (records, 5
 * dernières séances, Échap, focus rendu) et l'état vide d'un exercice jamais fait.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(700);
}

/** Démo chargée, séance « Push A » lancée depuis les modèles. */
async function startPushA(page: Page): Promise<string[]> {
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
  await page.goto(`${BASE}/seances`);
  await waitForApp(page);
  await page.getByRole('button', { name: /^Modèles/ }).click();
  // Panneau ouvert d'abord : le filtre d'historique « Push A · N » porte aussi ce nom.
  await expect(page.getByRole('heading', { name: 'Modèles', exact: true })).toBeVisible();
  await page
    .getByRole('button', { name: /^Push A/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
  // Titre focalisé au démarrage (deux images plus tard) : attendu avant d'ouvrir une
  // feuille, sinon c'est lui qui reprendrait le focus à sa fermeture.
  await expect(page.locator('#seances-current')).toBeFocused();
  return errors;
}

test.describe('Historique en direct (séance en cours)', () => {
  test.describe.configure({ timeout: 60_000 });

  test('« Précédent » recopie la série de la dernière fois, puis « Préc. » par série', async ({
    page,
  }) => {
    const errors = await startPushA(page);
    const previous = page.getByRole('button', { name: /^Précédent/ });
    await expect(previous).toBeVisible();
    const label = ((await previous.innerText()).match(/[\d,]+×\d+/) ?? [''])[0];
    expect(label).toMatch(/^[\d,]+×\d+$/);
    const [kg, reps] = label.split('×');

    const weight = page.locator('input[x-model\\.number="draft.weightKg"]').first();
    const repsInput = page.locator('input[x-model\\.number="draft.reps"]').first();
    await weight.fill('1');
    await repsInput.fill('1');
    await previous.click();
    await expect(weight).toHaveValue(kg!.replace(',', '.'));
    await expect(repsInput).toHaveValue(reps!);
    // Recopier ne valide pas la série.
    await expect(page.getByText('0 série · Record', { exact: false }).first()).toBeVisible();

    await page.getByRole('button', { name: '+ Série' }).first().click();
    const skip = page.getByRole('button', { name: 'Passer' });
    if (await skip.isVisible()) await skip.click();
    const hint = page.getByText(`Préc. ${label}`).first();
    await expect(hint).toBeVisible();
    // Lisible en entier, même sur mobile (pas tronqué par « … »).
    expect(await hint.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('feuille « Historique » : records, 5 dernières séances, Échap', async ({ page }) => {
    const errors = await startPushA(page);
    const open = page.getByRole('button', { name: 'Historique de Développé couché' });
    await open.click();
    const sheet = page.getByRole('dialog', { name: 'Historique · Développé couché' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText('Meilleure série')).toBeVisible();
    await expect(sheet.getByText('Plus lourd')).toBeVisible();
    const rows = sheet.getByRole('list', { name: 'Dernières séances' }).getByRole('listitem');
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toContainText(/[\d,]+×\d+ · /);
    // Volume de chaque séance (v9.68.0), et cette semaine contre la précédente.
    for (const row of await rows.all()) await expect(row).toContainText(/Volume [\d ]+ kg/);
    await expect(
      sheet.getByText(/^Cette semaine : ([\d ]+ kg|pas encore) · semaine dernière : [\d ]+ kg/),
    ).toBeVisible();
    // Chaque passage nomme sa séance d'origine (modèle de la démo).
    for (const row of await rows.all()) await expect(row).toContainText('Push A');
    // Dates alignées à droite, avec ou sans flèche de tendance sur la ligne.
    const rights = await rows.evaluateAll((els) =>
      els.map((li) =>
        Math.round(li.querySelector('span.flex > span:last-child')!.getBoundingClientRect().right),
      ),
    );
    expect(new Set(rights).size).toBe(1);
    // Sous-titre d'un record : la séance où il a été fait.
    await expect(sheet.getByText(/e1RM [\d,]+ kg · Push A · /)).toBeVisible();
    // Une flèche par séance qui a une séance d'avant : 5, ou 4 quand la plus ancienne des
    // 5 est la toute première de l'exercice (la démo dépend du jour de la semaine).
    const trends = await sheet
      .getByRole('img', { name: /par rapport à la séance d’avant/ })
      .count();
    expect(trends).toBeGreaterThanOrEqual(4);
    expect(trends).toBeLessThanOrEqual(5);
    await expect(sheet).toBeFocused();
    const axe = await new AxeBuilder({ page })
      .include('[aria-labelledby="exh-title"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(open).toBeFocused();
    expect(errors).toEqual([]);
  });

  test('poids du corps (Dips) : meilleure série en reps', async ({ page }) => {
    const errors = await startPushA(page);
    await page.getByRole('button', { name: 'Historique de Dips' }).click();
    const sheet = page.getByRole('dialog', { name: 'Historique · Dips' });
    await expect(sheet.getByText('Meilleure série')).toBeVisible();
    await expect(sheet.getByText(/^\d+ reps$/).first()).toBeVisible();
    await expect(
      sheet
        .getByRole('listitem')
        .first()
        .getByText(/^\d+ reps au total$/),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('exercice jamais fait : « Première fois sur cet exercice »', async ({ page }) => {
    const errors = await startPushA(page);
    await page
      .locator('#app-outlet select')
      .filter({ hasText: 'Relevé turc' })
      .first()
      .selectOption({ label: 'Relevé turc' });
    const add = page.getByRole('button', { name: 'Ajouter', exact: true });
    if (await add.isVisible()) await add.click();
    await page.getByRole('button', { name: 'Historique de Relevé turc' }).click();
    const sheet = page.getByRole('dialog', { name: 'Historique · Relevé turc' });
    await expect(sheet.getByText('Première fois sur cet exercice')).toBeVisible();
    await expect(sheet.getByRole('listitem')).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Fermer' }).click();
    await expect(sheet).toBeHidden();
    expect(errors).toEqual([]);
  });
});
