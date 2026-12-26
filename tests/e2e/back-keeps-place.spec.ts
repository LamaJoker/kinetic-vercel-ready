/**
 * tests/e2e/back-keeps-place.spec.ts — on ne perd ni sa place ni son repère.
 *
 * Avant : ouvrir une page depuis le bas du profil puis revenir ramenait tout en haut, et
 * aucun onglet n'était allumé sur Records, Programmes, Amis… Joué aussi sur WebKit.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, reloadedBy } from './support/demo';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 90_000 });

const top = (page: Page): Promise<number> => page.evaluate(() => Math.round(window.scrollY));
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });

test('retour : la page rouvre à la même hauteur, une page neuve commence en haut', async ({
  page,
}) => {
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/profile`);
  const link = page.locator('#app-outlet a[href="/glossaire"]').first();
  await expect(link).toBeVisible();
  await page.waitForTimeout(800); // cartes du profil chargées
  await link.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const before = await top(page);
  expect(before).toBeGreaterThan(200);

  // Remontée AVANT de changer de page. Après, sur une page plus courte, Safari 15 et 16 gardaient
  // l'écart : tout défilement demandé ensuite, « Retour » compris, arrivait trop haut.
  await page.evaluate(() => {
    const note = () => document.body.setAttribute('data-swap-top', String(window.scrollY));
    window.addEventListener('k-page-swap', note, { once: true });
  });
  await link.click();
  await expect(page.getByRole('heading', { name: 'Glossaire', level: 1 })).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-swap-top', '0');
  await expect.poll(() => top(page)).toBe(0);

  await page.locator('#app-outlet a.k-back').first().click();
  await expect(page).toHaveURL(`${BASE}/profile`);
  // WebKit sans carte graphique : plusieurs secondes sans dessiner, et la page attend son image.
  await expect(link).toBeInViewport({ timeout: 15_000 });
  await page.waitForTimeout(1200); // la hauteur tient une fois la page posée
  expect(Math.abs((await top(page)) - before)).toBeLessThanOrEqual(2);

  // Rouvrir l'onglet depuis la barre : en haut, comme toute page neuve.
  await tabs(page).getByRole('link', { name: 'Accueil' }).click();
  await expect(page).toHaveURL(`${BASE}/`);
  await expect.poll(() => top(page)).toBe(0);
});

test('app rechargée entre-temps : « Retour » mène quand même au même endroit', async ({ page }) => {
  // Safari recharge un onglet resté en arrière-plan, et l'app se recharge si un de ses
  // fichiers n'a pas pu être chargé.
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/profile`);
  const link = page.locator('#app-outlet a[href="/glossaire"]').first();
  await expect(link).toBeVisible();
  await page.waitForTimeout(800);
  await link.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const before = await top(page);
  await link.click();
  await expect(page.getByRole('heading', { name: 'Glossaire', level: 1 })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Glossaire', level: 1 })).toBeVisible();
  await page.locator('#app-outlet a.k-back').first().click();
  await expect(page).toHaveURL(`${BASE}/profile`);
  // WebKit sans carte graphique : plusieurs secondes sans dessiner, et la page attend son image.
  await expect(link).toBeInViewport({ timeout: 15_000 });
  await page.waitForTimeout(1200);
  expect(Math.abs((await top(page)) - before)).toBeLessThanOrEqual(2);
});

test('Séances mène à tout l’entraînement, onglet toujours allumé', async ({ page }) => {
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/seances`);
  const links = page.getByRole('navigation', { name: 'Entraînement' });
  for (const [name, path] of [
    ['Programmes', '/programs'],
    ['Progression', '/progression'],
    ['Records', '/records'],
    ['Outils de calcul', '/outils'],
    ['Chargement de barre', '/plates'],
    ['Minuteurs HIIT', '/minuteurs'],
  ] as const) {
    await links.getByRole('link', { name }).click();
    await expect(page).toHaveURL(`${BASE}${path}`);
    await expect(tabs(page).locator('[aria-current="page"]')).toHaveText('Séances');
    await page.locator('#app-outlet a.k-back').first().click();
    await expect(page).toHaveURL(`${BASE}/seances`);
  }
});

test('bas de l’historique : retour au même endroit, la liste se recharge seule', async ({
  page,
}) => {
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/seances`);
  const more = page.locator('#seances-history-more');
  await expect(more).toBeVisible();
  // Page posée : le routeur la remet en haut puis lui donne le focus, sauf si la personne a
  // déjà touché l'écran. Un défilement par script n'est pas un geste : il serait annulé.
  await expect(page.locator('#app-outlet')).toBeFocused();
  // L'historique s'affiche par morceaux : descendre jusqu'à la dernière séance.
  await expect
    .poll(async () => {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      return more.isVisible();
    })
    .toBe(false);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(500);
  const before = await top(page);
  expect(before).toBeGreaterThan(1200);

  // Onglet (barre toujours visible) puis retour du navigateur.
  await tabs(page).getByRole('link', { name: 'Accueil' }).click();
  await expect(page).toHaveURL(`${BASE}/`);
  await expect.poll(() => top(page)).toBe(0);
  await page.goBack();
  await expect(page).toHaveURL(`${BASE}/seances`);
  // WebKit sans carte graphique : jusqu'à ~5 s pour réafficher la page.
  await expect
    .poll(async () => Math.abs((await top(page)) - before), { timeout: 15_000 })
    .toBeLessThanOrEqual(2);
  await page.waitForTimeout(1500);
  expect(Math.abs((await top(page)) - before)).toBeLessThanOrEqual(2);
});

test('Séances : au retour, même place, et la carte du jour a d’emblée sa hauteur', async ({
  page,
}) => {
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  // « Haut du corps A » et « Bas du corps A » prennent deux lignes sur téléphone.
  await page.goto(`${BASE}/program`);
  const split = page.getByRole('button', { name: /^Haut \/ Bas/ });
  await split.click();
  // Marqué une fois le choix enregistré. Le planning, lui, est déjà là avant : la démo en suit un.
  await expect(split).toHaveAttribute('aria-pressed', 'true');
  await page.goto(`${BASE}/seances`);
  const card = page.getByRole('region', { name: 'Séance du jour' });
  await expect(card.getByRole('heading')).toHaveText(/du\scorps/);
  await expect(card.locator('[data-today-coach]')).toHaveText(/\S/);
  await expect(page.locator('#seances-history-more')).toBeVisible();
  await expect(page.locator('#app-outlet')).toBeFocused();
  await page.evaluate(() => window.scrollTo(0, 700)); // la carte est au-dessus de l'écran
  await expect.poll(() => top(page)).toBe(700);
  await page.waitForTimeout(500);
  const before = await top(page);
  const height = await card.evaluate((el: HTMLElement) => el.offsetHeight);

  await tabs(page).getByRole('link', { name: 'Nutrition' }).click();
  await expect(page).toHaveURL(`${BASE}/nutrition`);
  await expect.poll(() => top(page)).toBe(0);
  // Hauteurs de la carte vues image par image, du retour jusqu'à la page posée.
  await page.evaluate(() => {
    const seen = new Set<number>();
    Object.assign(window, { cardHeights: seen });
    const look = (): void => {
      const box = document.querySelector<HTMLElement>('section[aria-label="Séance du jour"]');
      if (box?.offsetHeight) seen.add(box.offsetHeight);
      requestAnimationFrame(look);
    };
    look();
  });
  await page.goBack();
  await expect(page).toHaveURL(`${BASE}/seances`);
  // WebKit sans carte graphique : plusieurs secondes pour réafficher la page.
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(async () => Math.abs((await top(page)) - before), { timeout: 15_000 })
    .toBeLessThanOrEqual(2);
  await page.waitForTimeout(1500);
  expect(Math.abs((await top(page)) - before)).toBeLessThanOrEqual(2);
  const seen = await page.evaluate(() => [
    ...(window as unknown as { cardHeights: Set<number> }).cardHeights,
  ]);
  expect(seen).toEqual([height]);
});

test('app rechargée PENDANT le retour : la hauteur est retrouvée, une seule fois', async ({
  page,
}) => {
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/profile`);
  const link = page.locator('#app-outlet a[href="/glossaire"]').first();
  await expect(link).toBeVisible();
  await page.waitForTimeout(800);
  await link.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const before = await top(page);
  await link.click();
  await expect(page.getByRole('heading', { name: 'Glossaire', level: 1 })).toBeVisible();

  // Fichier raté sur l'écran quitté : l'app repart à neuf au changement de page.
  await page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError')));
  await reloadedBy(page, () => page.evaluate(() => window.history.back()));
  await expect(page).toHaveURL(`${BASE}/profile`);
  await expect
    .poll(async () => Math.abs((await top(page)) - before), { timeout: 15_000 })
    .toBeLessThanOrEqual(2);

  // Remontée en haut puis rechargement : on ne saute pas à l'ancienne hauteur.
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.reload();
  await expect(link).toBeVisible();
  await page.waitForTimeout(1200);
  expect(await top(page)).toBe(0);
});
