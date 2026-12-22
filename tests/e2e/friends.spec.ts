/**
 * tests/e2e/friends.spec.ts — Amis, dans le build E2E (sans Supabase : mode invité).
 *
 * Sans compte, la page Amis explique qu'il faut se connecter et n'appelle rien ;
 * une invitation reçue par lien est gardée pour après la connexion ; le Profil mène
 * aux Amis. Les écrans connectés sont rejoués dans tests/e2e/friends-connected.spec.ts
 * (build dist-e2e-friends, faux Supabase intercepté).
 */
import { test, expect, type Page } from '@playwright/test';
import { isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

async function open(page: Page, path: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (err) => {
    if (!isIgnorablePageError(err.message)) errors.push(err.message);
  });
  page.on('console', (msg) => {
    if (/Alpine|CSP|is not defined/i.test(msg.text()) && msg.type() !== 'log')
      errors.push(msg.text());
  });
  page.on('request', (req) => {
    if (/supabase\.co/.test(req.url())) errors.push(`appel réseau inattendu : ${req.url()}`);
  });
  await page.addInitScript(() => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
  });
  await page.goto(`${BASE}${path}`);
  await page.waitForFunction(
    () => typeof (window as unknown as { Alpine?: unknown }).Alpine !== 'undefined',
  );
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  return errors;
}

test.describe('Amis (invité)', () => {
  test('écran « compte requis », invitation gardée, lien retiré de l’adresse', async ({ page }) => {
    const errors = await open(page, '/amis?invite=abcd-2345');
    const guest = page.getByTestId('friends-guest');
    await expect(guest).toBeVisible();
    await expect(guest.getByRole('heading', { name: 'Un compte est nécessaire' })).toBeVisible();
    await expect(guest.getByText('Une invitation t’attend')).toBeVisible();
    await expect(guest.getByRole('link', { name: 'Se connecter' })).toHaveAttribute(
      'href',
      '/login',
    );
    await expect(page).toHaveURL(`${BASE}/amis`);
    const stored = await page.evaluate(() => localStorage.getItem('kinetic:friends:invite'));
    expect(stored).toContain('ABCD2345');
    await expect(page.getByTestId('friends-setup')).toBeHidden();
    await expect(page.getByTestId('friends-ready')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('profil d’un ami sans compte : connexion demandée', async ({ page }) => {
    const errors = await open(page, '/ami?id=22222222-2222-2222-2222-222222222222');
    await expect(page.getByText('Connecte-toi pour voir le profil de tes amis.')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('Profil › Amis et partage mène à la page Amis', async ({ page }) => {
    const errors = await open(page, '/profile');
    const section = page.getByTestId('profile-friends');
    await expect(section.getByText('Nécessite un compte connecté')).toBeVisible();
    await section.getByRole('link', { name: /Amis/ }).click();
    await expect(page).toHaveURL(`${BASE}/amis`);
    await expect(page.getByTestId('friends-guest')).toBeVisible();
    expect(errors).toEqual([]);
  });
});
