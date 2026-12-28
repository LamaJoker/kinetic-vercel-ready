/**
 * tests/e2e/mensurations-history.spec.ts — historique détaillé des mensurations.
 *
 * Avec la démo (5 dates de mensurations, pesées tous les 2 jours) :
 *   1. une date se déplie : toutes les mesures du jour, écart avec la précédente,
 *      poids et masse grasse de la pesée du jour ; Modifier / Supprimer derrière « Modifier » ;
 *   2. plus de limite silencieuse : 30 dates puis « Tout afficher (N) » ;
 *   3. l'historique de la mesure active suit le choix de la mesure ;
 *   4. accessibilité (axe, contrastes compris) en sombre et en clair ;
 *   5. saisie rapide (tuile → courbe, « Reprendre mes dernières valeurs », − / +),
 *      comparaison de deux dates.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';
import { missingRoom } from './support/room';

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

/** Démo chargée, page Mensurations ouverte ; erreurs de page / CSP collectées. */
async function openDemoMensurations(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/mensurations`);
  await waitForApp(page);
  return errors;
}

/** Jour LOCAL du navigateur décalé de `offset` jours (« AAAA-MM-JJ »). */
async function localDay(page: Page, offset: number): Promise<string> {
  return page.evaluate((o) => {
    const d = new Date();
    d.setDate(d.getDate() + o);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }, offset);
}

/** axe (WCAG 2.1 A/AA, contrastes compris) sans violation critique ni sérieuse. */
async function expectNoSeriousAxe(page: Page, selectors: string[]): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  for (const sel of selectors) builder = builder.include(sel);
  const results = await builder.analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map(
      (v) =>
        `${v.id}: ${v.nodes
          .map((n) => n.target.join(' '))
          .slice(0, 3)
          .join(' | ')}`,
    );
  expect(serious).toEqual([]);
}

const days = (page: Page) => page.locator('ul.k-list > li');
const toggleOf = (page: Page, i: number) => days(page).nth(i).locator('button[aria-expanded]');
const metricHistory = (page: Page) => page.locator('ol[data-metric-history] > li');

test.describe('Mensurations : historique détaillé', () => {
  test('déplier une date : toutes les mesures, écarts, poids et masse grasse du jour', async ({
    page,
  }) => {
    const errors = await openDemoMensurations(page);
    await expect(days(page)).toHaveCount(5);
    const toggle = toggleOf(page, 0);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const panelId = await toggle.getAttribute('aria-controls');
    const panel = page.locator(`[id="${panelId}"]`);
    await expect(panel).toBeHidden();

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(panel).toBeVisible();
    for (const label of [
      'Cou',
      'Épaules',
      'Poitrine',
      'Taille',
      'Hanches',
      'Bras gauche',
      'Bras droit',
      'Cuisse gauche',
      'Cuisse droite',
      'Poids',
      'Masse grasse',
    ]) {
      await expect(panel.locator('dt', { hasText: new RegExp(`^${label}$`) })).toBeVisible();
    }
    // Démo : taille 82,8 → 82,2 ; poitrine 102,2 → 102,6 (dernières 2 dates).
    const waist = panel.locator('dt', { hasText: /^Taille$/ }).locator('..');
    await expect(waist).toContainText('82,2 cm');
    await expect(waist).toContainText('−0,6 cm');
    // L'écart dit à quoi il se compare : la date précédente de la zone (« depuis le … »).
    await expect(waist).toContainText(/−0,6\scm depuis le \d{1,2} \S+/);
    // Déplié : le résumé tronqué disparaît (les tuiles donnent déjà toutes les valeurs).
    await expect(toggle.locator('span.tabular-nums.truncate')).toBeHidden();
    const chest = panel.locator('dt', { hasText: /^Poitrine$/ }).locator('..');
    await expect(chest).toContainText('+0,4 cm');
    await expect(panel.locator('dt', { hasText: /^Poids$/ }).locator('..')).toContainText(
      /\d+(,\d)?\skg/,
    );
    // Modifier / Supprimer derrière « Modifier » (comme Poids) : le résumé garde la largeur.
    await expect(
      days(page)
        .nth(0)
        .getByRole('button', { name: /^Modifier les mesures du / }),
    ).toBeHidden();
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    await expect(
      days(page)
        .nth(0)
        .getByRole('button', { name: /^Modifier les mesures du / }),
    ).toBeVisible();
    await expect(
      days(page)
        .nth(0)
        .getByRole('button', { name: /^Supprimer les mesures du / }),
    ).toBeVisible();

    // La plus ancienne : première mesure de chaque zone.
    await toggleOf(page, 4).click();
    await expect(days(page).nth(4).getByText('1re mesure').first()).toBeVisible();
    // Repli au clavier.
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(panel).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('historique de la mesure active : complet, suit le choix de la mesure', async ({ page }) => {
    const errors = await openDemoMensurations(page);
    await expect(page.getByRole('heading', { name: 'Historique · Poitrine' })).toBeVisible();
    await expect(metricHistory(page).first()).toBeHidden();
    await page.getByRole('heading', { name: /^Historique · / }).click(); // replié sous la courbe
    await expect(metricHistory(page).first()).toBeVisible();
    await expect(metricHistory(page)).toHaveCount(5);
    await expect(metricHistory(page).first()).toContainText('102,6 cm');
    await expect(metricHistory(page).first()).toContainText('+0,4 cm · +1,6 cm depuis le début');
    await expect(
      page.getByText('Écart avec la valeur précédente, puis depuis la première.'),
    ).toBeVisible();
    await expect(metricHistory(page).last()).toContainText('101 cm');
    await expect(metricHistory(page).last()).toContainText('Première mesure');

    await page
      .getByRole('button', { name: /^Taille/ })
      .first()
      .click();
    await expect(page.getByRole('heading', { name: 'Historique · Taille' })).toBeVisible();
    await expect(metricHistory(page)).toHaveCount(5);
    await expect(metricHistory(page).first()).toContainText('82,2 cm');
    await expect(metricHistory(page).first()).toContainText('−0,6 cm · −2,4 cm depuis le début');

    // Mesure jamais relevée dans la démo : état vide.
    await page.getByRole('button', { name: /^Mollet G/ }).click();
    await expect(page.getByRole('heading', { name: 'Historique · Mollet gauche' })).toBeVisible();
    await expect(metricHistory(page)).toHaveCount(0);
    await expect(page.getByText('Aucune valeur de mollet gauche enregistrée.')).toBeVisible();
    await expect(
      page.getByText('Écart avec la valeur précédente, puis depuis la première.'),
    ).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('plus de 6 dates : les 6 plus récentes, puis « Tout afficher (N) »', async ({ page }) => {
    test.setTimeout(150_000);
    const errors = await openDemoMensurations(page);
    await page.getByRole('button', { name: '+ Mesures' }).click();
    const date = page.getByLabel('Date des mesures');
    const waist = page.locator('#f-mensurations-6'); // Taille (formulaire itéré)
    const save = page.getByRole('button', { name: 'Enregistrer les mensurations' });
    // Démo : 5 dates (0, 14, 28, 42, 56 jours) ; 26 de plus → 31.
    const offsets = Array.from({ length: 27 }, (_, i) => -(i + 1)).filter((d) => d !== -14);
    for (const offset of offsets) {
      await date.fill(await localDay(page, offset));
      await waist.fill('83');
      await save.click();
      await expect(waist).toHaveValue('');
    }
    await expect(days(page)).toHaveCount(6);
    const more = page.getByRole('button', { name: 'Tout afficher (31)' });
    await expect(more).toBeVisible();
    await expect(page.getByText('31 entrées')).toBeVisible();

    // Historique d'une mesure borné lui aussi : la taille a 31 valeurs.
    await page
      .getByRole('button', { name: /^Taille/ })
      .first()
      .click();
    await expect(metricHistory(page)).toHaveCount(6);
    await page.getByRole('heading', { name: /^Historique · / }).click(); // replié sous la courbe
    const allValues = page.getByRole('button', { name: 'Toutes les valeurs (31)' });
    await expect(allValues).toBeVisible();

    // axe (contrastes compris) sur les deux boutons, en sombre puis en clair.
    for (const theme of ['dark', 'light'] as const) {
      if (theme === 'light') {
        await page.evaluate(() => localStorage.setItem('kinetic:theme-mode', 'light'));
        await page.reload();
        await waitForApp(page);
        await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');
        await page
          .getByRole('button', { name: /^Taille/ })
          .first()
          .click();
        await page.getByRole('heading', { name: /^Historique · / }).click();
      }
      await expect(more).toBeVisible();
      await expect(allValues).toBeVisible();
      await more.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await expectNoSeriousAxe(page, [
        'button.k-btn-2[x-text="showAllLabel"]',
        'button.k-btn-2[x-text="activeHistoryAllLabel"]',
      ]);
    }

    await more.click();
    await expect(days(page)).toHaveCount(31);
    await expect(more).toBeHidden();
    // La plus ancienne (démo, il y a 56 jours) est maintenant listée.
    await toggleOf(page, 30).click();
    await expect(days(page).nth(30).getByText('1re mesure').first()).toBeVisible();

    await allValues.click();
    await expect(metricHistory(page)).toHaveCount(31);
    await expect(allValues).toBeHidden();
    await expect(metricHistory(page).last()).toContainText('Première mesure');
    expect(errors).toEqual([]);
  });
});

test.describe('Mensurations : saisie rapide, comparaison', () => {
  test('toucher la tuile Taille amène sa courbe à l’écran, et le choix est retenu', async ({
    page,
  }) => {
    const errors = await openDemoMensurations(page);
    const tile = page.getByRole('button', { name: /^Taille/ }).first();
    // Défilement de script (pas un geste) : la remise en haut différée du routeur peut
    // encore passer après lui ; on refait la mise en place jusqu'à ce que la page soit posée.
    await expect(async () => {
      await tile.scrollIntoViewIfNeeded();
      await expect(page.locator('#mens-active-title')).not.toBeInViewport({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await tile.click();
    await expect(page.locator('#mens-active-title')).toHaveText('Taille');
    await expect(page.locator('#mens-active-title')).toBeInViewport();
    // Lisible, pas sous la barre compacte : au centre du titre, c'est bien le titre.
    await expect
      .poll(() =>
        page.locator('#mens-active-title').evaluate((h) => {
          const r = h.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !!hit && (hit === h || h.contains(hit));
        }),
      )
      .toBe(true);
    await expect(tile).toHaveAttribute('aria-pressed', 'true');
    // Écarts des tuiles : la période est dite.
    await expect(page.getByText('Écart sur 90 j')).toBeVisible();
    // Dernière mesure de la démo : aujourd'hui ; pas de rappel.
    await expect(page.getByText("Dernière mesure aujourd'hui")).toBeVisible();
    await expect(page.getByText("C'est le moment de te mesurer")).toBeHidden();
    // Réouverture : la zone retenue (préférence de l'appareil).
    await page.reload();
    await waitForApp(page);
    await expect(page.locator('#mens-active-title')).toHaveText('Taille');
    expect(errors).toEqual([]);
  });

  test('« + Mesures », « Reprendre mes dernières valeurs », − 0,5 cm, puis Enregistrer', async ({
    page,
  }) => {
    const errors = await openDemoMensurations(page);
    // Replié : la page montre les résultats, pas onze champs vides.
    await expect(page.locator('#f-mensurations-1')).toBeHidden();
    await page.getByRole('button', { name: '+ Mesures' }).click();
    const neck = page.locator('#f-mensurations-1');
    await expect(neck).toBeFocused();
    await expect(neck).toBeInViewport();

    const waist = page.locator('#f-mensurations-6');
    // Placeholder marqué « préc. » : ne se confond pas avec une saisie.
    await expect(waist).toHaveAttribute('placeholder', 'préc. 82,2');
    // Déjà tapé avant « Reprendre » : gardé.
    await neck.fill('39.5');
    await page.getByRole('button', { name: 'Reprendre mes dernières valeurs' }).click();
    await expect(neck).toHaveValue('39.5');
    await expect(waist).toHaveValue('82.2');
    // Jamais mesurés dans la démo : vides, « Optionnel ».
    const calf = page.locator('#f-mensurations-10');
    await expect(calf).toHaveValue('');
    await expect(calf).toHaveAttribute('placeholder', 'Optionnel');
    await page.getByRole('button', { name: 'Diminuer la taille de 0,5 cm' }).click();
    await expect(waist).toHaveValue('81.7');
    // Jamais mesuré, champ vide : − / + inactifs (partir de 0 n'a pas de sens).
    const calfPlus = page.getByRole('button', { name: 'Augmenter le mollet gauche de 0,5 cm' });
    await expect(calfPlus).toBeDisabled();
    await calf.fill('38');
    await expect(calfPlus).toBeEnabled();
    await calfPlus.click();
    await expect(calf).toHaveValue('38.5');
    await page.getByRole('button', { name: 'Diminuer le mollet gauche de 0,5 cm' }).click();
    await expect(calf).toHaveValue('38');
    // Saisie au dixième acceptée (step 0,1).
    await page.locator('#f-mensurations-3').fill('102.7');
    expect(
      await page
        .locator('#f-mensurations-3')
        .evaluate((el) => (el as HTMLInputElement).validity.valid),
    ).toBe(true);

    await page.getByRole('button', { name: 'Enregistrer les mensurations' }).click();
    // Démo : des mesures existent déjà aujourd'hui → confirmation, sans « .. ».
    const merge = page.getByText(/^Des mesures existent déjà le .+ Les compléter\s\?/);
    await expect(merge).toBeVisible();
    expect(await merge.textContent()).not.toContain('..');
    await page.getByRole('button', { name: 'Compléter' }).click();
    await expect(waist).toHaveValue('');
    await expect(metricHistory(page).first()).toContainText('102,7 cm');
    await toggleOf(page, 0).click();
    const panel = days(page).nth(0);
    await expect(panel.locator('dt', { hasText: /^Taille$/ }).locator('..')).toContainText(
      '81,7 cm',
    );
    expect(errors).toEqual([]);
  });

  test('la dernière mesure, « préc. 102,5 », se lit en entier dans son champ', async ({ page }) => {
    await openDemoMensurations(page);
    await page.getByRole('button', { name: '+ Mesures' }).click();
    const field = page.getByPlaceholder(/^préc\. \d{3},\d$/).first();
    await field.scrollIntoViewIfNeeded();
    const last = (await field.getAttribute('placeholder'))!;
    expect(await missingRoom(field, last, '::placeholder')).toBe(0);
    // Sur ordinateur, les flèches d'un champ numérique prennent leur place même invisibles et
    // coupaient le texte : on doit voir la même chose que dans un simple champ de texte.
    await page.mouse.move(0, 0);
    const shown = await field.screenshot({ animations: 'disabled' });
    await field.evaluate((el) => ((el as HTMLInputElement).type = 'text'));
    expect(shown.equals(await field.screenshot({ animations: 'disabled' }))).toBe(true);
  });

  test('comparer deux dates en 2 gestes : zone par zone, puis le poids', async ({ page }) => {
    const errors = await openDemoMensurations(page);
    const compare = page.locator('dl[data-compare]');
    await expect(compare).toBeHidden();
    await page.getByRole('heading', { name: 'Comparer deux dates' }).click();
    await compare.scrollIntoViewIfNeeded();
    const from = page.locator('#f-mens-cmp-from'); // « Avant »
    const to = page.locator('#f-mens-cmp-to'); // « Après »
    // Par défaut : il y a ~30 jours (démo : 28 j) → dernière mesure.
    await expect(to).toHaveValue(await localDay(page, 0));
    await expect(from).toHaveValue(await localDay(page, -28));
    const waist = compare.locator('dt', { hasText: /^Taille$/ }).locator('..');
    await expect(waist).toContainText(/→ 82,2\scm/);
    await expect(waist).toContainText(/\d+,\d → 82,2\scm\s*[−+]\d+,\d\scm/);
    await expect(compare.locator('dt', { hasText: /^Poids$/ }).locator('..')).toContainText(
      /\d+(,\d)? → \d+(,\d)?\skg/,
    );
    // Geste 1 et 2 : ouvrir « Avant », choisir la première mesure (il y a 56 jours).
    await from.selectOption(await localDay(page, -56));
    await expect(waist).toContainText('−2,4 cm');
    expect(errors).toEqual([]);
  });
});

test.describe('Mensurations : accessibilité de l’historique', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`axe sans violation grave, contrastes compris (${theme})`, async ({ page }) => {
      await openDemoMensurations(page);
      await page.evaluate((t) => localStorage.setItem('kinetic:theme-mode', t), theme);
      await page.reload();
      await waitForApp(page);
      await expect(page.locator('html')).toHaveAttribute('data-mode', theme);
      await toggleOf(page, 0).click();
      await toggleOf(page, 1).click();
      await expect(metricHistory(page)).toHaveCount(5);
      await expectNoSeriousAxe(page, ['section[aria-labelledby="mens-active-title"]', 'ul.k-list']);
      // Comparer (menus de dates), guide « Comment mesurer » ouvert, − / + du formulaire.
      await page.getByRole('button', { name: '+ Mesures' }).click();
      await page.getByText('Comment mesurer').click();
      await expect(
        page.getByText('Où placer le ruban : indiqué sous chaque mesure.'),
      ).toBeVisible();
      await expectNoSeriousAxe(page, [
        'section[aria-labelledby="mens-compare-title"]',
        'details',
        '#mens-form + div',
      ]);
    });
  }
});
