/**
 * tests/e2e/session-large-text.spec.ts — séance, mode salle et minuteurs : petit écran, grand texte.
 *
 * Rien ne sort de l'écran, et aucun chiffre ne recouvre un bouton ni ne déborde de sa tuile
 * ou de son anneau (le « + » du mode salle était caché derrière « 102,5 »).
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';
import { pickExercise } from './support/pick-exercise';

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

/** Pixels qui manquent au champ pour montrer ce nombre en entier. */
const missing = (field: Locator, text: string) =>
  field.evaluate((el, value) => {
    const st = getComputedStyle(el);
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    const room = el.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
    return Math.max(0, Math.round(ctx.measureText(value).width - room));
  }, text);

const pageOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Le texte dessiné (qui peut dépasser de sa boîte) recouvre-t-il cet élément ? */
async function covers(text: Locator, other: Locator): Promise<boolean> {
  const target = await other.boundingBox();
  if (!target) throw new Error('élément absent de l’écran');
  return text.evaluate((node, box) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    const x = Math.min(r.right, box.x + box.width) - Math.max(r.left, box.x);
    const y = Math.min(r.bottom, box.y + box.height) - Math.max(r.top, box.y);
    return x > 1 && y > 1;
  }, target);
}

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
    const lines = await restPreset
      .getByText(/^\d+\ss$/)
      .evaluate((el) => new Set([...el.getClientRects()].map((r) => Math.round(r.top))).size);
    expect(lines, '« 90 s » coupé en deux').toBe(1);

    // Charge, reps et RPE se lisent en entier ; leurs « + » restent dans l'écran.
    for (const [id, text] of [
      ['#f-seances-kg', '102,5'],
      ['#f-seances-reps', '15'],
      ['#f-seances-rpe', '9,5'],
    ] as const)
      expect(await missing(page.locator(id), text), `${id} : « ${text} » coupé`).toBe(0);
    const more = await button('Augmenter le RPE').boundingBox();
    expect(more!.x + more!.width, '« + » du RPE hors de sa carte').toBeLessThanOrEqual(width - 20);

    // Feuille Historique : les repères tiennent dans leur tuile.
    await button(/^Historique/).click();
    const stats = page.locator('.grid-cols-3 .k-stat.text-base').filter({ visible: true });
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
    await stage.getByRole('button', { name: 'Quitter le mode salle' }).click();

    // Longue séance : « 105:00 » n'est pas caché par « Sauver ».
    await page.clock.fastForward(105 * 60_000);
    const clock = page.locator('.k-hero .k-stat').filter({ hasText: /^10\d:\d\d$/ });
    await expect(clock).toBeVisible();
    expect(await covers(clock, save), 'chrono caché par « Sauver »').toBe(false);
  });
}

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
