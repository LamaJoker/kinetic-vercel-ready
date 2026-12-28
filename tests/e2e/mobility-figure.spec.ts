/**
 * tests/e2e/mobility-figure.spec.ts — Récup › Mobilité, le geste montré.
 *
 *   1. fiche d'un geste : nom usuel, mannequin 3D qui bouge et se met en pause ; test
 *      d'amplitude : la position à prendre ;
 *   2. routine guidée : il attend « Commencer », s'arrête avec la pause ; au côté droit, l'autre
 *      côté du corps ;
 *   3. 390×844 : la scène tient sans défiler, étape après étape ;
 *   4. appareil sans 3D : le schéma, figé en pause et retourné au côté droit ; geste sans schéma,
 *      les chiffres reviennent au milieu de l'anneau ;
 *   5. mouvement réduit : pose d'arrivée, immobile.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';
import { difference, expectFigure, outline, picture, refuse3d, still } from './support/figure';

const BASE = 'http://localhost:3000';
const ROUTINE = 'mobilite?routine=amplitude-fente&lecture=1&version=courte';

test.describe.configure({ timeout: 90_000 });

/** Une page de la démo ; erreurs de page et de CSP collectées. */
async function openDemo(page: Page, path: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.goto(`${BASE}/onboarding`);
  await ready(page);
  await clickDemoAndWaitForReload(page);
  await show(page, path);
  return errors;
}
async function show(page: Page, path: string): Promise<void> {
  await page.goto(`${BASE}/${path}`);
  await ready(page);
}
async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

const sheet = (page: Page) => page.getByRole('region', { name: 'Fiche du mouvement' });
const stage = (page: Page) => page.getByRole('dialog', { name: 'Routine en cours' });
/** Animations du schéma : une par pose. */
const poses = (page: Page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => (a as CSSAnimation).animationName === 'k-pose')
      .map((a) => a.playState),
  );

