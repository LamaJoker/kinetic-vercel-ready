/**
 * tests/e2e/chrome-issues.spec.ts — aucune alerte du navigateur au chargement (v9.80.0).
 *
 * Lighthouse « Bonnes pratiques » relevait une API obsolète « FencedFrame » dans le
 * module Alpine : @alpinejs/csp lit chaque global au démarrage, dont `window.fence`.
 * vite.config.ts (skipDeprecatedAlpineGlobals) l'écarte comme Alpine écarte déjà
 * `sharedStorage`. On écoute ici le panneau « Problèmes » de Chromium (Audits).
 */
import { test, expect } from '@playwright/test';

const BASE = 'http://localhost:3000';

test.describe('Alertes du navigateur', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'protocole DevTools Chromium');

  test('premier lancement : aucune API obsolète ni problème signalé', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const issues: string[] = [];
    cdp.on(
      'Audits.issueAdded',
      (e: { issue: { code: string; details?: { deprecationIssueDetails?: { type?: string } } } }) =>
        issues.push(
          `${e.issue.code} ${e.issue.details?.deprecationIssueDetails?.type ?? ''}`.trim(),
        ),
    );
    await cdp.send('Audits.enable');
    await page.goto(`${BASE}/`);
    await expect(page.getByRole('heading', { name: 'Bienvenue' })).toBeVisible({
      timeout: 15_000,
    });
    await page.waitForTimeout(1500);
    expect(issues.filter((i) => i.startsWith('DeprecationIssue'))).toEqual([]);
  });
});
