/**
 * tests/e2e/session-real-life.spec.ts — la séance en conditions réelles (v10.3.0).
 *
 * Téléphone verrouillé pendant le repos, app tuée en pleine séance, salle sans réseau :
 * aucune série perdue, minuteur juste, séance terminée et retrouvée dans l'historique.
 * Et la saisie : série suivante validée en un appui, exercice suivant sans le chercher.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, DEMO_NOW, isIgnorablePageError } from './support/demo';
import { pickExercise } from './support/pick-exercise';
import { sessionWritten } from './support/stored';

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

async function startPushA(page: Page): Promise<void> {
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/seances`);
  await waitForApp(page);
  await page.getByRole('button', { name: /^Modèles/ }).click();
  await page
    .getByRole('button', { name: /^Poussée A \d+ exercices/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
}

const addSet = (page: Page) => page.getByRole('button', { name: '+ Série', exact: true });
const reps = (page: Page) => page.getByLabel('Reps', { exact: true });
const rest = (page: Page) => page.getByRole('timer', { name: 'Minuteur de repos' });
const active = (page: Page) => page.locator('article:has(#seances-add-set)');

/** Entièrement à l'écran et rien par-dessus (barre d'onglets, minuteur). */
const reachable = (page: Page) =>
  page.evaluate(() => {
    const el = document.getElementById('seances-add-set');
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return [r.top + 4, r.bottom - 4].every((y) => {
      const hit = document.elementFromPoint(r.left + r.width / 2, y);
      return !!hit && el.contains(hit);
    });
  });

test('la série faite est reproposée ; l’exercice suivant s’ouvre prêt à valider', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  await startPushA(page);
  const first = (await active(page).locator('h3').innerText()).split('\n')[0];
  await reps(page).fill('7');
  await addSet(page).click();
  await expect(active(page).getByText('1 série', { exact: false }).first()).toBeVisible();
  await expect(reps(page)).toHaveValue('7');

  const next = page.getByRole('button', { name: /^Suivant : / });
  for (let i = 0; i < 6 && !(await next.isVisible()); i++) {
    await addSet(page).click();
    await page.waitForTimeout(250);
  }
  await expect(rest(page)).toBeVisible();
  // « + Série » et « Suivant » au-dessus du minuteur, sans défiler.
  await expect.poll(() => reachable(page), { timeout: 5_000 }).toBe(true);
  const label = (await next.innerText()).replace(/^Suivant\s: /, '');
  await next.click();
  await expect(active(page).locator('h3')).toContainText(label);
  await expect(active(page).locator('h3')).not.toContainText(first ?? '');
  await expect(rest(page)).toBeVisible();
  await expect.poll(() => reachable(page), { timeout: 5_000 }).toBe(true);
  expect(errors).toEqual([]);
});

test('série notée, page rechargée aussitôt : gardée', async ({ page }) => {
  await startPushA(page);
  await sessionWritten(page, 0);
  // 200 ms après l'affichage de la série : à peine le temps de la voir et de partir.
  await Promise.all([
    page.waitForEvent('load'),
    addSet(page).evaluate((button: HTMLElement) => {
      button.click();
      requestAnimationFrame(() => setTimeout(() => location.reload(), 200));
    }),
  ]);
  await waitForApp(page);
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
  await expect(active(page).getByText('1 série', { exact: false }).first()).toBeVisible();
});

test('app tuée pendant le repos, puis hors réseau : rien de perdu, séance terminée', async ({
  page,
  context,
}) => {
  await startPushA(page);
  await reps(page).fill('7');
  await addSet(page).click();
  await expect(rest(page)).toBeVisible();
  await sessionWritten(page, 1);
  // Tuée : aucune chance de ranger ses affaires (runBeforeUnload absent).
  await page.close();

  const again = await context.newPage();
  await again.goto(`${BASE}/seances`);
  await waitForApp(again);
  await expect(again.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
  await expect(rest(again)).toBeVisible();
  await expect(reps(again)).toHaveValue('7');

  await context.setOffline(true);
  // Le bandeau reste tant que dure la coupure : ce qu'il recouvre garde ses touchers.
  const banner = again.getByRole('status').filter({ hasText: 'Mode hors ligne' });
  await expect(banner).toBeVisible();
  const takesTouches = await banner.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  });
  expect(takesTouches, 'le bandeau prend les touchers').toBe(false);
  await addSet(again).click();
  await expect(active(again).getByText('2 séries', { exact: false }).first()).toBeVisible();
  await again.getByRole('button', { name: 'Sauver', exact: true }).first().click();
  await expect(again.getByRole('heading', { name: 'Séance en cours' })).toBeHidden();
  const saved = await again.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('kinetic-guest');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('kv').objectStore('kv').getAll();
          all.onerror = () => reject(all.error);
          all.onsuccess = () => {
            const today = Date.now() - 10 * 60_000;
            const done = (
              all.result as {
                startedAt?: string;
                endedAt?: string;
                entries?: { sets: unknown[] }[];
              }[]
            ).filter((s) => s?.endedAt && s.entries && Date.parse(s.startedAt ?? '') > today);
            resolve(
              done.reduce((n, s) => n + s.entries!.reduce((k, e) => k + e.sets.length, 0), 0),
            );
          };
        };
      }),
  );
  expect(saved).toBe(2);
  await context.setOffline(false);
});

