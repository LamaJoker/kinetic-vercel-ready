/**
 * tests/e2e/permissions.spec.ts — autorisations refusées ou accordées, de bout en bout (P4).
 *
 * Sur le site, la seule autorisation demandée est celle des notifications (onboarding).
 * Le navigateur est simulé (aucune vraie fenêtre système) pour couvrir les trois cas :
 *   1. accordée : « Activé », le profil se crée ;
 *   2. refusée : « Bloqué », rien ne casse, le profil se crée quand même ;
 *   3. déjà bloquée avant : aucune demande, bouton « Bloqué » inactif.
 * L'appareil photo (scan) n'est jamais demandé sur le site : le bouton n'existe pas.
 * Les autorisations natives (appareil photo, notifications Android, Santé) sont testées en
 * unitaire (barcode-camera, reminders, profile-health, health-ui).
 */
import { test, expect, type Page } from '@playwright/test';
import { isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');

/** Remplace l'API Notification : état initial et réponse à la demande. */
async function fakeNotifications(
  page: Page,
  initial: NotificationPermission,
  answer: NotificationPermission,
): Promise<void> {
  await page.addInitScript(
    ([init, ans]) => {
      let state = init as NotificationPermission;
      const w = window as unknown as { __notifAsks: number };
      w.__notifAsks = 0;
      class FakeNotification {
        static get permission(): NotificationPermission {
          return state;
        }
        static requestPermission(): Promise<NotificationPermission> {
          w.__notifAsks++;
          state = ans as NotificationPermission;
          return Promise.resolve(state);
        }
      }
      Object.defineProperty(window, 'Notification', {
        value: FakeNotification,
        configurable: true,
      });
    },
    [initial, answer],
  );
}

async function openOnboarding(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  await page.goto(`${BASE}/onboarding`);
  await expect(page.getByRole('button', { name: 'Créer mon profil' })).toBeVisible();
  return errors;
}

async function asks(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __notifAsks: number }).__notifAsks);
}

async function createProfile(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Créer mon profil' }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Commencer la séance' })).toBeVisible();
}

test.describe('Notifications (site)', () => {
  test('accordées : « Activé », profil créé', async ({ page }) => {
    await fakeNotifications(page, 'default', 'granted');
    const errors = await openOnboarding(page);
    await page.getByRole('button', { name: 'Activer', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Activé', exact: true })).toBeDisabled();
    expect(await asks(page)).toBe(1);
    await createProfile(page);
    expect(errors).toEqual([]);
  });

  test('refusées : « Bloqué », rien ne casse, profil créé quand même', async ({ page }) => {
    await fakeNotifications(page, 'default', 'denied');
    const errors = await openOnboarding(page);
    await page.getByRole('button', { name: 'Activer', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Bloqué', exact: true })).toBeDisabled();
    expect(await asks(page)).toBe(1);
    await createProfile(page);
    expect(errors).toEqual([]);
  });

  test('déjà bloquées : aucune demande, bouton « Bloqué » inactif', async ({ page }) => {
    await fakeNotifications(page, 'denied', 'denied');
    const errors = await openOnboarding(page);
    await expect(page.getByRole('button', { name: 'Bloqué', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Bloqué', exact: true }).click({ force: true });
    expect(await asks(page)).toBe(0);
    await createProfile(page);
    expect(errors).toEqual([]);
  });
});
