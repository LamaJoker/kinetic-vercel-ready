/**
 * Connexion par le code du mail (iPhone, Kinetic sur l'écran d'accueil : le lien
 * s'ouvre dans Safari, dont la session n'est pas celle de l'app installée).
 * Faux Supabase (support/fake-supabase.ts) et CSP de production.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { existsSync } from 'node:fs';
import { APP_ORIGIN, DIST_DIR, FakeFriendsBackend } from './support/fake-supabase';
import { isIgnorablePageError } from './support/demo';

test.skip(
  !existsSync(`${DIST_DIR}/index.html`),
  'Build absent : lancer pnpm build:e2e (il produit aussi apps/web/dist-e2e-friends).',
);
test.use({ serviceWorkers: 'block' });

async function openLogin(page: Page, be: FakeFriendsBackend): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => {
    if (!isIgnorablePageError(err.message)) errors.push(err.message);
  });
  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error' && /Content Security Policy|Alpine|is not defined/i.test(text))
      errors.push(text);
  });
  await be.attach(page);
  await page.addInitScript(() => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
    localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
  });
  await page.goto(`${APP_ORIGIN}/login`);
  await page.getByRole('button', { name: 'Continuer avec un e-mail' }).click();
  await page.getByLabel('Adresse e-mail').fill('Alice@Example.test');
  await page.getByRole('button', { name: 'Recevoir un lien de connexion' }).click();
  await expect(page.getByText('Lien envoyé !')).toBeVisible();
  return errors;
}

test('code du mail : un mauvais code est refusé, le bon connecte sans quitter l’app', async ({
  page,
}) => {
  const be = new FakeFriendsBackend();
  const errors = await openLogin(page, be);
  expect(be.otpRequests).toEqual(['alice@example.test']);

  const form = page.getByTestId('email-code');
  await form.getByLabel('Code reçu par mail').fill('654321');
  await form.getByRole('button', { name: 'Se connecter avec le code' }).click();
  await expect(page.getByText('Code incorrect ou expiré', { exact: false })).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);

  await form.getByLabel('Code reçu par mail').fill('123 456');
  await form.getByRole('button', { name: 'Se connecter avec le code' }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('kinetic-auth')))
    .toContain('alice@example.test');
  expect(errors).toEqual([]);
});

test('« Changer d’adresse » revient au formulaire ; écran du code accessible', async ({ page }) => {
  const be = new FakeFriendsBackend();
  const errors = await openLogin(page, be);
  await page.waitForTimeout(500);
  const results = await new AxeBuilder({ page })
    .include('#app-outlet')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map((v) => v.id);
  expect(serious).toEqual([]);

  await page.getByRole('button', { name: 'Changer d’adresse ou renvoyer' }).click();
  await expect(page.getByTestId('email-code')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Recevoir un lien de connexion' })).toBeVisible();
  expect(errors).toEqual([]);
});
