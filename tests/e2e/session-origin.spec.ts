/**
 * tests/e2e/session-origin.spec.ts — séance d'origine d'un exercice.
 *
 * Avec la démo, les mollets (« Mollets debout ») sont faits en « Legs A » et en « Legs B » :
 * /progression › Force les sépare par séance (segments, deux courbes, filtre
 * mémorisé) ; un record de /records mène à sa séance dans l'historique de
 * /seances (dépliée) ; un lien vers une séance inconnue ne casse rien.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = 'http://localhost:3000';

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(700);
}

/** Démo chargée ; erreurs de page et d'Alpine (CSP) relevées. */
async function loadDemo(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    // WebKit signale ainsi une requête annulée par une navigation (catalogue d'exercices
    // préchargé, puis rechargement de la page) ; même filtre que coach-adapt.spec.ts.
    if (!/due to access control checks/.test(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  // La démo écrite, l'app recharge la page (`location.replace('/')`, après fermeture des
  // bases) : attendre ce chargement, sinon le `goto` suivant peut être interrompu par lui
  // (vu sous WebKit).
  await Promise.all([
    page.waitForEvent('load', { timeout: 15_000 }),
    page.getByRole('button', { name: 'Voir la démo' }).click(),
  ]);
  await page.waitForURL(`${BASE}/`, { timeout: 15_000 });
  return errors;
}

test.describe('Séance d’origine', () => {
  test.describe.configure({ timeout: 60_000 });

  test('/progression › Force : mollets séparés entre Legs A et Legs B, filtre mémorisé', async ({
    page,
  }) => {
    const errors = await loadDemo(page);
    await page.goto(`${BASE}/progression`);
    await waitForApp(page);
    const select = page.locator('#f-progression-1');
    const calves = await select
      .locator('option', { hasText: /Mollets debout/ })
      .first()
      .innerText();
    await select.selectOption({ label: calves.trim() });
    const segments = page.getByRole('group', { name: 'Filtrer par séance' });
    await expect(segments).toBeVisible();
    await expect(segments.getByRole('button', { name: 'Toutes' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // « Toutes » : une courbe par séance, légende et chiffres globaux.
    await expect(page.getByText('Charge max estimée · Toutes les séances')).toBeVisible();
    await expect(
      page.getByRole('img', { name: /Courbe e1RM : Legs [AB], Legs [AB]/ }),
    ).toBeVisible();
    // Pastilles de la légende : boutons à bascule, comme les segments.
    await expect(page.getByRole('button', { name: 'Legs B', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    await segments.getByRole('button', { name: /^Legs B · \d+$/ }).click();
    await expect(page.getByText('Charge max estimée · Legs B')).toBeVisible();
    await expect(page.getByRole('img', { name: 'Courbe e1RM', exact: true })).toBeVisible();
    // Dernières séances : toutes en Legs B, chacune un lien vers sa séance.
    const recent = page.locator('a[href^="/seances?seance="]').filter({ hasText: 'Legs B' });
    await expect(recent.first()).toBeVisible();
    expect(await recent.count()).toBeGreaterThanOrEqual(2);

    // Choix relu au retour sur la page.
    await page.reload();
    await waitForApp(page);
    await select.selectOption({ label: calves.trim() });
    await expect(
      page
        .getByRole('group', { name: 'Filtrer par séance' })
        .getByRole('button', { name: /^Legs B/ }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(errors).toEqual([]);
  });

  test('/records : un record mène à sa séance, dépliée dans l’historique', async ({ page }) => {
    const errors = await loadDemo(page);
    // Plus petit écran (iPhone SE 1re gén.) : la séance et la date restent entières.
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${BASE}/records`);
    await waitForApp(page);
    const record = page
      .locator('a[href^="/seances?seance="]')
      .filter({ hasText: /Legs A · / })
      .first();
    await expect(record).toBeVisible();
    // Séance lisible en entier (2 lignes au plus, pas coupée par « … »).
    const detail = record.locator('p', { hasText: /Legs A · / });
    expect(
      await detail.evaluate(
        (el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1,
      ),
    ).toBe(true);
    const href = (await record.getAttribute('href'))!;
    const id = decodeURIComponent(href.split('seance=')[1]!);
    await record.click();
    await page.waitForURL(`${BASE}/seances`, { timeout: 10_000 });
    const item = page.locator(`[id="history-${id}"]`);
    await expect(item).toBeVisible();
    await expect(item.locator('button[aria-expanded]').first()).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(errors).toEqual([]);
  });

  test('lien vers une séance inconnue : simple avis, page intacte', async ({ page }) => {
    const errors = await loadDemo(page);
    await page.goto(`${BASE}/seances?seance=inconnu`);
    await waitForApp(page);
    await expect(page.getByLabel('Notifications').getByText('Séance introuvable')).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    expect(errors).toEqual([]);
  });
});
