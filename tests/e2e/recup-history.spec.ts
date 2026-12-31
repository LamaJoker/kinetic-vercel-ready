/**
 * tests/e2e/recup-history.spec.ts — Récupération : routine modifiable, historiques.
 *
 * Avec la démo :
 *   1. Routine : « Modifier » puis toucher une tâche ouvre sa fiche ; titre, XP changés et
 *      gardés au rechargement ; une tâche cochée automatiquement garde son titre (champ en
 *      lecture seule, explication) ; « Retirer de ma routine » la masque (restaurable) ;
 *      l'historique montre la régularité de chaque tâche ;
 *   2. Mobilité : « Historique et progrès » ouvre l'historique (bilan, minutes par semaine,
 *      progrès des tests, toutes les routines) ; « Retour » revient à la liste ; la fiche du
 *      test « Genou au mur » montre la courbe de ses deux résultats.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');
test.describe.configure({ timeout: 120_000 });

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(500);
}

/** Démo chargée ; erreurs de page / CSP collectées. */
async function openDemo(page: Page): Promise<string[]> {
  // Sans animation d'apparition : axe mesure les couleurs finales.
  await page.emulateMedia({ reducedMotion: 'reduce' });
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
  await waitForApp(page);
  return errors;
}

test.describe('Récupération : routine modifiable et historiques', () => {
  test('routine : modifier, titre fixe des tâches automatiques, retirer, régularité', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    await page.goto(`${BASE}/vitalite`);
    await waitForApp(page);

    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    await expect(page.getByText('Touche une tâche pour la modifier')).toBeVisible();

    // Tâche non automatique : titre et XP modifiés.
    await page
      .getByRole('button', { name: "Modifier « Pas d'écran 30 min avant de dormir »" })
      .first()
      .click();
    const sheet = page.getByRole('dialog', { name: 'Modifier la tâche' });
    await expect(sheet).toBeVisible();
    const title = sheet.getByLabel('Titre');
    await expect(title).toHaveValue("Pas d'écran 30 min avant de dormir");
    await expect(title).toHaveJSProperty('readOnly', false);
    await title.fill('Écrans éteints à 22 h');
    await sheet.getByLabel('XP').fill('70');
    const axe = await new AxeBuilder({ page })
      .include('[aria-labelledby="vit-edit-title"]')
      .analyze();
    expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
      [],
    );
    await sheet.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(sheet).toBeHidden();
    await page.getByRole('button', { name: 'OK', exact: true }).click();
    const list = page.locator('.k-list.k-stagger');
    await expect(list.getByText('Écrans éteints à 22 h')).toBeVisible();
    await expect(list.getByText('+70 XP · Priorité faible')).toBeVisible();

    await page.reload();
    await waitForApp(page);
    await expect(list.getByText('Écrans éteints à 22 h')).toBeVisible();

    // Tâches cochées automatiquement : titre en lecture seule, explication.
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    for (const [name, why] of [
      ['Marcher 8 000 pas', /8 000 pas/],
      ['Atteindre ton objectif de protéines', /journal du jour atteint ton objectif/],
    ] as const) {
      await page
        .getByRole('button', { name: `Modifier « ${name} »` })
        .first()
        .click();
      await expect(sheet.getByLabel('Titre')).toHaveJSProperty('readOnly', true);
      await expect(sheet.getByLabel('Titre')).toHaveAccessibleDescription(why);
      await sheet.getByRole('button', { name: 'Annuler' }).click();
      await expect(sheet).toBeHidden();
    }

    // Retirer de la routine : masquée, restaurable.
    await page.getByRole('button', { name: 'Modifier « Écrans éteints à 22 h »' }).first().click();
    await sheet.getByRole('button', { name: 'Retirer de ma routine' }).click();
    await expect(sheet).toBeHidden();
    await expect(list.getByText('Écrans éteints à 22 h')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Voir les 1 tâches masquées' })).toBeVisible();
    await page.getByRole('button', { name: 'OK', exact: true }).click();

    // Historique : régularité de chaque tâche.
    await page.getByRole('button', { name: /Voir l'historique/ }).click();
    const regularity = page.getByRole('heading', { name: 'Régularité' });
    await expect(regularity).toBeVisible();
    await expect(page.getByText(/^\d+ \/ \d+\sj$/).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: /derniers jours$/ })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('mobilité : historique et progrès, courbe d’un test', async ({ page }) => {
    const errors = await openDemo(page);
    await page.goto(`${BASE}/mobilite`);
    await waitForApp(page);

    await page.getByRole('link', { name: /Historique et progrès/ }).click();
    await page.waitForURL(`${BASE}/mobilite?historique=1`);
    await expect(page.getByRole('heading', { level: 1, name: 'Historique' })).toBeVisible();
    await expect(page.getByText(/^3 routines au total · /)).toBeVisible();
    await expect(page.getByText(/^Plus longue série\s: /)).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Minutes par semaine · 12 semaines' }),
    ).toBeVisible();
    await expect(
      page.getByText(/^Moyenne\s: \d+\smin par semaine · cette semaine\s: /),
    ).toBeVisible();

    // Progrès des tests : genou au mur (deux résultats de la démo), lien vers sa fiche.
    const progress = page.getByRole('link', { name: /Genou au mur/ });
    await expect(progress).toBeVisible();
    await expect(progress).toContainText('→');

    const history = page.getByRole('region', { name: 'Historique de mobilité' });
    await expect(history.getByRole('button', { name: /^Retirer « / })).toHaveCount(3);
    const axe = await new AxeBuilder({ page })
      .include('[aria-label="Historique de mobilité"]')
      .analyze();
    expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
      [],
    );

    // Courbe du test.
    await progress.click();
    await page.waitForURL(`${BASE}/mobilite?test=knee-to-wall`);
    await expect(page.locator('[x-svg="testChartSvg()"] svg')).toBeVisible();
    await expect(page.getByText('Courbe : ton côté le plus limité à chaque test.')).toBeVisible();

    // Retour : historique, puis liste.
    await page.getByRole('button', { name: 'Retour' }).click();
    await page.getByRole('button', { name: 'Retour' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Mobilité' })).toBeVisible();
    expect(errors).toEqual([]);
  });
});
