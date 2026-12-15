/**
 * tests/e2e/whats-new.spec.ts — « Nouveautés de la version … » sur l'accueil après une mise
 * à jour (lib/whats-new.ts, core/domain/release-notes.domain.ts).
 *
 *   1. version vue plus ancienne (9.40.0) et visite déjà faite : la feuille s'ouvre sur
 *      l'accueil avec les nouveautés des versions suivantes ; « C'est noté » la ferme, et
 *      elle ne revient pas au rechargement ;
 *   2. première utilisation (rien de vu) : aucune feuille, version notée vue.
 *
 * Modelé sur coach-home-recovery.spec.ts (attente de l'app, démo chargée).
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = 'http://localhost:3000';
const SEEN_KEY = 'kinetic:whats-new-seen';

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

/** Démo chargée depuis l'onboarding ; `seen` : version déjà vue posée une seule fois. */
async function loadDemo(page: Page, seen: string | null): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.addInitScript(
    ({ key, value }) => {
      try {
        localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
        if (value && !sessionStorage.getItem('e2e-whats-new')) {
          sessionStorage.setItem('e2e-whats-new', '1');
          localStorage.setItem(key, value);
          localStorage.setItem('kinetic:first-run-tour', 'done');
        }
      } catch {
        /* noop */
      }
    },
    { key: SEEN_KEY, value: seen },
  );
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await page.getByRole('button', { name: 'Voir la démo' }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 15_000 });
  await waitForApp(page);
  return errors;
}

test.describe('Nouveautés après une mise à jour', () => {
  test('feuille des nouveautés une seule fois, fermée par « C’est noté »', async ({ page }) => {
    const errors = await loadDemo(page, '9.40.0');
    const sheet = page.getByRole('dialog', { name: /^Nouveautés de la version \d+\.\d+\.\d+$/ });
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    // Versions suivant la 9.40.0, chacune sous son intertitre ; la plus récente en premier.
    await expect(sheet.getByText('Version 9.41.0')).toBeVisible();
    await expect(sheet).toContainText('viandes et poissons existent en version cuite');
    await expect(sheet).not.toContainText('Version 9.40.0');
    const ok = sheet.getByRole('button', { name: 'C’est noté' });
    await expect(ok).toBeFocused();
    await ok.click();
    await expect(sheet).toBeHidden();
    const version = await page.evaluate((k) => localStorage.getItem(k), SEEN_KEY);
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(version).not.toBe('9.40.0');

    await page.reload();
    await waitForApp(page);
    await page.waitForTimeout(1000);
    await expect(page.getByRole('dialog', { name: /^Nouveautés/ })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('première utilisation : pas de feuille, version notée vue', async ({ page }) => {
    const errors = await loadDemo(page, null);
    await page.waitForTimeout(1000);
    await expect(page.getByRole('dialog', { name: /^Nouveautés/ })).toHaveCount(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), SEEN_KEY)).toMatch(
      /^\d+\.\d+\.\d+$/,
    );
    expect(errors).toEqual([]);
  });
});
