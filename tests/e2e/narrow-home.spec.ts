/** Accueil sur un petit écran (Android courant : 360 px) : la salutation la plus longue tient. */
import { expect, test } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

for (const width of [320, 360, 380, 393]) {
  test(`« Bon après-midi » entier à ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto('/onboarding');
    await clickDemoAndWaitForReload(page); // mercredi à midi
    await page.clock.setFixedTime(new Date('2026-12-16T15:00:00'));
    await page.goto('/');
    const title = page.getByRole('heading', { level: 1, name: 'Bon après-midi' });
    await expect(title).toBeVisible();
    const cut = await title.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(cut).toBeLessThanOrEqual(0);
  });
}
