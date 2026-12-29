/**
 * tests/e2e/food-pictures.spec.ts — Nutrition (10.19) : une image par famille d'aliments et par
 * repas, dessinée par l'app, la même sur tous les téléphones.
 * Quel dessin pour quel aliment : tests/domain/food-picture.domain.test.ts ; listes lisibles,
 * images comprises : tests/e2e/large-text.spec.ts.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { foodPicture, mealPicture } from '../../packages/core/src/domain/food-picture.domain';
import { FOOD_ART, FOOD_VARIANTS } from '../../apps/web/src/lib/food/food-art';
import { foodDrawing } from '../../apps/web/src/lib/food/drawing';
import { clickDemoAndWaitForReload } from './support/demo';
import { settled } from './support/settled';

const BASE = 'http://localhost:3000';

test.describe.configure({ timeout: 60_000 });

/** Nom d'un aliment ou d'un repas affiché, avec les tracés de l'image de sa ligne et son côté. */
interface Named {
  meal: boolean;
  name: string;
  paths: string[];
  side: number;
}

/** Chaque nom d'aliment ou de repas visible dans `scope` ; sans image : aucun tracé. */
const named = (page: Page, scope: string): Promise<Named[]> =>
  page.evaluate((scope) => {
    const foods = ['item.food.name', 'item.name', 'r.name', 'f.name', 'food.name', 'ing.name'];
    const all = [...foods, 'selectedFood.name', 'mealRowName(line)', 'm.mealName', 'meal.mealName'];
    const root = [...document.querySelectorAll(scope)].find((el) => el.getClientRects().length > 0);
    return [...(root?.querySelectorAll('[x-text]') ?? [])].flatMap((el) => {
      const of = el.getAttribute('x-text')!;
      if (!all.includes(of) || el.getClientRects().length === 0) return [];
      const [meal, name] = [/mealName/.test(of), el.textContent!.trim()];
      const image = `[x-svg="${meal ? 'mealImage' : 'foodImage'}(${of})"]`;
      // La ligne : le plus proche bloc qui porte aussi l'image de ce nom.
      let row: Element | null = el;
      while (row && row !== root && !row.querySelector(image)) row = row.parentElement;
      const picture = row === root ? null : row?.querySelector(image);
      const { width = 0, height = 0 } = picture?.getBoundingClientRect() ?? {};
      const paths = [...(picture?.querySelectorAll('path') ?? [])].map((p) => p.getAttribute('d')!);
      return [{ meal, name, paths, side: Math.round(Math.min(width, height)) }];
    });
  }, scope);

const paths = (svg: string): string[] => [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]!);

/** Au moins `least` noms dans la liste, chacun avec son image, d'au moins `side` pixels. */
async function eachHasItsOwn(
  page: Page,
  where: string,
  { scope = '.k-sheet', least = 1, side = 36 } = {},
): Promise<string[]> {
  await expect
    .poll(async () => (await named(page, scope)).length, { message: where })
    .toBeGreaterThanOrEqual(least);
  const list = await named(page, scope);
  for (const { meal, name, paths: drawn, side: shown } of list) {
    const key = meal ? mealPicture(name) : foodPicture(name);
    expect(drawn, `${where}, ${name}`).toEqual(paths(foodDrawing(key)));
    expect(shown, `${where}, ${name}`).toBeGreaterThanOrEqual(side);
  }
  return list.map(({ name }) => name);
}

test('chaque dessin tient dans son cadre, sans erreur de tracé', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const keys = [...Object.keys(FOOD_ART), ...Object.keys(FOOD_VARIANTS)];
  await page.setContent(keys.map(foodDrawing).join(''));
  const wrong = await page.locator('svg').evaluateAll((all, keys) => {
    const round = (n: number): number => Math.round(n * 10) / 10;
    return all.flatMap((svg, i) => {
      const boxes = [...svg.querySelectorAll('path')].map((path) => {
        const { x, y, width, height } = path.getBBox();
        const edge = Number(path.getAttribute('stroke-width') ?? 0) / 2;
        return {
          empty: width + height === 0,
          a: [x - edge, y - edge],
          b: [x + width, y + height].map((n) => n + edge),
        };
      });
      const [left, top] = [0, 1].map((k) => Math.min(...boxes.map(({ a }) => a[k]!)));
      const [right, bottom] = [0, 1].map((k) => Math.max(...boxes.map(({ b }) => b[k]!)));
      const inside = left! >= 0 && top! >= 0 && right! <= 48 && bottom! <= 48;
      const large = Math.max(right! - left!, bottom! - top!) >= 32;
      return inside && large && !boxes.some(({ empty }) => empty)
        ? []
        : [`${keys[i]} : de ${round(left!)} ${round(top!)} à ${round(right!)} ${round(bottom!)}`];
    });
  }, keys);
  expect(wrong).toEqual([]);
  expect(errors, 'un tracé mal écrit se signale dans la console').toEqual([]);
});

