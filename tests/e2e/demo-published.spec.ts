/**
 * « Voir la démo » dans l'app telle qu'elle est publiée (build avec serveur, personne de connecté).
 *
 *   1. app vide : proposée ; l'accueil dit que tout est fictif ; après des gestes ordinaires, la
 *      sortie laisse l'appareil comme avant ;
 *   2. ce que la personne a saisi pendant la démo est gardé, ou effacé aussi si elle le demande ;
 *      une sauvegarde ne contient que cela ;
 *   3. jamais proposée avec une saisie ou un compte ;
 *   4. « Plus tard » laisse entrer sans profil (il ramenait au même écran).
 *
 * Faux serveur (support/fake-supabase.ts) et CSP de production.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';
import {
  clickDemoAndWaitForReload,
  isIgnorablePageError,
  reloadedBy,
  setDemoDate,
} from './support/demo';
import { APP_ORIGIN, DIST_DIR, FakeFriendsBackend, fakeSession } from './support/fake-supabase';

test.skip(
  !existsSync(`${DIST_DIR}/index.html`),
  'Build absent : lancer pnpm build:e2e (il produit aussi apps/web/dist-e2e-friends).',
);
test.use({ serviceWorkers: 'block' });
test.describe.configure({ timeout: 90_000 });

const DEMO = 'Voir la démo';
const KV = 'kinetic-guest/kv/';

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${APP_ORIGIN}${path}`);
  await page.waitForFunction(
    () => 'Alpine' in window && (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
  );
}

/** Premier lancement de l'app publiée : personne de connecté, rien d'enregistré. */
async function firstLaunch(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy|Alpine|is not defined/i.test(m.text()))
      errors.push(m.text());
  });
  await new FakeFriendsBackend().attach(page);
  await setDemoDate(page);
  await page.addInitScript(() =>
    localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now())),
  );
  await open(page, '/');
  await expect(page).toHaveURL(/\/onboarding$/);
  return errors;
}

async function startDemo(page: Page): Promise<void> {
  await clickDemoAndWaitForReload(page, { ownClock: true, origin: APP_ORIGIN });
  await expect(page.getByTestId('data-safety')).toContainText('Tu explores la démo');
}

/** Tout ce que l'app garde sur l'appareil : bases IndexedDB et localStorage. */
async function deviceContent(page: Page): Promise<Record<string, string>> {
  return page.evaluate(async () => {
    const out: Record<string, string> = {};
    const done = <T>(r: IDBRequest<T>): Promise<T> =>
      new Promise((ok, ko) => {
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ko(r.error);
      });
    for (const { name } of await indexedDB.databases()) {
      const db = await done(indexedDB.open(name!));
      for (const store of Array.from(db.objectStoreNames)) {
        const all = db.transaction(store).objectStore(store);
        const [keys, values] = await Promise.all([done(all.getAllKeys()), done(all.getAll())]);
        keys.forEach((key, i) => {
          out[`${name}/${store}/${String(key)}`] = JSON.stringify(values[i]) ?? '';
        });
      }
      db.close();
    }
    for (const key of Object.keys(localStorage)) out[`local/${key}`] = localStorage.getItem(key)!;
    return out;
  });
}

/** Ce que l'app écrit d'elle-même, démo ou pas (core/sync/own-data.ts, et ses propres repères). */
const AUTOMATIC =
  /\/kinetic:(schema-version|training:(catalog-version|exercises)|vitalite:last-reset|coach:history|firstSeenAt|whats-new-seen|first-run-tour|pwa:install-dismissed)$/;
const own = (content: Record<string, string>) =>
  Object.keys(content).filter((key) => !AUTOMATIC.test(key));

test('app vide : démo proposée, essayée, quittée ; l’appareil redevient comme avant', async ({
  page,
  browserName,
}) => {
  const errors = await firstLaunch(page);
  // Visible dès l'ouverture : tout en bas, après le formulaire, personne ne la trouvait.
  await expect(page.getByRole('button', { name: DEMO })).toBeInViewport({ ratio: 1 });
  const before = await deviceContent(page);
  await startDemo(page);
  await expect(page.getByTestId('data-safety')).toContainText('fictifs');

  // Des gestes ordinaires : une tâche cochée, un autre programme suivi, les photos regardées.
  await open(page, '/vitalite');
  await page.locator('.k-swipe-content > button').first().click();
  await expect(
    page.getByRole('button', { name: 'Annuler la complétion de cette tâche' }).first(),
  ).toBeVisible();
  await open(page, '/programs');
  await page.locator('[x-data="programsPage"] .k-list button').first().click();
  await page.getByRole('button', { name: 'Suivre ce programme' }).click();
  await expect(page.getByText('Programme suivi', { exact: true }).first()).toBeVisible();
  await open(page, '/photos');
  await expect(page.locator('#app-outlet img').first()).toBeVisible();
  // Images rangées à part juste après leur affichage, sauf en fenêtre privée de Safari (celle des
  // tests), qui refuse d'enregistrer un Blob : elles restent alors avec leurs métadonnées.
  const images = browserName === 'webkit' ? [] : ['kinetic-photos-guest/blobs/demo-photo-0'];
  await expect
    .poll(async () => own(await deviceContent(page)))
    .toEqual(
      expect.arrayContaining([
        `${KV}kinetic:active-program`,
        `${KV}kinetic:vitalite:done:2026-12-16`,
        `${KV}kinetic:demo:manifest`,
        ...images,
      ]),
    );

  // Rien saisi soi-même : un seul bouton, et il ne reste rien.
  await open(page, '/');
  await page.getByRole('link', { name: 'Quitter la démo' }).click();
  await expect(page.getByText('Tu explores des données de démo')).toBeVisible();
  await expect(page.getByRole('button', { name: /Effacer aussi/ })).toBeHidden();
  await reloadedBy(page, () =>
    page.getByRole('button', { name: 'Effacer la démo et créer mon profil' }).click(),
  );
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole('button', { name: DEMO })).toBeVisible();
  const after = await deviceContent(page);
  expect(own(after)).toEqual(own(before));
  expect(errors).toEqual([]);
});

