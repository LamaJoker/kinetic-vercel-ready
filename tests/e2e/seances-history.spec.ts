/**
 * tests/e2e/seances-history.spec.ts — historique complet des séances et relance.
 *
 * Avec la démo (8 semaines de PPL) :
 *   1. toutes les séances sont listées d'emblée, groupées par mois ;
 *   2. filtre par modèle (comptes justes), regroupement par modèle, filtre
 *      mémorisé après rechargement, calendrier filtré ;
 *   3. relancer une séance (historique, modèle, « Reprendre la dernière
 *      séance ») amène la séance en cours et ses exercices dans l'écran ;
 *   4. accessibilité de l'historique (axe, contrastes compris) en sombre et en clair.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');
test.describe.configure({ timeout: 60_000 });

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(700);
}

/** Démo chargée, page Séances ouverte ; erreurs de page / CSP collectées. */
async function openDemoSeances(page: Page): Promise<string[]> {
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
  await page.goto(`${BASE}/seances`);
  await waitForApp(page);
  return errors;
}

const rows = (page: Page) => page.locator('[id^="history-"]');
/** En-têtes de section : « Novembre 2026 · 12 séances » ou « Poussée A · 6 séances · Hier ». */
const monthHeads = (page: Page) =>
  page.getByRole('heading', { level: 3, name: /^[A-ZÉÛ][a-zéû]+ \d{4} · \d+ séances?$/ });
const templateHeads = (page: Page) =>
  page.getByRole('heading', { level: 3, name: / · \d+ séances? · / });
const headCount = (text: string): number => Number(/ · (\d+) séances?/.exec(text)![1]);

/** Défile jusqu'au bas de l'historique : la suite s'affiche seule (rendu progressif). */
async function scrollHistoryToEnd(page: Page): Promise<void> {
  const more = page.locator('#seances-history-more');
  for (let i = 0; i < 40 && (await more.isVisible()); i++) {
    await page.mouse.wheel(0, 4000);
    await page.waitForTimeout(150);
  }
  await expect(more).toBeHidden();
}
const filters = (page: Page) => page.getByRole('group', { name: 'Filtrer par modèle' });
const total = async (page: Page): Promise<number> => {
  const text = await filters(page)
    .getByRole('button', { name: /^Tous · \d+$/ })
    .innerText();
  return Number(text.replace(/\D/g, ''));
};

/** Titre « Séance en cours » en haut de l'écran, focalisé ; premier exercice visible. */
async function expectCurrentSessionOnScreen(page: Page): Promise<void> {
  const title = page.getByRole('heading', { name: 'Séance en cours' });
  await expect(title).toBeInViewport();
  await expect(title).toBeFocused();
  // En haut de l'écran (sous l'en-tête), premier exercice déjà dans la fenêtre.
  await expect
    .poll(
      async () => {
        // Défilement doux : seule la position d'arrivée compte, pas un passage au-dessus de l'écran.
        const y = (await title.boundingBox())?.y ?? -1;
        return y >= 0 && y < 160;
      },
      { timeout: 3000 },
    )
    .toBe(true);
  await expect(page.locator('#app-outlet article .k-ex-name').first()).toBeInViewport();
}

