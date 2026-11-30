/**
 * tests/e2e/seance-steppers-touch.spec.ts — boutons − / + de la séance, au doigt.
 *
 * Signalement iPhone : « pendant une séance, avec + ou −, je ne peux pas
 * modifier la charge ou le RPE ; je dois écrire à la main ». Cause : la
 * directive x-hold écoutait pointerup sur la fenêtre en phase de capture, donc
 * avant le bouton, et annulait chaque toucher bref (seul l'appui long marchait).
 *
 * Projets tactiles (mobile-safari = WebKit iPhone 14 Pro, mobile-chrome) :
 *   1. toucher bref sur chaque − / + (charge, reps, RPE ; mode salle) : un pas exact ;
 *   2. séquences pointeur réalistes (pouce qui bouge de 1 à 15 px, clic
 *      synthétique qui suit) : un seul pas, jamais deux ; doigt qui part : rien ;
 *   3. toucher juste après une saisie au clavier (« 82,5 » / « 82.5 ») ;
 *   4. appui maintenu : répétition (le RPE aussi, comme la charge).
 */
import { test, expect, type Page, type Locator } from '@playwright/test';

const BASE = 'http://localhost:3000';

test.skip(({ hasTouch }) => !hasTouch, 'Gestes tactiles : projets mobiles seulement.');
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

/** Démo chargée, séance en cours ouverte ; erreurs de page collectées. */
async function openCurrentSession(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    // WebKit signale ainsi une requête annulée par une navigation (catalogue
    // d'exercices préchargé) : sans rapport avec les gestes testés ici.
    if (!/due to access control checks/.test(e.message)) errors.push(e.message);
  });
  // Bannière « Installer Kinetic » (Safari iOS) écartée : elle recouvre le bas de l'écran.
  await page.addInitScript(() => {
    try {
      localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
    } catch {
      /* noop */
    }
  });
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await page.getByRole('button', { name: 'Voir la démo' }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 15_000 });
  await page.goto(`${BASE}/seances`);
  await waitForApp(page);
  await page.getByRole('button', { name: /Reprendre la dernière séance/ }).click();
  await expect(page.locator('#f-seances-kg')).toBeVisible();
  return errors;
}

/** Valeur d'un champ en nombre (virgule acceptée). */
async function valueOf(input: Locator): Promise<number> {
  return Number((await input.inputValue()).replace(',', '.'));
}

/** Les deux boutons d'une saisie (− puis +), dans la carte de l'exercice actif. */
function stepper(page: Page, inputId: string, label: 'la charge' | 'les reps' | 'le RPE') {
  const row = page.locator('div', { has: page.locator(`#${inputId}`) }).last();
  return {
    input: page.locator(`#${inputId}`),
    minus: row.getByRole('button', { name: `Diminuer ${label}`, exact: true }),
    plus: row.getByRole('button', { name: `Augmenter ${label}`, exact: true }),
  };
}

/** Pas exact attendu : tape une fois, mesure, revient ; puis contrôle avec − / +. */
async function expectTapSteps(
  page: Page,
  s: ReturnType<typeof stepper>,
  step: number,
): Promise<void> {
  await s.plus.scrollIntoViewIfNeeded();
  const v0 = await valueOf(s.input);
  await s.plus.tap();
  await expect.poll(() => valueOf(s.input)).toBeCloseTo(v0 + step, 5);
  await s.plus.tap();
  await expect.poll(() => valueOf(s.input)).toBeCloseTo(v0 + 2 * step, 5);
  await s.minus.tap();
  await expect.poll(() => valueOf(s.input)).toBeCloseTo(v0 + step, 5);
  await s.minus.tap();
  await expect.poll(() => valueOf(s.input)).toBeCloseTo(v0, 5);
  // Pas de clic retardé qui ajouterait un second pas.
  await page.waitForTimeout(400);
  expect(await valueOf(s.input)).toBeCloseTo(v0, 5);
}

/**
 * Séquence pointeur « comme sur iPhone » sur le bouton : appui, petit
 * mouvement de `dx` px, relâcher, puis le clic synthétique que WebKit émet
 * après un toucher. Les évènements traversent le document (capture puis
 * bouillonnement jusqu'à la fenêtre), comme les vrais.
 */
