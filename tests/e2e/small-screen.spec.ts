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

/** Libellés trop larges pour leur boîte : coupés, ou recouverts par ce qui suit. */
const squeezed = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((els) =>
    els
      .filter((el) => {
        const card = el.closest('.k-hero, .k-card')?.getBoundingClientRect();
        const row = el.parentElement?.lastElementChild?.getBoundingClientRect();
        const out = !!card && !!row && row.right > card.right + 1;
        return el.getClientRects().length > 0 && (out || el.scrollWidth > el.clientWidth + 1);
      })
      .map((el) => el.textContent?.trim()),
  );

for (const mode of ['taille normale', 'réglage « Très grand »', 'texte du téléphone à 130 %']) {
  test(`360 px, ${mode} : titres, minuteurs, tuiles et records lisibles`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(`${BASE}/onboarding`);
    await ready(page);
    await clickDemoAndWaitForReload(page);
    if (mode.startsWith('réglage'))
      await page.evaluate(() => localStorage.setItem('kinetic:text-size', 'xlarge'));
    for (const [path, selector] of [
      ['/', 'h1, .k-tile-label'],
      ['/minuteurs', '.k-hero .rounded-2xl > span'],
      ['/mobilite', '.k-seg-item'],
      ['/records', 'p.line-clamp-3'],
      ['/program', 'p.line-clamp-2'],
      ['/profile?vue=reglages', '.k-seg-item'],
    ] as const) {
      await page.goto(BASE + path);
      await ready(page);
      if (mode.startsWith('texte'))
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '130%';
        });
      await expect(page.locator(selector).filter({ visible: true }).first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expect.poll(() => squeezed(page, selector), { message: path }).toEqual([]);
    }
  });
}

test('minuteur AMRAP, 320 et 375 px : « Pause » et « Passer » restent à l’écran', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto(`${BASE}/onboarding`);
  await ready(page);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/minuteurs`);
  await ready(page);
  await page.getByRole('button', { name: /^AMRAP/ }).click();
  await page.getByRole('button', { name: 'Démarrer', exact: true }).click();
  const run = page.getByRole('timer', { name: 'Minuteur en cours' });
  for (const [width, height] of [
    [375, 667],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const name of ['Arrêter le minuteur', /^Tour fini/, 'Pause', 'Passer'])
      await expect(run.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  }
});

/** Chiffre saisi plus large que son champ : « 102,5 » se lirait « 02,5 ». */
const cutNumber = (page: Page, id: string) =>
  page.locator(id).evaluate((el) => {
    const st = getComputedStyle(el);
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    const room = el.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
    return Math.max(0, Math.round(ctx.measureText('102,5').width - room));
  });

for (const width of [320, 360, 390]) {
  test(`${width} px : charge visée, 1RM et poids de plus de 100 kg se lisent en entier`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.addInitScript(() => {
      (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
    });
    for (const size of ['xlarge', 'normal'])
      for (const [path, id] of [
        ['/plates', '#f-plates-1'],
        ['/outils', '#f-tools-kg'],
        ['/outils?tab=pct', '#f-tools-max'],
      ] as const) {
        await page.goto(BASE + path);
        await page.evaluate((v) => localStorage.setItem('kinetic:text-size', v), size);
        await page.reload();
        await ready(page);
        await expect(page.locator(id)).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        expect(await cutNumber(page, id), `${path}, texte ${size} : « 102,5 » coupé`).toBe(0);
      }
    // Table de pourcentages : tous les disques de chaque ligne, sans « … ».
    const discs = page.getByText(/^Par côté\s: /);
    await expect(discs.first()).toBeVisible();
    expect(
      await discs.evaluateAll((l) => l.filter((el) => el.scrollWidth > el.clientWidth + 1).length),
    ).toBe(0);

    await page.evaluate(
      () =>
        new Promise<void>((done, fail) => {
          const p = (n: number) => String(n).padStart(2, '0');
          const day = (o: number) => {
            const d = new Date();
            d.setDate(d.getDate() + o);
            return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
          };
          const req = indexedDB.open('kinetic-guest');
          req.onerror = () => fail(req.error);
          req.onsuccess = () => {
            const tx = req.result.transaction('kv', 'readwrite');
            tx.objectStore('kv').put(
              [-20, 0].map((o) => ({ date: day(o), weight: 102.6 - o / 5, bodyFatPct: null })),
              'kinetic:bodyweight:entries',
            );
            tx.objectStore('kv').put(95, 'kinetic:bodyweight:goal');
            tx.oncomplete = () => done();
            tx.onerror = () => fail(tx.error);
          };
        }),
    );
    await page.goto(`${BASE}/bodyweight`);
    await ready(page);
    const ring = page.locator('.k-hero .k-ring-box:visible').first();
    await expect(ring).toBeVisible();
    const unit = page.locator('.k-hero .k-unit:visible').first();
    await expect(page.locator('.k-hero')).toContainText('102,6');
    const [u, r] = [await unit.boundingBox(), await ring.boundingBox()];
    expect(u!.x + u!.width, '« kg » sous l’anneau').toBeLessThanOrEqual(r!.x);
  });
}
