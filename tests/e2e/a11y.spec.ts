/**
 * tests/e2e/a11y.spec.ts
 *
 * Tests d'accessibilité automatisés avec axe-core.
 * Vérifient les règles WCAG 2.1 AA sur les pages clés.
 *
 * Note : axe-core ne détecte qu'environ 30 % des problèmes d'a11y.
 * Les tests manuels (lecteur d'écran, navigation clavier) restent essentiels.
 */

import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload } from './support/demo';

async function setupApp(page: Page, path = '/'): Promise<void> {
  // Set test override before any app code runs. Bypasses router's IDB
  // onboarding check. See kinetic.spec.ts gotoApp() for full rationale.
  await page.addInitScript(() => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
  });

  await page.goto('http://localhost:3000/manifest.json');

  await page.evaluate(() => {
    try {
      localStorage.clear();
    } catch {
      /* ignored */
    }
  });

  await page.goto(`http://localhost:3000${path}`);
  await page.waitForFunction(
    () => {
      const a = (window as any).Alpine;
      if (!a?.store) return false;
      const auth = a.store('auth') as { loading?: boolean } | null;
      return auth != null && auth.loading === false;
    },
    { timeout: 10_000 },
  );

  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('kinetic:auth-ready'));
  });

  await page.waitForFunction(
    () => {
      const el = document.getElementById('app-outlet');
      return el != null && el.hasChildNodes();
    },
    { timeout: 10_000 },
  );
}

/**
 * Lance axe sur la page et fail si des violations bloquantes existent.
 * On n'exige PAS zéro violation (Tailwind/Alpine en ont quelques-unes inévitables)
 * mais on bloque sur les WCAG 2A et 2AA critical/serious.
 */
async function runAxe(page: Page, name: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .disableRules([
      // Sans avis sur un texte posé sur un dégradé : mesuré dans contrast.spec.ts.
      'color-contrast',
    ])
    .analyze();

  const critical = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );

  if (critical.length > 0) {
    console.log(`[a11y:${name}] ${critical.length} violation(s) critical/serious :`);
    for (const v of critical) {
      console.log(`  - ${v.id} (${v.impact}): ${v.description}`);
      for (const node of v.nodes.slice(0, 3)) {
        console.log(`    → ${node.target.join(', ')}`);
      }
    }
  }

  expect(critical).toEqual([]);
}

test('« Aller au contenu principal » : invisible, sauf au clavier', async ({ page }) => {
  await setupApp(page, '/');
  // Page posée, le routeur donne le focus au contenu : après, il ne le reprend plus au lien.
  await expect(page.locator('#app-outlet')).toBeFocused();
  const link = page.getByRole('link', { name: 'Aller au contenu principal' });
  const size = async () => (await link.boundingBox())!;
  expect((await size()).width).toBeLessThanOrEqual(1);
  await link.focus();
  const shown = await size();
  expect(shown.x).toBeGreaterThanOrEqual(0);
  expect(shown.y).toBeGreaterThanOrEqual(0);
  expect(shown.width).toBeGreaterThan(150);
  expect(shown.height).toBeGreaterThan(30);
  await expect(link).toHaveCSS('position', 'fixed');
  await link.blur();
  expect((await size()).width).toBeLessThanOrEqual(1);
});

