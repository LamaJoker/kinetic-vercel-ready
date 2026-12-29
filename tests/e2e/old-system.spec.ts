/** Système trop ancien pour l'app (public/compat.js) : un message utile, pas « connexion lente ». */
import { expect, test } from '@playwright/test';

const CASES = [
  {
    name: 'app Android, WebView de 2020',
    ua: 'Mozilla/5.0 (Linux; Android 11; Pixel 5; wv) AppleWebKit/537.36 Version/4.0 Chrome/83.0.4103.106 Mobile Safari/537.36',
    says: 'Android System WebView',
    link: true,
    phoneText: 2,
  },
  {
    name: 'iPhone sous iOS 14',
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_8 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
    says: 'Mise à jour logicielle',
    link: false,
  },
  {
    name: 'vieux navigateur',
    ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/83.0 Safari/537.36',
    says: 'Ton navigateur est trop ancien',
    link: false,
  },
];

for (const c of CASES) {
  test(`${c.name} : dit quoi mettre à jour`, async ({ browser }) => {
    const ctx = await browser.newContext({ userAgent: c.ua, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    // Comme sur un vieux système : pas de `at`, et le code récent de l'app n'est pas lu.
    await page.addInitScript(() => {
      delete (Array.prototype as unknown as { at?: unknown }).at;
    });
    if (c.phoneText)
      await page.addInitScript((size) => {
        Object.assign(window, { KineticTextSize: { scale: () => size } });
      }, c.phoneText);
    await page.route(/\/static\/.*\.js$/, (r) => r.abort());
    await page.goto('http://localhost:3000/');
    const message = page.locator('.k-boot-slow');
    await expect(message).toBeVisible({ timeout: 3000 }); // avant les 6 s du message habituel
    await expect(message).toContainText(c.says);
    await expect(message).not.toContainText('connexion');
    await expect(message.getByRole('link')).toHaveCount(c.link ? 1 : 0);
    // Aussi gros que le texte du téléphone, et toujours entier à l'écran.
    if (c.phoneText) await expect(message).toHaveCSS('font-size', `${14 * c.phoneText}px`);
    await expect(message).toBeInViewport({ ratio: 1 });
    await ctx.close();
  });
}
