/**
 * tests/e2e/mobility.spec.ts — Récup › Mobilité.
 *
 * Avec la démo (3 routines déjà faites) :
 *   1. onglet Récup puis segment « Mobilité », retour à « Routine » ; Récup reste actif ;
 *   2. filtres par objectif (adresse partageable), fiche routine, fiche mouvement ; « Retour »
 *      revient à l'écran parent (routine, puis liste du même objectif) ;
 *   3. lecteur guidé sur horloge accélérée (page.clock) : « Lancer » démarre directement,
 *      transitions (« Démarrer » les saute), pause, Suivant, Précédent, répétitions « Fait »,
 *      changement de côté, « Terminer » qui fige le temps, arrêt avant la moitié ;
 *   4. routine menée jusqu'au bout : « Bravo », entrée dans l'historique, suppression
 *      confirmée qui tient après rechargement ;
 *   5. bandeau de sécurité visible, règles dépliables.
 */
import { test, expect, type Page } from '@playwright/test';
import { DEMO_NOW, clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';

const BASE = 'http://localhost:3000';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');
test.describe.configure({ timeout: 120_000 });

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(500);
}

/** Démo chargée ; erreurs de page / CSP collectées. */
async function openDemo(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  await waitForApp(page);
  return errors;
}

const tabBar = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });
const recupNav = (page: Page) => page.getByRole('navigation', { name: 'Récupération' });
const stage = (page: Page) => page.getByRole('dialog', { name: 'Routine en cours' });

