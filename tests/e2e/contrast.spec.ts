/**
 * tests/e2e/contrast.spec.ts — textes assez contrastés sur chaque écran, en sombre et en clair.
 *
 * Remplace la règle « color-contrast » d'axe, muette sur les dégradés (voir support/contrast.ts).
 */
import { test, expect, type Page } from '@playwright/test';
import { paleTexts } from './support/contrast';
import { clickDemoAndWaitForReload } from './support/demo';
import { pickExercise } from './support/pick-exercise';
import { settled } from './support/settled';

const BASE = 'http://localhost:3000';
const SCREENS = [
  '/',
  '/seances',
  '/nutrition',
  '/mensurations',
  '/bodyweight',
  '/vitalite',
  '/mobilite',
  '/minuteurs',
  '/progression',
  '/records',
  '/bilan',
  '/achievements',
  '/programs',
  '/explorer',
  '/profile',
  '/profile?vue=reglages',
];

test.describe.configure({ timeout: 120_000 });

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await settled(page);
}

for (const theme of ['dark', 'light'] as const) {
  test(`aucun texte trop pâle, thème ${theme === 'dark' ? 'sombre' : 'clair'}`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'mobile-chrome', 'mêmes couleurs dans tous les navigateurs');
    const legible = (screen: string) =>
      expect.poll(() => paleTexts(page), { message: screen }).toEqual([]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((mode) => localStorage.setItem('kinetic:theme-mode', mode), theme);
    await page.goto(`${BASE}/onboarding`);
    await ready(page);
    await expect(page.locator('html')).toHaveAttribute('data-mode', theme);
    await legible('accueil sans profil');
    await clickDemoAndWaitForReload(page);
    for (const path of SCREENS) {
      await page.goto(BASE + path);
      await ready(page);
      await legible(path);
    }

    await page.goto(`${BASE}/seances`);
    await ready(page);
    await page.getByRole('button', { name: /^Séance libre Commencer/ }).click();
    await pickExercise(page, 'squat barre', 'sq');
    const guide = page.getByRole('button', { name: 'Voir comment exécuter cet exercice' }).last();
    await guide.click();
    await expect(guide).toHaveAttribute('aria-expanded', 'true');
    await settled(page);
    await legible('séance, fiche ouverte');
    await page.getByRole('button', { name: /^Mode salle/ }).click();
    await expect(page.getByRole('region', { name: 'Mode salle' })).toBeVisible();
    await settled(page);
    await legible('mode salle');

    // La mesure elle-même : un gris pâle sur un dégradé doit être vu.
    await page.evaluate(() => {
      const p = document.createElement('p');
      p.textContent = 'Texte témoin';
      p.style.cssText =
        'position:fixed;inset:40% 0 auto;z-index:9999;padding:20px;color:#8a8a8a;background:linear-gradient(#777,#999)';
      document.body.append(p);
    });
    expect(await paleTexts(page)).toEqual([expect.stringContaining('Texte témoin')]);
  });
}
