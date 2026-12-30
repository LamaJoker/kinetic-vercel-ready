/**
 * tests/e2e/published-program.spec.ts — programme publié suivi, du choix à la séance suivante.
 *
 * L'accueil, Séances et Programmes proposent la même séance, aux mêmes charges ; faite, elle fait
 * monter la suivante. Regarder une autre semaine ne déplace pas le programme.
 */
import { test, expect, type Page } from '@playwright/test';
import { DEMO_NOW, isIgnorablePageError } from './support/demo';
import { covers } from './support/room';
import { stored } from './support/stored';

const DAY = 86_400_000;
/** Lundi, premier jour de la semaine : aucune séance du programme n'est encore passée. */
const MONDAY = new Date(DEMO_NOW.getTime() - 2 * DAY);

// Beaucoup de pages et de séries par parcours : 7 à 16 s sous WebKit, le double sur une machine
// chargée.
test.describe.configure({ timeout: 90_000 });

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine (Expression )?(Error|Warning)|is not defined/i.test(m.text()))
      errors.push(m.text());
  });
});
test.afterEach(() => expect(errors).toEqual([]));

/** Profil neuf, un lundi, avec un programme choisi dans le catalogue et des 1RM saisis. */
async function follow(page: Page, name: RegExp, oneRms: Record<string, number>): Promise<void> {
  await page.clock.install({ time: MONDAY });
  await page.goto('/onboarding');
  await page.getByRole('button', { name: 'Créer mon profil' }).click();
  await expect(page).not.toHaveURL(/onboarding/);
  await page.goto('/programs');
  await page.getByRole('button', { name }).first().click();
  await page.getByRole('button', { name: 'Suivre ce programme' }).click();
  await expect(page.getByText('Programme suivi', { exact: true })).toBeVisible();
  for (const [lift, kg] of Object.entries(oneRms))
    await page.getByLabel(lift, { exact: true }).fill(String(kg));
  // Toutes gardées, même remplies coup sur coup.
  await expect
    .poll(async () => Object.values((await stored(page, 'kinetic:program:one-rms')) ?? {}).sort())
    .toEqual(Object.values(oneRms).sort());
}

const inSession = (page: Page) => page.getByRole('heading', { name: 'Séance en cours' });
const load = (page: Page) => page.locator('#f-seances-kg');
const reps = (page: Page) => page.locator('#f-seances-reps');
const addSet = (page: Page) => page.getByRole('button', { name: '+ Série', exact: true });
/** La série proposée, puis validée telle quelle. */
async function set(page: Page, kg: string, count: string): Promise<void> {
  await expect(load(page)).toHaveValue(kg);
  await expect(reps(page)).toHaveValue(count);
  await addSet(page).click();
}

test('de l’accueil à la séance suivante : ses mouvements, ses charges, puis +2,5 kg', async ({
  page,
}) => {
  await follow(page, /^Starting Strength/, {
    Squat: 100,
    'Développé couché': 80,
    'Soulevé de terre': 120,
  });

  await page.goto('/');
  await expect(page.locator('#today-session-title')).toHaveText('Corps entier A');
  await expect(page.getByText('3 exercices, 7 séries')).toBeVisible();
  await page.goto('/seances');
  const today = page.getByRole('region', { name: 'Séance du jour' });
  await expect(today.getByRole('heading', { name: 'Corps entier A' })).toBeVisible();
  await today.getByRole('button', { name: /^Commencer la séance/ }).click();
  await expect(inSession(page)).toBeVisible();
  await expect(page.getByText('Programme : 80×5\u00a0(3\u00a0fois)')).toBeVisible();

  for (let i = 0; i < 3; i++) await set(page, '80', '5');
  await page.getByRole('button', { name: 'Sauver' }).click();
  const done = page.getByRole('region', { name: 'Séance terminée' });
  await expect(done.locator('[data-session-wrap] li')).toContainText('Réussi à 80 kg : +2,5 kg.');
  // Rien n'est ajouté aux modèles : la séance vient du programme.
  const templates = (await stored<{ name: string }[]>(page, 'kinetic:training:templates')) ?? [];
  expect(templates.map((t) => t.name)).not.toContain('Corps entier A');

  // Mercredi : l'autre séance, avec le squat plus lourd ; l'échauffement est le sien.
  await page.clock.setSystemTime(new Date(MONDAY.getTime() + 2 * DAY));
  await page.goto('/');
  await expect(page.locator('#today-session-title')).toHaveText('Corps entier B');
  await page.goto('/programs');
  await expect(page.getByText('Faite ✓')).toBeVisible();
  await expect(page.getByText('Réussi à 80 kg : +2,5 kg.').first()).toBeVisible();
  await page.getByRole('button', { name: 'Commencer : Corps entier B' }).click();
  await expect(inSession(page)).toBeVisible();
  await set(page, '82.5', '5');
  // Dans la page : la barre « Séance en cours », cachée ici, porte le même nom.
  const title = page.locator('#app-outlet').getByText('Corps entier B', { exact: true }).first();
  await expect(title).toBeVisible();
});

