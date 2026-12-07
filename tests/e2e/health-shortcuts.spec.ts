/**
 * tests/e2e/health-shortcuts.spec.ts — Apple Santé via l'app Raccourcis (iPhone).
 *
 * Build E2E seulement : `window.__kineticTestIosShortcuts = true` simule l'iPhone,
 * `window.__kineticTestHealthLaunch()` lance l'import (URL gardée au lieu d'ouvrir
 * Raccourcis) et `window.__kineticTestDeepLink(url)` injecte le lien de retour comme s'il
 * arrivait de l'app Raccourcis (lib/mobile.ts).
 *
 * Lot A (import par lien) : aller-retour x-callback simulé (pas, sommeil, pesée), relance
 * sans doublon, pesée manuelle intacte, page Poids ouverte pendant l'import, lien
 * malveillant ou sans jeton refusé, web sans la fonction.
 * Les dates sont calculées DANS la page (jour local du navigateur).
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = 'http://localhost:3000';
const PREFIX = 'com.lamajoker.kinetic://open/sante?d=';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(500);
}

async function goto(page: Page, path: string, iphone: boolean): Promise<void> {
  await page.addInitScript((on) => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
    if (on)
      (window as Window & { __kineticTestIosShortcuts?: boolean }).__kineticTestIosShortcuts = true;
  }, iphone);
  await page.goto(`${BASE}${path}`);
  await waitForApp(page);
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

type TestWindow = Window & {
  __kineticTestDeepLink?: (u: string) => boolean;
  __kineticTestHealthLaunch?: () => Promise<string | null>;
};

/** Lien forgé (sans lancement par Kinetic, donc sans jeton). */
async function injectLink(page: Page, lines: string[]): Promise<boolean> {
  const url = PREFIX + encodeURIComponent(lines.join('\n'));
  return page.evaluate((u) => (window as TestWindow).__kineticTestDeepLink?.(u) ?? false, url);
}

/**
 * Aller-retour comme sur l'iPhone : Kinetic lance le raccourci, puis Raccourcis rouvre
 * l'URL `x-success` du lancement avec le texte en `result`.
 */
async function shortcutReturn(page: Page, lines: string[]): Promise<boolean> {
  return page.evaluate(async (text) => {
    const w = window as TestWindow;
    const launch = await w.__kineticTestHealthLaunch?.();
    if (!launch) return false;
    const success = new URLSearchParams(launch.split('?')[1]).get('x-success');
    return w.__kineticTestDeepLink?.(`${success}&result=${encodeURIComponent(text)}`) ?? false;
  }, lines.join('\n'));
}

const toast = (page: Page, text: string | RegExp) =>
  page.getByLabel('Notifications').getByText(text);

async function healthLines(page: Page): Promise<string[]> {
  const today = await localDay(page, 0);
  const yesterday = await localDay(page, -1);
  return [
    'v=1',
    'r=1',
    `pas=${yesterday}_6 240;${today}_9 100`,
    `som=${yesterday}T23:00_${today}T06:40_Sommeil essentiel`,
    `fcr=${today}T07:00_58`,
    `poids=${yesterday}T07:30_80,2`,
  ];
}

