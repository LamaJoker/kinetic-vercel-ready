/**
 * tests/e2e/nutrition-history.spec.ts — historique nutrition croisé avec le poids.
 *
 * Avec la démo (6 semaines de journaux, ~1 jour sur 8 non noté ; pesées tous les 2 jours
 * sur 8 semaines) :
 *   1. depuis /nutrition, « Historique » ouvre /nutrition-historique : moyennes sur les
 *      jours renseignés, graphique calories × tendance du poids (texte alternatif,
 *      légende), maintenance estimée avec sa phrase et la comparaison à l'objectif ;
 *   2. périodes : 7 j dit précisément ce qui manque pour l'estimation ; 90 j groupe les
 *      calories par semaine ;
 *   3. un jour passé se déplie en lecture seule (repas et aliments d'hier) ;
 *   4. lisible sur téléphone (pas de défilement horizontal) ; /bodyweight y mène ;
 *   5. accessibilité (axe, contrastes compris) en sombre et en clair.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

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

/** Démo chargée, page Nutrition ouverte ; erreurs de page / CSP collectées. */
async function openDemoNutrition(page: Page): Promise<string[]> {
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
  await page.goto(`${BASE}/nutrition`);
  await waitForApp(page);
  return errors;
}

async function openHistory(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Historique' }).click();
  await page.waitForURL(`${BASE}/nutrition-historique`);
  await expect(page.getByRole('heading', { name: 'Historique nutrition' })).toBeVisible();
  await expect(page.locator('[data-nh-logged]')).toContainText('jours renseignés');
}

/** axe (WCAG 2.1 A/AA, contrastes compris) sans violation critique ni sérieuse. */
async function expectNoSeriousAxe(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .include('#app-outlet')
    .analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map(
      (v) =>
        `${v.id}: ${v.nodes
          .map((n) => n.target.join(' '))
          .slice(0, 3)
          .join(' | ')}`,
    );
  expect(serious).toEqual([]);
}

const period = (page: Page, label: string) =>
  page.getByRole('group', { name: 'Période affichée' }).getByRole('button', { name: label });
const dayRows = (page: Page) => page.locator('ul[data-nh-days] > li');