test('Nutrition : chaque aliment et chaque repas a son image, dans toutes les listes', async ({
  page,
}) => {
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/nutrition`);
  await settled(page);
  const outlet = '#app-outlet';
  const day = await eachHasItsOwn(page, 'journal', { scope: outlet, least: 9, side: 24 });
  expect(day).toEqual(expect.arrayContaining(['Matin', 'Déjeuner', 'Collation', 'Dîner']));
  await page.locator('#nutrition-reperes summary').click();
  await expect(page.getByText('Répartition recommandée')).toBeVisible();
  await eachHasItsOwn(page, 'répartition', { scope: '#nutrition-reperes', least: 4 });

  const sheet: Locator = page.getByRole('dialog');
  const tab = (name: string): Promise<void> =>
    sheet.getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: 'Ajouter un aliment au repas Dîner' }).click();
  await eachHasItsOwn(page, 'récents', { least: 5 });
  await tab('Favoris');
  await expect(sheet.getByRole('button', { name: /^Ajouter / }).first()).toBeVisible();
  await eachHasItsOwn(page, 'favoris');
  await tab('Recettes');
  await eachHasItsOwn(page, 'recettes');
  await sheet
    .getByRole('button', { name: /^Modifier la recette/ })
    .first()
    .click();
  await expect(sheet.getByRole('heading', { name: 'Modifier la recette' })).toBeVisible();
  // Raccourcis en bas de la recette : de petites étiquettes, une petite image.
  await eachHasItsOwn(page, 'ingrédients', { least: 5, side: 20 });
  await sheet.getByRole('textbox', { name: 'Rechercher un ingrédient' }).fill('fromage');
  await eachHasItsOwn(page, 'ingrédients trouvés', { least: 8, side: 20 });
  await sheet.getByRole('button', { name: 'Retour aux recettes' }).click();

  // La liste suit ce qu'on tape : les lignes gardées d'une recherche à l'autre changent d'image.
  await tab('Chercher');
  const search = sheet.getByRole('textbox', { name: 'Rechercher un aliment' });
  for (const [text, first] of [
    ['pou', /pou/i],
    ['pom', /pom/i],
    ['pomme de terre', /pommes? de terre/i],
  ] as const) {
    await search.fill(text);
    await expect(sheet.getByTestId('food-results').getByRole('button').first()).toHaveText(first);
    await eachHasItsOwn(page, `recherche « ${text} »`, { least: 3 });
  }
  await search.fill('2 œufs, 150 g de riz et une banane');
  await expect(sheet.getByTestId('meal-lines').getByRole('combobox')).toHaveCount(3);
  const line = await eachHasItsOwn(page, 'phrase', { least: 3 });
  expect(line.map(foodPicture)).toEqual(['egg', 'rice', 'banana']);
  await search.fill('skyr nature');
  await sheet.getByRole('button', { name: /^Skyr nature/ }).click();
  await eachHasItsOwn(page, 'aliment choisi');
  await sheet.getByRole('button', { name: 'Fermer' }).click();

  await page.getByRole('button', { name: /^Copier un repas d’un autre jour dans Dîner/ }).click();
  await eachHasItsOwn(page, 'repas d’un autre jour', { least: 3 });
  await page.goto(`${BASE}/nutrition-historique`);
  await settled(page);
  await page.getByRole('button', { name: /déc\./ }).first().click();
  await eachHasItsOwn(page, 'historique', { scope: outlet, least: 6, side: 20 });
});

test('Nutrition sans profil : une image au-dessus de « Configurer mon profil »', async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
  });
  await page.goto(`${BASE}/nutrition`);
  const empty = page.locator('.k-empty', { hasText: 'Configurer mon profil' });
  await expect(empty).toBeVisible();
  await expect
    .poll(() => empty.locator('path').evaluateAll((all) => all.map((p) => p.getAttribute('d'))))
    .toEqual(paths(foodDrawing(foodPicture('Salade'))));
  expect((await empty.locator('svg').boundingBox())!.width).toBeGreaterThanOrEqual(63.9);
});

test('aliment écrit à la main : l’image suit le nom', async ({ page }) => {
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/nutrition`);
  await settled(page);
  await page.getByRole('button', { name: 'Ajouter un aliment au repas Dîner' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Chercher', exact: true }).click();
  await sheet.getByRole('textbox', { name: 'Rechercher un aliment' }).fill('Zorglub');
  await sheet.getByRole('button', { name: 'Créer « Zorglub »' }).click();
  const image = sheet.locator('[x-svg="foodImage(newMeal.name)"]');
  const drawn = (key: string) =>
    expect
      .poll(() => image.locator('path').evaluateAll((all) => all.map((p) => p.getAttribute('d'))))
      .toEqual(paths(foodDrawing(key)));
  await drawn('meal'); // inconnu : une assiette
  await sheet.locator('[x-model="newMeal.name"]').fill('Zorglub au saumon');
  await drawn('salmon');
});

test('base d’aliments livrée : au complet, sans les champs que l’app ne lit pas', async ({
  page,
}) => {
  const foods = (await (await page.request.get(`${BASE}/foods.fr.json`)).json()) as object[];
  expect(foods.length).toBeGreaterThan(580);
  const fields = [...new Set(foods.flatMap((food) => Object.keys(food)))].sort();
  expect(fields).not.toContain('category');
  expect(fields).not.toContain('source');
  expect(fields).toEqual(expect.arrayContaining(['name', 'kcal', 'protein', 'carbs', 'fat']));
});
