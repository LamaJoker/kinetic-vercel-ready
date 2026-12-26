/**
 * Objectif principal (Profil › Ton objectif) qui oriente l'app, séries par muscle et par
 * semaine (Progression › Volume), bouton « Une idée, un souci ? » et comptage anonyme.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';
import { editStored } from './support/stored';

const BASE = 'http://localhost:3000';

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(
    () => document.querySelector('#app')?.getAttribute('aria-busy') !== 'true',
  );
}

async function demo(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  await page.addInitScript(() => {
    try {
      localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
    } catch {
      /* noop */
    }
  });
  await page.goto(`${BASE}/onboarding`);
  await waitForApp(page);
  await clickDemoAndWaitForReload(page);
  return errors;
}

test.describe('Objectif, volume par muscle, retours', () => {
  test('changer d’objectif dans Profil : gardé, et les programmes conseillés suivent', async ({
    page,
  }) => {
    const errors = await demo(page);
    /** Page Programmes : « nom, niveau » de ceux qui portent la pastille. */
    const advised = page
      .getByRole('button')
      .filter({ hasText: 'Conseillé pour ton objectif' })
      .locator('span.items-baseline');
    const programs = async () => {
      await page.goto(`${BASE}/programs`);
      await waitForApp(page);
    };
    await programs();
    await expect(advised).toHaveText([/5\/3\/1 BBB\s*Intermédiaire/, /GZCLP\s*Débutant/]);

    await page.goto(`${BASE}/profile`);
    await waitForApp(page);
    const card = page.locator('[data-profile-goal]');
    await expect(card).toContainText('Recomposition');
    await expect(card).toContainText('séries dures par muscle et par semaine');

    await card.getByRole('button', { name: 'Changer' }).click();
    const sheet = page.getByRole('dialog', { name: 'Ton objectif' });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('radio', { name: /Force et performance/ }).click();
    await expect(sheet).toBeHidden();
    await expect(card).toContainText('Force et performance');
    await expect(card).toContainText('3 à 6 répétitions');

    await page.reload();
    await waitForApp(page);
    await expect(page.locator('[data-profile-goal]')).toContainText('Force et performance');

    await programs();
    await expect(advised).toHaveText([
      /Starting Strength\s*Débutant/,
      /Madcow 5x5\s*Intermédiaire/,
    ]);
    expect(errors).toEqual([]);
  });

  test('Progression › Volume : séries par muscle face à la plage de l’objectif', async ({
    page,
  }) => {
    // La démo suit le calendrier : le bilan (muscles en retard, actions proposées) change
    // d'un jour à l'autre. Date figée, et des mollets qui ne progressent plus : peu de séries,
    // toujours la même charge.
    await page.clock.setFixedTime(new Date('2026-12-17T12:00:00'));
    const errors = await demo(page);
    type Logged = { entries: { exerciseId: string; sets: object[] }[] };
    await editStored<Logged>(page, 'kinetic:training:session:', ({ entries }) => {
      for (const e of entries.filter((e) => /calf/.test(e.exerciseId)))
        for (const set of e.sets) Object.assign(set, { weightKg: 40, reps: 10 });
    });
    await page.goto(`${BASE}/progression?tab=volume`);
    await waitForApp(page);
    const section = page.locator('[data-volume-muscles]');
    await expect(section).toBeVisible();
    await expect(section).toContainText('Séries par muscle');
    await expect(section).toContainText('10 à 16 séries / semaine');
    const rows = section.locator('[data-volume-row]');
    await expect(rows.first()).toBeVisible();
    expect(await rows.count()).toBeGreaterThanOrEqual(5);
    for (const zone of await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-zone'))))
      expect(['none', 'low', 'ok', 'high']).toContain(zone);
    await expect(section).toContainText(/\d+ dans la plage/);
    // Bilan 16 semaines (v9.53.0) : 8 semaines de démo → niveau débutant tiré de l'historique.
    const review = page.locator('[data-training-review]');
    await expect(review).toBeVisible();
    await expect(review).toContainText('Bilan 16 semaines');
    await expect(review).toContainText(/Débutant · \d+ mois de séances/);
    await expect(review).toContainText('Exercices qui stagnent durablement');
    // Bilan actionnable (v9.59.0) : mollets sous-entraînés → +1 série dans le modèle, annulable.
    // Les autres pistes (variante d'un exercice qui stagne…) dépendent du jour de la semaine
    // (la démo suit le calendrier) : on cible l'action par son texte, pas par sa position.
    const actions = review.locator('[data-review-action]');
    const before = await actions.count();
    const action = actions.filter({
      hasText: /^\+1 série\s: Mollets .* dans «\sJambes\s[AB]\s» \(2 → 3\)$/,
    });
    await expect(action).toHaveCount(1);
    await action.click();
    await expect(review).toContainText('Série ajoutée au modèle');
    await expect(action).toHaveCount(0);
    await review.getByRole('button', { name: 'Annuler' }).click();
    await expect(action).toHaveCount(1);
    await expect(actions).toHaveCount(before);
    expect(errors).toEqual([]);
  });

  test('Une idée, un souci ? : message prêt, comptage anonyme activable', async ({ page }) => {
    const errors = await demo(page);
    await page.goto(`${BASE}/profile`);
    await waitForApp(page);
    const section = page.locator('[data-profile-feedback]');
    await expect(section).toContainText('Désactivé : rien n’est compté.');

    // Comptage : activé, puis deux écrans ouverts.
    await section.locator('label', { has: page.locator('[data-feedback-usage]') }).click();
    await expect(section).not.toContainText('Désactivé');
    await page.goto(`${BASE}/seances`);
    await waitForApp(page);
    await page.locator('a[href="/profile"]').first().click();
    await waitForApp(page);
    await expect(page.locator('[data-profile-feedback]')).toContainText(/ouvertures? d’écran/);

    await page.getByRole('button', { name: /Écrire un retour/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Une idée, un souci ?' });
    await expect(sheet).toBeVisible();
    const send = sheet.getByRole('button', { name: 'Envoyer…' });
    await expect(send).toBeDisabled();
    await sheet.getByRole('button', { name: 'Un souci' }).click();
    await sheet.getByLabel('Ton message').fill('Le minuteur se coupe en arrière-plan');
    await expect(send).toBeEnabled();
    await sheet.getByText('Voir le message envoyé').click();
    const preview = sheet.locator('[data-feedback-preview]');
    await expect(preview).toContainText('Kinetic — Un souci');
    await expect(preview).toContainText('Le minuteur se coupe');
    await expect(preview).toContainText('Écrans les plus ouverts');
    await expect(sheet.getByRole('link', { name: 'Ouvrir un ticket GitHub' })).toHaveAttribute(
      'href',
      /\/issues\/new\?title=Un%20souci/,
    );
    expect(errors).toEqual([]);
  });
});