test.describe('Nutrition : historique et croisement avec le poids', () => {
  test('moyennes, graphique commun, maintenance estimée sur 30 j', async ({ page }) => {
    const errors = await openDemoNutrition(page);
    await openHistory(page);

    await expect(period(page, '30 j')).toHaveAttribute('aria-pressed', 'true');
    // Moyennes sur les seuls jours renseignés : nombre affiché, < 30 (jours non notés).
    const logged = (await page.locator('[data-nh-logged]').textContent()) ?? '';
    const n = Number(/(\d+) jours renseignés sur 30/.exec(logged)?.[1]);
    expect(n).toBeGreaterThanOrEqual(21);
    expect(n).toBeLessThan(30);
    await expect(page.locator('[data-nh-averages]')).toContainText('Objectif');
    await expect(page.locator('[data-nh-averages]')).toContainText('Protéines (g)');

    // Graphique : barres de calories + tendance du poids, texte alternatif, légende.
    const svg = page.locator('[data-nh-chart] svg[role="img"]');
    await expect(svg).toBeVisible();
    await expect(svg).toHaveAttribute('aria-label', /Calories et tendance du poids du .+ kg\./);
    expect(await svg.locator('rect').count()).toBeGreaterThanOrEqual(20);
    await expect(svg.locator('path.text-kinetic-purple')).toHaveCount(1);
    const legend = page.getByRole('list', { name: 'Légende' });
    await expect(legend).toContainText('Calories par jour');
    await expect(legend).toContainText('Tendance du poids');
    await expect(legend).toContainText('Objectif kcal');

    // Maintenance estimée : phrase complète, arrondie à 50 kcal, comparaison à l'objectif.
    const tdee = page.locator('[data-nh-maintenance]');
    await expect(tdee).toContainText('Estimation');
    const sentence = (await tdee.locator('p.text-white').textContent()) ?? '';
    const m =
      /Sur (\d+) semaines, à [\d\u202f]+\skcal\/j en moyenne, tu as perdu (\d+,\d\d)\skg\/sem\s: ta maintenance est d'environ ([\d\u202f]+)\skcal\./.exec(
        sentence,
      );
    expect(m, sentence).not.toBeNull();
    const maintenance = Number(m![3]!.replace(/\u202f/g, ''));
    expect(maintenance % 50).toBe(0);
    expect(maintenance).toBeGreaterThan(2000);
    expect(maintenance).toBeLessThan(3200);
    await expect(tdee).toContainText(/Ton objectif actuel \([\d\u202f]+\skcal\) est/);
    await expect(tdee).toContainText("Ton objectif n'est pas modifié.");

    // Lisible sur téléphone : aucun défilement horizontal.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  test('7 j : ce qui manque pour l’estimation ; 90 j : calories par semaine', async ({ page }) => {
    const errors = await openDemoNutrition(page);
    await openHistory(page);

    await period(page, '7 j').click();
    await expect(period(page, '7 j')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-nh-logged]')).toContainText(/sur 7$/);
    await expect(page.locator('[data-nh-missing]')).toContainText(
      'La période de 7 jours est trop courte : choisis 30 j, 90 j ou Tout (14 jours minimum).',
    );

    await period(page, '90 j').click();
    await expect(page.getByRole('list', { name: 'Légende' })).toContainText(
      'Calories (moyenne par semaine)',
    );
    const bars = await page.locator('[data-nh-chart] svg rect').count();
    expect(bars).toBeGreaterThanOrEqual(6);
    expect(bars).toBeLessThanOrEqual(8);
    await expect(page.locator('[data-nh-maintenance]')).toContainText(/Sur \d semaines/);
    expect(errors).toEqual([]);
  });

  test('un jour passé se déplie en lecture seule ; aujourd’hui mène au journal', async ({
    page,
  }) => {
    const errors = await openDemoNutrition(page);
    await openHistory(page);

    // Aujourd'hui puis hier (la démo a noté les deux).
    await expect(dayRows(page).first().locator('button[aria-expanded]')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    const yesterday = dayRows(page).nth(1);
    await yesterday.locator('button[aria-expanded]').click();
    await expect(yesterday.locator('button[aria-expanded]')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(yesterday.getByRole('heading', { name: 'Collation' })).toBeVisible();
    await expect(yesterday.getByText('Whey protéine')).toBeVisible();
    await expect(yesterday.getByText(/^\d+ \/ \d+$/).first()).toBeVisible();
    // Lecture seule : aucun bouton de suppression ni de modification.
    await expect(yesterday.getByRole('button', { name: /Supprimer|Retirer/ })).toHaveCount(0);
    await expect(yesterday.getByRole('link', { name: /journal du jour/ })).toHaveCount(0);

    const today = dayRows(page).first();
    await today.locator('button[aria-expanded]').click();
    await today.getByRole('link', { name: 'Modifier dans le journal du jour' }).click();
    await page.waitForURL(`${BASE}/nutrition`);
    expect(errors).toEqual([]);
  });

  test('carte des moyennes : pastille et macros dans la carte de 320 à 390 px', async ({
    page,
  }) => {
    const errors = await openDemoNutrition(page);
    await openHistory(page);
    const card = page.locator('[data-nh-averages]');
    const chip = page.locator('[data-nh-avg-chip]');
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(150);
      for (const label of ['7 j', '30 j']) {
        await period(page, label).click();
        await expect(chip).toBeVisible();
        const c = (await card.boundingBox())!;
        const b = (await chip.boundingBox())!;
        expect(b.x, `${width}px ${label}`).toBeGreaterThanOrEqual(c.x);
        expect(b.x + b.width, `${width}px ${label}`).toBeLessThanOrEqual(c.x + c.width);
        // Chaque macro tient sur une ligne (libellé et valeur).
        const rows = card.locator('dl > div');
        await expect(rows).toHaveCount(3);
        for (let i = 0; i < 3; i++) {
          const h = (await rows.nth(i).boundingBox())!.height;
          expect(h, `${width}px macro ${i}`).toBeLessThan(30);
        }
      }
    }
    // Aujourd'hui (noté en partie dans la démo) est « en cours », hors moyennes.
    await expect(card).toContainText("Aujourd'hui, en cours, n'entre pas dans les moyennes.");
    await expect(dayRows(page).first()).toContainText('En cours');
    expect(errors).toEqual([]);
  });

  test('depuis la page Poids : « Croiser avec la nutrition »', async ({ page }) => {
    const errors = await openDemoNutrition(page);
    await page.goto(`${BASE}/bodyweight`);
    await waitForApp(page);
    await page.getByRole('link', { name: 'Croiser avec la nutrition' }).click();
    await page.waitForURL(`${BASE}/nutrition-historique`);
    await expect(page.locator('[data-nh-chart] svg[role="img"]')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('Nutrition : accessibilité de l’historique', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`axe sans violation grave, contrastes compris (${theme})`, async ({ page }) => {
      await openDemoNutrition(page);
      await page.evaluate((t) => localStorage.setItem('kinetic:theme-mode', t), theme);
      await page.goto(`${BASE}/nutrition-historique`);
      await waitForApp(page);
      await expect(page.locator('html')).toHaveAttribute('data-mode', theme);
      await expect(page.locator('[data-nh-chart] svg[role="img"]')).toBeVisible();
      await dayRows(page).nth(1).locator('button[aria-expanded]').click();
      await page.waitForTimeout(400);
      await expectNoSeriousAxe(page);
    });
  }
});