test('« Reprendre la dernière séance » : ses charges du jour, pas seulement ses exercices', async ({
  page,
}) => {
  await follow(page, /^Starting Strength/, { Squat: 100, 'Développé couché': 80 });
  await page.getByRole('button', { name: 'Commencer : Corps entier A' }).first().click();
  await expect(inSession(page)).toBeVisible();
  for (let i = 0; i < 3; i++) await set(page, '80', '5');
  await page.getByRole('button', { name: 'Sauver' }).click();
  await expect(page.getByRole('region', { name: 'Séance terminée' })).toBeVisible();

  await page.clock.setSystemTime(new Date(MONDAY.getTime() + 2 * DAY));
  await page.goto('/seances');
  await page.getByRole('button', { name: /^Reprendre la dernière séance/ }).click();
  await expect(inSession(page)).toBeVisible();
  await expect(page.getByText(/aux charges du programme\.$/).first()).toBeVisible();
  await expect(page.getByText('Programme : 82,5×5\u00a0(3\u00a0fois)')).toBeVisible();
  await set(page, '82.5', '5');
  await expect(load(page)).toHaveValue('82.5');
});

test('5/3/1 : la montée, la série au maximum et les séries légères, dans l’ordre', async ({
  page,
}) => {
  await follow(page, /^5\/3\/1/, { 'Développé militaire': 60 });
  await page.getByRole('button', { name: 'Commencer : Développé militaire' }).click();
  await expect(inSession(page)).toBeVisible();
  const reserve = page.locator('[data-plan-reserve]').filter({ visible: true });

  await set(page, '35', '5');
  await expect(reserve).toBeHidden();
  await set(page, '40', '5');
  await expect(load(page)).toHaveValue('45');
  await expect
    .poll(() => stored(page, 'kinetic:training:active-session'))
    .toMatchObject({
      session: { program: { id: '531-bbb' }, entries: [{ sets: [{}, {}] }, { sets: [] }] },
    });
  // App fermée par le téléphone pendant le repos : la séance reprend à la même série.
  await page.reload();
  await expect(inSession(page)).toBeVisible();
  await expect(load(page)).toHaveValue('45');
  await expect(reserve).toHaveText(/^Série au maximum/);
  await reps(page).fill('8');
  await addSet(page).click();
  for (let i = 0; i < 2; i++) await set(page, '27.5', '10');
  await page.getByRole('button', { name: 'Sauver' }).click();
  const saved = page.getByRole('region', { name: 'Séance terminée' });
  await expect(saved.locator('[data-session-wrap] li')).toContainText('Objectif atteint');
});

test('regarder une autre semaine ne déplace pas le programme ; la choisir, si', async ({
  page,
}) => {
  await follow(page, /^5\/3\/1/, { 'Développé militaire': 60 });
  const firstLoad = page.getByText('35 kg', { exact: true });
  await expect(firstLoad).toBeVisible();
  const next = page.getByRole('button', { name: 'Semaine suivante' });
  await next.click();
  await next.click();
  await expect(page.getByText('Tu en es à la semaine 1.')).toBeVisible();
  await expect(page.getByText('40 kg', { exact: true }).first()).toBeVisible(); // 75 % de 54 kg
  await expect(page.getByRole('button', { name: /^Commencer/ })).toHaveCount(0);

  await page.goto('/programs');
  await expect(firstLoad).toBeVisible();
  await expect(page.getByText(/^Tu en es à la semaine/)).toBeHidden();
  await next.click();
  await page.getByRole('button', { name: 'Passer à cette semaine' }).click();
  await expect(page.getByText(/^Tu en es à la semaine/)).toBeHidden();
  await page.getByRole('button', { name: 'Commencer : Développé militaire' }).click();
  await expect(inSession(page)).toBeVisible();
  await set(page, '37.5', '3'); // semaine 2 : 70 % de 54 kg
});