test.describe('Apple Santé via Raccourcis', () => {
  test('import simulé : pesée, pas et sommeil ; relance sans doublon', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await goto(page, '/vitalite', true);
    const lines = await healthLines(page);

    expect(await shortcutReturn(page, lines)).toBe(true);
    await expect(toast(page, 'Santé importée : 2 jours, 1 pesée')).toBeVisible();
    // Routine : pas et sommeil d'aujourd'hui sous leurs tâches, objectif de pas atteint.
    await expect(page.getByText(/9\s100 \/ 8\s000 pas aujourd'hui/)).toBeVisible();
    await expect(page.getByText('7 h 40 de sommeil cette nuit')).toBeVisible();

    // Même import une 2e fois : rien de nouveau.
    await page.waitForTimeout(3200);
    expect(await shortcutReturn(page, lines)).toBe(true);
    await expect(toast(page, 'Rien de nouveau dans Santé')).toBeVisible();

    await page.goto(`${BASE}/bodyweight`);
    await waitForApp(page);
    await page.getByRole('button', { name: 'Tout', exact: true }).click();
    await expect(page.getByText('1 pesée', { exact: true })).toBeVisible();
    await expect(page.getByText('80,2 kg').first()).toBeVisible();
    expect(errors.filter((e) => /Content Security Policy|Alpine/i.test(e))).toEqual([]);
  });

  test('une pesée saisie à la main n’est jamais remplacée', async ({ page }) => {
    await goto(page, '/bodyweight', true);
    await page.locator('input[x-model\\.number="newWeight"]').fill('81');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.getByText('81,0 kg').first()).toBeVisible();
    const today = await localDay(page, 0);

    expect(await shortcutReturn(page, ['v=1', `poids=${today}T07:30_79,5`])).toBe(true);
    await expect(toast(page, 'Rien de nouveau dans Santé')).toBeVisible();
    await page.reload();
    await waitForApp(page);
    await expect(page.locator('li.k-row', { hasText: '81,0 kg' })).toBeVisible();
    await expect(page.getByText('79,5 kg')).toHaveCount(0);
  });

  test('page Poids ouverte pendant l’import : pesée affichée, gardée à la saisie suivante', async ({
    page,
  }) => {
    await goto(page, '/bodyweight', true);
    const yesterday = await localDay(page, -1);
    expect(await shortcutReturn(page, ['v=1', `poids=${yesterday}T07:30_80,2`])).toBe(true);
    await expect(toast(page, 'Santé importée : 1 jour, 1 pesée')).toBeVisible();
    await expect(page.locator('li.k-row', { hasText: '80,2 kg' })).toBeVisible();
    await page.locator('input[x-model\\.number="newWeight"]').fill('79.8');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.locator('li.k-row', { hasText: '79,8 kg' })).toBeVisible();
    await expect(page.locator('li.k-row', { hasText: '80,2 kg' })).toBeVisible();
    await page.reload();
    await waitForApp(page);
    await expect(page.locator('li.k-row', { hasText: '80,2 kg' })).toBeVisible();
    await expect(page.locator('li.k-row', { hasText: '79,8 kg' })).toBeVisible();
  });

  test('lien ouvert par une autre app (sans jeton) : refusé, rien d’écrit', async ({ page }) => {
    await goto(page, '/vitalite', true);
    const lines = await healthLines(page);
    expect(await injectLink(page, lines)).toBe(true);
    await expect(toast(page, "Lien Santé expiré. Relance l'import depuis Kinetic.")).toBeVisible();
    await expect(page.getByText(/pas aujourd'hui/)).toHaveCount(0);
  });

  test('lien malveillant : message d’erreur, rien d’écrit ni d’injecté', async ({ page }) => {
    let dialog = false;
    page.on('dialog', (d) => {
      dialog = true;
      void d.dismiss();
    });
    await goto(page, '/vitalite', true);
    const today = await localDay(page, 0);

    expect(await shortcutReturn(page, ['v=7', `pas=${today}_99999`])).toBe(true);
    await expect(toast(page, 'Mets à jour le raccourci Kinetic Santé.')).toBeVisible();

    await page.waitForTimeout(3200);
    expect(
      await shortcutReturn(page, [
        'v=1',
        `pas=${today}_<img src=x onerror=alert(1)>;${today}_250000`,
        `som=${today}T01:00_${today}T02:00_<script>alert(1)</script>`,
        '__proto__=<script>alert(1)</script>',
      ]),
    ).toBe(true);
    await expect(toast(page, /Rien de nouveau dans Santé \(3 valeurs ignorées\)/)).toBeVisible();
    await expect(page.locator('img[src="x"], script:has-text("alert(1)")')).toHaveCount(0);
    await expect(page.getByText(/pas aujourd'hui/)).toHaveCount(0);
    expect(dialog).toBe(false);
  });

  test('web (sans iPhone) : le lien est ignoré, comme avant', async ({ page }) => {
    await goto(page, '/vitalite', false);
    const lines = await healthLines(page);
    expect(await injectLink(page, lines)).toBe(true);
    await page.waitForTimeout(800);
    await expect(page.getByLabel('Notifications').getByText(/Santé/)).toHaveCount(0);
    await expect(page.getByText(/pas aujourd'hui/)).toHaveCount(0);
    await expect(page).toHaveURL(`${BASE}/vitalite`);
  });
});
