/**
 * tests/e2e/session-large-text.spec.ts — séance, mode salle et minuteurs : petit écran, grand texte.
 *
 * Rien ne sort de l'écran, et aucun chiffre ne recouvre un bouton ni ne déborde de sa tuile
 * ou de son anneau (le « + » du mode salle était caché derrière « 102,5 »).
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';
import { pickExercise } from './support/pick-exercise';
import { covers, textSpill } from './support/room';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 90_000 });

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.evaluate(() => document.fonts.ready);
}

async function demoAt(page: Page, width: number, textSize: string, path: string): Promise<void> {
  await page.setViewportSize({ width, height: 740 });
  await page.addInitScript((size) => localStorage.setItem('kinetic:text-size', size), textSize);
  await page.goto(`${BASE}/onboarding`);
  await ready(page);
  await clickDemoAndWaitForReload(page);
  await page.goto(BASE + path);
  await ready(page);
}

/**
 * Part du champ que prend ce nombre, avec ses chiffres de même largeur : au-delà de 97 %, un vieux
 * Safari le coupe déjà (« 102,5 » finissait en « 10… »).
 */
const share = (field: Locator, text: string) =>
  field.evaluate((el, value) => {
    const st = getComputedStyle(el);
    const copy = document.createElement('span');
    copy.textContent = value;
    copy.style.cssText = 'position: absolute; visibility: hidden';
    for (const rule of ['font-weight', 'font-size', 'font-family', 'font-variant'])
      copy.style.setProperty(rule, st.getPropertyValue(rule));
    document.body.append(copy);
    const need = copy.getBoundingClientRect().width;
    copy.remove();
    return need / (el.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight));
  }, text);

/** Lignes que prend ce texte à l'écran. */
const linesOf = (text: Locator) =>
  text.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const middles = [...range.getClientRects()]
      .filter((r) => r.width > 0)
      .map((r) => (r.top + r.bottom) / 2);
    // Un chiffre plus gros que « kg » sur la même ligne : le milieu ne bouge que de peu.
    return middles.sort((a, b) => a - b).filter((m, i, all) => i === 0 || m - all[i - 1]! > 8)
      .length;
  });

const pageOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Largeur que le texte prend en trop par rapport au conteneur `selector` (0 : il tient). */
const spill = (text: Locator, selector: string) =>
  text.evaluateAll((nodes, sel) => {
    const over = nodes
      .filter((node) => node.getClientRects().length > 0)
      .map((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const box = node.closest(sel)!.getBoundingClientRect();
        const r = range.getBoundingClientRect();
        return Math.max(r.right - box.right, box.left - r.left);
      });
    if (over.length === 0) throw new Error('aucun texte affiché');
    return Math.max(0, Math.round(Math.max(...over)));
  }, selector);

