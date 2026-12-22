/**
 * tests/e2e/template-exercises.spec.ts — historique des exercices : ceux de mes
 * modèles de séance d'abord (ou seuls).
 *
 * Démo (8 semaines de PPL, modèles par défaut) : tous les exercices pratiqués sont
 * dans les modèles → aucun groupe, aucun filtre (comportement d'avant). On supprime
 * ensuite le modèle « Legs A » : la presse à cuisses (seulement dans ce modèle) passe dans
 * « Autres exercices » dans Records (filtre « Mes modèles / Tous » mémorisé),
 * Progression › Force et Séances › Progression & records (<optgroup>).
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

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

/** Démo chargée ; erreurs de page / CSP collectées. */
async function loadDemo(page: Page): Promise<string[]> {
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
  return errors;
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${BASE}${path}`);
  await waitForApp(page);
}

/** Supprime le modèle « Legs A » (Séances › Modèles). */
async function deleteLegsTemplate(page: Page, navigate = true): Promise<void> {
  if (navigate) await open(page, '/seances');
  await page.getByRole('button', { name: /^Modèles/ }).click();
  await expect(page.getByRole('heading', { name: 'Modèles', exact: true })).toBeVisible();
  const legs = page
    .locator('[data-k-menu]')
    .filter({ has: page.getByRole('button', { name: 'Supprimer ce modèle' }) })
    .filter({ hasText: 'Legs A' });
  await expect(legs).toHaveCount(1);
  await legs.getByRole('button', { name: 'Supprimer ce modèle' }).click();
  await expect(legs).toHaveCount(0);
  await page.waitForTimeout(300); // écriture du stockage
}

const scopeGroup = (page: Page) => page.getByRole('group', { name: 'Exercices affichés' });
const recordNames = (page: Page) =>
  page.locator('#app-outlet .k-card.py-3\\.5 p.text-base.font-semibold').allInnerTexts();

async function expectNoSeriousA11y(page: Page, selector: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );
  expect(serious.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

test.describe('Exercices de mes modèles en tête de l’historique', () => {
  test('tous les exercices dans les modèles : pas de filtre ni de groupe', async ({ page }) => {
    const errors = await loadDemo(page);
    await open(page, '/records');
    await expect(page.getByRole('heading', { name: /Tous les records/ })).toBeVisible();
    await expect(scopeGroup(page)).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Dans mes modèles' })).toHaveCount(0);
    expect((await recordNames(page)).length).toBeGreaterThan(5);

    await open(page, '/progression');
    const select = page.locator('#f-progression-1');
    await expect(select.locator('option').first()).toBeAttached();
    await expect(select.locator('optgroup')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('Records : « Mes modèles » par défaut, « Tous » groupé et mémorisé', async ({ page }) => {
    const errors = await loadDemo(page);
    await deleteLegsTemplate(page);
    await open(page, '/records');

    const mine = scopeGroup(page).getByRole('button', { name: 'Mes modèles' });
    const all = scopeGroup(page).getByRole('button', { name: 'Tous' });
    await expect(mine).toHaveAttribute('aria-pressed', 'true');
    await expect(all).toHaveAttribute('aria-pressed', 'false');
    // 10 records d'abord ; ici on veut la liste entière.
    await page.getByRole('button', { name: /^Voir les \d+ records$/ }).click();
    // « Mes modèles » : pas de squat / soulevé de terre, pas d'intertitre.
    const onlyMine = await recordNames(page);
    expect(onlyMine.length).toBeGreaterThan(3);
    expect(onlyMine).not.toContain('Presse à cuisses');
    expect(onlyMine).toContain('Squat barre'); // aussi dans un autre modèle
    await expect(page.getByRole('heading', { name: 'Dans mes modèles' })).toHaveCount(0);
    // Le titre suit le filtre, et l'exercice masqué est signalé (avec un accès à « Tous »).
    await expect(
      page.getByRole('heading', { name: 'Records de mes modèles · e1RM' }),
    ).toBeVisible();
    const hint = page.getByRole('button', { name: '1 exercice masqué · Tout afficher' });
    await expect(hint).toBeVisible();
    await hint.click();
    await expect(all).toHaveAttribute('aria-pressed', 'true');
    await expect(hint).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Tous les records · e1RM' })).toBeVisible();
    await mine.click();

    // « Tous » : intertitres, exercices des modèles en tête.
    await all.click();
    await expect(all).toHaveAttribute('aria-pressed', 'true');
    const inTpl = page.getByRole('heading', { name: 'Dans mes modèles' });
    const others = page.getByRole('heading', { name: 'Autres exercices' });
    await expect(inTpl).toBeVisible();
    await expect(others).toBeVisible();
    const everything = await recordNames(page);
    expect(everything.slice(0, onlyMine.length)).toEqual(onlyMine);
    expect(everything.slice(onlyMine.length)).toEqual(expect.arrayContaining(['Presse à cuisses']));
    expect((await inTpl.boundingBox())!.y).toBeLessThan((await others.boundingBox())!.y);

    // Tri A–Z : l'ordre change à l'intérieur de chaque groupe seulement.
    await page.getByRole('button', { name: 'A–Z' }).click();
    const az = await recordNames(page);
    const head = az.slice(0, onlyMine.length);
    expect(new Set(head)).toEqual(new Set(onlyMine));
    expect(head).toEqual([...head].sort((a, b) => a.localeCompare(b, 'fr')));

    // Mémorisé sur l'appareil.
    await page.reload();
    await waitForApp(page);
    await expect(scopeGroup(page).getByRole('button', { name: 'Tous' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('heading', { name: 'Autres exercices' })).toBeVisible();

    await expectNoSeriousA11y(page, '#app-outlet');
    expect(errors).toEqual([]);
  });

  test('Progression et Séances : <optgroup> « Dans mes modèles » en tête', async ({ page }) => {
    const errors = await loadDemo(page);
    await deleteLegsTemplate(page);

    await open(page, '/progression');
    const select = page.locator('#f-progression-1');
    await expect(select.locator('optgroup')).toHaveCount(2);
    const labels = await select
      .locator('optgroup')
      .evaluateAll((els) => els.map((e) => e.getAttribute('label')));
    expect(labels).toEqual(['Dans mes modèles', 'Autres exercices']);
    const othersText = await select.locator('optgroup').nth(1).locator('option').allInnerTexts();
    expect(othersText).toContain('Presse à cuisses');
    // Courbe par défaut : le premier exercice des modèles.
    const firstMine = await select
      .locator('optgroup')
      .first()
      .locator('option')
      .first()
      .getAttribute('value');
    await expect(select).toHaveValue(firstMine!);
    await expectNoSeriousA11y(page, '#app-outlet');

    await open(page, '/seances');
    const progress = page.locator('select[x-model="progressExerciseId"]');
    const first = progress.locator('optgroup').first();
    await expect(first).toHaveAttribute('label', 'Dans mes modèles');
    const mine = await first.locator('option').allInnerTexts();
    expect(mine).toContain('Squat barre');
    expect(mine).not.toContain('Presse à cuisses');
    // Groupe « Dans mes modèles » trié A–Z.
    expect(mine).toEqual([...mine].sort((a, b) => a.localeCompare(b, 'fr')));
    // Le choix d'exercice à ajouter en séance garde ses groupes musculaires.
    await expect(page.locator('#f-seances-add optgroup[label="Dans mes modèles"]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('Séances : l’exercice choisi reste affiché quand ses modèles changent', async ({ page }) => {
    const errors = await loadDemo(page);
    await open(page, '/seances');
    const progress = page.locator('select[x-model="progressExerciseId"]');
    await expect(progress.locator('optgroup').first()).toBeAttached();
    // Presse à cuisses : seulement dans « Legs A », donc dans « Dans mes modèles »…
    await progress.selectOption('legpress');
    await expect(progress).toHaveValue('legpress');
    // …puis « Legs A » est supprimé sur la même page : elle change de groupe.
    await deleteLegsTemplate(page, false);
    await expect(
      progress.locator('optgroup[label="Dans mes modèles"] option[value="legpress"]'),
    ).toHaveCount(0);
    await expect(progress).toHaveValue('legpress');
    expect(errors).toEqual([]);
  });
});
