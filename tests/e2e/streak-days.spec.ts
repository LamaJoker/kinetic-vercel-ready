/**
 * tests/e2e/streak-days.spec.ts — « Série en cours » : une séance, un peu de mobilité ou une tâche
 * cochée fait compter la journée. Autrefois la routine seule : s'entraîner n'avançait rien.
 */
import { expect, test, type Page } from '@playwright/test';
import { isIgnorablePageError } from './support/demo';
import { pickExercise } from './support/pick-exercise';

const NEW_YEAR = new Date('2027-01-01T18:30:00');

const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|Content Security|is not defined/i.test(m.text()) && m.type() !== 'log')
      errors.push(m.text());
  });
  await page.clock.install({ time: NEW_YEAR });
  await page.addInitScript(() => {
    localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
    Object.assign(window, { __kineticSkipOnboarding: true });
  });
});
test.afterEach(() => expect(errors).toEqual([]));

const streak = (page: Page) => page.locator('[data-home-streak]');
const hint = (page: Page) => page.getByText('Une séance, un peu de mobilité ou une tâche suffit');

/** Développé couché, 8 × 70 kg, à chacune de ces dates : l'export d'une autre app. */
async function importStrong(page: Page, dates: string[]): Promise<void> {
  await page.goto('/progression');
  const rows = dates.map(
    (d) => `"${d} 10:30:00","Push","Bench Press (Barbell)",1,70,8,,,"","",1h,8`,
  );
  const head =
    'Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,Workout Duration,RPE';
  await page.getByLabel('Importer mon historique').setInputFiles({
    name: 'strong.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([head, ...rows].join('\n')),
  });
  await expect(page.getByText(`${dates.length} séances importées`)).toBeVisible();
}

/** Aucune tâche cochée : la série ne peut venir que des séances. */
async function expectNoTaskDone(page: Page): Promise<void> {
  await page.goto('/vitalite');
  await expect(page.getByText('Dormir 7 h ou plus')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Annuler la complétion' }).filter({ visible: true }),
  ).toHaveCount(0);
}

test('séance du jour : la série démarre sans aucune tâche cochée', async ({ page }) => {
  await page.goto('/');
  await expect(streak(page)).toContainText(/Série en cours ·\s*0\s*jour(?!s)/);
  await expect(hint(page)).toBeVisible();

  await page.goto('/seances');
  await page.getByRole('button', { name: /^Séance libre/ }).click();
  await pickExercise(page, 'squat barre', 'sq');
  await page.locator('#f-seances-kg').fill('80');
  await page.getByLabel('Reps', { exact: true }).fill('8');
  await page.getByRole('button', { name: '+ Série', exact: true }).click();
  await page.getByRole('button', { name: 'Sauver', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Séance terminée' })).toBeVisible();

  // Sans recharger l'app : l'accueil suit aussitôt.
  await page.getByRole('link', { name: 'Accueil' }).filter({ visible: true }).first().click();
  await expect(streak(page)).toContainText(/Série en cours ·\s*1\s*jour(?!s)\s*Record\s*1/);
  await expect(hint(page)).toBeHidden();
  await expectNoTaskDone(page);
});

test('séances reprises de Strong : la série compte ces jours, jusqu’au jour de l’an', async ({
  page,
}) => {
  await importStrong(page, ['2026-12-20', '2026-12-30', '2026-12-31', '2027-01-01']);
  await page.goto('/');
  await expect(streak(page)).toContainText(/Série en cours ·\s*3\s*jours\s*Record\s*3/);
  await expect(hint(page)).toBeHidden();
  await expectNoTaskDone(page);
});

test('1er janvier : la date s’écrit « 1er », et le bilan reste 2026 tant que 2027 est vide', async ({
  page,
}) => {
  await importStrong(page, ['2026-12-01', '2026-12-31']);
  await page.goto('/');
  await expect(page.getByText('vendredi 1er janvier', { exact: true })).toBeVisible();

  await page.goto('/progression');
  await page.getByRole('link', { name: /^Bilan 2026/ }).click();
  await expect(page).toHaveURL(/\/bilan\?periode=2026$/);
  await expect(page.getByText(/2\sjours d'entraînement/)).toBeVisible();
});