test('fiche d’un geste : le mannequin le fait, et se met en pause', async ({ page }) => {
  const errors = await openDemo(page, 'mobilite?exo=dyn-chat-vache');
  const fiche = sheet(page);
  await expect(fiche.getByText('aussi appelé : Cat-cow')).toBeVisible();
  const canvas = fiche.locator('canvas');
  await expect(canvas).toHaveAccessibleName('Mouvement : Dos rond, dos creux');
  await expectFigure(canvas);
  const { print } = await picture(canvas);
  await expect.poll(async () => (await picture(canvas)).print).not.toBe(print);
  await fiche.getByRole('button', { name: 'Mettre en pause' }).click();
  await still(canvas);
  await expect(fiche.getByText('Muscles en couleur · glisse pour tourner')).toBeVisible();

  await show(page, 'mobilite?test=thomas-modifie');
  await expectFigure(page.getByRole('img', { name: 'Mouvement : Test de Thomas modifié' }));
  // « Tous les mouvements » : le nom usuel sous le nom.
  await show(page, 'mobilite?tous=1');
  await expect(page.getByRole('link', { name: /Ouverture en livre\s*Open book/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('routine guidée : il attend le départ, puis s’arrête et repart avec elle', async ({
  page,
}) => {
  const errors = await openDemo(page, ROUTINE);
  const s = stage(page);
  await page.getByRole('button', { name: 'Commencer' }).click();
  const canvas = s.locator('.k-ring-box canvas');
  await expectFigure(canvas);
  // Le nom est écrit juste au-dessus : rien de plus pour un lecteur d'écran.
  await expect(s.locator('.k-ill')).toHaveAttribute('aria-hidden', 'true');
  const { print } = await picture(canvas);
  await expect.poll(async () => (await picture(canvas)).print).not.toBe(print);
  await s.getByRole('button', { name: 'Pause' }).click();
  const paused = await still(canvas);
  await s.getByRole('button', { name: 'Reprendre' }).click();
  await expect.poll(async () => (await picture(canvas)).print).not.toBe(paused);
  expect(errors).toEqual([]);
});

test('routine guidée, mouvement réduit : pose immobile, l’autre côté du corps à droite', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = await openDemo(page, ROUTINE);
  const s = stage(page);
  await page.getByRole('button', { name: 'Commencer' }).click();
  const canvas = s.locator('.k-ring-box canvas');
  await expect(s).toContainText(/côté gauche/i);
  await expectFigure(canvas);
  await still(canvas);
  const left = await outline(canvas);
  await s.getByRole('button', { name: 'Démarrer' }).click();
  await still(canvas);
  expect(difference(await outline(canvas), left)).toBeLessThan(0.01); // il tient la pose
  await s.getByRole('button', { name: 'Suivant' }).click();
  await expect(s).toContainText(/côté droit/i);
  await expect.poll(async () => difference(await outline(canvas, true), left)).toBeLessThan(0.01);
  expect(difference(await outline(canvas), left)).toBeGreaterThan(0.05);
  expect(errors).toEqual([]);
});

test('390×844 : toute la scène tient, étape après étape', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = await openDemo(page, ROUTINE);
  const s = stage(page);
  await page.getByRole('button', { name: 'Commencer' }).click();
  // La scène (.k-stage, position fixe) et son milieu, qui défile seul : contenu ≤ hauteur visible.
  const overflow = () =>
    s.evaluate((el) => {
      const parts = [el, ...el.querySelectorAll('.overflow-y-auto')];
      return Math.max(...parts.map((n) => n.scrollHeight - n.clientHeight));
    });
  for (let k = 0; k < 9; k++) {
    await expectFigure(s.locator('.k-ring-box canvas'));
    expect(await overflow(), `étape ${k}`).toBeLessThanOrEqual(0);
    await s.getByRole('button', { name: /^(Démarrer|Suivant)$/ }).click();
  }
  expect(errors).toEqual([]);
});

// Le minuteur relit ses textes cinq fois par seconde. Réécrire celui du bouton entre l'appui et le
// relâchement de la souris faisait oublier le clic à Safari : « Suivant » restait sans effet.
test('clic lent sur « Suivant » : il compte, minuteur en marche', async ({ page }) => {
  const errors = await openDemo(page, ROUTINE);
  const s = stage(page);
  await page.getByRole('button', { name: 'Commencer' }).click();
  await s.getByRole('button', { name: 'Démarrer' }).click();
  await expect(s).toContainText('Mouvement 1/');
  const box = await s.getByRole('button', { name: 'Suivant' }).boundingBox();
  if (!box) throw new Error('bouton « Suivant » introuvable');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(500); // deux battements du minuteur au moins
  await page.mouse.up();
  // Mouvement suivant, ou l'autre côté du même : dans les deux cas, la préparation recommence.
  await expect(s.getByRole('button', { name: 'Démarrer' })).toBeVisible();
  expect(errors).toEqual([]);
});

// iPhone SE, et iPhone dans Safari (barres du navigateur) : « Pause », « Suivant » et « Fait »
// étaient sous l'écran, comme sur tous les téléphones avec la fiche ouverte.
for (const [width, height] of [
  [375, 667],
  [360, 640],
  [320, 568],
] as const) {
  test(`${width}×${height} : boutons toujours à l’écran, le milieu défile`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const errors = await openDemo(page, 'mobilite?routine=echauffer-squat&lecture=1');
    const s = stage(page);
    await page.getByRole('button', { name: 'Commencer' }).click();
    // En pause, la préparation (5 s) attend : le test ne dépend plus de la vitesse de la machine.
    await s.getByRole('button', { name: 'Pause' }).click();
    const onScreen = async (...names: string[]) => {
      for (const name of names)
        await expect(s.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
    };
    await onScreen('Terminer', 'Précédent', 'Reprendre', 'Démarrer');
    await s.getByRole('button', { name: 'Démarrer' }).click();
    await onScreen('Terminer', 'Précédent', 'Reprendre', 'Suivant');
    await s.getByRole('button', { name: 'Suivant' }).click();
    await s.getByRole('button', { name: 'Démarrer' }).click();
    await onScreen('Terminer', 'Fait', 'Précédent', 'Reprendre', 'Suivant');
    // La figure prend la place restante : le nombre de répétitions se lit sans défiler.
    await expect(s.getByText('× 10', { exact: true })).toBeInViewport({ ratio: 1 });

    // Fiche ouverte : amenée à l'écran, sans pousser les boutons dehors.
    const name = s.getByText('Balancement de jambe latéral', { exact: true });
    await expect(name).toBeInViewport({ ratio: 1 });
    await s.getByRole('button', { name: 'Voir la fiche' }).click();
    await expect(s.getByRole('listitem').last()).toBeInViewport({ ratio: 1 });
    await onScreen('Terminer', 'Fait', 'Précédent', 'Reprendre', 'Suivant');
    // Mouvement suivant : son nom d'abord, pas là où la lecture s'était arrêtée.
    await s.getByRole('button', { name: 'Fait' }).click();
    await expect(s).toContainText(/côté droit/i);
    await expect(name).toBeInViewport({ ratio: 1 });
    expect(errors).toEqual([]);
  });
}

test.describe('appareil sans 3D', () => {
  test.beforeEach(({ page }) => refuse3d(page));

  test('le schéma : deux poses, figées en pause, retournées au côté droit', async ({ page }) => {
    const errors = await openDemo(page, 'mobilite?exo=dyn-chat-vache');
    const fiche = sheet(page);
    // Une seule image : le schéma prend la place du cadre 3D (une image d'affichage plus tard).
    await expect(fiche.getByRole('img', { name: 'Schéma : Dos rond, dos creux' })).toHaveCount(1);
    await expect(fiche.locator('.k-ill svg > g.k-fa')).toHaveCount(1);
    await expect(fiche.getByRole('button', { name: 'Tourner la vue' })).toBeHidden();
    await expect.poll(() => poses(page)).toEqual(['running', 'running']);

    await show(page, ROUTINE);
    await page.getByRole('button', { name: 'Commencer' }).click();
    const s = stage(page);
    const box = s.locator('.k-ill');
    await expect(box.locator('svg title')).toHaveText('Fléchisseurs de hanche à genou');
    await expect(box).not.toHaveClass(/k-mirror/);
    await s.getByRole('button', { name: 'Pause' }).click();
    // Vraiment figé : la classe seule ne suffisait pas (le raccourci animation l'écrasait).
    await expect.poll(() => poses(page)).toEqual(['paused', 'paused']);
    await s.getByRole('button', { name: 'Reprendre' }).click();
    await expect.poll(() => poses(page)).toEqual(['running', 'running']);
    await s.getByRole('button', { name: 'Démarrer' }).click();
    await s.getByRole('button', { name: 'Suivant' }).click();
    await expect(s).toContainText(/côté droit/i);
    await expect(box).toHaveClass(/k-mirror/);
    expect(errors).toEqual([]);
  });

  test('geste sans schéma : aucun cadre vide, les chiffres au milieu de l’anneau', async ({
    page,
  }) => {
    const errors = await openDemo(page, 'mobilite?test=thomas-modifie');
    await expect(page.getByRole('heading', { name: 'Protocole' })).toBeVisible();
    await expect(page.locator('.k-ill-frame').filter({ visible: true })).toHaveCount(0);

    await show(page, 'mobilite?routine=echauffer-squat&lecture=1');
    await page.getByRole('button', { name: 'Commencer' }).click();
    const s = stage(page);
    await expect(s).toContainText('Vélo ou rameur léger');
    await expect(s.locator('.k-ill')).toBeHidden();
    const [ring, digits] = await Promise.all(
      [s.locator('.k-ring-box'), s.getByRole('timer')].map((l) => l.boundingBox()),
    );
    const middle = (b: typeof ring) => b!.y + b!.height / 2;
    expect(Math.abs(middle(ring!) - middle(digits!))).toBeLessThan(2);
    expect(errors).toEqual([]);
  });

  test('mouvement réduit : pose d’arrivée seule, aucune animation', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors = await openDemo(page, 'mobilite?exo=st-couch');
    const fiche = sheet(page);
    await expect(fiche.locator('svg title')).toHaveText('Avant de cuisse, genou au mur');
    await expect(fiche.locator('g.k-fa')).toBeHidden();
    await expect(fiche.locator('g.k-fb')).toBeVisible();
    // Cachée ne suffit pas : Safari lançait un instant l'animation de la pose de départ.
    await expect(fiche.locator('g.k-fa')).toHaveCSS('animation-name', 'none');
    expect(await poses(page)).toEqual([]);
    expect(errors).toEqual([]);
  });
});