test.describe('A11y — Smoke (axe-core)', () => {
  test('Dashboard /', async ({ page }) => {
    await setupApp(page, '/');
    await runAxe(page, 'dashboard');
  });

  // Un nom écrit à part remplace le contenu : « Défi le plus proche » ne disait pas lequel.
  test('Accueil avec ses cartes (démo) : chacune dit ce qu’elle affiche', async ({ page }) => {
    const now = new Date('2026-12-22T12:00:00'); // « Ton année 2026 » est affichée
    await page.clock.install({ time: now });
    await setupApp(page, '/onboarding');
    await clickDemoAndWaitForReload(page, { ownClock: true });
    for (const name of [
      /^Bilan Ton année 2026 en mouvement Tes chiffres/,
      /^Muscles frais : /,
      /^Défi en cours \S.* \/ .*Plus que /,
      /Objectif de force \S.* kg × \d+/,
    ]) {
      const card = page.getByRole('link', { name });
      await expect(card).toHaveCount(1);
      await card.scrollIntoViewIfNeeded();
    }
    await runAxe(page, 'dashboard-demo');
  });

  test('Vitalité /vitalite', async ({ page }) => {
    await setupApp(page, '/vitalite');
    await runAxe(page, 'vitalite');
  });

  test('Vitalité avec les cartes Apple Santé (démo)', async ({ page }) => {
    await setupApp(page, '/onboarding');
    await clickDemoAndWaitForReload(page);
    await page.goto('http://localhost:3000/vitalite');
    await expect(page.getByRole('heading', { name: 'Cœur et récupération' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Activités · 7 jours' })).toBeVisible();
    await runAxe(page, 'vitalite-sante');
  });

  test('Profil : section et guide Apple Santé (iPhone simulé)', async ({ page }) => {
    await page.addInitScript(() => {
      (window as Window & { __kineticTestIosShortcuts?: boolean }).__kineticTestIosShortcuts = true;
    });
    await setupApp(page, '/profile?vue=reglages');
    await page.getByRole('button', { name: 'Installer le raccourci' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Installer les raccourcis Santé' }),
    ).toBeVisible();
    await runAxe(page, 'profile-sante');
  });

  test('Mobilité /mobilite', async ({ page }) => {
    await setupApp(page, '/mobilite');
    await expect(page.getByRole('navigation', { name: 'Récupération' })).toBeVisible();
    await runAxe(page, 'mobilite');
  });

  test('Mobilité : test d’amplitude (protocole, saisie, résultats)', async ({ page }) => {
    await setupApp(page, '/mobilite?test=knee-to-wall');
    await expect(page.getByRole('form', { name: 'Noter mon résultat' })).toBeVisible();
    await runAxe(page, 'mobilite-test');
  });

  test('Mobilité : lecteur guidé', async ({ page }) => {
    await setupApp(page, '/mobilite?routine=calme-general&lecture=1');
    await page.getByRole('button', { name: 'Commencer' }).click();
    await expect(page.getByRole('dialog', { name: 'Routine en cours' })).toBeVisible();
    await runAxe(page, 'mobilite-lecteur');
  });

  test('Profil /profile', async ({ page }) => {
    await setupApp(page, '/profile');
    await runAxe(page, 'profile');
    for (const view of ['Réglages', 'Données']) {
      await page.getByRole('button', { name: view, exact: true }).click();
      await runAxe(page, `profile-${view}`);
    }
  });

  test('Séances /seances', async ({ page }) => {
    await setupApp(page, '/seances');
    await runAxe(page, 'seances');
  });

  test('Poids corporel /bodyweight', async ({ page }) => {
    await setupApp(page, '/bodyweight');
    await runAxe(page, 'bodyweight');
  });

  test('Mensurations /mensurations', async ({ page }) => {
    await setupApp(page, '/mensurations');
    await runAxe(page, 'mensurations');
    // Boutons − / + nommés par zone, guide « Comment mesurer » ouvert, rappel.
    const minus = page.getByRole('button', { name: 'Diminuer la taille de 0,5 cm' });
    await expect(minus).toBeVisible();
    expect((await minus.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByRole('button', { name: 'Augmenter la taille de 0,5 cm' })).toBeVisible();
    // Le nom du champ annonce l'unité (« Taille en cm »).
    await expect(page.getByLabel('Taille en cm', { exact: true })).toHaveAttribute('step', '0.1');
    // Aucune mesure ni saisie : − / + inactifs (rien de plausible d'où partir).
    await expect(minus).toBeDisabled();
    await page.locator('summary', { hasText: 'Comment mesurer' }).click();
    await expect(
      page.getByText('Debout, détendu, ruban à plat sur la peau, horizontal, sans serrer.'),
    ).toBeVisible();
    // Sous chaque mesure, où placer le ruban : lu avec le champ (aria-describedby).
    const neck = page.getByLabel('Cou en cm', { exact: true });
    await expect(neck).toHaveAccessibleDescription(/Juste sous la pomme d’Adam/);
    await expect(page.getByRole('group', { name: 'Rappel' })).toBeVisible();
    await page.getByRole('heading', { name: 'Comparer deux dates' }).click();
    // Moins de 2 dates : un message à la place des menus de comparaison.
    await expect(page.locator('#f-mens-cmp-from')).toBeHidden();
    await expect(page.getByText('Enregistre des mesures à 2 dates différentes')).toBeVisible();
    await runAxe(page, 'mensurations-guide');
  });

  test('Photos de progrès /photos', async ({ page }) => {
    await setupApp(page, '/photos');
    await expect(page.getByRole('navigation', { name: 'Corps' })).toBeVisible();
    await runAxe(page, 'photos');
  });

  test('Nutrition /nutrition', async ({ page }) => {
    await setupApp(page, '/nutrition');
    await runAxe(page, 'nutrition');
  });

  test('Nutrition (démo) : recettes et repas à copier se lisent en entier', async ({ page }) => {
    await setupApp(page, '/onboarding');
    await clickDemoAndWaitForReload(page);
    await page.goto('http://localhost:3000/nutrition');
    await page.getByRole('button', { name: 'Ajouter un aliment au repas Dîner' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'Recettes', exact: true }).click();
    const recipe = sheet.getByRole('button', { name: /^Ajouter 1 portion de \S.*\d+\skcal/ });
    await expect(recipe.first()).toBeVisible();
    await runAxe(page, 'nutrition-recettes');
    await sheet.getByRole('button', { name: 'Fermer' }).click();
    await page.getByRole('button', { name: /^Copier un repas d’un autre jour dans Dîner/ }).click();
    const meal = page.getByRole('button', { name: /^Copier Déjeuner \d+\skcal · P\s\d+\sg \S/ });
    await expect(meal).toBeVisible();
    await runAxe(page, 'nutrition-autre-jour');
  });

  test('Historique nutrition /nutrition-historique', async ({ page }) => {
    await setupApp(page, '/nutrition-historique');
    await runAxe(page, 'nutrition-historique');
  });

  test('Programme /program', async ({ page }) => {
    await setupApp(page, '/program');
    await runAxe(page, 'program');
  });

  test('Progression /progression', async ({ page }) => {
    await setupApp(page, '/progression');
    await runAxe(page, 'progression');
  });

  test('Skip-link visible au focus', async ({ page }) => {
    await setupApp(page, '/');
    // Le router appelle host.focus() via requestIdleCallback après le rendu.
    // La position dans l'ordre de tabulation varie selon le navigateur : Firefox
    // reprend parfois depuis l'élément précédemment focalisé (#app-outlet) au lieu
    // du début du document. On test directement la capacité du skip-link à être
    // focalisé et à devenir visible, sans dépendre de l'ordre de tabulation.
    // Pages chargées à la demande : attendre que le routeur ait posé son focus
    // (#app-outlet, en tâche de fond) pour qu'il ne reprenne pas celui du lien.
    await page
      .waitForFunction(() => document.activeElement?.id === 'app-outlet', null, { timeout: 3_000 })
      .catch(() => undefined);
    const skipLink = page.locator('a[href="#app-outlet"]');
    await skipLink.focus();
    // Après focus, sr-only → focus:not-sr-only le rend visible
    await expect(skipLink).toBeVisible();
    const focused = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
    expect(focused).toContain('contenu principal');
  });

  test('Nav principale a un aria-label', async ({ page }) => {
    await setupApp(page, '/');
    const nav = page.locator('nav[aria-label]').first();
    await expect(nav).toBeVisible();
    const label = await nav.getAttribute('aria-label');
    expect(label).toBeTruthy();
  });

  test('Lien actif a aria-current="page"', async ({ page }) => {
    await setupApp(page, '/vitalite');
    const activeLink = page.locator('a[aria-current="page"]');
    await expect(activeLink.first()).toBeVisible();
  });
});
