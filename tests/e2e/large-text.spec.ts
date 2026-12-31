/**
 * tests/e2e/large-text.spec.ts — texte du téléphone agrandi : tout se lit, dans toute l'app.
 *
 * L'app Android donne à la page la taille de texte réglée sur le téléphone
 * (KineticTextSizePlugin.java) : ici, un téléphone simulé. La règle (rien de coupé, caché, collé
 * ni sorti de son cadre) est celle des simulateurs Android et iPhone : lib/text-fit.ts.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { unreadable } from '../../apps/web/src/lib/text-fit';
import { clickDemoAndWaitForReload } from './support/demo';
import { PHONES, setScale } from './support/phone-text';
import { pickExercise } from './support/pick-exercise';
import { settled } from './support/settled';
import { editStored, sessionWritten } from './support/stored';

const BASE = 'http://localhost:3000';
const router = readFileSync(resolve(__dirname, '../../apps/web/src/router.ts'), 'utf8');
const block = router.match(/const ROUTES[^=]*=\s*\{([\s\S]*?)\n\};/)![1]!;
/** Toutes les pages du routeur, puis les vues qui ont leur propre adresse. */
const PAGES = [
  ...[...block.matchAll(/^\s*'(\/[^']*)'\s*:/gm)].map((m) => m[1]!),
  '/seances?vue=historique',
  '/profile?vue=reglages',
  '/profile?vue=donnees',
  '/outils?tab=pct',
  '/mobilite?exo=st-couch',
].filter((path) => path !== '/auth-callback'); // retour de connexion : rien à lire

test.skip(({ isMobile }) => !isMobile, 'texte du téléphone');
test.describe.configure({ timeout: 180_000 });

/** Taille du texte courant, en pixels. */
const base = (page: Page) =>
  page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));