test('arrêter le programme : l’accueil et Séances reviennent aux modèles, rien d’autre ne se perd', async ({
  page,
}) => {
  await follow(page, /^5\/3\/1/, { 'Développé militaire': 60 });
  await page.goto('/');
  const today = page.locator('#today-session-title');
  await expect(today).toHaveText('Développé militaire');

  await page.goto('/programs');
  const stop = page.getByRole('button', { name: 'Arrêter ce programme' });
  const followed = page.getByText('Programme suivi', { exact: true });
  page.once('dialog', (d) => d.dismiss());
  await stop.click();
  await expect(followed).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await stop.click();
  await expect(page.getByText('Programme arrêté.').first()).toBeVisible();
  await expect(followed).toBeHidden();
  await expect(page.getByRole('button', { name: /^Commencer/ })).toHaveCount(0);
  await expect(page.getByLabel('Développé militaire', { exact: true })).toHaveValue('60');

  // Comme avant de l'avoir choisi.
  await page.goto('/');
  await expect(today).toHaveText('Poussée A');
  await page.goto('/seances');
  await expect(
    page
      .getByRole('region', { name: 'Séance du jour' })
      .getByRole('heading', { name: 'Poussée A' }),
  ).toBeVisible();

  // La page rouvre sur le catalogue, et le programme peut être repris.
  await page.goto('/programs');
  await page
    .getByRole('button', { name: /^5\/3\/1/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Suivre ce programme' }).click();
  await expect(page.getByRole('button', { name: 'Commencer : Développé militaire' })).toBeVisible();
});

test('échauffement : celui de la séance du programme, puis elle démarre avec ses charges', async ({
  page,
}) => {
  await follow(page, /^GZCLP/, { Squat: 120, 'Développé couché': 90 });
  await page.goto('/');
  await page.getByRole('link', { name: 'Échauffement ciblé' }).click();
  await expect(page).toHaveURL(/\/mobilite\?seance=/);
  await expect(page.getByText(/Squat lourd/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await expect(inSession(page)).toBeVisible();
  await set(page, '87.5', '3'); // 85 % de 85 % de 120 kg
});

test('320 px, « Très grand » : charges, volume et cible du coach se lisent en entier', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.addInitScript(() => localStorage.setItem('kinetic:text-size', 'xlarge'));
  await follow(page, /^5\/3\/1/, { Squat: 140 });
  const tooWide = () =>
    page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await expect(page.getByText('107,5 kg', { exact: true })).toBeVisible();
  expect(await tooWide(), 'page Programmes trop large').toBeLessThanOrEqual(1);

  await page.getByRole('button', { name: 'Commencer : Squat' }).click();
  await expect(inSession(page)).toBeVisible();
  await set(page, '82.5', '5');
  await set(page, '95', '5');
  expect(await tooWide(), 'page Séances trop large').toBeLessThanOrEqual(1);

  const volume = page.locator('dd').filter({ hasText: /^\s*888\s?kg\s*$/ });
  await expect(volume).toBeVisible(); // 82,5 × 5 + 95 × 5
  const cut = await volume.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(cut, 'volume coupé').toBeLessThanOrEqual(1);

  await page.locator('summary').filter({ hasText: 'Coach' }).click();
  const apply = page.getByRole('button', { name: 'Appliquer', exact: true });
  const target = page.getByText('Cible du coach').locator('xpath=following-sibling::p');
  await expect(target).toHaveText(/107,5\skg\s*×\s*5\+\s*@ RPE\s*9/);
  expect(await covers(target, apply), '« Appliquer » posé sur la cible').toBe(false);
});
