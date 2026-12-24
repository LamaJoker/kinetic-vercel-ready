/**
 * tests/e2e/exercise-guide.spec.ts — voir le geste, remplacer un exercice.
 *
 *   1. fiche ouverte depuis la recherche, avant d'ajouter : mannequin 3D et étapes ;
 *   2. en séance : il bouge, se met en pause, se tourne du doigt ou du bouton ;
 *   3. mouvement réduit : pose immobile ; appareil sans 3D : le schéma ;
 *   4. remplacer après une série : la série reste sur l'exercice fait, le nouveau suit.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';
import { exerciseSearch, pickExercise } from './support/pick-exercise';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 90_000 });

async function freeSession(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  const ready = async () => {
    await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  };
  await page.goto(`${BASE}/onboarding`);
  await ready();
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/seances`);
  await ready();
  await page.getByRole('button', { name: /^Séance libre Commencer/ }).click();
  return errors;
}

/** Image du mannequin : points peints, et une empreinte qui change dès qu'il bouge. */
function picture(canvas: Locator): Promise<{ painted: number; print: number }> {
  return canvas.evaluate((el) => {
    const c = el as HTMLCanvasElement;
    if (!c.width) return { painted: 0, print: 0 };
    const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
    let painted = 0;
    let print = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! < 200) continue;
      painted++;
      print = (print * 31 + data[i]! + data[i + 1]! + i) | 0;
    }
    return { painted, print };
  });
}

/** Le mannequin est dessiné : une bonne part du cadre est peinte. */
async function expectFigure(canvas: Locator): Promise<void> {
  await expect(canvas).toBeVisible();
  await expect.poll(async () => (await picture(canvas)).painted).toBeGreaterThan(3000);
}

async function openInSession(page: Page): Promise<Locator> {
  await pickExercise(page, 'squat barre', 'sq');
  await page.getByRole('button', { name: 'Voir comment exécuter cet exercice' }).last().click();
  const frame = page.locator('.k-ill-frame').filter({ visible: true });
  await frame.scrollIntoViewIfNeeded();
  return frame;
}

test('recherche : la fiche s’ouvre sous la ligne, sans ajouter l’exercice', async ({ page }) => {
  const errors = await freeSession(page);
  await exerciseSearch(page).fill('nordic');
  const see = page.getByRole('button', { name: 'Voir le geste : Nordic ischios' });
  await see.click();
  await expect(see).toHaveAttribute('aria-expanded', 'true');
  const results = page.getByTestId('exercise-results').filter({ visible: true });
  await expect(results.getByText('Laisse-toi descendre vers l’avant')).toBeVisible();
  await expectFigure(results.locator('.k-ill canvas'));
  await see.click();
  await expect(results.locator('.k-ill')).toHaveCount(0);
  await pickExercise(page, 'nordic', 'nordicham');
  await expect(
    page.getByRole('button', { name: 'Voir comment exécuter cet exercice' }).last(),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('en séance : le geste en 3D bouge, se met en pause et se tourne', async ({ page }) => {
  const errors = await freeSession(page);
  const frame = await openInSession(page);
  const canvas = frame.locator('canvas');
  await expect(canvas).toHaveAccessibleName('Mouvement : Squat barre');
  await expectFigure(canvas);
  const { print } = await picture(canvas);
  await expect.poll(async () => (await picture(canvas)).print).not.toBe(print);

  await frame.getByRole('button', { name: 'Mettre en pause' }).click();
  await expect(frame.getByRole('button', { name: 'Lancer le mouvement' })).toBeVisible();
  /** Image immobile : la même deux fois de suite, à 300 ms d'écart. */
  const still = async () => {
    let last = 0;
    await expect(async () => {
      const before = (await picture(canvas)).print;
      await page.waitForTimeout(300);
      last = (await picture(canvas)).print;
      expect(last).toBe(before);
    }).toPass();
    return last;
  };
  const paused = await still();

  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  const dragged = await still();
  expect(dragged).not.toBe(paused);
  await frame.getByRole('button', { name: 'Tourner la vue' }).click();
  expect(await still()).not.toBe(dragged);
  expect(errors).toEqual([]);
});

test('mouvement réduit : le mannequin garde la pose, sans bouger', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = await freeSession(page);
  const frame = await openInSession(page);
  await expectFigure(frame.locator('canvas'));
  await expect(frame.getByRole('button', { name: 'Lancer le mouvement' })).toBeVisible();
  const { print } = await picture(frame.locator('canvas'));
  await page.waitForTimeout(500);
  expect((await picture(frame.locator('canvas'))).print).toBe(print);
  expect(errors).toEqual([]);
});

test('appareil sans 3D : le schéma prend sa place', async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: never[]) {
      return /webgl/.test(args[0]!) ? null : Reflect.apply(real, this, args);
    } as typeof real;
  });
  const errors = await freeSession(page);
  const frame = await openInSession(page);
  await expect(frame.locator('.k-ill svg title')).toHaveText(/./);
  await expect(frame.locator('canvas')).toBeHidden();
  await expect(frame.getByRole('button')).toHaveCount(2); // présents, mais masqués
  await expect(frame.getByRole('button').filter({ visible: true })).toHaveCount(0);
  await expect(frame.getByText('Muscle principal en couleur')).toBeVisible();
  expect(errors).toEqual([]);
});

test('remplacer après une série : elle reste sur l’exercice fait', async ({ page }) => {
  const errors = await freeSession(page);
  await pickExercise(page, 'developpe couche barre', 'bp');
  await page
    .getByRole('button', { name: /^Ajouter la série|^\+ Série|^Valider/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Remplacer cet exercice' }).first().click();
  const choice = page.getByRole('button', { name: /Même geste/ });
  await expect(choice.first()).toBeVisible();
  const name = (await choice.first().locator('span span').first().innerText()).trim();
  await choice.first().click();
  const entries = await page.evaluate(() => {
    const el = document.querySelector('[x-data="seances"]')!;
    const data = (
      window as unknown as {
        Alpine: {
          $data(e: Element): {
            currentSession: { entries: Array<{ exerciseId: string; sets: unknown[] }> };
            exerciseName(id: string): string;
          };
        };
      }
    ).Alpine.$data(el);
    return data.currentSession.entries.map((e) => [data.exerciseName(e.exerciseId), e.sets.length]);
  });
  expect(entries).toEqual([
    ['Développé couché', 1],
    [name, 0],
  ]);
  expect(errors).toEqual([]);
});
