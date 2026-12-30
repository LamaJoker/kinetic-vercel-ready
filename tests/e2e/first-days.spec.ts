/**
 * tests/e2e/first-days.spec.ts — Premiers jours : rien n'est encore enregistré.
 *
 *   1. Progression, Records et Amis montrent un exemple, marqué comme tel, lisible en sombre et en
 *      clair, jusqu'au plus petit écran ; rien ne s'y touche ;
 *   2. « Importer mon historique » (Strong, Hevy) remplit la page ouverte, et l'exemple s'en va ;
 *   3. un message bref ne se pose plus sur les boutons d'une feuille : au premier lancement par un
 *      lien reçu, « Profil créé » couvrait « Copier le lien » (iPhone) ou « Ajouter à mes modèles » ;
 *   4. « Commencer la séance » ne bouge plus une fois montré : la place de l'avis du coach, qui n'a
 *      rien à dire avant une séance terminée, se retirait et le bouton remontait sous le doigt.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { paleTexts } from './support/contrast';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';
import { expectThumb, scrollToFigure, thumbs } from './support/figure';
import { simulateNotch } from './support/notch';
import { textSpill, underMessage } from './support/room';

test.describe.configure({ timeout: 90_000 });

const errors: string[] = [];
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|Content Security|is not defined/i.test(m.text()) && m.type() !== 'log')
      errors.push(m.text());
  });
});
test.afterEach(() => expect(errors).toEqual([]));

/** Entré dans l'app, rien d'enregistré. */
const newcomer = (page: Page): Promise<unknown> =>
  page.addInitScript(() => Object.assign(window, { __kineticSkipOnboarding: true }));
const example = (page: Page) => page.getByRole('region', { name: 'Exemple' });
const message = (page: Page, text: string) =>
  page.locator('.k-toast-stack > .k-toast').filter({ hasText: text });