for (const [width, size, label] of [
  [320, 'normal', 'taille normale'],
  [360, 'normal', 'taille normale'],
  [390, 'large', '« Grand »'],
  [360, 'xlarge', '« Très grand »'],
  [320, 'xlarge', '« Très grand »'],
] as const) {
  test(`${width} px, ${label} : séance et mode salle entiers`, async ({ page }) => {
    await demoAt(page, width, size, '/seances');
    await page.getByRole('button', { name: /^Séance libre Commencer/ }).click();
    await pickExercise(page, 'squat barre', 'sq');
    const button = (name: string | RegExp) =>
      page.getByRole('button', { name }).filter({ visible: true }).first();
    const save = page.getByRole('button', { name: 'Sauver', exact: true });
    const restPreset = button(/Durée du repos/);

    // Page : tous les boutons dans l'écran, la durée du repos sur une ligne.
    await expect(save).toBeVisible();
    expect(await pageOverflow(page), 'page trop large').toBeLessThanOrEqual(1);
    for (const b of [button('Mode salle'), save, restPreset, button('Lancer le repos')]) {
      const box = await b.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    expect(await linesOf(restPreset.getByText(/^\d+\ss$/)), '« 90 s » coupé en deux').toBe(1);

    // Charge, reps et RPE se lisent en entier ; leurs « + » restent dans l'écran.
    for (const [id, text] of [
      ['#f-seances-reps', '15'],
      ['#f-seances-rpe', '9,5'],
    ] as const)
      expect(await share(page.locator(id), text), `${id} : « ${text} » coupé`).toBeLessThan(0.97);
    // « 101,25 » : la demi-hausse que le coach conseille quand un exercice stagne.
    const typed = page.locator('#f-seances-kg');
    await expect(typed).toHaveValue('105');
    for (const text of ['101.25', '102.5', '105']) {
      await typed.fill(text);
      await expect
        .poll(() => share(typed, text), { message: `charge « ${text} » coupée` })
        .toBeLessThan(0.97);
    }
    const more = await button('Augmenter le RPE').boundingBox();
    expect(more!.x + more!.width, '« + » du RPE hors de sa carte').toBeLessThanOrEqual(width - 20);

    // Feuille Historique : les repères tiennent dans leur tuile.
    await button(/^Historique/).click();
    const stats = page.locator('.k-sheet .k-stat.text-base').filter({ visible: true });
    await expect(stats.first()).toBeVisible();
    expect(await spill(stats, '.rounded-xl'), 'repère hors de sa tuile').toBe(0);
    await page.keyboard.press('Escape');
    await expect(stats.first()).toBeHidden();

    // Mode salle : un nombre à décimale ne cache ni « − » ni « + ».
    await button(/^Mode salle/).click();
    const stage = page.getByRole('region', { name: 'Mode salle' });
    const minus = stage.getByRole('button', { name: 'Diminuer la charge' });
    const plus = stage.getByRole('button', { name: 'Augmenter la charge' });
    await minus.click();
    const load = stage.locator('.k-stage-digits').filter({ hasText: /^102,5$/ });
    await expect(load).toBeVisible();
    expect(await covers(load, minus), '« 102,5 » sur « − »').toBe(false);
    expect(await covers(load, plus), '« 102,5 » sur « + »').toBe(false);
    await stage.getByRole('button', { name: 'Valider la série' }).click();
    const rest = stage.getByRole('timer', { name: 'Repos restant' });
    await expect(rest).toHaveText(/^\d:\d\d$/);
    expect(await spill(rest, '.k-ring-box'), 'repos hors de son anneau').toBe(0);
    const quit = stage.getByRole('button', { name: 'Quitter le mode salle' });
    expect(await linesOf(quit), '« Quitter le mode salle » trop haut').toBeLessThanOrEqual(2);
    await quit.click();

    // Longue séance : « 105:00 » n'est pas caché par « Sauver ».
    await page.clock.fastForward(105 * 60_000);
    const clock = page.locator('.k-hero .k-stat').filter({ hasText: /^10\d:\d\d$/ });
    await expect(clock).toBeVisible();
    expect(await covers(clock, save), 'chrono caché par « Sauver »').toBe(false);

    // Grosse séance : le volume se lit en entier (« 5 230 kg » finissait en « 5… »).
    await page.locator('#f-seances-kg').fill('220');
    await page.locator('#f-seances-reps').fill('20');
    await button('+ Série').click();
    const volume = page.locator('.k-hero dd').filter({ hasText: /\d\s\d{3}\s*kg/ });
    await expect(volume).toBeVisible();
    const cut = await volume.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(cut, 'volume coupé').toBeLessThanOrEqual(0);

    // Séries faites : la charge et les reps d'un seul tenant, dans la ligne.
    const done = page.getByTitle('Modifier la série').filter({ visible: true });
    await expect(done).toHaveCount(2);
    for (const [i, text] of [
      /^\s*102,5\s*kg\s*×\s*\d+\s*$/,
      /^\s*220\s*kg\s*×\s*20\s*$/,
    ].entries()) {
      const row = done.nth(i);
      const load = row.locator('.whitespace-nowrap').filter({ visible: true }).first();
      await expect(load).toHaveText(text);
      expect(await linesOf(load), 'charge coupée en deux').toBe(1);
      expect(await textSpill(row), 'série hors de sa ligne').toBeLessThanOrEqual(1);
    }
  });
}

test('petit écran : toutes les séries de la dernière fois, et la charge d’une série au temps', async ({
  page,
}) => {
  await demoAt(page, 360, 'normal', '/seances');
  await page.getByRole('button', { name: /^Séance libre Commencer/ }).click();
  await pickExercise(page, 'tirage vertical', 'lat');
  // « (Tirage A, il y a 4 j) » prend plus de place que « (Pull A, il y a 4 j) ».
  const last = page.getByText(/^Dernière\sfois\s\(Tirage\sA/).filter({ visible: true });
  await expect(last).toHaveText(/·\s62,5×8$/);
  expect(await last.evaluate((el) => el.scrollHeight - el.clientHeight), 'série cachée').toBe(0);

  await pickExercise(page, 'planche', 'plank');
  const load = page.locator('#f-seances-timed-kg').filter({ visible: true });
  await load.fill('102.5');
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 740 });
    await expect
      .poll(() => share(load, '102,5'), { message: `« 102,5 » coupé à ${width} px` })
      .toBeLessThan(0.97);
  }
});

for (const [size, label] of [
  ['large', '« Grand »'],
  ['xlarge', '« Très grand »'],
] as const) {
  test(`${label} : le décompte d’un minuteur tient dans son anneau`, async ({ page }) => {
    await demoAt(page, 390, size, '/minuteurs');
    await page
      .getByRole('button', { name: /^(Démarrer|Lancer|Commencer)/ })
      .first()
      .click();
    const digits = page.getByRole('timer', { name: 'Minuteur en cours' }).locator('.k-ring-box p');
    // Deux affichages qui se relaient : le temps de la phase, et le décompte « Prêt » en géant.
    const [clock, countdown] = [digits.nth(0), digits.nth(1)];
    await expect(clock).toBeHidden();
    await expect(countdown).toHaveText(/^\d+$/);
    expect(await spill(countdown, '.k-ring-box'), 'décompte hors de son anneau').toBe(0);
    await page.clock.fastForward(12_000);
    await expect(countdown).toBeHidden();
    await expect(clock).toHaveText(/^\d+:\d\d$/);
    expect(await spill(clock, '.k-ring-box'), 'temps hors de son anneau').toBe(0);
  });
}