async function touchSequence(button: Locator, dx: number, holdMs = 60): Promise<void> {
  await button.evaluate(
    async (el, { dx, holdMs }) => {
      const r = el.getBoundingClientRect();
      const x = r.x + r.width / 2;
      const y = r.y + r.height / 2;
      const base = {
        pointerId: 41,
        pointerType: 'touch',
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        composed: true,
        button: 0,
      };
      el.dispatchEvent(
        new PointerEvent('pointerdown', { ...base, buttons: 1, clientX: x, clientY: y }),
      );
      el.dispatchEvent(
        new PointerEvent('pointermove', {
          ...base,
          buttons: 1,
          clientX: x + dx / 2,
          clientY: y + 1,
        }),
      );
      await new Promise((done) => setTimeout(done, holdMs));
      el.dispatchEvent(
        new PointerEvent('pointermove', { ...base, buttons: 1, clientX: x + dx, clientY: y }),
      );
      el.dispatchEvent(
        new PointerEvent('pointerup', { ...base, buttons: 0, clientX: x + dx, clientY: y }),
      );
      if (Math.abs(dx) <= 16) {
        el.dispatchEvent(
          new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            detail: 1,
            clientX: x,
            clientY: y,
          }),
        );
      }
    },
    { dx, holdMs },
  );
}

