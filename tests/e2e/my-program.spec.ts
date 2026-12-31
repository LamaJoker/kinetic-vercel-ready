/**
 * tests/e2e/my-program.spec.ts — « Mon programme » : la séance du jour.
 *
 * La liste affichée travaille les muscles du jour, avec pour chacun un exercice en étirement et
 * un en contraction, et « Démarrer » lance exactement cette liste. L'accueil et Séances proposent
 * la même. Lire un programme publié ne remplace pas celui qu'on suit. Les modèles sans rapport
 * avec leur séance (créés jusqu'à la 10.11) sont refaits sur demande.
 */
import { test, expect, type Page } from '@playwright/test';
import { DEMO_NOW, isIgnorablePageError } from './support/demo';
import { stored } from './support/stored';

const BASE = 'http://localhost:3000';
const TEMPLATES = 'kinetic:training:templates';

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

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${BASE}${path}`);
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

/** Profil neuf, un mercredi : rien de fait cette semaine, la première séance passe aujourd'hui. */
async function newProfile(page: Page): Promise<void> {
  await page.clock.install({ time: DEMO_NOW });
  await open(page, '/onboarding');
  await page.getByRole('button', { name: 'Créer mon profil' }).click();
  await expect(page).not.toHaveURL(/onboarding/);
}

const today = (page: Page) => page.getByRole('button', { name: /^Marquer .* comme fait$/ });
const choose = (page: Page, name: RegExp) => page.getByRole('button', { name }).click();
/** Noms des exercices de la séance du jour, dans l'ordre. */
const todayNames = async (page: Page) =>
  (await today(page).evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')!))).map(
    (label) => label.replace(/^Marquer (.*) comme fait$/, '$1'),
  );

async function followOneMuscleADay(page: Page): Promise<string[]> {
  await newProfile(page);
  await open(page, '/program');
  await choose(page, /^Un muscle par jour/);
  await expect(today(page)).toHaveCount(4);
  return todayNames(page);
}

test('Un muscle par jour : la séance du jour est la bonne, et c’est elle qui démarre', async ({
  page,
}) => {
  const names = await followOneMuscleADay(page);
  await expect(page.getByText('Pectoraux', { exact: true }).last()).toBeVisible();
  for (const name of names) expect(name).toMatch(/développé|écarté/i);
  // Le même muscle travaillé long, puis court.
  await expect(page.getByText('En étirement', { exact: true })).toHaveCount(2);
  await expect(page.getByText('En contraction', { exact: true })).toHaveCount(2);

  await page.getByRole('button', { name: 'Démarrer la séance du jour' }).click();
  await expect(page).toHaveURL(/\/seances$/);
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
  // Dans la page : la barre « Séance en cours », cachée ici, porte le même nom.
  const title = page.locator('#app-outlet').getByText('Pectoraux', { exact: true }).first();
  await expect(title).toBeVisible();
  for (const name of names)
    await expect(page.getByText(name, { exact: true }).first()).toBeAttached();
});

test('pectoraux cochés : le lendemain est « Dos », avec des tirages et jamais de squat', async ({
  page,
}) => {
  await followOneMuscleADay(page);
  for (let left = 4; left > 0; left--) {
    await expect(today(page)).toHaveCount(left);
    await today(page).first().click();
  }
  await expect(page.getByText('Séance du jour faite')).toBeVisible();

  await page.clock.setSystemTime(new Date(DEMO_NOW.getTime() + 86_400_000));
  await open(page, '/program');
  await expect(page.getByRole('heading', { name: "Aujourd'hui" })).toBeVisible();
  await expect(page.getByText('Dos', { exact: true }).last()).toBeVisible();
  await expect(today(page)).toHaveCount(4);
  for (const name of await todayNames(page)) expect(name).toMatch(/tirage|rowing|pull/i);
});

test('programme suivi : l’accueil et Séances proposent sa séance, enregistrée quand elle démarre', async ({
  page,
}) => {
  const names = await followOneMuscleADay(page);
  await open(page, '/');
  await expect(page.locator('#today-session-title')).toHaveText('Pectoraux');
  await expect(page.getByText('4 exercices, 12 séries')).toBeVisible();

  await open(page, '/seances');
  const session = page.getByRole('region', { name: 'Séance du jour' });
  await expect(session.getByRole('heading', { name: 'Pectoraux' })).toBeVisible();
  const saved = async () =>
    ((await stored<{ name: string }[]>(page, TEMPLATES)) ?? []).map((t) => t.name);
  expect(await saved()).not.toContain('Pectoraux');
  await session.getByRole('button', { name: /^Commencer la séance/ }).click();
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
  for (const name of names)
    await expect(page.getByText(name, { exact: true }).first()).toBeAttached();
  await expect.poll(saved).toContain('Pectoraux');
});

test('arrêter son programme : plus de séance imposée, la page propose de nouveau de choisir', async ({
  page,
}) => {
  await followOneMuscleADay(page);
  const stop = page.getByRole('button', { name: 'Arrêter ce programme' });
  page.once('dialog', (d) => d.accept());
  await stop.click();
  await expect(page.getByText('Programme arrêté.').first()).toBeVisible();
  const choice = page.getByRole('heading', { name: 'Choisir un programme' });
  await expect(choice).toBeVisible();
  await expect(today(page)).toHaveCount(0);
  await expect(stop).toBeHidden();

  await open(page, '/');
  await expect(page.locator('#today-session-title')).toHaveText('Poussée A');
  await open(page, '/program');
  await expect(choice).toBeVisible();
  await expect(stop).toBeHidden();
});

test('programme suivi : sa page s’ouvre dessus, sans montrer la liste un instant', async ({
  page,
}) => {
  await followOneMuscleADay(page);
  // Titres et boutons vus image par image, dès l'ouverture de la page.
  await page.addInitScript(() => {
    const seen = new Set<string>();
    Object.assign(window, { seenTexts: seen });
    const look = (): void => {
      for (const el of document.querySelectorAll<HTMLElement>('#app-outlet h2, #app-outlet button'))
        if (el.getClientRects().length) seen.add(el.innerText.replace(/\s+/g, ' ').trim());
      requestAnimationFrame(look);
    };
    look();
  });
  const seen = async (text: string) =>
    (
      await page.evaluate(() => [...(window as unknown as { seenTexts: Set<string> }).seenTexts])
    ).some((t) => t.startsWith(text));

  await open(page, '/program');
  await expect(page.getByRole('heading', { name: 'Changer de programme' })).toBeVisible();
  // Le relevé se fait à l'image suivante : on l'attend avant de chercher la liste.
  await expect.poll(() => seen('Un muscle par jour')).toBe(true);
  expect(await seen('Choisir un programme')).toBe(false);

  await stored(page, 'kinetic:active-program', { id: '531-bbb', weekIndex: 0 });
  await open(page, '/programs');
  await expect(page.getByRole('button', { name: 'Semaine suivante' })).toBeVisible();
  await expect.poll(() => seen('5/3/1')).toBe(true);
  expect(await seen('Starting Strength')).toBe(false);
});

test('lire un programme publié ne remplace pas celui qu’on suit', async ({ page }) => {
  await followOneMuscleADay(page);
  const home = page.locator('#today-session-title');

  await open(page, '/programs');
  await page
    .getByRole('button', { name: /^5\/3\/1/ })
    .first()
    .click();
  const follow = page.getByRole('button', { name: 'Suivre ce programme' });
  await expect(follow).toBeVisible();
  await page.getByRole('button', { name: 'Semaine suivante' }).click();
  await open(page, '/');
  await expect(home).toHaveText('Pectoraux');

  // Le suivre est un choix : il remplace alors le découpage, et la page s'ouvre sur lui.
  await open(page, '/programs');
  await page
    .getByRole('button', { name: /^5\/3\/1/ })
    .first()
    .click();
  await follow.click();
  await expect(page.getByText('Programme suivi ✓')).toBeVisible();
  await expect(follow).toBeHidden();
  await open(page, '/programs');
  await expect(page.getByText('Programme suivi', { exact: true })).toBeVisible();
  await open(page, '/');
  await expect(home).toBeVisible();
  await expect(home).not.toHaveText('Pectoraux');
});

test('programme publié suivi : sa semaine se lit en français, en entier même en « Très grand »', async ({
  page,
}) => {
  await newProfile(page);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.evaluate(() => localStorage.setItem('kinetic:text-size', 'xlarge'));
  // Un mercredi, rien de fait : les séances du début de semaine ont glissé.
  for (const [id, names, message] of [
    ['gzclp', ['Squat', 'Militaire', 'Couché'], 'Développé militaire lourd passe à vendredi'],
    ['madcow-5x5', ['Lourd', 'Léger', 'Record'], "Jour lourd passe à aujourd'hui"],
    ['531-bbb', ['Militaire', 'Terre', 'Couché', 'Squat'], 'Soulevé de terre passe à jeudi'],
  ] as const) {
    await stored(page, 'kinetic:active-program', { id, weekIndex: 0 });
    await open(page, '/');
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    const under = page
      .getByRole('list', { name: 'Planning de la semaine' })
      .locator('li > span:last-child');
    expect((await under.allInnerTexts()).filter(Boolean), id).toEqual(names);
    const cut = await under.evaluateAll((all) =>
      all.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent),
    );
    expect(cut, id).toEqual([]);
  }
  // Sur sa page, les mêmes jours qu'à l'accueil, écrits à côté du nom.
  await open(page, '/programs');
  await expect(page.locator('.k-stagger > .k-card > div:first-child')).toHaveText([
    /^\s*Développé militaire\s*mercredi\s*$/,
    /^\s*Soulevé de terre\s*jeudi\s*$/,
    /^\s*Développé couché\s*vendredi\s*$/,
    /^\s*Squat\s*samedi\s*$/,
  ]);
});

test('modèles créés par une ancienne version : refaits sur demande, l’historique garde son modèle', async ({
  page,
}) => {
  await followOneMuscleADay(page);

  // Ce que l'ancien bouton « Créer les modèles » écrivait : quatre squats, quelle que soit la séance.
  const squats = ['sq', 'fsq', 'box_sq', 'pause_sq'].map((exerciseId, i) => ({
    exerciseId,
    sets: i ? 3 : 4,
    targetReps: 6 + 2 * i,
    targetRpe: 8,
  }));
  const old = ['Pectoraux', 'Dos', 'Épaules', 'Bras', 'Jambes'].map((name) => ({
    id: `old-${name}`,
    name,
    createdAt: '2026-12-01T10:00:00.000Z',
    exercises: squats,
  }));
  await stored(page, TEMPLATES, old);
  await open(page, '/program');
  await expect(
    page.getByRole('button', { name: /^Marquer Squat barre comme fait$/ }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Refaire les modèles' }).click();
  await expect(page.getByText('5 modèles prêts')).toBeVisible();
  await expect(page.getByRole('button', { name: /Marquer .*squat/i })).toHaveCount(0);
  await expect(today(page)).toHaveCount(4);
  await expect(page.getByRole('button', { name: /^(Refaire|Créer) les modèles$/ })).toBeHidden();
  const ids = (await stored<{ id: string }[]>(page, TEMPLATES))!.map((t) => t.id);
  expect(ids).toEqual(old.map((t) => t.id));
});
