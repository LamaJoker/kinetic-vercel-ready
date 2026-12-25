/**
 * Barre du haut, après un défilement : le titre ne passe jamais sur « Retour ». Court, il est au
 * centre ; long, il se décale et finit par « … ».
 */
import { expect, test, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

const BASE = 'http://localhost:3000';

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

for (const [width, size] of [
  [320, 'normal'],
  [390, 'normal'],
  [320, 'xlarge'],
] as const) {
  test(`${width} px, texte ${size} : « Retour » et le titre côte à côte`, async ({ page }) => {
    await page.setViewportSize({ width, height: 500 });
    await page.goto(`${BASE}/onboarding`);
    await ready(page);
    await clickDemoAndWaitForReload(page);
    await page.evaluate((v) => localStorage.setItem('kinetic:text-size', v), size);
    const bar = page.locator('.k-topbar');
    for (const path of ['/records', '/nutrition-historique', '/plates', '/mobilite?exo=st-couch']) {
      await page.goto(BASE + path);
      await ready(page);
      await expect(page.locator('#app-outlet h1:visible').first()).toBeVisible();
      // Transparence et places lues au même instant : juste après l'affichage, l'app remet la
      // page en haut (défilement du test, sans geste), et la barre s'efface en glissant.
      let seen = { shown: 0, back: 0, left: 0, right: 0 };
      await expect
        .poll(async () => {
          await page.evaluate(() => window.scrollTo(0, 400));
          seen = await bar.evaluate((root) => {
            const title = root.querySelector('.k-topbar-title')!;
            const { left, right } = title.getBoundingClientRect();
            const back = root.querySelector('.k-topbar-back span')!.getBoundingClientRect().right;
            return { shown: Number(getComputedStyle(title).opacity), back, left, right };
          });
          return seen.shown;
        })
        .toBe(1);
      expect(seen.back + 4, path).toBeLessThanOrEqual(seen.left);
      expect(seen.right, path).toBeLessThanOrEqual(width - 12);
      if (path === '/records' && size === 'normal')
        expect(
          Math.abs((seen.left + seen.right) / 2 - width / 2),
          'titre court au centre',
        ).toBeLessThan(2);
    }
  });
}
