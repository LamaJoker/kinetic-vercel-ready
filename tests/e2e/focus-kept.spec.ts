/**
 * Un champ touché dès l'arrivée sur une page garde le focus : le routeur, qui place le
 * focus sur la nouvelle page quand le téléphone a un moment libre, le lui prenait. Le
 * clavier se fermait et le poids tapé était perdu.
 */
import { expect, test } from '@playwright/test';

test('champ touché dès l’arrivée : le focus et la frappe sont gardés', async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
    localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
    // Téléphone occupé : le moment libre n'arrive qu'après 1,5 s.
    window.requestIdleCallback = (cb) =>
      window.setTimeout(() => cb({ didTimeout: true, timeRemaining: () => 0 }), 1500);
  });
  let settled = false;
  await page.exposeFunction('pageSettled', () => void (settled = true));
  await page.addInitScript(() => {
    window.addEventListener('k-page-settled', () =>
      (window as unknown as { pageSettled: () => void }).pageSettled(),
    );
  });
  await page.goto('/bodyweight?saisie=1');
  const field = page.locator('#f-bodyweight-1');
  await field.click();
  expect(settled).toBe(false); // le champ est bien touché avant le moment libre
  await expect.poll(() => settled).toBe(true);
  await expect(field).toBeFocused();
  await page.keyboard.type('81.4');
  await expect(field).toHaveValue('81.4');
  await expect(page.getByRole('button', { name: 'Enregistrer', exact: true })).toBeEnabled();
});

test('sans champ touché : le focus passe à la nouvelle page (lecteur d’écran)', async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
  });
  await page.goto('/bodyweight');
  await expect(page.locator('#app-outlet')).toBeFocused();
});
