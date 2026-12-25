/**
 * tests/e2e/ios-web.spec.ts — Kinetic ouvert dans le navigateur d'un iPhone (v9.72.0).
 *
 *   1. Chrome sur iPhone : bannière « Installer Kinetic » avec Partager et le conseil Safari ;
 *   2. Profil : encadré « Rappels » (pas de rappel app fermée, écran d'accueil, code du mail).
 */
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';
const IPHONE_CHROME =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1';

test.describe.configure({ timeout: 90_000 });
test.use({ userAgent: IPHONE_CHROME });

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(700);
}

async function loadDemo(page: Page, dismissInstall: boolean): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  if (dismissInstall) {
    await page.addInitScript(() => {
      try {
        localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
      } catch {
        /* noop */
      }
    });
  }
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  await waitForApp(page);
  return errors;
}

test('Chrome sur iPhone : bannière d’installation avec Partager et le conseil Safari', async ({
  page,
}) => {
  const errors = await loadDemo(page, false);
  const banner = page.locator('[x-data="pwaInstallPrompt"]');
  await expect(banner).toBeVisible({ timeout: 10_000 });
  await expect(banner).toContainText("Appuie sur Partager (□↑) puis « Sur l'écran d'accueil ».");
  await expect(banner).toContainText('Ouvre kinetic-xi-ten.vercel.app dans Safari.');
  await expect(banner.getByRole('button', { name: 'Installer' })).toBeHidden();
  await banner.getByRole('button', { name: 'Plus tard' }).click();
  await expect(banner).toBeHidden();
  expect(errors).toEqual([]);
});

test('bannière qui arrive sous le doigt : l’appui va au bouton du dessous', async ({ page }) => {
  await page.addInitScript(() => {
    /** Touche-t-on la bannière en son centre : à son arrivée, puis une seconde après. */
    const hits: boolean[] = [];
    Object.assign(window, { bannerHits: hits });
    document.addEventListener('DOMContentLoaded', () => {
      const banner = document.querySelector<HTMLElement>('[x-data="pwaInstallPrompt"]')!;
      const hit = (): boolean => {
        const r = banner.getBoundingClientRect();
        return banner.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      };
      new MutationObserver((_changes, watcher) => {
        if (banner.style.display === 'none') return;
        watcher.disconnect();
        requestAnimationFrame(() => {
          hits.push(hit());
          setTimeout(() => hits.push(hit()), 1000);
        });
      }).observe(banner, { attributes: true, attributeFilter: ['style'] });
    });
  });
  await loadDemo(page, false);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { bannerHits: boolean[] }).bannerHits), {
      timeout: 12_000,
    })
    .toEqual([false, true]);
});

test('Profil sur iPhone (site) : encadré Rappels, sans violation axe grave', async ({ page }) => {
  const errors = await loadDemo(page, true);
  await page.goto(`${BASE}/profile?vue=reglages`);
  await waitForApp(page);
  const box = page.getByTestId('ios-web-reminders');
  await expect(box).toBeVisible();
  await expect(box).toContainText("ne peut pas t'envoyer de rappel quand Kinetic est fermé");
  await expect(box).toContainText('utilise le code reçu par mail');
  const results = await new AxeBuilder({ page })
    .include('[data-testid="ios-web-reminders"]')
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(serious.map((v) => v.id)).toEqual([]);
  expect(errors).toEqual([]);
});

test('encart d’installation : la fin de la page défile au-dessus de lui', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loadDemo(page, false);
  await page.goto(`${BASE}/achievements`);
  await waitForApp(page);
  const banner = page.locator('[x-data="pwaInstallPrompt"]');
  await expect(banner).toBeVisible({ timeout: 10_000 });
  const more = page.getByRole('button', { name: /^Tout afficher \(\d+\)$/ });
  await expect
    .poll(async () => {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const [b, i] = [await more.boundingBox(), await banner.boundingBox()];
      return b!.y + b!.height <= i!.y;
    })
    .toBe(true);
  await more.click();
  await expect.poll(() => page.locator('.k-medal-lock').count()).toBeGreaterThan(30);
  // Encart fermé : la place est rendue.
  await banner.getByRole('button', { name: 'Plus tard' }).click();
  await expect(banner).toBeHidden();
  await expect(page.locator('#app-outlet')).toHaveCSS('padding-bottom', '112px');
});