for (const [label, look] of [
  ['sombre', { mode: 'dark', width: 390, height: 844, text: 'normal' }],
  ['clair, 320 px, « Très grand »', { mode: 'light', width: 320, height: 568, text: 'xlarge' }],
] as const)
  test(`pages vides : un exemple marqué comme tel, thème ${label}`, async ({ page }, info) => {
    await newcomer(page);
    await page.setViewportSize({ width: look.width, height: look.height });
    await page.addInitScript(({ mode, text }) => {
      localStorage.setItem('kinetic:theme-mode', mode);
      localStorage.setItem('kinetic:text-size', text);
    }, look);
    for (const path of ['/progression', '/records', '/amis']) {
      await page.goto(path);
      const area = example(page);
      await expect(area).toContainText(/chiffres sont inventés\./);
      await expect(area.locator('a, button, input, [tabindex]')).toHaveCount(0);
      if (path === '/progression') await scrollToFigure(area.locator('canvas'));
      if (path === '/records') {
        await expect(thumbs(area)).toHaveCount(3);
        for (const box of await thumbs(area).all()) await expectThumb(box);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        `${path} : pas plus large que l’écran`,
      ).toBeLessThanOrEqual(0);
      const actions = page.locator('#app-outlet').locator('.k-btn, .k-btn-2, .k-btn-primary');
      for (const button of await actions.filter({ visible: true }).all())
        expect(await textSpill(button), (await button.textContent())?.trim()).toBe(0);
      if (info.project.name === 'mobile-chrome')
        await expect.poll(() => paleTexts(page), { message: path }).toEqual([]);
      const axe = await new AxeBuilder({ page })
        .include('#app-outlet')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(axe.violations.map((v) => `${v.id} ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
    }
  });

const STRONG = [
  'Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,Workout Duration,RPE',
  '"2026-11-02 18:30:00","Push","Bench Press (Barbell)",1,70,8,,,"","",1h,8',
  '"2026-11-04 18:30:00","Pull","Bent Over Row (Barbell)",1,60,8,,,"","",1h,8',
].join('\n');
const HEVY = [
  '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"',
  '"Jambes","3 Nov 2026, 18:30","3 Nov 2026, 19:32","","Squat (Barbell)",,"",0,"normal",100,5,,,8',
].join('\n');
const pick = (page: Page, name: string, text: string): Promise<void> =>
  page
    .getByLabel('Importer mon historique')
    .setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });

test('Progression vide : l’historique de Strong la remplit sur place', async ({ page }) => {
  await newcomer(page);
  await page.goto('/progression');
  await expect(example(page)).toBeVisible();
  // Un autre fichier : on sait lequel choisir, et on peut recommencer.
  await pick(page, 'courses.csv', 'Nom,Prix\nPain,1.2');
  await expect(message(page, 'Choisis l’export .csv de Strong ou Hevy.')).toBeVisible();
  await expect(example(page)).toBeVisible();

  await pick(page, 'strong.csv', STRONG);
  await expect(message(page, '2 séances importées')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ta semaine' })).toBeVisible();
  await expect(example(page)).toHaveCount(0);
  await expect(page.getByLabel('Importer mon historique')).toHaveCount(0);

  // Enregistré : Records a les siens, sans exemple.
  await page.goto('/records');
  await expect(page.getByText('Développé couché', { exact: true })).toBeVisible();
  await expect(page.getByText('Rowing barre', { exact: true })).toBeVisible();
  await expect(example(page)).toHaveCount(0);
});

test('Records vide : le fichier de Hevy apporte les siens', async ({ page }) => {
  await newcomer(page);
  await page.goto('/records');
  await expect(example(page)).toBeVisible();
  await pick(page, 'workouts.csv', HEVY);
  await expect(message(page, '1 séance importée')).toBeVisible();
  await expect(example(page)).toHaveCount(0);
  await expect(page.getByText('100 kg × 5')).toBeVisible();
});

/** Les messages restent affichés, le temps de regarder ce qu'ils cachent. */
const holdMessages = (page: Page): Promise<unknown> =>
  page.addInitScript(() => {
    const later = window.setTimeout;
    const held = (run: TimerHandler, ms?: number, ...args: unknown[]): number =>
      later(run, ms === 3500 ? 60_000 : ms, ...args);
    window.setTimeout = held as typeof window.setTimeout;
  });

test('premier lancement par un lien reçu : « Profil créé » laisse la feuille se toucher', async ({
  page,
  isMobile,
}) => {
  await holdMessages(page);
  if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
  const seance = Buffer.from(
    JSON.stringify({ n: 'Dos du mardi', e: [{ i: 'row', s: 4, r: 8, p: 8, w: 60 }] }),
  ).toString('base64url');
  await page.goto(`/#import=v1.${seance}`);
  const sheet = page.getByRole('dialog', { name: 'Dos du mardi' });
  await sheet.getByRole('button', { name: isMobile ? 'Continuer ici' : 'C’est noté' }).click();
  await page.getByRole('button', { name: 'Créer mon profil' }).click();

  const add = sheet.getByRole('button', { name: 'Ajouter à mes modèles' });
  await expect(add).toBeVisible();
  const created = message(page, 'Profil créé');
  await expect(created).toBeVisible();
  expect(await underMessage(page)).toEqual([]);
  // Le message est encore là : le bouton se touche quand même.
  await add.click({ timeout: 5_000 });
  await expect(sheet).toHaveCount(0);

  // Feuille fermée : les messages reviennent en bas, au-dessus de la barre d'onglets.
  await expect(created).toBeVisible();
  const height = page.viewportSize()!.height;
  await expect.poll(async () => (await created.boundingBox())!.y).toBeGreaterThan(height / 2);
});

test('première séance : « Commencer la séance » ne bouge pas une fois montré', async ({ page }) => {
  await newcomer(page);
  // Le coach se lit après la séance, plus longtemps sur un téléphone lent.
  await page.route(/\/coach-[\w-]+\.js$/, async (route) => {
    await new Promise((done) => setTimeout(done, 400));
    await route.continue();
  });
  // Hauteurs de la carte, image par image, une fois son bouton prêt depuis l'image d'avant (Alpine
  // masque un bloc à l'image qui suit).
  await page.addInitScript(() => {
    const seen = new Set<number>();
    Object.assign(window, { cardHeights: seen });
    let ready = false;
    const look = (): void => {
      const card = document.querySelector<HTMLElement>('section[aria-label="Séance du jour"]');
      const start = card?.querySelector<HTMLButtonElement>('.k-btn-primary');
      if (ready && card?.offsetHeight) seen.add(card.offsetHeight);
      ready = !!start && !start.disabled;
      requestAnimationFrame(look);
    };
    look();
  });
  await page.goto('/seances');
  const card = page.getByRole('region', { name: 'Séance du jour' });
  await expect(card.getByRole('button', { name: 'Commencer la séance' })).toBeEnabled();
  const seen = () =>
    page.evaluate(() => [...(window as unknown as { cardHeights: Set<number> }).cardHeights]);
  await expect.poll(async () => (await seen()).length).toBeGreaterThan(0);
  await page.waitForTimeout(900);
  expect(await seen()).toEqual([await card.evaluate((el: HTMLElement) => el.offsetHeight)]);
  await card.getByRole('button', { name: 'Commencer la séance' }).click();
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
});

test('aucun message ne cache un bouton ou un champ d’une feuille ouverte', async ({ page }) => {
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);
  const sizes = [
    { width: 390, height: 844, notch: false },
    { width: 390, height: 844, notch: true },
    { width: 320, height: 568, notch: false },
  ];
  for (const [path, open] of [
    ['/nutrition', 'Ajouter un aliment au repas Matin'],
    ['/progression', 'Ajouter'],
    ['/profile', /^Écrire un retour/],
  ] as const)
    for (const { notch, ...size } of sizes) {
      await page.setViewportSize(size);
      await page.goto(path);
      await page.getByRole('button', { name: open }).first().click();
      if (notch) await simulateNotch(page);
      await expect(page.getByRole('dialog')).toBeVisible();
      // Deux au même moment : seul le dernier s'affiche.
      await page.evaluate(() => {
        for (const message of [
          'Open Food Facts ne répond pas. Réessaie avec du réseau.',
          'Hors ligne : ta saisie est gardée sur cet appareil et partira plus tard.',
        ]) {
          const detail = { kind: 'info', message, duration: 30_000 };
          window.dispatchEvent(new CustomEvent('kinetic:notify', { detail }));
        }
      });
      await expect(message(page, 'Hors ligne')).toBeVisible();
      expect(
        await underMessage(page),
        `${path}, ${size.width} px${notch ? ', encoche' : ''}`,
      ).toEqual([]);
    }
});
