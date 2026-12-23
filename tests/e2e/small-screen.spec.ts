/** tests/e2e/small-screen.spec.ts — petit téléphone et grand texte : rien ne sort des cartes. */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

const BASE = 'http://localhost:3000';
const SCREENS = ['/', '/nutrition', '/mensurations', '/achievements', '/vitalite', '/seances'];

test.describe.configure({ timeout: 90_000 });

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

/** Textes de la barre d'onglets, des segments et des grandes cartes coupés ou hors de l'écran. */
const cutTexts = (page: Page) =>
  page.evaluate(() => {
    const cut: string[] = [];
    const leaves = document.querySelectorAll<HTMLElement>(
      '.k-tab span, .k-seg-item, .k-hero p, .k-hero dd, .k-hero dt',
    );
    for (const el of leaves) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || !el.textContent?.trim()) continue;
      if (el.closest('.k-seg-scroll')) continue; // défile au doigt, exprès
      if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).display !== 'inline')
        cut.push(el.textContent.trim());
      else if (box.right > window.innerWidth + 1) cut.push(`hors écran : ${el.textContent.trim()}`);
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 1) cut.push('page trop large');
    return cut;
  });

for (const [label, width, fontSize] of [
  ['320 px', 320, '100%'],
  ['360 px, texte agrandi de 30 %', 360, '130%'],
] as const) {
  test(`${label} : onglets et grandes cartes entiers`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto(`${BASE}/onboarding`);
    await ready(page);
    await clickDemoAndWaitForReload(page);
    for (const path of SCREENS) {
      await page.goto(BASE + path);
      await ready(page);
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = size;
      }, fontSize);
      await expect(page.locator('.k-hero:visible, .k-card:visible').first()).toBeVisible();
      await expect.poll(() => cutTexts(page), { message: path }).toEqual([]);
    }
  });
}
