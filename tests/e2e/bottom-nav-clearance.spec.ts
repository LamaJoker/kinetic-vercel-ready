/**
 * tests/e2e/bottom-nav-clearance.spec.ts — rien de caché sous la barre d'onglets (v9.79.0).
 *
 * Pour chaque page (liste lue dans router.ts), avec les données de démo, sur un petit écran
 * (320 × 568, iPhone SE 1re génération) et un écran courant (390 × 844), on défile tout en
 * bas et on vérifie qu'aucun élément de la page ne reste sous la barre d'onglets : le
 * dernier élément doit pouvoir être lu et touché.
 *
 * Zone de sécurité : Chromium ne simule pas `env(safe-area-inset-bottom)` ; on la fixe à
 * 34 px (iPhone à encoche) dans toutes les règles, voir simulateIphoneSafeArea.
 *
 * Variante : bandeau « Séance en cours » affiché (il se pose au-dessus de la barre).
 */
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { clickDemoAndWaitForReload } from './support/demo';

const BASE = 'http://localhost:3000';
const routerSource = readFileSync(resolve(__dirname, '../../apps/web/src/router.ts'), 'utf8');
const block = routerSource.match(/const ROUTES[^=]*=\s*\{([\s\S]*?)\n\};/)![1]!;
/** Écrans plein cadre (sans barre d'onglets) ou sans contenu propre. */
const NO_TABBAR = new Set(['/auth-callback', '/onboarding', '/login']);
const ROUTES = [...block.matchAll(/^\s*'(\/[^']*)'\s*:/gm)]
  .map((m) => m[1]!)
  .filter((r) => !NO_TABBAR.has(r));
/**
 * iPhone à encoche : remplace `env(safe-area-inset-bottom)` par 34 px dans toutes les règles
 * (feuilles de style et attributs style), puisque Chromium le laisse à 0. Chaque élément
 * posé en bas d'écran (barre, bandeau, minuteur, notifications) est ainsi testé à sa place
 * réelle sur iPhone.
 */
async function simulateIphoneSafeArea(page: Page): Promise<void> {
  await page.evaluate(() => {
    const ENV = /env\(safe-area-inset-bottom\)/g;
    let css = '';
    for (const sheet of [...document.styleSheets]) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      for (const rule of [...rules]) {
        if (ENV.test(rule.cssText)) css += rule.cssText.replace(ENV, '34px') + '\n';
        ENV.lastIndex = 0;
      }
    }
    const style = document.createElement('style');
    style.dataset['safeArea'] = 'iphone';
    style.textContent = css;
    document.head.appendChild(style);
    for (const el of document.querySelectorAll<HTMLElement>('[style*="safe-area-inset-bottom"]')) {
      el.setAttribute('style', (el.getAttribute('style') ?? '').replace(ENV, '34px'));
    }
  });
}

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => typeof (window as any).Alpine !== 'undefined', {
    timeout: 10_000,
  });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(600);
}

interface Clearance {
  /** Haut de l'obstacle le plus haut posé en bas d'écran (barre ou bandeau). */
  limit: number;
  /** Bas du dernier élément visible de la page, une fois tout en bas. */
  lastBottom: number;
  /** Éléments de la page qui restent sous la barre (ou le bandeau). */
  hidden: string[];
}

/** Défile tout en bas puis mesure ce qui reste sous la barre d'onglets / le bandeau. */
async function measure(page: Page): Promise<Clearance> {
  await simulateIphoneSafeArea(page);
  // Tout en bas, une fois la hauteur stable : un contenu chargé après le premier
  // défilement (machine lente) allongerait la page sous la barre.
  await expect
    .poll(
      async () =>
        page.evaluate(async () => {
          const doc = document.documentElement;
          const before = doc.scrollHeight;
          window.scrollTo(0, before);
          await new Promise((r) => setTimeout(r, 250));
          // Historique des séances : la suite s'ajoute en approchant du bas.
          if (document.getElementById('seances-history-more')?.offsetHeight) return false;
          return doc.scrollHeight === before && window.scrollY + window.innerHeight >= before - 1;
        }),
      { timeout: 10_000 },
    )
    .toBe(true);
  return page.evaluate(() => {
    const visible = (el: Element | null): el is HTMLElement =>
      !!el && (el as HTMLElement).getClientRects().length > 0;
    const tabbar = document.querySelector('.k-tabbar');
    const banner = document.querySelector('.k-session-banner a');
    const rest = document.querySelector('[role="timer"][aria-label="Minuteur de repos"]');
    const tops = [tabbar, banner, rest].filter(visible).map((el) => el.getBoundingClientRect().top);
    const limit = tops.length > 0 ? Math.min(...tops) : window.innerHeight;

    /** Partie réellement visible d'un élément : coupée par ses parents qui défilent / masquent. */
    const clipped = (el: HTMLElement): DOMRect | null => {
      const r = el.getBoundingClientRect();
      let top = r.top;
      let bottom = r.bottom;
      for (let p = el.parentElement; p && p.id !== 'app-outlet'; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (cs.position === 'fixed' || cs.position === 'sticky') return null; // calque, pas la page
        if (/(hidden|auto|scroll|clip)/.test(cs.overflowY)) {
          const pr = p.getBoundingClientRect();
          top = Math.max(top, pr.top);
          bottom = Math.min(bottom, pr.bottom);
        }
      }
      return bottom - top > 1 ? new DOMRect(r.left, top, r.width, bottom - top) : null;
    };

    const LEAVES = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL', 'SVG', 'IMG']);
    let lastBottom = 0;
    const hidden: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('#app-outlet *')) {
      if (el.children.length > 0 && !LEAVES.has(el.tagName.toUpperCase())) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      // Contenu d'un bloc replié (<details> fermé) : il a une géométrie, mais n'est pas affiché.
      if (el.closest('details:not([open])') && !el.closest('summary')) continue;
      if (el.getClientRects().length === 0 || el.closest('[aria-hidden="true"]')) continue;
      const r = clipped(el);
      if (!r || r.width < 2 || r.height < 2) continue;
      lastBottom = Math.max(lastBottom, r.bottom);
      if (r.bottom > limit + 1 && r.top < window.innerHeight) {
        const label = (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 40);
        hidden.push(
          `${el.tagName.toLowerCase()} « ${label} » (bas ${Math.round(r.bottom)} > ${Math.round(limit)})`,
        );
      }
    }
    return { limit: Math.round(limit), lastBottom: Math.round(lastBottom), hidden };
  });
}