test.describe('Récup › Mobilité', () => {
  test('accès par l’onglet Récup, filtres, fiches, sécurité', async ({ page }) => {
    const errors = await openDemo(page);
    const recup = tabBar(page).getByRole('link', { name: 'Récup' });
    await recup.click();
    await page.waitForURL(`${BASE}/vitalite`);
    await expect(recupNav(page).getByRole('link', { name: 'Routine' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const seg = recupNav(page).getByRole('link', { name: 'Mobilité' });
    expect((await seg.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await seg.click();
    await page.waitForURL(`${BASE}/mobilite`);
    await expect(page.getByRole('heading', { level: 1, name: 'Mobilité' })).toBeVisible();
    await expect(recupNav(page).getByRole('link', { name: 'Mobilité' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(recup).toHaveAttribute('aria-current', 'page');

    // Démo : 3 routines dans l'historique, résumé de la semaine.
    await expect(page.getByRole('heading', { name: 'Dernières routines' })).toBeVisible();
    await expect(page.getByText('3 routines · ')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Retirer « / })).toHaveCount(3);

    // Bandeau de sécurité permanent, règles dépliables.
    const safety = page.getByRole('note', { name: 'Sécurité' });
    await expect(safety).toContainText('ne remplace pas l’avis d’un kiné');
    const rules = safety.getByRole('button', { name: 'Règles de sécurité' });
    await rules.click();
    await expect(rules).toHaveAttribute('aria-expanded', 'true');
    await expect(safety.getByText('Pas de rebond en fin d’amplitude.')).toBeVisible();
    // Relecture professionnelle : jamais présenté comme validé tant que personne n'a relu.
    await expect(safety.getByText('Pas encore relu par un professionnel de santé.')).toBeVisible();

    // Filtres : objectif dans l'adresse.
    const filters = page.getByRole('group', { name: 'Objectif' });
    await filters.getByRole('button', { name: 'Souplesse' }).click();
    await expect(filters.getByRole('button', { name: 'Souplesse' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page).toHaveURL(`${BASE}/mobilite?objectif=souplesse`);
    // Dans la liste et (démo) dans l'historique, dont chaque ligne relance la routine.
    await expect(page.getByRole('link', { name: /Souplesse bas du corps/ })).toHaveCount(2);
    await expect(page.getByRole('link', { name: /Souplesse bas du corps/ }).first()).toBeVisible();
    await filters.getByRole('button', { name: 'Calme' }).click();
    await expect(page.getByRole('link', { name: /Retour au calme jambes/ })).toBeVisible();
    await filters.getByRole('button', { name: 'Échauffer' }).click();

    // Fiche routine, puis fiche d'un mouvement, puis retour.
    await page
      .getByRole('link', { name: /Échauffement squat/ })
      .first()
      .click();
    await page.waitForURL(`${BASE}/mobilite?routine=echauffer-squat`);
    await expect(page.getByRole('heading', { level: 1, name: 'Échauffement squat' })).toBeVisible();
    const version = page.getByRole('group', { name: 'Version' });
    await version.getByRole('button', { name: 'Complète' }).click();
    await expect(page.locator('.k-badge:visible', { hasText: 'optionnel' }).first()).toBeVisible();
    await page.getByRole('link', { name: /Balancement de jambe latéral/ }).click();
    await page.waitForURL(`${BASE}/mobilite?exo=dyn-balancier-lateral&depuis=echauffer-squat`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Balancement de jambe latéral' }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Consignes' })).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'Sources' })
        .getByText('Pas encore relu par un professionnel de santé.'),
    ).toBeVisible();
    // « Retour » : la fiche de la routine (en reculant dans l'historique), puis la liste.
    await page.getByRole('button', { name: 'Retour' }).click();
    await page.waitForURL(`${BASE}/mobilite?routine=echauffer-squat`);
    await expect(page.getByRole('heading', { level: 1, name: 'Échauffement squat' })).toBeVisible();
    await page.goForward();
    await page.waitForURL(/exo=dyn-balancier-lateral/);
    await page.goBack();
    await page.waitForURL(`${BASE}/mobilite?routine=echauffer-squat`);
    await page.getByRole('button', { name: 'Retour' }).click();
    await page.waitForURL(`${BASE}/mobilite?objectif=echauffer`);
    await expect(filters.getByRole('button', { name: 'Échauffer' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Retour au segment « Routine ».
    await recupNav(page).getByRole('link', { name: 'Routine' }).click();
    await page.waitForURL(`${BASE}/vitalite`);
    await expect(recup).toHaveAttribute('aria-current', 'page');
    expect(errors).toEqual([]);
  });

  test('lecteur guidé : transitions, pause, côtés, « Fait », arrêt avant la moitié', async ({
    page,
  }) => {
    await page.clock.install({ time: DEMO_NOW });
    const errors = await openDemo(page);
    await page.goto(`${BASE}/mobilite?routine=echauffer-squat`);
    await waitForApp(page);
    await page
      .getByRole('group', { name: 'Version' })
      .getByRole('button', { name: 'Courte' })
      .click();
    // « Lancer » démarre le lecteur sans écran intermédiaire.
    await page.getByRole('button', { name: 'Lancer' }).click();
    await page.waitForURL(/lecture=1/);
    const s = stage(page);
    await expect(s).toBeVisible();
    await expect(s).toHaveAttribute('aria-modal', 'true');
    await expect(s).toContainText('Prépare-toi');
    await expect(s).toContainText('Mouvement 1/');
    await expect(s.getByRole('button', { name: 'Pause' })).toBeFocused();
    await expect(s.locator('[aria-live="polite"]')).toHaveText(
      'Prépare-toi : Vélo ou rameur léger',
    );

    await page.clock.fastForward(6_000);
    await expect(s).toContainText('C’est parti');
    await expect(s).toContainText('1:5');

    // Pause : le décompte ne bouge plus.
    await s.getByRole('button', { name: 'Pause' }).click();
    await expect(s).toContainText('En pause');
    const before = await s.locator('.k-stage-digits').first().textContent();
    await page.clock.fastForward(60_000);
    await expect(s.locator('.k-stage-digits').first()).toHaveText(before!);
    await s.getByRole('button', { name: 'Reprendre' }).click();

    // Suivant : mouvement à répétitions, « Fait » après la transition.
    await s.getByRole('button', { name: 'Suivant' }).click();
    await expect(s).toContainText('Mouvement 2/');
    await expect(s).toContainText(/côté gauche/i);
    await page.clock.fastForward(6_000);
    await s.getByRole('button', { name: 'Fait' }).click();
    await expect(s).toContainText('Change de côté');
    await expect(s).toContainText(/côté droit/i);
    // « Démarrer » saute la transition : on passe tout de suite aux répétitions.
    await s.getByRole('button', { name: 'Démarrer' }).click();
    await expect(s).toContainText('À toi');
    await expect(s.getByRole('button', { name: 'Suivant' })).toBeVisible();
    await s.getByRole('button', { name: 'Précédent' }).click();
    await expect(s).toContainText(/côté gauche/i);

    // Fiche dans le lecteur.
    await s.getByRole('button', { name: 'Voir la fiche' }).click();
    await expect(s.getByRole('button', { name: 'Voir la fiche' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    // Terminer avec confirmation : moins de la moitié, rien d'enregistré.
    await s.getByRole('button', { name: 'Terminer' }).first().click();
    await expect(s.getByText('Terminer la routine maintenant ?')).toBeVisible();
    // Le temps s'arrête pendant la question.
    await expect(s.getByRole('button', { name: 'Reprendre' })).toBeVisible();
    await s.getByRole('button', { name: 'Continuer' }).click();
    await expect(s.getByRole('button', { name: 'Pause' })).toBeVisible();
    await s.getByRole('button', { name: 'Terminer' }).first().click();
    // Le bouton de confirmation apparaît avec la question (2e « Terminer »).
    await expect(s.getByText('Terminer la routine maintenant ?')).toBeVisible();
    await s.getByRole('button', { name: 'Terminer' }).nth(1).click();
    await expect(page.getByText(/routine non enregistrée/)).toBeVisible();
    await expect(page.getByText(/^Routine arrêtée · \d+ min$/)).toBeVisible();
    await expect(s).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('routine menée au bout : « Bravo » et entrée dans l’historique', async ({ page }) => {
    await page.clock.install({ time: DEMO_NOW });
    const errors = await openDemo(page);
    // Ouverture directe du lecteur (lien partagé) : écran « Commencer ».
    await page.goto(`${BASE}/mobilite?routine=calme-general&lecture=1`);
    await waitForApp(page);
    await page.getByRole('button', { name: 'Commencer' }).click();
    const s = stage(page);
    await expect(s).toBeVisible();
    const bravo = page.getByText(/^Bravo, \d+ min$/);
    for (let i = 0; i < 40 && !(await bravo.isVisible()); i++) {
      if (await s.getByText('Change de côté', { exact: true }).isVisible()) {
        await expect(s).toContainText(/côté droit/i);
      }
      await page.clock.fastForward(20_000);
    }
    await expect(bravo).toBeVisible();
    await expect(page.getByText('4 étapes sur 4. Routine enregistrée.')).toBeVisible();
    await page.getByRole('button', { name: 'Revenir à Mobilité' }).click();
    await page.waitForURL(`${BASE}/mobilite?objectif=calme`);
    await expect(page.getByRole('button', { name: /^Retirer « / })).toHaveCount(4);
    await expect(page.getByText(/^Aujourd’hui · \d+ min · (courte|complète)$/)).toBeVisible();
    // L'entrée du jour relance la même routine.
    await expect(
      page.getByRole('link', { name: /^Retour au calme\s*Aujourd’hui/ }),
    ).toHaveAttribute('href', /^\/mobilite\?routine=calme-general&version=(courte|complete)$/);

    // Suppression d'une entrée : confirmation, puis elle reste supprimée au rechargement.
    let asked = '';
    page.once('dialog', (d) => {
      asked = d.message();
      void d.accept();
    });
    await page
      .getByRole('button', { name: /^Retirer « / })
      .first()
      .click();
    await expect(page.getByRole('button', { name: /^Retirer « / })).toHaveCount(3);
    expect(asked).toMatch(/^Retirer « .+ » de l’historique \?/);
    await page.reload();
    await waitForApp(page);
    await expect(page.getByRole('button', { name: /^Retirer « / })).toHaveCount(3);
    await expect(page.getByText(/^Aujourd’hui · /)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('schémas animés et noms usuels : fiche, lecteur, mouvement réduit', async ({ page }) => {
    const errors = await openDemo(page);
    await page.goto(`${BASE}/mobilite?exo=dyn-chat-vache`);
    await waitForApp(page);
    const fiche = page.getByRole('region', { name: 'Fiche du mouvement' });
    await expect(fiche.getByText('aussi appelé : Cat-cow')).toBeVisible();
    // Schéma décoratif (le nom est écrit juste au-dessus) : caché aux lecteurs d'écran.
    const ill = fiche.locator('.k-ill');
    await expect(ill).toBeVisible();
    await expect(ill).toHaveAttribute('aria-hidden', 'true');
    await expect(ill.locator('svg title')).toHaveText('Dos rond, dos creux');
    await expect(fiche.locator('svg[role="img"] g.k-fa')).toHaveCount(1);
    await expect(fiche.locator('svg[role="img"] g.k-fb')).toHaveCount(1);
    // Fondu alterné entre les deux poses.
    expect(
      await page.evaluate(
        () =>
          document.getAnimations().filter((a) => (a as CSSAnimation).animationName === 'k-pose')
            .length,
      ),
    ).toBe(2);

    // « Tous les mouvements » : le nom usuel sous le nom.
    await page.goto(`${BASE}/mobilite?tous=1`);
    await waitForApp(page);
    await expect(page.getByRole('link', { name: /Ouverture en livre\s*Open book/ })).toBeVisible();

    // Lecteur : schéma au-dessus de l'anneau, figé en pause, retourné côté droit.
    await page.clock.install({ time: DEMO_NOW });
    await page.goto(`${BASE}/mobilite?routine=amplitude-fente&lecture=1&version=courte`);
    await waitForApp(page);
    await page.getByRole('button', { name: 'Commencer' }).click();
    const s = stage(page);
    const box = s.locator('.k-ill');
    await expect(box.locator('svg title')).toHaveText('Fléchisseurs de hanche à genou');
    await expect(box).toBeVisible();
    await expect(box).toHaveAttribute('aria-hidden', 'true');
    await expect(box).not.toHaveClass(/k-mirror/);
    const poseStates = () =>
      page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => (a as CSSAnimation).animationName === 'k-pose')
          .map((a) => a.playState),
      );
    await s.getByRole('button', { name: 'Pause' }).click();
    await expect(box).toHaveClass(/k-ill-paused/);
    // Vraiment figé : la classe seule ne suffisait pas (le raccourci animation l'écrasait).
    await expect.poll(poseStates).toEqual(['paused', 'paused']);
    await s.getByRole('button', { name: 'Reprendre' }).click();
    await expect(box).not.toHaveClass(/k-ill-paused/);
    await expect.poll(poseStates).toEqual(['running', 'running']);
    await s.getByRole('button', { name: 'Démarrer' }).click();
    await s.getByRole('button', { name: 'Suivant' }).click();
    await expect(s).toContainText(/côté droit/i);
    await expect(box).toHaveClass(/k-mirror/);
    expect(errors).toEqual([]);
  });

  test('lecteur à 390×844 : avec le schéma, la scène tient sans défiler', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = await openDemo(page);
    await page.clock.install({ time: DEMO_NOW });
    await page.goto(`${BASE}/mobilite?routine=amplitude-fente&lecture=1&version=courte`);
    await waitForApp(page);
    await page.getByRole('button', { name: 'Commencer' }).click();
    const s = stage(page);
    // La scène elle-même (.k-stage, position fixe) : contenu ≤ hauteur visible.
    const overflow = () => s.evaluate((el) => el.scrollHeight - el.clientHeight);
    await s.getByRole('button', { name: 'Démarrer' }).click();
    for (let k = 0; k < 3; k++) {
      await expect(s.locator('.k-ill svg')).toBeVisible();
      expect(await overflow()).toBeLessThanOrEqual(0);
      await s.getByRole('button', { name: 'Suivant' }).click();
    }
    expect(errors).toEqual([]);
  });

  test('mouvement réduit : pose d’arrivée seule, aucune animation', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors = await openDemo(page);
    await page.goto(`${BASE}/mobilite?exo=st-couch`);
    await waitForApp(page);
    const fiche = page.getByRole('region', { name: 'Fiche du mouvement' });
    await expect(fiche.getByText('aussi appelé : Couch stretch')).toBeVisible();
    await expect(fiche.locator('.k-ill svg title')).toHaveText('Avant de cuisse, genou au mur');
    await expect(fiche.locator('.k-ill')).toBeVisible();
    await expect(fiche.locator('g.k-fa')).toBeHidden();
    await expect(fiche.locator('g.k-fb')).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          document.getAnimations().filter((a) => (a as CSSAnimation).animationName === 'k-pose')
            .length,
      ),
    ).toBe(0);
    expect(errors).toEqual([]);
  });
});
