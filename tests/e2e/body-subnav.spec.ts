/**
 * tests/e2e/body-subnav.spec.ts — onglet « Corps » : Poids | Mensurations | Photos.
 *
 * Avec la démo (estimation de masse grasse déjà calculée, objectif 76 kg) :
 *   1. depuis l'onglet Corps (/bodyweight), un toucher ouvre les Mensurations et
 *      un autre ramène au Poids ; l'onglet Corps reste actif dans la barre du bas ;
 *   2. la carte masse grasse (une ligne sur Poids) garde un lien vers les mensurations ;
 *   3. un objectif de 15 kg est refusé avec un message clair ;
 *   4. accessibilité (axe, contrastes compris) des deux pages.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');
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

/** Démo chargée puis onglet « Corps » touché ; erreurs de page / CSP collectées. */
async function openDemoBody(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  // Bandeau « Installer l'app » masqué : il recouvrirait le bas de page (liens à toucher).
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
  await tabBar(page).getByRole('link', { name: 'Corps' }).click();
  await page.waitForURL(`${BASE}/bodyweight`);
  await expect(page.getByRole('heading', { level: 1, name: 'Poids corporel' })).toBeVisible();
  // Le routeur place le focus sur la page en temps libre (requestIdleCallback, ≤ 300 ms) :
  // on l'attend, sinon il peut sortir d'un champ en cours de saisie (« change » prématuré).
  await expect(page.locator('#app-outlet')).toBeFocused();
  return errors;
}

const tabBar = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });
const bodyNav = (page: Page) => page.getByRole('navigation', { name: 'Corps' });

