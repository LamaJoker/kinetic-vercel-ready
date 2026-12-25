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
      await expect
        .poll(async () => {
          await page.evaluate(() => window.scrollTo(0, 400));
          return bar
            .locator('.k-topbar-title')
            .evaluate((el) => Number(getComputedStyle(el).opacity));
        })
        .toBe(1);
      const [back, title] = await Promise.all([
        bar.locator('.k-topbar-back span').boundingBox(),
        bar.locator('.k-topbar-title').boundingBox(),
      ]);
      expect(back!.x + back!.width + 4, path).toBeLessThanOrEqual(title!.x);
      expect(title!.x + title!.width, path).toBeLessThanOrEqual(width - 12);
      if (path === '/records' && size === 'normal')
        expect(
          Math.abs(title!.x + title!.width / 2 - width / 2),
          'titre court au centre',
        ).toBeLessThan(2);
    }
  });
}
