/**
 * Système trop ancien pour l'app (public/compat.js) : un message utile, pas « connexion lente ».
 * Ces moteurs ignorent une partie de la feuille de style, jusqu'à la couleur du texte : essayé
 * aussi sans elle, et le message doit rester clair, entier et seul à l'écran.
 */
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

for (const c of CASES)
  for (const styled of [true, false])
    test(`${c.name} : dit quoi mettre à jour${styled ? '' : ', sans feuille de style'}`, async ({
      browser,
    }) => {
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
      await page.route(styled ? /\/static\/.*\.js$/ : /\/static\/.*\.(js|css)$/, (r) => r.abort());
      await page.goto('http://localhost:3000/');
      const message = page.locator('.k-boot-slow');
      await expect(message).toBeVisible({ timeout: 3000 }); // avant les 6 s du message habituel
      await expect(message).toContainText(c.says);
      await expect(message).not.toContainText('connexion');
      const link = message.getByRole('link');
      await expect(link).toHaveCount(c.link ? 1 : 0);
      if (c.link) await link.click({ trial: true }); // rien par-dessus
      // Aussi gros que le texte du téléphone (au plus un seizième de l'écran, comme l'app).
      const size = c.phoneText ? Math.min(16 * c.phoneText, page.viewportSize()!.width / 16) : 16;
      const seen = await message.evaluate((el) => {
        const { color, backgroundColor, fontSize } = getComputedStyle(el);
        const others = [...document.body.children].filter((e) => e !== el);
        return {
          color,
          backgroundColor,
          fontSize: parseFloat(fontSize),
          whole: el.scrollHeight <= innerHeight && el.scrollWidth <= innerWidth,
          alone: others.every((e) => e.getClientRects().length === 0),
        };
      });
      expect(seen.fontSize).toBeCloseTo(size, 1);
      expect(seen).toMatchObject({
        color: 'rgb(255, 255, 255)',
        backgroundColor: 'rgb(11, 14, 26)',
        whole: true,
        alone: true,
      });
      await ctx.close();
    });
