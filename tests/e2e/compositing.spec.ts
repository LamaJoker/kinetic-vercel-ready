/**
 * tests/e2e/compositing.spec.ts — mémoire GPU des pages (v9.80.0).
 *
 * WebView Android signalait « tile memory limits exceeded » : la lueur ambiante
 * (body::before) était en `position: fixed` sous le contenu, ce qui obligeait le
 * navigateur à peindre toute la page dans un second calque au-dessus d'elle
 * (raison « Overlap »), doublant la mémoire des tuiles. On vérifie via le protocole
 * DevTools (Chromium) qu'aucun calque de ce type, aussi haut que la page, ne revient.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

const BASE = 'http://localhost:3000';

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => typeof (window as any).Alpine !== 'undefined', {
    timeout: 10_000,
  });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(800);
}

interface Layer {
  layerId: string;
  width: number;
  height: number;
  drawsContent: boolean;
}

test.describe('Calques GPU', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'protocole DevTools Chromium');

  test('aucune page n’est peinte deux fois (calque « Overlap » pleine hauteur)', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto(`${BASE}/onboarding`);
    await waitForApp(page);
    await clickDemoAndWaitForReload(page);
    await waitForApp(page);

    const cdp = await page.context().newCDPSession(page);
    let layers: Layer[] = [];
    cdp.on('LayerTree.layerTreeDidChange', (e: { layers?: Layer[] }) => {
      if (e.layers) layers = e.layers;
    });
    await cdp.send('LayerTree.enable');

    for (const path of ['/', '/seances', '/nutrition', '/profile']) {
      await page.goto(`${BASE}${path}`);
      await waitForApp(page);
      const docHeight = await page.evaluate(() => document.documentElement.scrollHeight);
      const viewport = page.viewportSize()!;
      const fullPage: string[] = [];
      for (const l of layers) {
        if (!l.drawsContent || l.height < docHeight * 0.9 || docHeight < viewport.height * 1.5) {
          continue;
        }
        const { compositingReasonIds = [] } = (await cdp
          .send('LayerTree.compositingReasons', { layerId: l.layerId })
          .catch(() => ({}))) as { compositingReasonIds?: string[] };
        if (compositingReasonIds.includes('overlap')) fullPage.push(`${l.width}×${l.height}`);
      }
      expect.soft(fullPage, `${path} : page peinte dans un calque « Overlap »`).toEqual([]);
    }
    // Garde-fou : la lueur reste dans le document (pas de calque fixe sous le contenu).
    const position = await page.evaluate(
      () => getComputedStyle(document.body, '::before').position,
    );
    expect(position).not.toBe('fixed');
  });
});
