/**
 * tests/e2e/targets-notes.spec.ts — notes de séries dans l'historique et
 * objectifs modifiables (feuille « Objectif »).
 *
 * Avec la démo (8 semaines de PPL), modèle « Push A » (1er exercice : Développé couché) :
 *   1. une note de série est visible dans le détail de la séance passée et
 *      dans la feuille « Historique » de l'exercice (« S1 · … ») ;
 *   2. objectif changé pour cette séance seulement : résumé, brouillon
 *      pré-rempli, modèle inchangé ;
 *   3. « Garder pour les prochaines fois » : le modèle change (éditeur et
 *      séance suivante) ;
 *   4. baisser le nombre de séries ne supprime aucune série faite ;
 *   5. feuille accessible : focus, Échap, libellés, clavier numérique, axe.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';
import { pickExercise } from './support/pick-exercise';

const BASE = 'http://localhost:3000';
const EX = 'Développé couché';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');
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

/** Démo chargée, page Séances ouverte ; erreurs de page / CSP collectées. */
async function openDemo(page: Page): Promise<string[]> {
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
  return errors;
}

/** Panneau « Modèles » ouvert. */
async function openTemplates(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Modèles/ }).click();
  await expect(page.getByRole('heading', { name: 'Modèles', exact: true })).toBeVisible();
}

