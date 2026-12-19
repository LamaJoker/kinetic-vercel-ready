/**
 * tests/e2e/nutrition-days.spec.ts — noter la nutrition d'un autre jour.
 *
 * Demande utilisateur : « si j'ai oublié de noter des choses de la nutrition d'hier […]
 * que je puisse le faire après coup », et aussi à des dates ultérieures (repas prévus).
 *
 *   1. hier en un geste : ajout visible hier, absent aujourd'hui, gardé au rechargement,
 *      présent dans l'historique (qui rouvre ce jour par « Modifier ce jour ») ; suppression ;
 *   2. jour à venir : « Repas prévus », hors des moyennes et de l'historique ;
 *   3. sélecteur de date, bornes (un an / 14 jours), copie du repas de la veille ;
 *   4. minuit passé, page ouverte (horloge simulée) ;
 *   5. accessibilité (axe clair et sombre), 320 px sans défilement horizontal, CSP.
 *
 * Les dates sont calculées DANS la page (jour local du navigateur), jamais en UTC.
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

/** Démo chargée, page Nutrition ouverte ; erreurs de page / CSP collectées. */
/** `ownClock` : horloge déjà installée par le parcours (minuit), gardée telle quelle. */
async function openDemoNutrition(page: Page, ownClock = false): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page, { ownClock });
  await page.goto(`${BASE}/nutrition`);
  await waitForApp(page);
  return errors;
}

/** Jour LOCAL du navigateur décalé de `offset` jours (« AAAA-MM-JJ »). */
async function localDay(page: Page, offset: number): Promise<string> {
  return page.evaluate((o) => {
    const d = new Date();
    d.setDate(d.getDate() + o);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }, offset);
}

const dayLabel = (page: Page) => page.locator('[data-nutrition-day-label]');
const banner = (page: Page) => page.locator('[data-nutrition-day-banner]');
const dayGroup = (page: Page) => page.getByRole('group', { name: 'Jour du journal' });
/** Ligne du journal affiché (pas la liste des récents de la feuille d'ajout). */
const outletText = (page: Page, text: string) =>
  page.locator('#app-outlet [data-k-menu]').filter({ has: page.getByText(text, { exact: true }) });

