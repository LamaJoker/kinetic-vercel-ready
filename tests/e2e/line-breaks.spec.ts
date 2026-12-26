/** tests/e2e/line-breaks.spec.ts — « : », « % » ou « kg » ne commencent jamais une ligne. */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

const BASE = 'http://localhost:3000';
const SCREENS = [
  '/nutrition',
  '/nutrition-historique',
  '/mensurations',
  '/program',
  '/programs',
  '/glossaire',
  '/bilan',
  '/mobilite?exo=st-couch',
];

test.describe.configure({ timeout: 90_000 });

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

/** Page montrée en entier : routeur au repos, données lues, texte qui ne bouge plus. */
async function settled(page: Page, path: string): Promise<void> {
  const outlet = page.locator('#app-outlet');
  await expect(outlet, path).toHaveAttribute('aria-busy', 'false');
  await expect(outlet.locator('> .k-wait'), path).toHaveCount(0);
  let last = 0;
  const still = async () => {
    const length = (await outlet.innerText()).length;
    const same = length === last && length > 400;
    last = length;
    return same;
  };
  await expect.poll(still, { message: path, intervals: [250] }).toBe(true);
}

/** Ponctuation ou unité passée à la ligne, avec ce qui l'entoure. */
const orphans = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const range = document.createRange();
    const top = (node: Node, at: number) => {
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      const box = range.getBoundingClientRect();
      return box.width > 0 ? box : null;
    };
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const text = node.nodeValue ?? '';
      const breaks = /\S\s+(?=[:;!?»%])|\d\s+(?=(?:kg|kcal|cm|min|g|s|reps)(?![a-zÀ-ÿ]))|«\s+/g;
      for (const m of text.matchAll(breaks)) {
        const before = top(node, m.index);
        const after = top(node, m.index + m[0].length);
        if (before && after && after.top > before.top + before.height * 0.6)
          out.push(text.slice(Math.max(0, m.index - 15), m.index + 15).trim());
      }
    }
    return out;
  });

test('textes : aucune ligne ne commence par une ponctuation ou une unité', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/onboarding`);
  await ready(page);
  await clickDemoAndWaitForReload(page);
  for (const path of SCREENS) {
    await page.goto(BASE + path);
    await ready(page);
    await settled(page, path);
    for (const width of [320, 360, 390, 412]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await orphans(page), `${path} à ${width} px`).toEqual([]);
    }
  }
});