async function startPushA(page: Page): Promise<void> {
  await openTemplates(page);
  await page
    .getByRole('button', { name: /^Push A/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
}

const weightInput = (page: Page) =>
  page.locator('input[x-model\\.number="draft.weightKg"]').first();
const repsInput = (page: Page) => page.locator('input[x-model\\.number="draft.reps"]').first();

async function addSet(page: Page): Promise<void> {
  await page.getByRole('button', { name: '+ Série' }).first().click();
  const skip = page.getByRole('button', { name: 'Passer' });
  await page.waitForTimeout(300);
  if (await skip.isVisible()) await skip.click();
}

/** Ouvre la feuille « Objectif » du développé couché. */
async function openTarget(page: Page) {
  await page.getByRole('button', { name: `Objectif de ${EX}` }).click();
  const sheet = page.getByRole('dialog', { name: `Objectif de ${EX}` });
  await expect(sheet).toBeVisible();
  return sheet;
}

/** Éditeur du modèle « Push A » (depuis le panneau Modèles). */
async function openPushAEditor(page: Page): Promise<void> {
  await openTemplates(page);
  await page
    .locator('[data-k-menu]')
    .filter({ hasText: /^\s*Push\sA\b/ })
    .first()
    .getByRole('button', { name: 'Modifier ce modèle' })
    .click();
  await page.waitForURL('**/modele', { timeout: 10_000 });
  await waitForApp(page);
}

test.describe('Notes de séries dans l’historique', () => {
  test('note visible dans le détail de la séance et dans la feuille « Historique »', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    await startPushA(page);
    await page.getByRole('button', { name: 'Note ou tempo' }).first().click();
    await page.locator('#f-seances-1').fill('genou un peu sensible');
    await addSet(page);
    await page.getByRole('button', { name: 'Sauver' }).click();
    await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeHidden({
      timeout: 5_000,
    });

    // Détail de la séance passée : la note sous la série.
    const row = page.locator('[id^="history-"]').first();
    await row.getByRole('button').first().click();
    await expect(row.getByText('genou un peu sensible')).toBeVisible();

    // Feuille « Historique » à la séance suivante : « S1 · … ».
    await startPushA(page);
    await page.getByRole('button', { name: `Historique de ${EX}` }).click();
    const sheet = page.getByRole('dialog', { name: `Historique · ${EX}` });
    await expect(sheet.getByText('S1 · genou un peu sensible')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test.describe('Objectifs de séance', () => {
  test('RPE visée selon l’exercice ; réglée dans le modèle, elle reste (v10.1.0)', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    const edit = async () => {
      await openTemplates(page);
      await page
        .locator('[data-k-menu]')
        .filter({ hasText: /^\s*Pull\sA\b/ })
        .first()
        .getByRole('button', { name: 'Modifier ce modèle' })
        .click();
      await page.waitForURL('**/modele', { timeout: 10_000 });
      await waitForApp(page);
    };
    await edit();
    const rpe = page.locator('[x-text="decimal(lineRpe(line))"]');
    // Rowing, tirage : 8,5 ; isolations : 9 (le 8 écrit d'office suit le type d'exercice).
    await expect(rpe).toHaveText(['8,5', '8,5', '9', '9', '9', '9']);
    const lower = page.getByRole('button', { name: 'RPE plus bas' }).last();
    await lower.click();
    await lower.click();
    await expect(rpe.last()).toHaveText('8');
    await page.getByRole('button', { name: /^Enregistrer/ }).click();
    await page.waitForURL('**/seances', { timeout: 10_000 });
    await waitForApp(page);
    await edit();
    await expect(rpe).toHaveText(['8,5', '8,5', '9', '9', '9', '8']);
    expect(errors).toEqual([]);
  });

  test('pour cette séance seulement : résumé, pré-remplissage, modèle inchangé', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    await startPushA(page);
    const open = page.getByRole('button', { name: `Objectif de ${EX}` });
    const sheet = await openTarget(page);

    // Accessibilité : focus dans la feuille, libellés, clavier numérique, case « garder ».
    await expect(sheet).toBeFocused();
    const sets = sheet.getByLabel('Séries');
    const reps = sheet.getByLabel('Reps');
    const kg = sheet.getByLabel('Poids (kg)');
    const rpe = sheet.getByLabel('RPE');
    await expect(sets).toHaveAttribute('inputmode', 'numeric');
    await expect(reps).toHaveAttribute('inputmode', 'numeric');
    await expect(kg).toHaveAttribute('inputmode', 'decimal');
    await expect(rpe).toHaveAttribute('inputmode', 'decimal');
    const keep = sheet.getByRole('checkbox', { name: /Garder pour les prochaines fois/ });
    await expect(keep).toBeEnabled();
    await expect(keep).not.toBeChecked();
    const axe = await new AxeBuilder({ page })
      .include('[aria-labelledby="target-title"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);

    // Échap ferme sans rien changer et rend le focus au bouton.
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(open).toBeFocused();

    // Poids visé plus léger que l'historique (la démo monte à ~80 kg) : ignoré (v9.29.0),
    // la proposition part de l'historique et « Pourquoi ? » l'explique.
    await openTarget(page);
    await sets.fill('5');
    await reps.fill('6');
    await kg.fill('20');
    await rpe.fill('8');
    await sheet.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByText('Objectif 5 × 6 · 20 kg · RPE 8')).toBeVisible();
    expect(Number(await weightInput(page).inputValue())).toBeGreaterThanOrEqual(70);
    const why = page.locator('details').filter({ hasText: 'Pourquoi ?' }).first();
    await expect(why).toContainText(`Proposé : ${await weightInput(page).inputValue()} kg`);
    await why.getByText('Pourquoi ?').click();
    await expect(why.getByText(/Ton modèle visait 20\skg, mais tu as fait/)).toBeVisible();

    // Poids visé plus lourd : il sert de point de départ et pré-remplit la série vide.
    await openTarget(page);
    await kg.fill('92.5');
    await sheet.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByText('Objectif 5 × 6 · 92,5 kg · RPE 8')).toBeVisible();
    // La prochaine série vide est pré-remplie avec l'objectif ; le coach reste affiché.
    await expect(weightInput(page)).toHaveValue('92.5');
    await expect(repsInput(page)).toHaveValue('6');
    await expect(page.getByRole('button', { name: /^Précédent/ })).toBeVisible();

    // Une saisie n'est jamais écrasée par un objectif changé ensuite.
    await weightInput(page).fill('60');
    await openTarget(page);
    await kg.fill('95');
    await sheet.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Objectif 5 × 6 · 95 kg · RPE 8')).toBeVisible();
    await expect(weightInput(page)).toHaveValue('60');

    // Le modèle, lui, n'a pas changé.
    await page.getByRole('button', { name: 'Sauver' }).click();
    await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeHidden({
      timeout: 5_000,
    });
    await openPushAEditor(page);
    await expect(page.getByLabel(`Poids visé pour ${EX} (kg, facultatif)`)).toHaveValue('');
    expect(errors).toEqual([]);
  });

  test('« Garder pour les prochaines fois » : le modèle change (éditeur, séance suivante)', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    await startPushA(page);
    const sheet = await openTarget(page);
    await sheet.getByLabel('Séries').fill('4');
    await sheet.getByLabel('Reps').fill('8');
    await sheet.getByLabel('Poids (kg)').fill('90');
    await sheet.getByLabel('RPE').fill('8.5');
    await sheet.getByRole('checkbox', { name: /Garder pour les prochaines fois/ }).check();
    await sheet.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByText('Objectif 4 × 8 · 90 kg · RPE 8,5')).toBeVisible();
    await expect(weightInput(page)).toHaveValue('90');

    await addSet(page);
    await page.getByRole('button', { name: 'Sauver' }).click();
    await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeHidden({
      timeout: 5_000,
    });

    // Séance suivante : l'objectif vient du modèle ; 90 × 8 fait la dernière fois →
    // même charge, une rep de plus (double progression, v9.29.0).
    await startPushA(page);
    await expect(page.getByText('Objectif 4 × 8 · 90 kg · RPE 8,5')).toBeVisible();
    await expect(weightInput(page)).toHaveValue('90');
    await expect(repsInput(page)).toHaveValue('9');
    await page.getByRole('button', { name: 'Sauver' }).click();

    // Éditeur du modèle : poids visé enregistré, modifiable et vidable.
    await openPushAEditor(page);
    const field = page.getByLabel(`Poids visé pour ${EX} (kg, facultatif)`);
    await expect(field).toHaveValue('90');
    await expect(field).toHaveAttribute('inputmode', 'decimal');
    await expect(
      page.getByText(/Point de départ\s: ignoré dès que ton historique/).first(),
    ).toBeVisible();
    await field.fill('92.5');
    await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
    await page.waitForURL('**/seances', { timeout: 10_000 });
    await waitForApp(page);
    await startPushA(page);
    await expect(page.getByText('Objectif 4 × 8 · 92,5 kg · RPE 8,5')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('baisser le nombre de séries ne supprime aucune série faite', async ({ page }) => {
    const errors = await openDemo(page);
    await startPushA(page);
    await addSet(page);
    await addSet(page);
    await addSet(page);
    const sheet = await openTarget(page);
    await sheet.getByLabel('Séries').fill('1');
    await sheet.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(sheet).toBeHidden();
    // Jamais moins que les 3 séries faites, qui sont toutes là.
    await expect(page.getByText(/^Objectif 3\s×\s/).first()).toBeVisible();
    await expect(page.getByTitle('Modifier la série')).toHaveCount(3);
    // Rouvrir : le champ affiche bien 3, pas 1.
    await openTarget(page);
    await expect(sheet.getByLabel('Séries')).toHaveValue('3');
    expect(errors).toEqual([]);
  });

  test('séance libre : la case « garder » est désactivée, avec son explication', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    await page.getByRole('button', { name: /Séance libre/ }).click();
    await pickExercise(page, 'relevé turc', 'tgu');
    const button = page.getByRole('button', { name: 'Objectif de Relevé turc' });
    await button.click();
    const sheet = page.getByRole('dialog', { name: /^Objectif de / });
    const keep = sheet.getByRole('checkbox', { name: /Garder pour les prochaines fois/ });
    await expect(keep).toBeDisabled();
    await expect(keep).toHaveAccessibleDescription(/Séance sans modèle/);
    await sheet.getByRole('button', { name: 'Annuler' }).click();
    await expect(sheet).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test.describe('Lien de partage de modèle', () => {
  test('le poids visé voyage avec le lien ; un ancien lien (sans poids) reste valide', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    const token = (e: object[]): string =>
      'v1.' + Buffer.from(JSON.stringify({ n: 'Lien', e })).toString('base64url');
    await page.goto(`${BASE}/seances?import=${token([{ i: 'bp', s: 4, r: 6, p: 8, w: 97.5 }])}`);
    await waitForApp(page);
    await openTemplates(page);
    await page.getByRole('button', { name: /^Lien \(partagé\) \d+ ex$/ }).click();
    await expect(page.getByText('Objectif 4 × 6 · 97,5 kg · RPE 8')).toBeVisible();
    await expect(weightInput(page)).toHaveValue('97.5');
    await addSet(page);
    await page.getByRole('button', { name: 'Sauver' }).click();
    await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeHidden({
      timeout: 5_000,
    });

    await page.goto(`${BASE}/seances?import=${token([{ i: 'bp', s: 3, r: 10, p: 7 }])}`);
    await waitForApp(page);
    await openTemplates(page);
    // Le second modèle arrive après la lecture des données : attendu, sinon `.last()` est le premier.
    const links = page.getByRole('button', { name: /^Lien \(partagé\) \d+ ex$/ });
    await expect(links).toHaveCount(2);
    await links.last().click();
    await expect(page.getByText('Objectif 3 × 10 · RPE 7')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('Objectif et notes : accessibilité', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`feuille « Objectif » et résumé : axe, contrastes compris (${theme})`, async ({
      page,
    }) => {
      const errors = await openDemo(page);
      await page.evaluate((t) => localStorage.setItem('kinetic:theme-mode', t), theme);
      await page.reload();
      await waitForApp(page);
      await expect(page.locator('html')).toHaveAttribute('data-mode', theme);
      await startPushA(page);
      await openTarget(page);
      const results = await new AxeBuilder({ page })
        .include('[aria-labelledby="target-title"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(
        results.violations.map(
          (v) =>
            `${v.id}: ${v.nodes
              .map((n) => n.target.join(' '))
              .slice(0, 3)
              .join(' | ')}`,
        ),
      ).toEqual([]);
      await page.keyboard.press('Escape');
      const summary = await new AxeBuilder({ page })
        .include('#app-outlet')
        .withRules(['color-contrast'])
        .analyze();
      const targetNodes = summary.violations.flatMap((v) =>
        v.nodes.filter((n) => /Objectif/.test(n.html)).map((n) => n.target.join(' ')),
      );
      expect(targetNodes).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});