async function expectNoSeriousAxe(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .include('#app-outlet')
    .analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3)}`);
  expect(serious).toEqual([]);
}

test.describe('Onglet Corps : Poids | Mensurations', () => {
  test('un toucher vers les mensurations, un toucher retour au poids, Corps reste actif', async ({
    page,
  }) => {
    const errors = await openDemoBody(page);
    const corps = tabBar(page).getByRole('link', { name: 'Corps' });

    // Sur Poids : segment actif, cibles d'au moins 44 px
    await expect(bodyNav(page).getByRole('link', { name: 'Poids' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const mens = bodyNav(page).getByRole('link', { name: 'Mensurations' });
    await expect(mens).not.toHaveAttribute('aria-current', /.+/);
    expect((await mens.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(corps).toHaveAttribute('aria-current', 'page');

    // Un toucher : Mensurations (routeur interne, pas de rechargement)
    await page.evaluate(() => ((window as unknown as { __kStay: number }).__kStay = 1));
    await mens.click();
    await page.waitForURL(`${BASE}/mensurations`);
    await expect(page.getByRole('heading', { level: 1, name: 'Mensurations' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __kStay?: number }).__kStay)).toBe(1);
    await expect(bodyNav(page).getByRole('link', { name: 'Mensurations' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(corps).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#app-outlet a.k-back')).toHaveCount(0);

    // Un toucher : retour au Poids
    await bodyNav(page).getByRole('link', { name: 'Poids' }).click();
    await page.waitForURL(`${BASE}/bodyweight`);
    await expect(page.getByRole('heading', { level: 1, name: 'Poids corporel' })).toBeVisible();
    await expect(corps).toHaveAttribute('aria-current', 'page');

    // La carte masse grasse compacte (estimation de la démo) mène au détail, dans Mensurations
    await expect(page.getByText(/^\d+,\d\s% estimés le .+ \(US Navy\)$/)).toBeVisible();
    const fromCard = page.getByRole('link', { name: 'Voir le détail' });
    await fromCard.scrollIntoViewIfNeeded();
    await expect(fromCard).toBeVisible();
    await fromCard.click();
    await page.waitForURL(`${BASE}/mensurations`);

    expect(errors).toEqual([]);
  });

  test('segment Photos : /photos, l’onglet Corps reste actif, retour en un toucher', async ({
    page,
  }) => {
    const errors = await openDemoBody(page);
    const corps = tabBar(page).getByRole('link', { name: 'Corps' });
    const photos = bodyNav(page).getByRole('link', { name: 'Photos' });
    expect((await photos.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // Les trois segments tiennent dans la largeur (iPhone 390 px) : rien ne déborde.
    const nav = (await bodyNav(page).boundingBox())!;
    expect(nav.x + nav.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    const overflow = await bodyNav(page)
      .locator('a')
      .evaluateAll((as) => as.filter((a) => a.scrollWidth > a.clientWidth).length);
    expect(overflow).toBe(0);
    await photos.click();
    await page.waitForURL(`${BASE}/photos`);
    await expect(page.getByRole('heading', { level: 1, name: 'Photos de progrès' })).toBeVisible();
    await expect(bodyNav(page).getByRole('link', { name: 'Photos' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(corps).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#app-outlet a.k-back')).toHaveCount(0);
    await expectNoSeriousAxe(page);

    // Depuis les Mensurations : la carte « Photos de progrès » mène aussi à /photos.
    await bodyNav(page).getByRole('link', { name: 'Mensurations' }).click();
    await page.waitForURL(`${BASE}/mensurations`);
    const card = page.getByRole('link', { name: /^Voir et comparer/ });
    await card.scrollIntoViewIfNeeded();
    await expect(card).toContainText(/\d+ photos?|Aucune photo/);
    // Démo : pas d'anciennes photos de mensurations → pas de repli « Anciennes photos ».
    await expect(page.getByText(/^Anciennes photos/)).toBeHidden();
    await card.click();
    await page.waitForURL(`${BASE}/photos`);
    await expect(corps).toHaveAttribute('aria-current', 'page');
    expect(errors).toEqual([]);
  });

  test('depuis le Profil : Photos s’ouvre dans l’onglet Corps, l’onglet Profil y ramène', async ({
    page,
  }) => {
    const errors = await openDemoBody(page);
    const profil = tabBar(page).getByRole('link', { name: 'Profil' });
    await profil.click();
    await page.waitForURL(`${BASE}/profile`);
    const link = page.locator('#app-outlet a[href="/photos"]');
    await link.click();
    await page.waitForURL(`${BASE}/photos`);
    // Changement d'onglet (fondu, cf. navDirection) : Corps allumé, retour = onglet Profil.
    await expect(tabBar(page).getByRole('link', { name: 'Corps' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await profil.click();
    await page.waitForURL(`${BASE}/profile`);
    expect(errors).toEqual([]);
  });

  test('objectif de 15 kg refusé avec un message clair', async ({ page }) => {
    const errors = await openDemoBody(page);
    const goal = page.locator('#f-bodyweight-3');
    await page.getByRole('button', { name: '+ Pesée' }).click();
    await page.locator('#f-bodyweight-1').fill('72.4');
    const alert = page.locator('#bw-goal-error');
    // Pendant la frappe (« 7 » avant « 72 »), pas d'erreur ni de bouton qui clignote
    await goal.fill('7');
    await expect(alert).toBeHidden();
    await expect(page.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
    // Fin de saisie (sortie du champ) : l'erreur s'affiche
    await goal.fill('15');
    await goal.press('Tab');
    await expect(alert).toBeVisible();
    await expect(alert).toHaveText('Objectif peu plausible : 15 kg. Vérifie la valeur.');
    await expect(goal).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
    // Le récapitulatif n'affiche pas une distance absurde
    await expect(page.getByText('Peu plausible : à corriger dans Nouvelle pesée')).toBeVisible();
    await expect(page.getByText(/^Encore /)).toBeHidden();

    await goal.fill('70');
    await expect(alert).toBeHidden();
    await expect(goal).toHaveAttribute('aria-invalid', 'false');
    await expect(page.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
    expect(errors).toEqual([]);
  });

  test('objectif de 15 kg déjà enregistré : signalé, la pesée reste possible', async ({ page }) => {
    const errors = await openDemoBody(page);
    // Cas de l'utilisateur : objectif aberrant enregistré avant le garde-fou.
    await page.evaluate(
      () =>
        new Promise<void>((done, fail) => {
          const req = indexedDB.open('kinetic-guest');
          req.onerror = () => fail(req.error);
          req.onsuccess = () => {
            const tx = req.result.transaction('kv', 'readwrite');
            tx.objectStore('kv').put(15, 'kinetic:bodyweight:goal');
            tx.oncomplete = () => done();
            tx.onerror = () => fail(tx.error);
          };
        }),
    );
    await page.reload();
    await waitForApp(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Poids corporel' })).toBeVisible();
    await expect(page.getByText('Peu plausible : à corriger dans Nouvelle pesée')).toBeVisible();
    await expect(page.getByText(/^Encore /)).toBeHidden();
    await expect(page.locator('#bw-goal-error')).toHaveText(
      'Objectif peu plausible : 15 kg. Vérifie la valeur.',
    );
    await expectNoSeriousAxe(page);
    // La pesée n'est pas bloquée par l'ancien objectif
    await page.locator('#f-bodyweight-1').fill('72.2');
    await expect(page.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
    expect(errors).toEqual([]);
  });

  test('accessibilité des deux pages (axe)', async ({ page }) => {
    await openDemoBody(page);
    await expectNoSeriousAxe(page);
    await bodyNav(page).getByRole('link', { name: 'Mensurations' }).click();
    await page.waitForURL(`${BASE}/mensurations`);
    await page.waitForTimeout(500);
    await expectNoSeriousAxe(page);
  });
});