/** Téléphone de `width` px de large, texte agrandi `scale` fois, avec les données de la démo. */
async function phone(page: Page, width: number, scale: number): Promise<void> {
  await page.setViewportSize({ width, height: 740 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript((value) => {
    Object.assign(window, { KineticTextSize: { scale: () => value } });
    localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
  }, scale);
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
}

const reads = (page: Page, where: string, scope?: string) =>
  expect.poll(() => page.evaluate(unreadable, scope), { message: where }).toEqual([]);

// Une page sur deux par essai : aucun n'approche de sa limite de temps.
for (const half of [0, 1]) {
  test(`chaque page se lit en entier, du petit écran au plus grand texte (${half + 1}/2)`, async ({
    page,
  }) => {
    await phone(page, 320, 2);
    const wrong: Record<string, string[]> = {};
    for (const path of PAGES.filter((_, i) => i % 2 === half)) {
      await page.goto(BASE + path);
      await settled(page);
      for (const [width, scale, px] of PHONES) {
        await page.setViewportSize({ width, height: 740 });
        await setScale(page, scale);
        expect(await base(page), 'le téléphone est suivi').toBeCloseTo(px, 0);
        const found = await page.evaluate(unreadable, undefined);
        if (found.length > 0) wrong[`${path} (${width} px × ${scale})`] = found;
      }
    }
    expect(wrong).toEqual({});
  });
}

test('réglage changé sur le téléphone, app ouverte : la page suit, puis revient', async ({
  page,
}) => {
  await phone(page, 360, 1);
  await settled(page);
  expect(await base(page)).toBe(16);
  await setScale(page, 1.15); // au quart de pixel près
  expect(await base(page)).toBeCloseTo(18.5, 1);
  await setScale(page, 2);
  expect(await base(page)).toBeCloseTo(22.5, 1);
  await setScale(page, 1);
  expect(await base(page)).toBe(16);

  // Taille choisie dans l'app : elle passe avant celle du téléphone.
  await page.goto(`${BASE}/profile?vue=reglages`);
  await settled(page);
  await page.getByRole('button', { name: 'Normal', exact: true }).click();
  await setScale(page, 2);
  expect(await base(page)).toBe(16);
});

const button = (page: Page, name: string | RegExp): Locator =>
  page.getByRole('button', { name }).filter({ visible: true }).first();

const open = async (page: Page, path: string): Promise<void> => {
  await page.goto(BASE + path);
  await settled(page);
};

test('Nutrition : chaque liste se lit en entier, images comprises', async ({ page }) => {
  await phone(page, 320, 1);
  const wrong: Record<string, string[]> = {};
  /** Écran haut : toute la liste. */
  const check = async (where: string, scope?: string): Promise<void> => {
    for (const [width, scale] of [...PHONES, [344, 1], [344, 1.1], [360, 1], [360, 1.1]] as const) {
      await page.setViewportSize({ width, height: 2400 });
      await setScale(page, scale);
      const found = await page.evaluate(unreadable, scope);
      if (found.length > 0) wrong[`${where} (${width} px × ${scale})`] = found;
    }
  };
  const sheet = page.getByRole('dialog');
  const tab = (name: string): Promise<void> =>
    sheet.getByRole('button', { name, exact: true }).click();

  await open(page, '/nutrition');
  await button(page, 'Ajouter un aliment au repas Matin').click();
  for (const name of ['Récents', 'Favoris', 'Recettes']) {
    await tab(name);
    await expect(sheet.getByRole('button', { name: /^Ajouter / }).first()).toBeVisible();
    await check(name, '.k-sheet');
  }
  await sheet
    .getByRole('button', { name: /^Modifier la recette/ })
    .first()
    .click();
  await expect(sheet.getByRole('heading', { name: 'Modifier la recette' })).toBeVisible();
  await check('recette', '.k-sheet');
  await sheet.getByRole('textbox', { name: 'Rechercher un ingrédient' }).fill('fromage');
  await expect(sheet.getByText('Fromage blanc 0%')).toBeVisible();
  await check('ingrédient cherché', '.k-sheet');
  await sheet.getByRole('button', { name: 'Retour aux recettes' }).click();
  await tab('Chercher');
  const search = sheet.getByRole('textbox', { name: 'Rechercher un aliment' });
  await search.fill('pou');
  await expect(sheet.getByTestId('food-results').getByRole('button').nth(5)).toBeVisible();
  await check('recherche', '.k-sheet');
  await search.fill('skyr nature'); // un nom plus long défile dans le champ : il est dessous, entier
  await sheet.getByRole('button', { name: /^Skyr nature/ }).click();
  await check('aliment choisi', '.k-sheet');
  await sheet.getByRole('button', { name: 'Fermer' }).click();
  await button(page, /^Copier un repas d’un autre jour dans Dîner/).click();
  await expect(button(page, /^Copier Déjeuner \d/)).toBeVisible();
  await check('repas d’un autre jour', '.k-sheet');
  await open(page, '/nutrition-historique');
  await button(page, /^mar\. 15 déc\./).click(); // hier, pour la démo
  await expect(page.getByRole('link', { name: 'Modifier ce jour' })).toBeVisible();
  await check('historique, jour ouvert');
  expect(wrong).toEqual({});
});

test('Séances et programmes : chaque nom de séance se lit en un mot', async ({ page }) => {
  await phone(page, 320, 1);
  const wrong: Record<string, string[]> = {};
  const check = async (where: string): Promise<void> => {
    for (const [width, scale] of [...PHONES, [344, 1], [344, 1.1], [360, 1], [375, 1.1]] as const) {
      await page.setViewportSize({ width, height: 2400 });
      await setScale(page, scale);
      const found = await page.evaluate(unreadable, undefined);
      if (found.length > 0) wrong[`${where} (${width} px × ${scale})`] = found;
    }
  };

  await open(page, '/seances');
  await button(page, /^Générer une séance/).click();
  await expect(button(page, 'Tout le corps')).toBeVisible();
  await check('générer une séance');
  await button(page, /^Modèles/).click();
  await expect(button(page, /^Poussée A/)).toBeVisible();
  await check('modèles');

  // Le découpage suivi donne ses noms à la semaine, à l'accueil et à Séances.
  await open(page, '/program');
  for (const split of [
    'Poussée / Tirage / Jambes',
    'Haut / Bas',
    'Tout le corps',
    'Un muscle par jour',
  ]) {
    await button(page, split).click();
    await expect(page.locator('#app-outlet h2').filter({ hasText: split })).toBeVisible();
    await settled(page);
    await check(`programme, ${split}`);
  }
  await open(page, '/');
  await check('accueil, un muscle par jour');
  expect(wrong).toEqual({});
});

test('affichage avancé et série record : rien de coupé, RPE et e1RM à côté de la charge', async ({
  page,
}) => {
  await phone(page, 320, 1);
  // Profil › « Avancé » : trois blocs que les autres essais, en affichage simple, ne voient pas.
  await page.evaluate(() => localStorage.setItem('kinetic:display-density', 'advanced'));
  const wrong: Record<string, string[]> = {};
  const check = async (where: string): Promise<void> => {
    for (const [width, scale] of [...PHONES, [344, 1], [360, 1]] as const) {
      await page.setViewportSize({ width, height: 2400 });
      await setScale(page, scale);
      const found = await page.evaluate(unreadable, undefined);
      if (found.length > 0) wrong[`${where} (${width} px × ${scale})`] = found;
    }
    await setScale(page, 1);
  };

  await open(page, '/records');
  await expect(page.getByText('Total SBD')).toBeVisible();
  await check('scores de force');
  await button(page, /^Modifier$/).click();
  await expect(page.getByLabel('Poids corporel')).toBeVisible();
  await check('scores de force, réglages');

  await open(page, '/seances');
  await button(page, /^Séance libre Commencer/).click();
  await pickExercise(page, 'tirage vertical', 'lat');
  await expect(page.getByText(/^Cible\s:/)).toBeVisible();
  await page
    .getByLabel(/^(Charge|Poids)/)
    .filter({ visible: true })
    .first()
    .fill('187.5');
  await expect(page.getByText(/Nouveau\srecord\s!/)).toBeVisible();
  await check('cible et record annoncé');
  await button(page, '+ Série').click();
  const set = page.getByTitle('Modifier la série').filter({ visible: true });
  await expect(set.getByText('Record', { exact: true })).toBeVisible();
  await sessionWritten(page, 1);
  await check('série record');
  /** Milieu de la ligne où se lit ce texte. */
  const line = async (text: string | RegExp): Promise<number> => {
    const box = (await set.getByText(text).first().boundingBox())!;
    return box.y + box.height / 2;
  };
  for (const width of [360, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const gap = (await line('256')) - (await line(/^187,5$/));
    expect(Math.abs(gap), `e1RM sous la charge à ${width} px`).toBeLessThan(8);
  }

  // Sans tirages, l'accueil montre l'équilibre des quatre dernières semaines.
  type Kept = { templateId?: string; entries: unknown[] };
  await editStored<Kept>(page, 'kinetic:training:session:', (session) => {
    if (session.templateId?.includes('pull')) session.entries = [];
  });
  await open(page, '/');
  await expect(page.getByText(/^Très peu de tirage sur 4\s?semaines/)).toBeVisible();
  await check('équilibre musculaire');
  expect(wrong).toEqual({});
});

// Les noms de la démo sont courts ; ceux qu'on écrit soi-même, moins : aucun n'est coupé par « … ».
for (const scale of [1, 2]) {
  test(`noms longs, 320 px, texte du téléphone × ${scale}`, async ({ page }) => {
    await phone(page, 320, scale);
    const name = 'Haut du corps, force et volume (semaine A)';
    const free = /Séance libre \(/; // « Séance libre (mar. 29 déc.) »

    await open(page, '/seances');
    await button(page, /^Séance libre Commencer/).click();
    await pickExercise(page, 'tirage vertical', 'lat');
    await expect(page.getByText(free).filter({ visible: true }).first()).toBeVisible();
    await reads(page, 'séance libre');
    await page.getByLabel('Enregistrer comme modèle').fill(name);
    await button(page, 'Enregistrer').click();
    await button(page, '+ Série').click();
    await expect(page.getByTitle('Modifier la série').filter({ visible: true })).toHaveCount(1);
    await sessionWritten(page, 1);

    await open(page, '/');
    await expect(page.locator('.k-session-banner')).toContainText(free);
    await reads(page, 'accueil, bandeau d’une séance libre');
    await open(page, '/seances');
    await button(page, 'Sauver').click();
    await expect(page.getByRole('heading', { name: 'Séance terminée' })).toBeVisible();
    await settled(page);
    await reads(page, 'fin d’une séance libre');

    await open(page, '/seances');
    await button(page, /^Modèles \d+ modèles$/).click();
    const template = button(page, new RegExp(`^${name.replace(/[()]/g, '\\$&')} 1 exercice$`));
    await expect(template).toBeVisible();
    await reads(page, 'modèles');
    await template.click();
    await button(page, '+ Série').click();
    await expect(page.getByTitle('Modifier la série').filter({ visible: true })).toHaveCount(1);
    await reads(page, 'séance d’un modèle au nom long');
    await button(page, 'Sauver').click();
    await expect(page.getByRole('heading', { name: 'Séance terminée' })).toBeVisible();
    await settled(page);
    await reads(page, 'fin d’une séance au nom long');

    await open(page, '/seances?vue=historique');
    await expect(page.getByText(name).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText(free).filter({ visible: true }).first()).toBeVisible();
    await reads(page, 'historique');

    await open(page, '/nutrition');
    await button(page, 'Ajouter un aliment au repas Matin').click();
    const sheet = page.getByRole('dialog');
    await button(page, 'Chercher').click();
    const search = sheet.getByRole('textbox', { name: 'Rechercher un aliment' });
    // Un repas en une phrase : le nom de chaque aliment compris, en entier.
    await search.fill('150 g de riz, yaourt aux fruits, haricots rouges, une glace');
    await expect(sheet.getByTestId('meal-lines').getByRole('combobox')).toHaveCount(4);
    await reads(page, 'repas en une phrase', '.k-sheet');
    const food = 'Yaourt brassé au lait entier fruits rouges et vanille';
    await search.fill(food);
    const create = sheet.getByRole('button', { name: `Créer « ${food} »` });
    await expect(create).toBeVisible();
    await reads(page, 'aliment à créer', '.k-sheet');
    await create.click();
    await sheet.locator('#f-nutrition-2').fill('4');
    await reads(page, 'nouvel aliment', '.k-sheet');
    await sheet
      .getByRole('button', { name: /^Ajouter/ })
      .last()
      .click();
    await expect(page.locator('#app-outlet').getByText(food).first()).toBeVisible();
    await settled(page);
    await reads(page, 'journal du jour');
  });
}

test.describe('320 px, texte au plus grand', () => {
  test('visite guidée, nouveautés et bilan en histoire', async ({ page }) => {
    await phone(page, 320, 2);
    // Relancée par son bouton, dans Tout Kinetic : demandée par le stockage pendant que l'accueil
    // s'ouvrait encore, il la prenait pour lui, et la page suivante ne la montrait plus.
    await open(page, '/explorer');
    await button(page, 'Revoir la visite guidée').click();
    const bubble = page.locator('.k-tour-bubble');
    for (let last = false; !last;) {
      await expect(bubble).toBeVisible();
      await expect(bubble).not.toHaveClass(/is-changing/);
      const title = await bubble.getByRole('heading').innerText();
      await reads(page, `visite, ${title}`, '.k-tour-bubble');
      await expect(bubble, title).toBeInViewport({ ratio: 1 });
      last = await bubble.getByRole('button', { name: 'C’est parti' }).isVisible();
      await bubble.getByRole('button', { name: /^(Suivant|C’est parti)$/ }).click();
      await expect(bubble.getByRole('heading', { name: title, exact: true })).toHaveCount(0);
    }

    // Comme après une mise à jour : quatre versions d'un coup.
    await page.evaluate(() => localStorage.setItem('kinetic:whats-new-seen', '10.0.0'));
    await page.goto(`${BASE}/`);
    await expect(page.getByRole('heading', { name: /^Nouveautés de la version/ })).toBeVisible();
    await reads(page, 'nouveautés', '.k-sheet');
    await button(page, 'C’est noté').click();

    await open(page, '/bilan');
    await button(page, 'Voir en histoire').click();
    const story = page.getByRole('dialog', { name: 'Ton bilan en histoire' });
    const again = story.getByRole('button', { name: 'Revoir depuis le début' });
    for (let i = 1; ; i++) {
      await expect(story.getByText(new RegExp(`^Page ${i} sur`))).toBeVisible();
      await reads(page, `histoire, page ${i}`, '[aria-label="Ton bilan en histoire"]');
      if (await again.isVisible()) break;
      await story.getByRole('button', { name: 'Page suivante' }).click();
    }
  });

  test('séance en cours, mode salle, repos et fin de séance', async ({ page }) => {
    await phone(page, 320, 2);
    await open(page, '/seances');
    await button(page, /^Séance libre Commencer/).click();
    await pickExercise(page, 'tirage vertical', 'lat');
    // « Coach · 62,5 kg × 11 » : passait à la ligne au milieu de « kg ».
    await expect(page.locator('summary').filter({ hasText: 'Coach' })).toBeVisible();
    await reads(page, 'séance');
    await button(page, '+ Série').click();
    await expect(page.getByTitle('Modifier la série').filter({ visible: true })).toHaveCount(1);
    await reads(page, 'séance, une série faite');

    await button(page, /^Mode salle/).click();
    const stage = page.getByRole('region', { name: 'Mode salle' });
    // D'abord le repos lancé par cette série, puis la série suivante.
    await expect(stage.getByRole('timer', { name: 'Repos restant' })).toBeVisible();
    await reads(page, 'mode salle, repos', '.k-stage');
    await stage.getByRole('button', { name: 'Passer' }).click();
    await expect(stage.getByRole('button', { name: 'Valider la série' })).toBeVisible();
    await reads(page, 'mode salle, série', '.k-stage');
    await stage.getByRole('button', { name: 'Quitter le mode salle' }).click();

    await page.goto(`${BASE}/`);
    await settled(page);
    await expect(page.locator('.k-session-banner')).toBeVisible();
    await reads(page, 'accueil, bandeau « Séance en cours »');

    await open(page, '/seances');
    await button(page, 'Sauver').click();
    await expect(page.getByRole('heading', { name: 'Séance terminée' })).toBeVisible();
    await settled(page);
    await reads(page, 'fin de séance');
  });

  test('calendrier, séance passée, mesures d’un jour, programme et modèle', async ({ page }) => {
    await phone(page, 320, 2);
    await open(page, '/seances?vue=historique');
    await page.locator('[id^="history-"] > button').first().click();
    await expect(page.getByText('Touche une série pour la corriger.').first()).toBeVisible();
    await reads(page, 'séance passée ouverte');
    // Les cases des jours se chevauchaient, et « 137,6 t » passait à la ligne.
    await button(page, 'Calendrier').click();
    const days = page.locator('.k-cal-on').filter({ visible: true });
    await expect(days.first()).toBeVisible();
    await reads(page, 'calendrier');
    await days.first().click();
    await reads(page, 'calendrier, séance d’un jour');

    await open(page, '/mensurations');
    await button(page, /^\d+ .*Poitrine/).click();
    await reads(page, 'mesures d’un jour');
    await button(page, '+ Mesures').click();
    await expect(page.locator('#mens-form-body')).toBeVisible();
    await reads(page, 'saisie des mesures');

    await open(page, '/programs');
    await button(page, /^5\/3\/1 BBB/).click();
    await expect(page.getByText('Semaine 1', { exact: false }).first()).toBeVisible();
    await settled(page);
    await reads(page, 'programme ouvert');

    await open(page, '/program');
    await button(page, 'Modifier cette séance').click();
    await expect(page.locator('.k-stepper').first()).toBeVisible();
    await settled(page);
    await reads(page, 'modèle ouvert');
  });
});
