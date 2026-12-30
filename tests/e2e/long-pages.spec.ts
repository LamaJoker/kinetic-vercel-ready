/**
 * Pages longues tenues courtes, avec un an de données de démo : Succès (7,4 écrans avant),
 * Mensurations (4,1) et « Tout Kinetic » (3,6). Le détail reste à une touche.
 */
import { expect, test, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';
import { settled } from './support/settled';

const screens = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollHeight / window.innerHeight);

test('Succès, Mensurations et Tout Kinetic : longueur bornée, détail à la demande', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);

  await page.goto('/achievements');
  const all = page.getByRole('button', { name: /^Tout afficher \(\d+\)$/ });
  await expect(all).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Défis', exact: true })).toBeVisible();
  // Les badges à portée d'abord : leur barre de progression est affichée.
  await expect(page.locator('.k-medal-progress').first()).toBeVisible();
  await settled(page);
  expect(await screens(page)).toBeLessThan(3.8);
  await all.click();
  await expect.poll(() => page.locator('.k-medal-lock').count()).toBeGreaterThan(30);
  await expect(all).toBeHidden();

  await page.goto('/mensurations');
  const tiles = page.getByRole('heading', { name: 'Toutes les mesures' });
  const fat = page.getByRole('heading', { name: 'Masse grasse estimée' });
  await expect(fat).toBeVisible();
  await expect(page.getByText(/^\d+ entrées$/)).toBeVisible();
  await settled(page);
  expect((await tiles.boundingBox())!.y).toBeLessThan((await fat.boundingBox())!.y);
  expect(await screens(page)).toBeLessThan(3.6);

  await page.goto('/explorer');
  await expect(page.getByText(/^\d+ fonctionnalités$/)).toBeVisible();
  await settled(page);
  expect(await screens(page)).toBeLessThan(1.5);
});

test('Récupération et Mobilité : la date est alignée sur le titre', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);
  for (const path of ['/vitalite', '/mobilite']) {
    await page.goto(path);
    const title = page.locator('#app-outlet .k-nav h1');
    const date = page.locator('#app-outlet .k-nav > span').first();
    await expect(date).toBeVisible();
    await settled(page);
    const [t, d] = [await title.boundingBox(), await date.boundingBox()];
    expect(Math.abs(t!.x - d!.x), path).toBeLessThanOrEqual(1);
    expect(d!.y, path).toBeLessThan(t!.y);
  }
});

test('Séances : l’historique avant les courbes, sans répéter le nom du modèle', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);
  await page.goto('/seances');
  const y = async (name: string | RegExp) =>
    (await page.getByRole('heading', { name, level: 2 }).boundingBox())!.y;
  const row = page.locator('[id^="history-"]').first();
  await expect(row).toBeVisible();
  await settled(page);
  expect(await y('Historique')).toBeLessThan(await y(/^Progression/));
  expect(await y(/^Progression/)).toBeLessThan(await y('Objectif'));
  // Nom et modèle identiques : une seule fois, la durée se lit en entier.
  const name = (await row.locator('p').first().innerText()).trim();
  await expect(row.getByText(name, { exact: true }).filter({ visible: true })).toHaveCount(1);
  const cut = await row
    .locator('p')
    .nth(1)
    .evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(cut).toBe(false);
});

test('Accueil : la journée d’abord, la forme en trois questions l’une après l’autre', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);
  await page.goto('/');
  const form = page.locator('section[aria-labelledby="form-title"]');
  const sleep = form.getByRole('group', { name: 'Qualité du sommeil' });
  const energy = form.getByRole('group', { name: /^Énergie/ });
  await expect(sleep).toBeVisible();
  await expect(energy).toBeHidden();
  await settled(page);
  const height = (await form.boundingBox())!.height;
  expect(height).toBeLessThan(230);

  await sleep.getByRole('button', { name: 'Bon' }).click();
  await expect(energy).toBeVisible();
  await expect(sleep).toBeHidden();
  await expect(energy).toBeFocused();
  // La carte garde sa hauteur : rien ne bouge sous le doigt.
  expect(Math.abs((await form.boundingBox())!.height - height)).toBeLessThanOrEqual(4);
  await energy.getByRole('button', { name: '4' }).click();
  await form.getByRole('button', { name: 'Précédent' }).click();
  await expect(energy.getByRole('button', { name: '4' })).toHaveAttribute('aria-pressed', 'true');
  await energy.getByRole('button', { name: '4' }).click();
  await form.getByRole('button', { name: 'Aucune' }).click();
  await expect(form.getByRole('button', { name: 'Modifier le check-in du jour' })).toBeVisible();

  const y = async (sel: string) => (await page.locator(sel).first().boundingBox())!.y;
  expect(await y('[data-home-card="water"]')).toBeLessThan(await y('[data-home-week]'));
});

test('Progression : les courbes au premier écran et demi, les bilans à la fin', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);
  await page.goto('/progression');
  const goals = page.getByRole('region', { name: 'Mes objectifs' });
  await expect(goals.locator('.k-row').nth(1)).toBeVisible();
  await expect(goals.locator('.k-row')).toHaveCount(2);
  await settled(page);
  const y = async (name: string) =>
    (await page.getByRole('heading', { name, exact: true }).boundingBox())!.y;
  expect(await y('Courbe e1RM')).toBeLessThan(844 * 1.5);
  expect(await y('Courbe e1RM')).toBeLessThan(await y('Depuis le début'));
  expect(await y('Depuis le début')).toBeLessThan(await y('Bilans'));
  await goals.getByRole('button', { name: 'Voir les 4 objectifs' }).click();
  await expect(goals.locator('.k-row')).toHaveCount(4);
});

test('Bilan et Records : longueur bornée, partage dès le premier écran', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);

  await page.goto('/bilan');
  await expect(page.getByRole('button', { name: 'Partager en image' })).toBeInViewport();
  const slides = page.locator('.k-recap-slide:visible');
  await expect.poll(() => slides.count()).toBeGreaterThan(5);
  // v9.99.7 : chiffres, régularité, favori et muscle regroupés ; rien de retiré.
  const figures = page.getByRole('region', { name: 'En chiffres' });
  for (const label of ['Séances', 'Durée', 'Tonnage', 'Plus longue série'])
    await expect(figures.getByText(label, { exact: true })).toHaveCount(1);
  await expect(page.getByText('Muscle le plus travaillé')).toHaveCount(1);
  await expect(page.getByText(/Jour préféré/)).toHaveCount(1);
  await settled(page);
  expect(await screens(page)).toBeLessThan(4.2); // 10,6 puis 5,5 avant
  // Chaque carte se révèle au défilement, jusqu'à la dernière.
  await slides.last().scrollIntoViewIfNeeded();
  await expect(slides.last()).toHaveClass(/is-in/);

  await page.goto('/records');
  const rows = page.locator('a.k-card[href^="/seances?seance="]');
  await expect(rows).toHaveCount(10);
  const all = page.getByRole('button', { name: /^Voir les \d+ records$/ });
  const total = Number((await all.innerText()).replace(/\D/g, ''));
  await all.click();
  await expect(rows).toHaveCount(total);
  await expect(all).toBeHidden();
  // « Retour » depuis une séance : la liste entière est toujours là.
  await rows.last().click();
  await page.waitForURL(/\/seances/);
  await page.goBack();
  await expect(rows).toHaveCount(total);
});
