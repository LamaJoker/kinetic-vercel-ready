/**
 * tests/e2e/import-strong.spec.ts — import d'un export Strong (v9.74.0) : les exercices
 * connus sont rattachés à ceux de Kinetic (« Bench Press (Barbell) » → Développé couché).
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 90_000 });

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(700);
}

const CSV = [
  'Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,Workout Duration,RPE',
  '"2026-11-02 18:30:00","Push Strong","Bench Press (Barbell)",1,70,8,,,"","",1h,8',
  '"2026-11-02 18:30:00","Push Strong","Bench Press (Barbell)",2,70,8,,,"","",1h,8',
  '"2026-11-02 18:30:00","Push Strong","Lateral Raise (Dumbbell)",1,10,12,,,"","",1h,8',
  '"2026-11-02 18:30:00","Push Strong","Weird Machine Thing",1,30,12,,,"","",1h,8',
].join('\n');

test('import Strong : séance ajoutée, exercices connus rattachés, inconnu créé', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.addInitScript(() => {
    try {
      localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
    } catch {
      /* noop */
    }
  });
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  await waitForApp(page);
  await page.goto(`${BASE}/profile?vue=donnees`);
  await waitForApp(page);

  await page.locator('input[type="file"][accept*=".csv"]').setInputFiles({
    name: 'strong.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(CSV, 'utf8'),
  });
  const report = page.locator('.k-card', { hasText: 'Import depuis Strong' });
  await expect(report).toBeVisible();
  await expect(report).toContainText('1 séance ajoutée');
  await expect(report).toContainText('1 exercice créé');
  await expect(report).toContainText('2 exercices reconnus et rattachés à ceux de Kinetic');
  expect(errors).toEqual([]);
});
