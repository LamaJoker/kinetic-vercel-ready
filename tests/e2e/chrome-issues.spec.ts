/**
 * tests/e2e/chrome-issues.spec.ts — aucune alerte du navigateur au chargement (v9.80.0).
 *
 * Lighthouse « Bonnes pratiques » relevait une API obsolète « FencedFrame » dans le
 * module Alpine : @alpinejs/csp lit chaque global au démarrage, dont `window.fence`.
 * vite.config.ts (skipDeprecatedAlpineGlobals) l'écarte comme Alpine écarte déjà
 * `sharedStorage`. On écoute ici le panneau « Problèmes » de Chromium (Audits).
 *
 * v9.84.0 : 54 champs de formulaire sans `id` ni `name` (« A form field element should
 * have an id or name attribute »), aussi comptés par Lighthouse. Toutes les pages, avec
 * données de démo, doivent rester sans aucun problème signalé.
 */
import { test, expect } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';

type IssueDetails = {
  genericIssueDetails?: { errorType?: string };
  stylesheetLoadingIssueDetails?: {
    styleSheetLoadingIssueReason?: string;
    failedRequestInfo?: { url?: string; failureMessage?: string };
  };
};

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

  test('toutes les pages, données de démo : aucun problème signalé', async ({ page }) => {
    test.setTimeout(150_000);
    const cdp = await page.context().newCDPSession(page);
    const issues: string[] = [];
    let where = '';
    // Détail utile au diagnostic : type d'erreur, motif et ressource concernée.
    cdp.on('Audits.issueAdded', (e: { issue: { code: string; details?: IssueDetails } }) => {
      const d = e.issue.details ?? {};
      // Requête annulée par le changement de page (machine lente) : pas un défaut de l'app.
      if (
        d.stylesheetLoadingIssueDetails?.failedRequestInfo?.failureMessage === 'net::ERR_ABORTED'
      ) {
        return;
      }
      const extra = [
        d.genericIssueDetails?.errorType,
        d.stylesheetLoadingIssueDetails?.styleSheetLoadingIssueReason,
        d.stylesheetLoadingIssueDetails?.failedRequestInfo?.url,
        d.stylesheetLoadingIssueDetails?.failedRequestInfo?.failureMessage,
      ].filter(Boolean);
      issues.push(`${where} : ${e.issue.code} ${extra.join(' ')}`.trim());
    });
    await cdp.send('Audits.enable');
    await page.goto(`${BASE}/onboarding`);
    await expect(page.getByRole('button', { name: 'Voir la démo' })).toBeVisible({
      timeout: 15_000,
    });
    await clickDemoAndWaitForReload(page);
    for (const path of [
      '/',
      '/seances',
      '/nutrition',
      '/vitalite',
      '/profile',
      '/progression',
      '/mensurations',
      '/photos',
      '/explorer',
      '/glossaire',
      '/template-editor',
    ]) {
      where = path;
      // Déjà sur l'accueil après la démo : pas de rechargement (il annulerait ce qui charge).
      if (new URL(page.url()).pathname !== path) await page.goto(`${BASE}${path}`);
      await expect(page.locator('#app-outlet')).not.toBeEmpty({ timeout: 10_000 });
      await page.waitForTimeout(1200);
      // Rien en cours (ex. feuille de style chargée à la demande) avant de changer de page :
      // une requête annulée par la navigation n'est pas un défaut de l'app.
      await page.waitForLoadState('networkidle', { timeout: 10_000 });
    }
    expect(issues).toEqual([]);
  });
});
