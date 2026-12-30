/**
 * tests/e2e/mobility-session.spec.ts — Récup › Mobilité, intégration à la séance (lot 2).
 *
 * Avec la démo :
 *   1. Séances : séance Poussée A lancée, carte « S’échauffer » → échauffement suggéré cohérent
 *      avec le modèle (poussée horizontale puis verticale), lecteur, « Commencer la séance »
 *      revient à la séance en cours (aucune autre lancée) ; « Retour au calme » proposé
 *      après « Terminer » ;
 *   2. Accueil : lien « Échauffement ciblé » → lecteur → « Commencer la séance » ouvre le
 *      modèle du jour ;
 *   3. tests d'amplitude : genou au mur « à refaire » (démo : 31 jours), protocole, saisie,
 *      tendance, la pastille disparaît.
 */
import { test, expect, type Page } from '@playwright/test';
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

const stage = (page: Page) => page.getByRole('dialog', { name: 'Routine en cours' });
const warmupCard = (page: Page) => page.getByRole('region', { name: 'Échauffement suggéré' });

/** Lecteur ouvert : « Terminer » puis confirmation (moins de la moitié, non enregistré). */
async function stopPlayer(page: Page): Promise<void> {
  const s = stage(page);
  await expect(s).toBeVisible();
  await s.getByRole('button', { name: 'Terminer' }).first().click();
  await s.getByRole('button', { name: 'Terminer' }).nth(1).click();
  await expect(page.getByText(/^Routine arrêtée · \d+\smin$/)).toBeVisible();
}

test.describe('Mobilité et séance', () => {
  test('depuis Séances : échauffement suggéré, lecteur, retour à la séance en cours', async ({
    page,
  }) => {
    const errors = await openDemo(page);
    await page.goto(`${BASE}/seances`);
    await waitForApp(page);
    await page.getByRole('button', { name: /^Modèles/ }).click();
    await page.getByRole('button', { name: /^Poussée A\s+6 exercices$/ }).click();
    await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();

    await page.getByRole('link', { name: /S’échauffer : mobilité ciblée/ }).click();
    await page.waitForURL(`${BASE}/mobilite?seance=tpl-push-a`);
    await waitForApp(page);
    const card = warmupCard(page);
    await expect(card).toContainText(
      'Pour ta séance Poussée A : poussée horizontale, poussée verticale',
    );
    await expect(card).toContainText('Développé couché en premier');
    await expect(card).toContainText('Ensuite : tes séries d’approche chargées');
    await expect(card.getByRole('button', { name: /^Complète \(~\d+ min\)$/ })).toBeVisible();

    await card.getByRole('button', { name: /^Version courte \(~\d+ min\)$/ }).click();
    await page.waitForURL(`${BASE}/mobilite?seance=tpl-push-a&lecture=1&version=courte`);
    await expect(stage(page)).toContainText('Mouvement 1/');
    await stopPlayer(page);

    // Séance déjà en cours : on y revient, sans en lancer une autre.
    await page.getByRole('button', { name: 'Commencer la séance' }).click();
    await page.waitForURL(`${BASE}/seances`);
    await waitForApp(page);
    await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
    await expect(page.locator('#app-outlet article .k-ex-name').first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('depuis l’accueil : « Échauffement ciblé » puis la séance du jour', async ({ page }) => {
    const errors = await openDemo(page);
    const link = page.getByRole('link', { name: 'Échauffement ciblé avant la séance' });
    await expect(link).toBeVisible();
    const href = (await link.getAttribute('href'))!;
    const tpl = new URL(href, BASE).searchParams.get('seance')!;
    expect(tpl).toMatch(/^tpl-/);
    const title = (await page.locator('#today-session-title').textContent())!.trim();
    await link.click();
    await page.waitForURL(`${BASE}${href}`);
    await waitForApp(page);
    const card = warmupCard(page);
    await expect(card).toContainText(`Pour ta séance ${title}`);
    await card.getByRole('button', { name: /^(Version courte|Lancer) \(~\d+ min\)$/ }).click();
    await page.waitForURL(/lecture=1/);
    await stopPlayer(page);
    await page.getByRole('button', { name: 'Commencer la séance' }).click();
    await page.waitForURL(`${BASE}/seances`);
    await waitForApp(page);
    // Le modèle du jour est lancé (même mécanisme que l'accueil).
    await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
    await expect(page.locator('#app-outlet')).toContainText(title);
    expect(errors).toEqual([]);
  });

  test('fin de séance : « Retour au calme » facultatif', async ({ page }) => {
    const errors = await openDemo(page);
    await page.goto(`${BASE}/seances`);
    await waitForApp(page);
    await page.getByRole('button', { name: /Reprendre la dernière séance/ }).click();
    await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
    await page.getByRole('button', { name: 'Sauver' }).click();
    const done = page.getByRole('region', { name: 'Séance terminée' });
    await expect(done).toBeVisible();
    const calm = done.getByRole('link', { name: 'Retour au calme (5 min, facultatif)' });
    await expect(calm).toHaveAttribute('href', '/mobilite?routine=calme-general');
    await calm.click();
    await page.waitForURL(`${BASE}/mobilite?routine=calme-general`);
    await expect(page.getByText(/^Cinq minutes pour souffler\. Facultatif/)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('tests d’amplitude : protocole, saisie, tendance, pastille de retest', async ({ page }) => {
    const errors = await openDemo(page);
    await page.goto(`${BASE}/mobilite`);
    await waitForApp(page);
    await expect(page.getByRole('heading', { name: 'Mes tests d’amplitude' })).toBeVisible();
    const row = page.getByRole('link', { name: /^Genou au mur/ });
    await expect(row).toContainText('G 8,5 cm · D 10 cm');
    await expect(row.locator('.k-badge:visible', { hasText: 'à refaire' })).toHaveCount(1);
    await row.click();
    await page.waitForURL(`${BASE}/mobilite?test=knee-to-wall`);
    await expect(page.getByRole('heading', { level: 1, name: 'Genou au mur' })).toBeVisible();
    await expect(page.getByText('Dernier test il y a 31 jours : à refaire.')).toBeVisible();
    await expect(page.getByText(/^Pieds nus, face au mur/)).toBeVisible();

    // Valeur hors bornes refusée, puis saisie valide.
    await page.getByLabel('Gauche (cm)').fill('45');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('alert')).toHaveText('Indique une valeur entre 0 et 20 cm.');
    await page.getByLabel('Gauche (cm)').fill('10');
    await page.getByLabel('Droite (cm)').fill('11');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Depuis ton premier test : +3 cm (mieux).')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Retirer le test du / })).toHaveCount(3);
    await expect(
      page.getByText('Dernier test aujourd’hui. À refaire entre 14 et 28 jours.'),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: /Routine corrective/ })).toHaveAttribute(
      'href',
      '/mobilite?routine=amplitude-squat',
    );

    // Liste : nouvelle valeur, plus de « à refaire » ; tient après rechargement.
    await page.getByRole('button', { name: 'Retour' }).click();
    await page.waitForURL((u) => u.pathname === '/mobilite' && !u.search.includes('test='));
    await page.reload();
    await waitForApp(page);
    const updated = page.getByRole('link', { name: /^Genou au mur/ });
    await expect(updated).toContainText('G 10 cm · D 11 cm · écart 1 cm');
    await expect(updated.locator('.k-badge:visible', { hasText: 'à refaire' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