test.describe('Barre d’onglets : rien de caché en bas de page', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'géométrie identique, contrôlée une fois',
  );
  test.describe.configure({ timeout: 240_000 });

  for (const size of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
  ]) {
    test(`toutes les pages, ${size.width} × ${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto(`${BASE}/onboarding`);
      await waitForApp(page);
      await clickDemoAndWaitForReload(page);
      await waitForApp(page);
      for (const path of ROUTES) {
        await page.goto(`${BASE}${path}`);
        await waitForApp(page);
        const c = await measure(page);
        expect.soft(c.hidden, `${path} : éléments sous la barre`).toEqual([]);
        expect.soft(c.lastBottom, `${path} : dernier élément`).toBeLessThanOrEqual(c.limit);
      }
    });
  }

  test('onglets principaux avec le bandeau « Séance en cours », 320 × 568', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(`${BASE}/onboarding`);
    await waitForApp(page);
    await clickDemoAndWaitForReload(page);
    await waitForApp(page);
    await page.getByRole('button', { name: 'Commencer la séance' }).first().click();
    await page.waitForURL(/\/seances/);
    await waitForApp(page);
    // Séance réellement démarrée (exercices affichés) avant de changer d'onglet.
    await expect(page.getByRole('button', { name: '+ Série' }).first()).toBeVisible();
    // Navigation dans l'app (onglets) : la séance reste en mémoire, comme pour l'utilisateur.
    const tabs = await page
      .locator('nav[aria-label="Navigation principale"] a')
      .evaluateAll((links) => links.map((a) => a.getAttribute('href') ?? ''));
    expect(tabs.length).toBeGreaterThanOrEqual(5);
    for (const path of tabs.filter((h) => h !== '/seances')) {
      await page.locator(`nav[aria-label="Navigation principale"] a[href="${path}"]`).click();
      await page.waitForURL(`${BASE}${path}`);
      await page.waitForTimeout(600);
      await expect(page.locator('.k-session-banner a')).toBeVisible();
      const c = await measure(page);
      expect.soft(c.hidden, `${path} : éléments sous le bandeau`).toEqual([]);
      expect.soft(c.lastBottom, `${path} : dernier élément`).toBeLessThanOrEqual(c.limit);
    }
  });

  test('séance en cours avec le minuteur de repos, 320 × 568', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(`${BASE}/onboarding`);
    await waitForApp(page);
    await clickDemoAndWaitForReload(page);
    await waitForApp(page);
    await page.getByRole('button', { name: 'Commencer la séance' }).first().click();
    await page.waitForURL(/\/seances/);
    await waitForApp(page);
    // Une série enregistrée lance le minuteur de repos (capsule flottante au-dessus de la barre).
    await page.getByRole('button', { name: '+ Série' }).first().click();
    const c = await measure(page);
    expect.soft(c.hidden, '/seances (séance en cours) : éléments masqués').toEqual([]);
    expect.soft(c.lastBottom, '/seances : dernier élément').toBeLessThanOrEqual(c.limit);
    // Notification et « Série supprimée · Annuler » au-dessus du minuteur, jamais dessus
    // (ils masquaient −15 / +15 / Passer).
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('kinetic:notify', {
          detail: { kind: 'info', message: 'Notification de test', duration: 10_000 },
        }),
      );
      const root = document.querySelector('[x-data="seances"]') as HTMLElement;
      const data = (window as any).Alpine.$data(root);
      data.undoSet = { scope: 'current', sessionId: '', exerciseId: '', set: {} };
    });
    const capsule = page.locator('.k-rest-capsule');
    await expect(capsule).toBeVisible();
    const toast = page.locator('.k-toast-stack > *').filter({ hasText: 'Notification de test' });
    await expect(toast).toBeVisible();
    const undo = page.locator('.k-undo-bar');
    await expect(undo).toBeVisible();
    const cap = await capsule.boundingBox();
    for (const [name, other] of [
      ['notification', toast],
      ['« Série supprimée »', undo],
    ] as const) {
      const r = await other.boundingBox();
      expect.soft(r!.y + r!.height, `${name} posée sur le minuteur`).toBeLessThanOrEqual(cap!.y);
      expect.soft(r!.y, `${name} hors de l'écran`).toBeGreaterThanOrEqual(0);
    }

    // Les boutons de fin de séance restent atteignables tout en bas.
    const save = page.getByRole('button', { name: 'Sauver' });
    const box = await save.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(c.limit);
  });
});
