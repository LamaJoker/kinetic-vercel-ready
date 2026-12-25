/**
 * Hors ligne et mises à jour, avec de vraies coupures (support/own-site.ts) : le service
 * worker (public/sw.js) copie toute une version, ou garde la précédente entière.
 */
import { expect, test, type Page } from '@playwright/test';
import { expectFigure } from './support/figure';
import { ownSite, type OwnSite } from './support/own-site';
import { exerciseSearch } from './support/pick-exercise';

let site: OwnSite;
test.beforeEach(async () => {
  site = await ownSite();
});
test.afterEach(() => site.close());

const title = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { name, exact: true }).first();

/** Version active dans le navigateur : nom du cache de sa page. */
const activeVersion = (page: Page) =>
  page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (reg?.active?.state !== 'activated' || !navigator.serviceWorker.controller) return null;
    return (await caches.keys()).find((k) => k.endsWith('-static')) ?? null;
  });

async function createProfile(page: Page): Promise<void> {
  await page.goto(site.url);
  await page.getByRole('button', { name: 'Créer mon profil' }).click();
  await expect(page).toHaveURL(`${site.url}/`);
}

/** Première visite : profil créé, service worker installé. */
async function firstVisit(page: Page): Promise<void> {
  await createProfile(page);
  await expect
    .poll(() => activeVersion(page), { timeout: 20_000 })
    .toMatch(/^kinetic-v\d+-static$/);
}

/** Script principal affiché : dit quelle version est ouverte. */
const mainScript = (page: Page) =>
  page.locator('script[type="module"][src*="/static/main-"]').getAttribute('src');

/**
 * Ce que l'app (première installation) et le navigateur (mise à jour) font seuls à l'ouverture.
 * Rend l'issue de l'installation : `installed`, `redundant` si elle a échoué, ou l'erreur : sous
 * Playwright, le processus réseau de Safari s'arrête parfois (« Internal error »), puis repart.
 */
const installOutcome = (page: Page) =>
  page
    .evaluate(async () => {
      const reg = await navigator.serviceWorker.register('/sw.js');
      if (reg.active) await reg.update();
      const next = reg.installing;
      if (!next) return 'aucune';
      return new Promise<string>((done) => {
        next.addEventListener('statechange', () => done(next.state), { once: true });
      });
    })
    .catch((e: Error) => e.message);

/** Fichiers de la version que la copie hors ligne ne sait pas rendre. */
const unreadableFiles = (page: Page) =>
  page.evaluate(async () => {
    const shell = (await caches.keys()).find((k) => k.endsWith('-static'));
    const copy = await caches.open(shell ?? '');
    const list = (await copy.keys()).find((r) => /\/kinetic-v\d+\.json$/.test(r.url));
    const files: string[] = await (await copy.match(list ?? ''))?.json();
    const found = await Promise.all(files.map((f) => caches.match(f)));
    return files.filter((_, i) => !found[i]);
  });

test('une visite, puis plus de réseau : pages jamais ouvertes, aliments, exercice en 3D', async ({
  page,
}) => {
  await firstVisit(page);
  site.stop();

  await page.goto(`${site.url}/programs`);
  await expect(title(page, 'Programmes')).toBeVisible();
  await page.goto(`${site.url}/outils`);
  await expect(title(page, 'Outils')).toBeVisible();
  await page.goto(`${site.url}/nutrition`);
  await page.getByRole('button', { name: 'Ajouter un aliment au repas Matin' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Chercher', exact: true }).click();
  await sheet.getByRole('textbox', { name: 'Rechercher un aliment' }).fill('chocolatine');
  await expect(sheet.getByRole('button', { name: /^Pain au chocolat/ })).toBeVisible();
  // Fiche d'un exercice jamais ouverte : le mannequin et ses mouvements sont déjà là.
  await page.goto(`${site.url}/seances`);
  await page.getByRole('button', { name: /^Séance libre Commencer/ }).click();
  await exerciseSearch(page).fill('squat barre');
  const see = page.getByRole('button', { name: 'Voir le geste : Squat barre' });
  await expect(see.locator('canvas')).toHaveCSS('opacity', '1');
  await see.click();
  await expectFigure(page.locator('.k-ill canvas').filter({ visible: true }));
});

test('connecté sans Internet : l’app s’ouvre quand même, en quelques secondes', async ({
  page,
}) => {
  await firstVisit(page);
  site.mute();
  await page.goto(`${site.url}/programs`, { waitUntil: 'commit' });
  await expect(title(page, 'Programmes')).toBeVisible({ timeout: 10_000 });
});

test('première visite coupée en route : la suivante copie l’app entière', async ({ page }) => {
  // Sans profil à garder : quand son processus réseau s'arrête, Safari oublie tout. La copie se
  // refait, l'app redemanderait le profil.
  await page.addInitScript(() => Object.assign(window, { __kineticSkipOnboarding: true }));
  site.refuse(/\/tools\.page-/); // vers la fin de la liste : le reste est déjà copié
  await page.goto(site.url);
  await expect.poll(() => installOutcome(page), { timeout: 20_000 }).toBe('redundant');

  site.refuse(null);
  await expect.poll(() => installOutcome(page), { timeout: 20_000 }).toBe('installed');
  expect(await unreadableFiles(page)).toEqual([]);
  site.stop();
  await page.goto(`${site.url}/outils`);
  await expect(title(page, 'Outils')).toBeVisible();
});

test('mise à jour coupée en route : l’ancienne version reste entière, la suite passe ensuite', async ({
  page,
  context,
}) => {
  test.slow();
  await firstVisit(page);

  site.refuse(/\/kinetic-v[^/]+\.json$/);
  site.publish();
  await page.goto(site.url);
  await expect(title(page, /^(Bonjour|Bon après-midi|Bonsoir)$/)).toBeVisible();
  expect(await mainScript(page)).toContain('-suite.js'); // en ligne : la nouvelle version
  await expect.poll(() => installOutcome(page), { timeout: 20_000 }).toBe('redundant');
  site.stop();
  await page.goto(`${site.url}/programs`);
  await expect(title(page, 'Programmes')).toBeVisible();
  expect(await mainScript(page)).not.toContain('-suite.js');

  // Page au repos : si l'ancien service worker travaille encore quand le suivant est prêt, Chrome
  // ne fait la relève que 30 s plus tard. Sur un vrai réseau, la copie prend plus d'une seconde.
  await page.waitForTimeout(1500);
  site.start();
  site.refuse(null);
  await expect.poll(() => installOutcome(page), { timeout: 20_000 }).toBe('installed');
  // Attendre la relève : sous Playwright, une page ouverte pendant qu'elle a lieu reste parfois
  // bloquée (jamais dans un Chrome sans outil attaché).
  await expect.poll(() => activeVersion(page), { timeout: 40_000 }).toMatch(/-suite-static$/);
  await page.close();
  site.stop();
  const later = await context.newPage();
  await expect(async () => {
    await later.goto(`${site.url}/outils`);
    await expect(title(later, 'Outils')).toBeVisible();
    expect(await mainScript(later)).toContain('-suite.js');
  }).toPass({ timeout: 20_000 });
});
