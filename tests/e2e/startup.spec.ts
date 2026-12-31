/**
 * tests/e2e/startup.spec.ts — démarrage (v9.78.0).
 *
 * 1. Premier lancement : l'app ouvre l'accueil de bienvenue sans télécharger d'abord le
 *    tableau de bord (préchargement guidé par l'indice `kinetic:onboarded-hint`).
 * 2. Une fois le profil créé, l'indice est posé : le lancement suivant précharge
 *    directement la page demandée.
 * 3. Démarrage bloqué (script principal qui n'arrive pas) : au lieu d'un squelette muet,
 *    un message et un lien « Recharger » apparaissent, sans JavaScript.
 */
import { test, expect } from '@playwright/test';

const BASE = 'http://localhost:3000';

/** Nom du premier module de page (`<nom>.page-<hash>.js`) demandé, dans l'ordre des requêtes. */
function firstPageModule(urls: string[]): string | undefined {
  for (const u of urls) {
    const m = /\/([\w-]+)\.page-[\w-]+\.js$/.exec(u);
    if (m) return m[1];
  }
  return undefined;
}

test.describe('Démarrage', () => {
  test('premier lancement : accueil de bienvenue sans détour par le tableau de bord', async ({
    page,
  }) => {
    const early: string[] = [];
    let welcomed = false;
    page.on('request', (req) => {
      if (!welcomed) early.push(req.url());
    });
    await page.goto(`${BASE}/`);
    await expect(page.getByRole('heading', { name: 'Bienvenue' })).toBeVisible({
      timeout: 15_000,
    });
    welcomed = true;
    expect(page.url()).toBe(`${BASE}/onboarding`);
    // Premier module de page demandé : l'accueil de bienvenue, pas le tableau de bord
    // (les autres pages ne sont préchargées qu'après le premier écran).
    expect(firstPageModule(early)).toBe('onboarding');
    expect(await page.evaluate(() => localStorage.getItem('kinetic:onboarded-hint'))).toBeNull();
    // Premier écran affiché sans la cascade d'entrée (pas d'attente d'opacité).
    await expect(page.locator('#app-outlet')).not.toHaveClass(/k-route-in/);
  });

  test('profil créé : indice posé, le lancement suivant précharge la page demandée', async ({
    page,
  }) => {
    await page.goto(`${BASE}/onboarding`);
    await page.getByRole('button', { name: 'Créer mon profil' }).click();
    await page.waitForURL(`${BASE}/`, { timeout: 10_000 });
    await expect(page.getByRole('button', { name: 'Commencer la séance' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('kinetic:onboarded-hint'))).toBe('1');

    const early: string[] = [];
    let shown = false;
    page.on('request', (req) => {
      // Seulement le nouveau lancement : la page quittée précharge les autres pages une à
      // une jusqu'à la réponse du document, et chaque script principal repart de zéro.
      if (/\/static\/main-[\w-]+\.js$/.test(req.url())) early.length = 0;
      if (!shown) early.push(req.url());
    });
    await page.reload();
    await expect(page.getByRole('button', { name: 'Commencer la séance' })).toBeVisible({
      timeout: 15_000,
    });
    shown = true;
    expect(firstPageModule(early)).toBe('dashboard');
  });

  test('démarrage bloqué : message et lien « Recharger » au lieu d’un écran muet', async ({
    page,
  }) => {
    // Script principal retenu : l'app ne démarre pas, seul le HTML/CSS est là.
    await page.route(/\/static\/main-[\w-]+\.js$/, () => undefined);
    // Un script module retenu bloque DOMContentLoaded : on n'attend que la réponse.
    await page.goto(`${BASE}/`, { waitUntil: 'commit' });
    const slow = page.locator('.k-boot-slow');
    // Feuille de style arrivée et message en attente : avant elle, il passe déjà pour visible.
    await expect(slow).toHaveCSS('visibility', 'hidden');
    await expect(slow).toBeVisible({ timeout: 12_000 });
    await expect(slow).toContainText('Kinetic se charge encore');
    await expect(slow.getByRole('link', { name: 'Recharger' })).toBeVisible();
  });
});
