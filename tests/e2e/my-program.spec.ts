/**
 * tests/e2e/my-program.spec.ts — « Mon programme » : la séance du jour.
 *
 * La liste affichée travaille les muscles du jour, « Démarrer » lance exactement cette liste,
 * et les modèles sans rapport avec leur séance (créés jusqu'à la 10.11) sont refaits sur demande.
 */
import { test, expect, type Page } from '@playwright/test';
import { DEMO_NOW } from './support/demo';

const BASE = 'http://localhost:3000';

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

/** Profil neuf, un mercredi : rien de fait cette semaine, la première séance passe aujourd'hui. */
async function newProfile(page: Page): Promise<void> {
  await page.clock.install({ time: DEMO_NOW });
  await page.goto(`${BASE}/onboarding`);
  await ready(page);
  await page.getByRole('button', { name: 'Créer mon profil' }).click();
  await expect(page).not.toHaveURL(/onboarding/);
}

async function openProgram(page: Page): Promise<void> {
  await page.goto(`${BASE}/program`);
  await ready(page);
}

const today = (page: Page) => page.getByRole('button', { name: /^Marquer .* comme fait$/ });
const choose = (page: Page, name: RegExp) => page.getByRole('button', { name }).click();

test('Bro Split : la séance du jour est la bonne, et c’est elle qui démarre', async ({ page }) => {
  await newProfile(page);
  await openProgram(page);
  await choose(page, /^Bro Split/);

  await expect(page.getByText('Pectoraux', { exact: true }).last()).toBeVisible();
  await expect(today(page)).toHaveCount(4);
  const names = (
    await today(page).evaluateAll((all) =>
      all.map((b) => b.ariaLabel ?? b.getAttribute('aria-label')!),
    )
  ).map((label) => label.replace(/^Marquer (.*) comme fait$/, '$1'));
  for (const name of names) expect(name).toMatch(/développé|écarté/i);

  await page.getByRole('button', { name: 'Démarrer la séance du jour' }).click();
  await expect(page).toHaveURL(/\/seances$/);
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
  await expect(page.getByText('Pectoraux', { exact: true }).first()).toBeVisible();
  for (const name of names)
    await expect(page.getByText(name, { exact: true }).first()).toBeAttached();
});

test('modèles créés par une ancienne version : refaits sur demande, l’historique garde son modèle', async ({
  page,
}) => {
  await newProfile(page);
  await openProgram(page);
  await choose(page, /^Bro Split/);
  await expect(today(page)).toHaveCount(4);

  // Ce que l'ancien bouton « Créer les modèles » écrivait : quatre squats, quelle que soit la séance.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, no) => {
      const req = indexedDB.open('kinetic-guest');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => no(req.error);
    });
    const squats = ['sq', 'fsq', 'box_sq', 'pause_sq'].map((exerciseId, i) => ({
      exerciseId,
      sets: i ? 3 : 4,
      targetReps: 6 + 2 * i,
      targetRpe: 8,
    }));
    const list = ['Pectoraux', 'Dos', 'Épaules', 'Bras', 'Jambes'].map((name) => ({
      id: `old-${name}`,
      name,
      createdAt: '2026-12-01T10:00:00.000Z',
      exercises: squats,
    }));
    await new Promise<void>((ok, no) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(list, 'kinetic:training:templates');
      tx.oncomplete = () => ok();
      tx.onerror = () => no(tx.error);
    });
    db.close();
  });
  await openProgram(page);
  await expect(
    page.getByRole('button', { name: /^Marquer Squat barre comme fait$/ }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Refaire les modèles' }).click();
  await expect(page.getByText('5 modèles prêts')).toBeVisible();
  await expect(page.getByRole('button', { name: /Marquer .*squat/i })).toHaveCount(0);
  await expect(today(page)).toHaveCount(4);
  await expect(page.getByRole('button', { name: /^(Refaire|Créer) les modèles$/ })).toBeHidden();
});