test.describe('Historique complet des séances', () => {
  test('toutes les séances de la démo, groupées par mois, sans limite', async ({ page }) => {
    const errors = await openDemoSeances(page);
    const n = await total(page);
    expect(n).toBeGreaterThan(20);
    await expect(page.getByText(`${n} séances`, { exact: true }).first()).toBeVisible();
    // Rendu progressif : un écran (8) d'abord, le reste en défilant, sans bouton à toucher.
    expect(await rows(page).count()).toBe(8);
    await scrollHistoryToEnd(page);
    await expect(rows(page)).toHaveCount(n);
    // Sections par mois : « Novembre 2026 » + « 12 séances », somme = total.
    const months = await monthHeads(page).allTextContents();
    expect(months.length).toBeGreaterThanOrEqual(2);
    expect(months.reduce((a, t) => a + headCount(t.replace(/\s+/g, ' ').trim()), 0)).toBe(n);
    // Plus récentes d'abord (identifiants de la démo : « demo-AAAA-MM-JJ »).
    const ids = await rows(page).evaluateAll((els) => els.map((e) => e.id));
    expect(ids).toEqual([...ids].sort().reverse());
    // Pastille du modèle sur chaque ligne.
    await expect(
      rows(page)
        .first()
        .getByText(/^(Poussée|Tirage|Jambes)/)
        .first(),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('filtre par modèle : comptes justes, mémorisé, calendrier filtré', async ({ page }) => {
    const errors = await openDemoSeances(page);
    const n = await total(page);
    const facetTexts = (await filters(page).getByRole('button').allInnerTexts()).slice(1);
    expect(facetTexts.length).toBeGreaterThanOrEqual(2);
    const counts = facetTexts.map((t) => Number(t.split(' · ').at(-1)));
    expect(counts.reduce((a, b) => a + b, 0)).toBe(n);
    // Triés par fréquence décroissante.
    expect([...counts].sort((a, b) => b - a)).toEqual(counts);

    const [label, count] = facetTexts[0]!.split(' · ') as [string, string];
    const chip = filters(page).getByRole('button', { name: facetTexts[0]! });
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(rows(page)).toHaveCount(Number(count));
    const badges = await rows(page).locator('.rounded-full.bg-kinetic-neon\\/15').allInnerTexts();
    expect(new Set(badges)).toEqual(new Set([label]));

    // Mémorisé sur l'appareil.
    await page.reload();
    await waitForApp(page);
    await expect(filters(page).getByRole('button', { name: facetTexts[0]! })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(rows(page)).toHaveCount(Number(count));

    // Par modèle : une seule section (le filtre), son nombre.
    await page.getByRole('button', { name: 'Par modèle' }).click();
    await expect(page.getByRole('button', { name: 'Par modèle' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(templateHeads(page)).toHaveCount(1);
    await expect(templateHeads(page)).toContainText(`${label} · ${count} séances`);

    // Calendrier : seulement les séances du filtre. Mois précédent : toujours complet dans
    // la démo (8 semaines), alors que le mois en cours peut être vide (le 1er du mois).
    await page.getByRole('button', { name: 'Calendrier' }).click();
    const cal = page.getByRole('region', { name: 'Calendrier des séances' });
    await expect(cal).toBeVisible();
    await page.getByRole('button', { name: 'Mois précédent' }).click();
    await expect.poll(() => cal.locator('[aria-label*="séance"]').count()).toBeGreaterThan(0);
    const filteredDays = await cal.locator('[aria-label*="séance"]').count();
    await filters(page)
      .getByRole('button', { name: /^Tous · / })
      .click();
    await expect
      .poll(() => cal.locator('[aria-label*="séance"]').count())
      .toBeGreaterThan(filteredDays);
    expect(errors).toEqual([]);
  });

  test('par modèle : une section par modèle, la somme fait le total', async ({ page }) => {
    const errors = await openDemoSeances(page);
    const n = await total(page);
    await page.getByRole('button', { name: 'Par modèle' }).click();
    const heads = templateHeads(page);
    const facetCount = (await filters(page).getByRole('button').count()) - 1;
    await expect(heads).toHaveCount(facetCount);
    const metas = await heads.allTextContents();
    expect(metas.reduce((a, t) => a + headCount(t.replace(/\s+/g, ' ').trim()), 0)).toBe(n);
    await scrollHistoryToEnd(page);
    await expect(rows(page)).toHaveCount(n);
    expect(errors).toEqual([]);
  });
});

test.describe('Calendrier → liste', () => {
  test('« Détail » d une séance ancienne (hors des 30 premières) l affiche dans la liste', async ({
    page,
  }) => {
    const errors = await openDemoSeances(page);
    await page.getByRole('button', { name: 'Calendrier' }).click();
    const cal = page.getByRole('region', { name: 'Calendrier des séances' });
    await expect(cal).toBeVisible();
    // Mois le plus ancien de la démo (8 semaines) : au plus 3 mois en arrière.
    for (
      let i = 0;
      i < 3 && (await cal.getByRole('button', { name: 'Mois précédent' }).isEnabled());
      i++
    ) {
      await cal.getByRole('button', { name: 'Mois précédent' }).click();
      if ((await cal.getByRole('button', { name: /\d séances? \(/ }).count()) === 0) {
        await cal.getByRole('button', { name: 'Mois suivant' }).click();
        break;
      }
    }
    await cal
      .getByRole('button', { name: /\d séances? \(/ })
      .first()
      .click();
    await cal.getByRole('button', { name: 'Détail' }).first().click();
    const row = page
      .locator('[id^="history-"]')
      .filter({ has: page.getByRole('button', { name: 'Refaire' }) });
    await expect(row).toHaveCount(1);
    await expect(row).toBeInViewport();
    expect(errors).toEqual([]);
  });
});

test.describe('Corriger une série enregistrée (v9.76.0)', () => {
  test('toucher la série, la corriger : enregistrée sans « Modifier », gardée au rechargement', async ({
    page,
  }) => {
    const errors = await openDemoSeances(page);
    const row = rows(page).nth(1);
    const id = await row.getAttribute('id');
    await row.scrollIntoViewIfNeeded();
    await row.locator('button').first().click();
    await expect(row.getByText('Touche une série pour la corriger.')).toBeVisible();
    const firstSet = row.getByRole('button', { name: /kg × \d+ reps/ }).first();
    await firstSet.click();
    const sheet = page.getByRole('dialog', { name: /^Modifier la série · / });
    await expect(sheet).toBeVisible();
    // Pas de suppression ici : elle reste derrière « Modifier » (avec « Annuler »).
    await expect(sheet.getByRole('button', { name: 'Supprimer la série' })).toBeHidden();
    await sheet.getByLabel('Charge (kg)').fill('64');
    await sheet.getByLabel('Reps').fill('6');
    await sheet.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByText('Série corrigée.').first()).toBeVisible();
    // Pas de mode « Modifier » ouvert derrière la feuille.
    const same = page.locator(`#${id}`);
    await expect(same.getByLabel('Nom de la séance')).toHaveCount(0);
    await expect(same.getByRole('button', { name: /64 kg × 6 reps/ })).toBeVisible();

    await page.reload();
    await waitForApp(page);
    const again = page.locator(`#${id}`);
    await again.scrollIntoViewIfNeeded();
    await again.locator('button').first().click();
    await expect(again.getByRole('button', { name: /64 kg × 6 reps/ })).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('Relancer une séance : retour direct sur la séance en cours', () => {
  test('depuis l historique (« Refaire »)', async ({ page }) => {
    const errors = await openDemoSeances(page);
    const last = rows(page).nth(5);
    await last.scrollIntoViewIfNeeded();
    await last.locator('button').first().click();
    await last.getByRole('button', { name: 'Refaire' }).click();
    await expectCurrentSessionOnScreen(page);
    expect(errors).toEqual([]);
  });

  test('depuis un modèle', async ({ page }) => {
    const errors = await openDemoSeances(page);
    await page.getByRole('button', { name: /^Modèles/ }).click();
    // Panneau ouvert d'abord : le filtre d'historique « Poussée A · N » porte aussi ce nom.
    await expect(page.getByRole('heading', { name: 'Modèles', exact: true })).toBeVisible();
    await page
      .getByRole('button', { name: /^Poussée A/ })
      .first()
      .click();
    await expectCurrentSessionOnScreen(page);
    expect(errors).toEqual([]);
  });

  test('depuis « Reprendre la dernière séance »', async ({ page }) => {
    const errors = await openDemoSeances(page);
    await page.getByRole('button', { name: /Reprendre la dernière séance/ }).click();
    await expectCurrentSessionOnScreen(page);
    expect(errors).toEqual([]);
  });
});

test.describe('Depuis l accueil : la séance et ses exercices d emblée', () => {
  /** Bouton principal de l'accueil (« Commencer la séance » / « Séance en cours »). */
  const homeStart = (page: Page) =>
    page.locator('#app-outlet button.k-btn-primary').filter({ hasText: /séance/i });

  test('« Commencer la séance » démarre le modèle du jour et l affiche', async ({ page }) => {
    const errors = await openDemoSeances(page);
    await page.goto(`${BASE}/`);
    await waitForApp(page);
    await homeStart(page).click();
    await page.waitForURL(`${BASE}/seances`);
    await expectCurrentSessionOnScreen(page);
    expect(errors).toEqual([]);
  });

  test('séance déjà en cours : retour depuis l accueil, séance en haut', async ({ page }) => {
    const errors = await openDemoSeances(page);
    await page.getByRole('button', { name: /Reprendre la dernière séance/ }).click();
    await expectCurrentSessionOnScreen(page);
    await page.goto(`${BASE}/`);
    await waitForApp(page);
    await homeStart(page).click();
    await page.waitForURL(`${BASE}/seances`);
    await waitForApp(page);
    const title = page.getByRole('heading', { name: 'Séance en cours' });
    await expect(title).toBeInViewport();
    await expect(page.locator('#app-outlet article .k-ex-name').first()).toBeInViewport();
    expect(errors).toEqual([]);
  });
});

test.describe('Historique : accessibilité', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`axe sans violation grave, contrastes compris (${theme})`, async ({ page }) => {
      await openDemoSeances(page);
      await page.evaluate((t) => localStorage.setItem('kinetic:theme-mode', t), theme);
      await page.reload();
      await waitForApp(page);
      await expect(page.locator('html')).toHaveAttribute('data-mode', theme);
      await page.getByRole('button', { name: 'Par modèle' }).click();
      const results = await new AxeBuilder({ page })
        .include('#app-outlet section[aria-label]')
        .include('[aria-label="Filtrer par modèle"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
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
    });
  }
});

test.describe('Semaine allégée (v9.61.0)', () => {
  test('14 semaines sans fatigue : proposée par précaution, lancée, arrêtée', async ({ page }) => {
    const errors = await openDemoSeances(page);
    const offer = page.locator('[data-deload-offer]');
    // 8 semaines de démo en progrès : rien à faire passer, pas de proposition (v9.99.6).
    await expect(page.locator('#seances-bilan')).toBeVisible();
    await expect(offer).toHaveCount(0);
    // Les mêmes semaines, copiées 7 semaines plus tôt : 14 complètes d'affilée (la semaine
    // en cours, incomplète, retombe sur la première de la démo).
    await page.evaluate(
      () =>
        new Promise<void>((done, fail) => {
          const req = indexedDB.open('kinetic-guest');
          req.onerror = () => fail(req.error);
          req.onsuccess = () => {
            const tx = req.result.transaction('kv', 'readwrite');
            const kv = tx.objectStore('kv');
            // Une clé par séance (lib/training/storage.ts).
            const PREFIX = 'kinetic:training:session:';
            const get = kv.getAll(IDBKeyRange.bound(PREFIX, `${PREFIX}\uffff`));
            get.onsuccess = () => {
              const back = (iso: string) =>
                new Date(Date.parse(iso) - 49 * 86_400_000).toISOString();
              for (const s of get.result as Array<Record<string, string>>) {
                const id = `${s.id}-avant`;
                const older = {
                  ...s,
                  id,
                  startedAt: back(s.startedAt!),
                  endedAt: back(s.endedAt!),
                };
                kv.put(older, `${PREFIX}${id}`);
              }
            };
            tx.oncomplete = () => done();
            tx.onerror = () => fail(tx.error);
          };
        }),
    );
    await page.reload();
    await expect(offer).toContainText(/\d+ semaines d'entraînement d'affilée/);
    await offer.getByRole('button', { name: 'Lancer' }).click();
    await expect(offer).toHaveCount(0);
    const active = page.locator('[data-deload-active]');
    await expect(active).toContainText('Semaine allégée : encore 7 jours');
    // En séance (v10.1.0) : même charge, moins de séries, dit sous chaque exercice.
    await page.getByRole('button', { name: /^Modèles/ }).click();
    await page.getByRole('heading', { name: 'Modèles', exact: true }).waitFor();
    await page
      .getByRole('button', { name: /^Poussée A/ })
      .first()
      .click();
    await expect(page.getByText(/^0\/2 séries · même charge$/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Annuler la séance' }).first().click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Annuler la séance' }).click();
    await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeHidden();
    await active.getByRole('button', { name: 'Arrêter' }).click();
    await expect(active).toHaveCount(0);
    await expect(offer).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