/** Démo ouverte, puis une vraie pesée saisie à la main, à la place de la pesée fictive du jour. */
async function weighInDuringDemo(page: Page): Promise<string[]> {
  const errors = await firstLaunch(page);
  await startDemo(page);
  await open(page, '/bodyweight');
  await page.getByRole('button', { name: '+ Pesée ou objectif' }).click();
  await page.getByLabel('Poids', { exact: true }).fill('81.4');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.getByRole('button', { name: 'Remplacer', exact: true }).click();
  await expect
    .poll(async () => (await deviceContent(page))[`${KV}kinetic:bodyweight:entries`])
    .toContain('81.4');
  await open(page, '/profile');
  await expect(page.getByRole('button', { name: /Effacer aussi/ })).toBeVisible();
  return errors;
}

test('pesée saisie pendant la démo : elle seule reste à la sortie', async ({ page }) => {
  const errors = await weighInDuringDemo(page);
  await reloadedBy(page, () =>
    page.getByRole('button', { name: 'Effacer la démo et créer mon profil' }).click(),
  );
  await expect(page.getByRole('button', { name: 'Créer mon profil' })).toBeVisible();
  const after = await deviceContent(page);
  const weights = JSON.parse(after[`${KV}kinetic:bodyweight:entries`]!) as Array<object>;
  expect(weights).toMatchObject([{ date: '2026-12-16', weight: 81.4 }]);
  expect(own(after).filter((key) => key.startsWith(KV))).toEqual([
    `${KV}kinetic:bodyweight:entries`,
  ]);
  // Une vraie donnée est là : la démo n'est plus proposée.
  await expect(page.getByRole('button', { name: DEMO })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('sauvegarde faite pendant la démo : la pesée saisie, rien de fictif', async ({ page }) => {
  const errors = await weighInDuringDemo(page);
  await open(page, '/profile?vue=donnees');
  const save = async (kind: 'JSON' | 'CSV'): Promise<string> => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: kind, exact: true }).click(),
    ]);
    return readFile((await download.path())!, 'utf8');
  };
  const file = JSON.parse(await save('JSON')) as {
    sessions: unknown[];
    data: Record<string, unknown>;
  };
  await expect(
    page.getByText('Les données de la démo ne sont pas dans ce fichier.').first(),
  ).toBeVisible();
  expect(file.sessions).toEqual([]);
  const weights = 'kinetic:bodyweight:entries';
  expect(Object.keys(file.data).filter((key) => !AUTOMATIC.test(`/${key}`))).toEqual([weights]);
  expect(file.data[weights]).toMatchObject([{ date: '2026-12-16', weight: 81.4 }]);
  expect((await save('CSV')).trim().split('\n')).toHaveLength(1); // les titres des colonnes

  // La démo, elle, continue avec toutes ses séances.
  await open(page, '/');
  await expect(page.getByTestId('data-safety')).toContainText('Tu explores la démo');
  await open(page, '/seances');
  await expect(page.locator('[id^="history-"]').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('« Effacer aussi ce que j’ai ajouté » : plus rien, comme au premier jour', async ({
  page,
}) => {
  const errors = await weighInDuringDemo(page);
  await reloadedBy(page, () =>
    page.getByRole('button', { name: 'Effacer aussi ce que j’ai ajouté' }).click(),
  );
  await expect(page.getByRole('button', { name: DEMO })).toBeVisible();
  expect(own(await deviceContent(page)).filter((key) => key.startsWith(KV))).toEqual([]);
  expect(errors).toEqual([]);
});

test('« Plus tard » laisse entrer ; une saisie, et la démo n’est plus proposée', async ({
  page,
}) => {
  const errors = await firstLaunch(page);
  await expect(page.getByRole('button', { name: DEMO })).toBeVisible();
  await page.getByRole('button', { name: 'Plus tard' }).click();
  await expect(page).toHaveURL(`${APP_ORIGIN}/`);
  await expect(page.getByRole('navigation', { name: 'Navigation principale' })).toBeVisible();
  await expect(page.getByText('Tu explores la démo')).toHaveCount(0);

  // Une tâche cochée : c'est une vraie donnée.
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Récup' })
    .click();
  await page.locator('.k-swipe-content > button').first().click();
  await expect(
    page.getByRole('button', { name: 'Annuler la complétion de cette tâche' }).first(),
  ).toBeVisible();

  // Prochain lancement : l'accueil de bienvenue revient (toujours pas de profil), sans la démo.
  await open(page, '/');
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole('button', { name: 'Créer mon profil' })).toBeVisible();
  await page.waitForTimeout(800); // proposée après une lecture de la base : lui laisser le temps
  await expect(page.getByRole('button', { name: DEMO })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('compte connecté : jamais de démo', async ({ page }) => {
  await page.addInitScript(
    (session) => localStorage.setItem('kinetic-auth', JSON.stringify(session)),
    fakeSession(),
  );
  await new FakeFriendsBackend().attach(page);
  await open(page, '/onboarding');
  await expect(page.getByRole('button', { name: 'Créer mon profil' })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.getByRole('button', { name: DEMO })).toHaveCount(0);
});