/** Ajoute un aliment de la base (1re portion proposée) au repas Matin du jour affiché. */
async function addFood(page: Page, query: string, name: RegExp): Promise<void> {
  await page.getByRole('button', { name: 'Ajouter un aliment au repas Matin' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Chercher', exact: true }).click();
  await sheet.getByRole('textbox', { name: 'Rechercher un aliment' }).fill(query);
  await sheet.getByRole('button', { name }).first().click();
  await sheet.getByRole('button', { name: 'Ajouter au journal' }).click();
  await expect(sheet).toBeHidden();
}

async function expectNoSeriousAxe(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .include('#app-outlet')
    .analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3)}`);
  expect(serious).toEqual([]);
}

test.describe('Nutrition : noter un autre jour', () => {
  test('hier : ajout visible hier seulement, gardé au rechargement, dans l’historique, supprimable', async ({
    page,
  }) => {
    const errors = await openDemoNutrition(page);
    const yesterday = await localDay(page, -1);
    await expect(dayLabel(page)).toHaveText("Aujourd'hui");
    await expect(banner(page)).toBeHidden();
    await expect(outletText(page, 'Brocoli')).toHaveCount(0);

    // Un geste : jour précédent.
    await dayGroup(page).getByRole('button', { name: 'Jour précédent' }).click();
    await expect(dayLabel(page)).toHaveText('Hier');
    await expect(banner(page)).toContainText("Tu modifies le journal d'hier");
    await expect(banner(page)).toContainText('plan actuel');
    await expect(page.getByRole('heading', { name: "Journal d'hier" })).toBeVisible();
    await expect(page).toHaveURL(`${BASE}/nutrition?date=${yesterday}`);

    await addFood(page, 'brocoli', /^Brocoli/);
    await expect(outletText(page, 'Brocoli')).toBeVisible();

    // Rechargement : toujours hier, toujours là.
    await page.reload();
    await waitForApp(page);
    await expect(dayLabel(page)).toHaveText('Hier');
    await expect(outletText(page, 'Brocoli')).toBeVisible();

    // Retour à aujourd'hui en un geste : absent.
    await banner(page).getByRole('button', { name: 'Aujourd’hui' }).click();
    await expect(dayLabel(page)).toHaveText("Aujourd'hui");
    await expect(banner(page)).toBeHidden();
    await expect(page).toHaveURL(`${BASE}/nutrition`);
    await expect(outletText(page, 'Brocoli')).toHaveCount(0);

    // Historique : hier contient le brocoli, « Modifier ce jour » rouvre hier.
    await page.getByRole('link', { name: 'Historique' }).click();
    await page.waitForURL(`${BASE}/nutrition-historique`);
    const row = page.locator('ul[data-nh-days] > li').nth(1);
    await row.locator('button[aria-expanded]').click();
    await expect(row.getByText('Brocoli', { exact: true })).toBeVisible();
    await row.getByRole('link', { name: 'Modifier ce jour' }).click();
    await page.waitForURL(`${BASE}/nutrition?date=${yesterday}`);
    await waitForApp(page);
    await expect(dayLabel(page)).toHaveText('Hier');

    // Suppression sur un jour passé, gardée au rechargement.
    await page.getByRole('button', { name: 'Retirer Brocoli' }).click();
    await expect(outletText(page, 'Brocoli')).toHaveCount(0);
    await page.reload();
    await waitForApp(page);
    await expect(dayLabel(page)).toHaveText('Hier');
    await expect(outletText(page, 'Brocoli')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('jour à venir : repas prévus, hors des moyennes et de l’historique', async ({ page }) => {
    const errors = await openDemoNutrition(page);
    await page.getByRole('link', { name: 'Historique' }).click();
    await page.waitForURL(`${BASE}/nutrition-historique`);
    const avg = page.locator('[data-nh-averages] .k-stat');
    await expect(avg).toHaveText(/\d/);
    const before = await avg.textContent();
    const rows = await page.locator('ul[data-nh-days] > li').count();

    await page.goto(`${BASE}/nutrition`);
    await waitForApp(page);
    await dayGroup(page).getByRole('button', { name: 'Jour suivant' }).click();
    await expect(dayLabel(page)).toHaveText('Demain');
    await expect(banner(page)).toContainText('Repas prévus de demain');
    await expect(page.getByRole('heading', { name: 'Repas prévus' })).toBeVisible();
    await expect(page.locator('#app-outlet dt', { hasText: 'prévu' })).toBeVisible();
    await addFood(page, 'lentilles', /^Lentilles/);
    await expect(outletText(page, 'Lentilles cuites')).toBeVisible();

    await page.goto(`${BASE}/nutrition-historique`);
    await waitForApp(page);
    await expect(avg).toHaveText(before ?? '');
    await expect(page.locator('ul[data-nh-days] > li')).toHaveCount(rows);
    await expect(page.getByText('Lentilles cuites')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('sélecteur de date, bornes, copie du repas de la veille', async ({ page }) => {
    const errors = await openDemoNutrition(page);
    const fiveAgo = await localDay(page, -5);
    const expected = await page.evaluate((s) => {
      const [y, m, d] = s.split('-').map(Number) as [number, number, number];
      return new Date(y, m - 1, d).toLocaleDateString('fr-FR', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        ...(y !== new Date().getFullYear() ? { year: 'numeric' as const } : {}),
      });
    }, fiveAgo);
    const input = page.getByLabel('Choisir le jour du journal');
    await expect(input).toHaveAttribute('min', await localDay(page, -365));
    await expect(input).toHaveAttribute('max', await localDay(page, 14));
    await input.fill(fiveAgo);
    await expect(dayLabel(page)).toHaveText(expected);
    await expect(banner(page)).toContainText(`Tu modifies le journal du ${expected}`);

    // Bornes : un lien trop ancien est ramené à un an, « Jour précédent » désactivé.
    await page.goto(`${BASE}/nutrition?date=2000-01-01`);
    await waitForApp(page);
    await expect(input).toHaveValue(await localDay(page, -365));
    await expect(dayGroup(page).getByRole('button', { name: 'Jour précédent' })).toBeDisabled();
    await page.goto(`${BASE}/nutrition?date=${await localDay(page, 14)}`);
    await waitForApp(page);
    await expect(dayGroup(page).getByRole('button', { name: 'Jour suivant' })).toBeDisabled();

    // Hier : « Copier le repas de la veille » (la démo a noté avant-hier).
    await page.goto(`${BASE}/nutrition?date=${await localDay(page, -1)}`);
    await waitForApp(page);
    const copy = page.getByRole('button', { name: /^Copier le repas de la veille dans / }).first();
    await expect(copy).toBeVisible();
    const lines = page.locator('#app-outlet [data-k-menu]');
    const n = await lines.count();
    await copy.click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Repas de la veille copié' }),
    ).toBeVisible();
    expect(await lines.count()).toBeGreaterThan(n);
    // Annuler : le journal d'hier revient tel quel.
    await page.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(lines).toHaveCount(n);
    expect(errors).toEqual([]);
  });

  test('320 px : sélecteur et bandeau sans défilement horizontal', async ({ page }) => {
    const errors = await openDemoNutrition(page);
    await page.setViewportSize({ width: 320, height: 720 });
    await dayGroup(page).getByRole('button', { name: 'Jour précédent' }).click();
    await dayGroup(page).getByRole('button', { name: 'Jour précédent' }).click();
    await expect(banner(page)).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    for (const name of ['Jour précédent', 'Jour suivant']) {
      const box = await dayGroup(page).getByRole('button', { name }).boundingBox();
      expect(box!.width, name).toBeGreaterThanOrEqual(24);
    }
    expect(errors).toEqual([]);
  });
});

test.describe('Nutrition : minuit, page ouverte', () => {
  test('qui suivait aujourd’hui passe au nouveau jour ; l’ajout de la veille reste à la veille', async ({
    page,
  }) => {
    // 23 h 59 heure locale du navigateur, horloge simulée.
    const now = new Date();
    now.setHours(23, 59, 0, 0);
    await page.clock.install({ time: now });
    const errors = await openDemoNutrition(page, true);
    const day0 = await localDay(page, 0);
    await expect(dayLabel(page)).toHaveText("Aujourd'hui");
    await addFood(page, 'brocoli', /^Brocoli/);
    await expect(outletText(page, 'Brocoli')).toBeVisible();

    // Minuit passe (vérification du changement de jour chaque minute).
    await page.clock.runFor(2 * 60_000);
    await expect.poll(() => localDay(page, 0)).not.toBe(day0);
    await expect(dayLabel(page)).toHaveText("Aujourd'hui");
    await expect(outletText(page, 'Brocoli')).toHaveCount(0);

    // La veille garde l'ajout de 23 h 59.
    await dayGroup(page).getByRole('button', { name: 'Jour précédent' }).click();
    await expect(dayLabel(page)).toHaveText('Hier');
    await expect(outletText(page, 'Brocoli')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('« Demain » devenu aujourd’hui : ses repas prévus, pas ceux de la veille', async ({
    page,
  }) => {
    const now = new Date();
    now.setHours(23, 59, 0, 0);
    await page.clock.install({ time: now });
    const errors = await openDemoNutrition(page, true);
    const day0 = await localDay(page, 0);
    await dayGroup(page).getByRole('button', { name: 'Jour suivant' }).click();
    await expect(dayLabel(page)).toHaveText('Demain');
    await addFood(page, 'brocoli', /^Brocoli/);

    await page.clock.runFor(2 * 60_000);
    await expect.poll(() => localDay(page, 0)).not.toBe(day0);
    await expect(dayLabel(page)).toHaveText("Aujourd'hui");
    await expect(page).toHaveURL(`${BASE}/nutrition`);
    // Le store (totaux, appui long) porte bien sur ce jour : le brocoli seul.
    const shown = () =>
      page.evaluate(() => {
        const store = (
          window as unknown as {
            Alpine: { store: (n: string) => { dayLog: { items: { food: { name: string } }[] }[] } };
          }
        ).Alpine.store('nutrition');
        return store.dayLog.flatMap((m) => m.items.map((i) => i.food.name));
      });
    await expect.poll(shown).toEqual([expect.stringMatching(/^Brocoli/)]);
    await expect(outletText(page, 'Brocoli')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('Nutrition : lien vers la page depuis un autre jour', () => {
  test('un lien « /nutrition » ouvert sur « ?date=hier » revient à aujourd’hui', async ({
    page,
  }) => {
    const errors = await openDemoNutrition(page);
    await dayGroup(page).getByRole('button', { name: 'Jour précédent' }).click();
    await expect(dayLabel(page)).toHaveText('Hier');
    // Lien interne vers la même page (rappel, raccourci, carte de l'accueil).
    await page.evaluate(() => {
      const a = document.createElement('a');
      a.href = '/nutrition';
      a.id = 'e2e-nutrition-link';
      a.textContent = 'Nutrition';
      document.getElementById('app-outlet')!.prepend(a);
    });
    await page.locator('#e2e-nutrition-link').click();
    await expect(page).toHaveURL(`${BASE}/nutrition`);
    await expect(dayLabel(page)).toHaveText("Aujourd'hui");
    await expect(banner(page)).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test.describe('Nutrition : accessibilité du jour affiché', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`axe sans violation grave sur hier et un jour prévu (${theme})`, async ({ page }) => {
      await openDemoNutrition(page);
      await page.evaluate((t) => localStorage.setItem('kinetic:theme-mode', t), theme);
      await page.goto(`${BASE}/nutrition?date=${await localDay(page, -1)}`);
      await waitForApp(page);
      await expect(page.locator('html')).toHaveAttribute('data-mode', theme);
      await expect(banner(page)).toBeVisible();
      await expectNoSeriousAxe(page);
      await dayGroup(page).getByRole('button', { name: 'Jour suivant' }).click();
      await dayGroup(page).getByRole('button', { name: 'Jour suivant' }).click();
      await expect(dayLabel(page)).toHaveText('Demain');
      await page.waitForTimeout(300);
      await expectNoSeriousAxe(page);
    });
  }
});