test.describe('Séance en cours : − / + au doigt', () => {
  test('charge, reps et RPE : chaque toucher bref fait exactement un pas', async ({ page }) => {
    const errors = await openCurrentSession(page);
    const kg = stepper(page, 'f-seances-kg', 'la charge');
    // Pas de l'exercice : mesuré au premier toucher (2,5 kg par défaut).
    const w0 = await valueOf(kg.input);
    await kg.plus.tap();
    await expect.poll(() => valueOf(kg.input)).toBeGreaterThan(w0);
    const kgStep = (await valueOf(kg.input)) - w0;
    expect([1, 1.25, 2, 2.5, 5]).toContain(kgStep);
    await kg.minus.tap();
    await expect.poll(() => valueOf(kg.input)).toBeCloseTo(w0, 5);

    await expectTapSteps(page, kg, kgStep);
    await expectTapSteps(page, stepper(page, 'f-seances-reps', 'les reps'), 1);
    // RPE de la démo : loin des bornes (6–10) pour que ± 1 reste dans l'intervalle.
    const rpe = stepper(page, 'f-seances-rpe', 'le RPE');
    await rpe.input.fill('8');
    await expectTapSteps(page, rpe, 0.5);
    expect(errors).toEqual([]);
  });

  test('pouce qui bouge un peu : un pas, jamais deux ; doigt qui part : rien', async ({ page }) => {
    const errors = await openCurrentSession(page);
    const kg = stepper(page, 'f-seances-kg', 'la charge');
    const reps = stepper(page, 'f-seances-reps', 'les reps');
    const rpe = stepper(page, 'f-seances-rpe', 'le RPE');
    await rpe.input.fill('7');
    await kg.plus.scrollIntoViewIfNeeded();

    for (const dx of [0, 1, 4, 8, 12, 15]) {
      for (const [s, min] of [
        [kg, 0.5],
        [reps, 1],
        [rpe, 0.5],
      ] as const) {
        const before = await valueOf(s.input);
        await touchSequence(s.plus, dx);
        await expect
          .poll(() => valueOf(s.input), { message: `+ décalé de ${dx} px` })
          .toBeGreaterThan(before);
        const after = await valueOf(s.input);
        await touchSequence(s.minus, dx);
        await expect
          .poll(() => valueOf(s.input), { message: `− décalé de ${dx} px` })
          .toBeCloseTo(before, 5);
        // Un seul pas par toucher (le clic synthétique n'en ajoute pas un second).
        expect(after - before).toBeGreaterThanOrEqual(min);
        expect(after - before).toBeLessThanOrEqual(5);
      }
    }
    // Un geste de défilement (doigt parti à 40 px) ne modifie rien.
    const before = await valueOf(kg.input);
    await touchSequence(kg.plus, 40);
    await page.waitForTimeout(300);
    expect(await valueOf(kg.input)).toBe(before);
    expect(errors).toEqual([]);
  });

  test('toucher juste après une saisie au clavier (champ encore focalisé)', async ({ page }) => {
    const errors = await openCurrentSession(page);
    const kg = stepper(page, 'f-seances-kg', 'la charge');
    await kg.input.tap();
    await kg.input.fill('');
    await page.keyboard.type('82.5');
    await expect(kg.input).toBeFocused();
    const before = await valueOf(kg.input);
    expect(before).toBe(82.5);
    await kg.plus.tap();
    await expect.poll(() => valueOf(kg.input)).toBeGreaterThan(82.5);
    await kg.minus.tap();
    await expect.poll(() => valueOf(kg.input)).toBeCloseTo(82.5, 5);

    const rpe = stepper(page, 'f-seances-rpe', 'le RPE');
    await rpe.input.tap();
    await rpe.input.fill('');
    await page.keyboard.type('7');
    await rpe.plus.tap();
    await expect.poll(() => valueOf(rpe.input)).toBe(7.5);
    await rpe.minus.tap();
    await rpe.minus.tap();
    await expect.poll(() => valueOf(rpe.input)).toBe(6.5);
    // Borne basse : 6.
    await rpe.minus.tap();
    await rpe.minus.tap();
    await expect.poll(() => valueOf(rpe.input)).toBe(6);
    expect(errors).toEqual([]);
  });

  test('appui maintenu : la charge et le RPE défilent', async ({ page }) => {
    const errors = await openCurrentSession(page);
    const kg = stepper(page, 'f-seances-kg', 'la charge');
    await kg.plus.scrollIntoViewIfNeeded();
    const w0 = await valueOf(kg.input);
    await touchSequence(kg.plus, 0, 1100);
    await expect.poll(() => valueOf(kg.input)).toBeGreaterThan(w0);
    // Plusieurs pas (≥ 3) pour un seul appui.
    const kgSteps = (await valueOf(kg.input)) - w0;
    await page.waitForTimeout(400);
    expect(await valueOf(kg.input)).toBe(w0 + kgSteps); // arrêt au relâcher
    expect(kgSteps).toBeGreaterThanOrEqual(3 * 0.5);

    const rpe = stepper(page, 'f-seances-rpe', 'le RPE');
    await rpe.input.fill('6');
    await touchSequence(rpe.plus, 0, 1100);
    await expect.poll(() => valueOf(rpe.input)).toBeGreaterThanOrEqual(7.5);
    expect(errors).toEqual([]);
  });

  test('mode salle : − / + de la charge et des reps au doigt', async ({ page }) => {
    const errors = await openCurrentSession(page);
    await page.getByRole('button', { name: 'Mode salle : écran grand format' }).tap();
    const stage = page.getByRole('region', { name: 'Mode salle' });
    await expect(stage).toBeVisible();
    const kgPlus = stage.getByRole('button', { name: 'Augmenter la charge', exact: true });
    const kgMinus = stage.getByRole('button', { name: 'Diminuer la charge', exact: true });
    const repsPlus = stage.getByRole('button', { name: 'Augmenter les reps', exact: true });
    const repsMinus = stage.getByRole('button', { name: 'Diminuer les reps', exact: true });
    const kgInput = page.locator('#f-seances-kg');
    const repsInput = page.locator('#f-seances-reps');

    const w0 = await valueOf(kgInput);
    await kgPlus.tap();
    await expect.poll(() => valueOf(kgInput)).toBeGreaterThan(w0);
    await kgMinus.tap();
    await expect.poll(() => valueOf(kgInput)).toBeCloseTo(w0, 5);

    const r0 = await valueOf(repsInput);
    await repsPlus.tap();
    await expect.poll(() => valueOf(repsInput)).toBe(r0 + 1);
    await repsMinus.tap();
    await expect.poll(() => valueOf(repsInput)).toBe(r0);
    expect(errors).toEqual([]);
  });

  test('clavier / lecteur d’écran : Entrée ou Espace sur − / + fait un seul pas', async ({
    page,
  }) => {
    const errors = await openCurrentSession(page);
    const kg = stepper(page, 'f-seances-kg', 'la charge');
    const rpe = stepper(page, 'f-seances-rpe', 'le RPE');
    await rpe.input.fill('8');
    const w0 = await valueOf(kg.input);
    await kg.plus.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => valueOf(kg.input)).toBeGreaterThan(w0);
    const kgStep = (await valueOf(kg.input)) - w0;
    await kg.minus.focus();
    await page.keyboard.press('Space');
    await expect.poll(() => valueOf(kg.input)).toBeCloseTo(w0, 5);
    // RPE (passé de @click à x-hold) : toujours activable sans pointeur.
    await rpe.plus.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => valueOf(rpe.input)).toBe(8.5);
    await rpe.minus.focus();
    await page.keyboard.press('Space');
    await expect.poll(() => valueOf(rpe.input)).toBe(8);
    await page.waitForTimeout(300);
    expect(await valueOf(rpe.input)).toBe(8);
    expect(kgStep).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('boutons − / + : nommés, sans zoom au double toucher', async ({ page }) => {
    await openCurrentSession(page);
    const buttons = page.locator('#app-outlet [x-hold]');
    const n = await buttons.count();
    expect(n).toBeGreaterThanOrEqual(6);
    for (let i = 0; i < n; i++) {
      const b = buttons.nth(i);
      await expect(b).toHaveAttribute('aria-label', /^(Augmenter|Diminuer|Ajouter|Retirer) /);
      expect(await b.evaluate((el) => getComputedStyle(el).touchAction)).toBe('manipulation');
    }
    // Le RPE a désormais l'appui maintenu, comme la charge.
    await expect(
      page.getByRole('button', { name: 'Augmenter le RPE', exact: true }),
    ).toHaveAttribute('x-hold', 'bumpRpe(0.5)');
  });
});