test('toute première séance : un seul message pour tous ses succès, le résumé se lit', async ({
  page,
}) => {
  await page.clock.install({ time: DEMO_NOW });
  await page.addInitScript(() => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
  });
  await page.goto(`${BASE}/seances`);
  await waitForApp(page);
  await page.getByRole('button', { name: /^Séance libre/ }).click();
  // Des charges qui valent plusieurs succès d'un coup (première séance, premiers records, 100 kg…).
  for (const [query, id, kg] of [
    ['squat barre', 'sq', '140'],
    ['développé couché', 'bp', '100'],
    ['soulevé de terre', 'dl', '180'],
  ] as const) {
    await pickExercise(page, query, id);
    await page.locator('#f-seances-kg').fill(kg);
    await reps(page).fill('8');
    await addSet(page).click();
    await expect(active(page).getByText('1 série', { exact: false }).first()).toBeVisible();
  }
  await page.getByRole('button', { name: 'Sauver', exact: true }).click();

  const messages = page.locator('.k-toast-stack > div').filter({ hasText: /succès/i });
  await expect(messages).toHaveCount(1);
  await expect(messages).toContainText(/\d+\ssuccès débloqués, dont\s«\s.+\s»/);
  await page.waitForTimeout(800); // le temps qu'arriveraient les suivants
  await expect(messages).toHaveCount(1);
  const title = page
    .getByRole('region', { name: 'Séance terminée' })
    .getByRole('heading', { name: 'Séance terminée' });
  await expect(title).toBeInViewport();
  const covered = await title.evaluate((el) => {
    const { x, y, height } = el.getBoundingClientRect();
    return !el.contains(document.elementFromPoint(x + 8, y + height / 2));
  });
  expect(covered, 'résumé recouvert').toBe(false);
});

test('téléphone verrouillé pendant le repos : le minuteur suit l’heure, pas les tics', async ({
  page,
}) => {
  await page.clock.install({ time: DEMO_NOW });
  await startPushA(page);
  await addSet(page).click();
  await expect(rest(page)).toBeVisible();
  // 30 s d'écran noir : les minuteries n'ont battu qu'une fois.
  const left = async () => {
    const [m, s] = (await rest(page).locator('.k-stat').innerText()).split(':').map(Number);
    return (m ?? 0) * 60 + (s ?? 0);
  };
  const before = await left();
  await page.clock.fastForward(30_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(async () => before - (await left())).toBeGreaterThanOrEqual(29);
  expect(before - (await left())).toBeLessThanOrEqual(36);
  // Dix minutes : le repos est fini, la séance et la série sont là.
  await page.clock.fastForward(600_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(rest(page)).toBeHidden();
  await expect(active(page).getByText('1 série', { exact: false }).first()).toBeVisible();
  await expect.poll(() => reachable(page)).toBe(true);
});

test('une autre séance lancée par erreur ne remplace pas celle en cours', async ({ page }) => {
  await startPushA(page);
  await addSet(page).click();
  await expect(active(page).getByText('1 série', { exact: false }).first()).toBeVisible();
  const kept = page.getByText("Termine d'abord la séance en cours.").first();
  await page.getByRole('button', { name: /^Séance libre/ }).click();
  await expect(kept).toBeVisible();
  await page.getByRole('button', { name: /^Générer une séance/ }).click();
  await page.getByRole('button', { name: 'Jambes', exact: true }).click();
  await expect(active(page).getByText('1 série', { exact: false }).first()).toBeVisible();
  // App rouverte : la série est toujours là.
  await sessionWritten(page, 1);
  await page.reload();
  await waitForApp(page);
  await expect(active(page).getByText('1 série', { exact: false }).first()).toBeVisible();
});

test('exercice retiré par erreur : « Annuler » rend ses séries', async ({ page }) => {
  await startPushA(page);
  await addSet(page).click();
  const cards = page.locator('article:has(button[aria-label="Retirer cet exercice"])');
  const count = await cards.count();
  const first = (await cards.first().locator('h3').innerText()).split('\n')[0]!;
  await cards.first().getByRole('button', { name: 'Retirer cet exercice' }).click();
  await expect(cards).toHaveCount(count - 1);
  const bar = page.getByRole('status').filter({ hasText: 'Exercice retiré' });
  await bar.getByRole('button', { name: 'Annuler' }).click();
  await expect(cards).toHaveCount(count);
  await expect(cards.first().locator('h3')).toContainText(first);
  await expect(cards.first().getByText('1 série', { exact: false }).first()).toBeVisible();
});
