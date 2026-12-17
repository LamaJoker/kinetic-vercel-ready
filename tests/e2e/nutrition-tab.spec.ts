/**
 * tests/e2e/nutrition-tab.spec.ts — v9.37.0 : Nutrition dans la barre du bas.
 *
 *   1. l'onglet « Nutrition » ouvre la page (onglet allumé, pastille dessous) ; anneaux du
 *      jour visibles et étiquetés (role="img", valeurs chiffrées), « + Ajouter un repas » ;
 *   2. 320 px : les six onglets tiennent, aucun libellé tronqué, pas de défilement horizontal ;
 *   3. accessibilité (axe) de la page et de la barre, en clair et en sombre ;
 *   4. accueil en mode démo (sans compte) : pas de carte « Fil des amis », aucune erreur.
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
  await page.waitForTimeout(500);
}

/** Démo chargée, accueil affiché ; erreurs de page / CSP collectées. */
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
  await waitForApp(page);
  return errors;
}

const tabBar = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });

test.describe('Nutrition dans la barre du bas', () => {
  test('l’onglet ouvre Nutrition : anneaux étiquetés, ajout rapide, historique', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    const tab = tabBar(page).getByRole('link', { name: 'Nutrition' });
    await expect(tab).toBeVisible();
    await tab.click();
    await expect(page).toHaveURL(`${BASE}/nutrition`);
    await expect(tab).toHaveAttribute('aria-current', 'page');
    // Pastille sous le 3e onglet (rang 2 : translateX(200%)).
    await expect(tabBar(page).locator('.k-tab-pill')).toHaveAttribute(
      'style',
      /translateX\(200%\)/,
    );
    // Onglet racine : pas de bouton retour.
    await expect(page.locator('#app-outlet .k-back')).toHaveCount(0);

    const rings = page.locator('[data-nutrition-rings]');
    await expect(rings).toBeVisible();
    await expect(rings).toHaveAttribute('role', 'img');
    await expect(rings).toHaveAttribute(
      'aria-label',
      /^Calories : [\d\s\u202f]+ sur [\d\s\u202f]+ kcal \(\d+ %\)\. Protéines : .+ g \(\d+ %\)\. Glucides : .+ Lipides : .+ g \(\d+ %\)\.$/,
    );
    // Les barres de macros restent la légende chiffrée des anneaux.
    await expect(page.getByRole('progressbar', { name: 'Protéines' })).toBeVisible();

    // Accès rapide : « + Ajouter un repas » ouvre la feuille d'ajout.
    await page.getByRole('button', { name: '+ Ajouter un repas' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    // Historique : toujours un toucher depuis l'en-tête ; l'onglet reste allumé.
    await page.locator('[data-nutrition-history-link]').click();
    await expect(page).toHaveURL(`${BASE}/nutrition-historique`);
    await expect(tab).toHaveAttribute('aria-current', 'page');
    // Retour à l'accueil par la barre : la pastille suit.
    await tabBar(page).getByRole('link', { name: 'Accueil' }).click();
    await expect(page).toHaveURL(`${BASE}/`);
    await expect(tab).not.toHaveAttribute('aria-current', 'page');
    expect(errors).toEqual([]);
  });

  test('320 px : six onglets lisibles en entier, sans défilement horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    const errors = await openDemo(page);
    const labels = tabBar(page).locator('a.k-tab > span');
    await expect(labels).toHaveCount(6);
    await expect(labels).toHaveText([
      'Accueil',
      'Séances',
      'Nutrition',
      'Corps',
      'Récup',
      'Profil',
    ]);
    // Onglet actif (graisse 600) compris : chaque libellé tient dans son onglet.
    for (const path of ['/', '/nutrition']) {
      if (path !== '/') await tabBar(page).getByRole('link', { name: 'Nutrition' }).click();
      await page.waitForTimeout(300);
      const clipped = await labels.evaluateAll((els) =>
        els
          .filter((el) => el.scrollWidth > el.clientWidth + 0.5)
          .map((el) => `${el.textContent} ${el.scrollWidth}/${el.clientWidth}`),
      );
      expect(clipped, path).toEqual([]);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
    // Les six onglets sont dans l'écran et ne se chevauchent pas.
    const boxes = await tabBar(page)
      .locator('a.k-tab')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
    expect(boxes).toHaveLength(6);
    for (let i = 0; i < boxes.length; i++) {
      expect(boxes[i]!.left).toBeGreaterThanOrEqual(0);
      expect(boxes[i]!.right).toBeLessThanOrEqual(320);
      expect(boxes[i]!.width).toBeGreaterThanOrEqual(44);
      if (i > 0) expect(boxes[i]!.left).toBeGreaterThanOrEqual(boxes[i - 1]!.right - 0.5);
    }
    expect(errors).toEqual([]);
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`axe sans violation grave : Nutrition et barre du bas (${theme})`, async ({ page }) => {
      const errors = await openDemo(page);
      await page.evaluate((t) => localStorage.setItem('kinetic:theme-mode', t), theme);
      await page.goto(`${BASE}/nutrition`);
      await waitForApp(page);
      await expect(page.locator('html')).toHaveAttribute('data-mode', theme);
      await expect(page.locator('[data-nutrition-rings]')).toBeVisible();
      await page.waitForTimeout(700); // fin des transitions (anneaux, entrée de page)
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .include('#app-outlet')
        .include('nav[aria-label="Navigation principale"]')
        .analyze();
      const serious = results.violations
        .filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3)}`);
      expect(serious).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  test('accueil sans compte (démo) : pas de carte « Fil des amis », aucune erreur', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    await expect(
      page.getByRole('heading', { name: /Bonjour|Bon après-midi|Bonsoir/ }),
    ).toBeVisible();
    await page.waitForTimeout(1_000);
    await expect(page.locator('[data-friends-card]')).toHaveCount(0);
    // Titre de la carte (la feuille « Personnaliser l'accueil » cite aussi « Fil des amis »).
    await expect(page.locator('#ff-title')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
