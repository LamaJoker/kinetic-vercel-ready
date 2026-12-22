/**
 * tests/e2e/sync-devices.spec.ts — synchronisation entre deux appareils (v9.81.0).
 *
 * Deux contextes de navigateur = deux téléphones connectés au MÊME compte. Le cloud est
 * un `user_storage` en mémoire qui applique les règles des RPC de la migration 010
 * (support/fake-supabase.ts, FakeSyncStore) : version de base, conflits, suppressions.
 * Build `dist-e2e-friends` (Supabase factice), servi avec la CSP de production.
 *
 * Parcours réels : pesée et séance faites sur le téléphone A retrouvées sur B ; puis
 * deux pesées saisies en même temps sur A et B (même clé, conflit côté serveur) : les
 * deux appareils finissent avec les deux pesées, aucune perdue.
 */
import {
  test,
  expect,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';
import { existsSync } from 'node:fs';
import {
  APP_ORIGIN,
  DIST_DIR,
  FakeFriendsBackend,
  FakeSyncStore,
  fakeSession,
} from './support/fake-supabase';
import { isIgnorablePageError } from './support/demo';

test.skip(
  !existsSync(`${DIST_DIR}/index.html`),
  'Build absent : lancer pnpm build:e2e (il produit aussi apps/web/dist-e2e-friends).',
);
test.use({ serviceWorkers: 'block' });
test.describe.configure({ timeout: 120_000 });

const WEIGHTS = 'kinetic:bodyweight:entries';

/** Pages en train d'en ouvrir une autre (`open`). */
const leaving = new WeakSet<Page>();

/** Un « téléphone » : contexte neuf (stockage vide), connecté au compte de test. */
async function phone(
  browser: Browser,
  be: FakeFriendsBackend,
): Promise<{ ctx: BrowserContext; page: Page; errors: string[] }> {
  // Même appareil que le projet (mobile ou bureau), options absentes laissées de côté.
  const use = test.info().project.use;
  const device = Object.fromEntries(
    (['viewport', 'userAgent', 'deviceScaleFactor', 'isMobile', 'hasTouch'] as const)
      .filter((k) => use[k] !== undefined)
      .map((k) => [k, use[k]]),
  ) as BrowserContextOptions;
  const ctx = await browser.newContext({ ...device, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors: string[] = [];
  // WebKit présente une requête coupée par un changement de page (ex. liste d'amis) comme un
  // refus du serveur. Écarté seulement pendant ce changement : un vrai refus fait échouer.
  page.on('pageerror', (err) => {
    const cut = leaving.has(page) && / due to access control checks/.test(err.message);
    if (!cut && !isIgnorablePageError(err.message)) errors.push(err.message);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /Content Security Policy|Alpine|is not defined/i.test(msg.text()))
      errors.push(msg.text());
  });
  await be.attach(page);
  await page.addInitScript((session) => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
    if (sessionStorage.getItem('e2e-seeded')) return;
    sessionStorage.setItem('e2e-seeded', '1');
    localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
    localStorage.setItem('kinetic-auth', JSON.stringify(session));
  }, fakeSession());
  return { ctx, page, errors };
}

async function open(page: Page, path: string): Promise<void> {
  leaving.add(page);
  try {
    await page.goto(`${APP_ORIGIN}${path}`);
  } finally {
    leaving.delete(page);
  }
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 15_000 },
  );
  await page.waitForTimeout(500);
}

/** Profil › « Synchroniser », comme l'utilisateur ; attend la fin. */
async function syncNow(page: Page): Promise<void> {
  await open(page, '/profile?vue=donnees');
  const row = page.getByTestId('sync-status');
  await expect(row).toBeVisible({ timeout: 15_000 });
  const button = row.getByRole('button', { name: 'Synchroniser' });
  await button.click();
  await expect(button).toBeEnabled({ timeout: 15_000 });
  await expect(row).not.toContainText(/erreur|échec/i);
}

async function addWeight(page: Page, kg: string, date?: string): Promise<void> {
  await open(page, '/bodyweight?saisie=1'); // saisie ouverte d'emblée (raccourci « Pesée »)
  if (date) await page.locator('input[x-model="newDate"]').fill(date);
  await page.locator('input[x-model\\.number="newWeight"]').fill(kg);
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(
    page
      .getByText(`${kg.replace('.', ',')} kg`)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
}

/** Une séance de 3 séries lancée depuis l'accueil, sauvegardée. */
async function saveSession(page: Page): Promise<void> {
  await open(page, '/');
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await page.waitForURL('**/seances');
  const addSet = page.getByRole('button', { name: '+ Série' }).first();
  // Séance chargée puis démarrée : plus de 5 s sous WebKit quand la machine est occupée.
  await expect(addSet).toBeVisible({ timeout: 15_000 });
  const skip = page.getByRole('button', { name: 'Passer' });
  for (let i = 0; i < 3; i++) {
    await addSet.click();
    await page.waitForTimeout(300);
    if (await skip.isVisible()) await skip.click();
  }
  await page.getByRole('button', { name: 'Sauver' }).click();
}

function cloudWeights(store: FakeSyncStore): number[] {
  const list = (store.value(WEIGHTS) ?? []) as {
    weightKg?: number;
    kg?: number;
    weight?: number;
  }[];
  return list.map((e) => e.weightKg ?? e.kg ?? e.weight ?? NaN).sort();
}

test.describe('Synchronisation entre deux appareils', () => {
  test('pesée et séance faites sur A, retrouvées sur B', async ({ browser }) => {
    const be = new FakeFriendsBackend();
    be.sync = new FakeSyncStore();
    const a = await phone(browser, be);
    const b = await phone(browser, be);

    // Téléphone A : une pesée et une séance de 3 séries.
    await addWeight(a.page, '81.4');
    await saveSession(a.page);
    await expect(a.page.getByText('1 séance', { exact: true })).toBeVisible();
    await syncNow(a.page);
    expect(cloudWeights(be.sync)).toEqual([81.4]);

    // Téléphone B (neuf) : tout arrive au premier lancement.
    await open(b.page, '/');
    await syncNow(b.page);
    await open(b.page, '/bodyweight');
    await expect(b.page.getByText('81,4 kg').filter({ visible: true }).first()).toBeVisible();
    await open(b.page, '/seances');
    await expect(b.page.getByText('1 séance', { exact: true })).toBeVisible();

    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
    await a.ctx.close();
    await b.ctx.close();
  });

  test('deux séances enregistrées en même temps sur A et B : aucune perdue', async ({
    browser,
  }) => {
    const be = new FakeFriendsBackend();
    be.sync = new FakeSyncStore();
    const a = await phone(browser, be);
    const b = await phone(browser, be);
    await open(a.page, '/');
    await open(b.page, '/');

    // Même clé (historique des séances), sans synchro intermédiaire.
    await saveSession(a.page);
    await expect(a.page.getByText('1 séance', { exact: true })).toBeVisible();
    await saveSession(b.page);
    // B a pu déjà récupérer la séance de A par la synchro automatique (envoi de A après
    // sa sauvegarde) : « 1 séance » ou « 2 séances », les deux sont justes ici.
    await expect(b.page.getByText(/^[12] séances?$/).first()).toBeVisible();
    await syncNow(a.page); // le cloud prend la version de A
    await syncNow(b.page); // conflit pour B : fusion avec la version de A
    await syncNow(a.page); // A récupère la fusion

    for (const p of [a.page, b.page]) {
      await open(p, '/seances');
      await expect(p.getByText('2 séances', { exact: true })).toBeVisible();
    }
    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
    await a.ctx.close();
    await b.ctx.close();
  });

  test('pesées de jours différents sur A et B : les deux gardées (une par jour par conception)', async ({
    browser,
  }) => {
    const be = new FakeFriendsBackend();
    be.sync = new FakeSyncStore();
    const a = await phone(browser, be);
    const b = await phone(browser, be);
    const day = (offset: number): string => {
      const d = new Date();
      d.setDate(d.getDate() - offset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    await addWeight(a.page, '81.4', day(1));
    await addWeight(b.page, '79.9', day(0));
    await syncNow(a.page);
    await syncNow(b.page); // conflit : fusion par date
    await syncNow(a.page);

    expect(cloudWeights(be.sync).sort()).toEqual([79.9, 81.4]);
    for (const p of [a.page, b.page]) {
      await open(p, '/bodyweight');
      await expect(p.getByText('81,4 kg').filter({ visible: true }).first()).toBeVisible();
      await expect(p.getByText('79,9 kg').filter({ visible: true }).first()).toBeVisible();
    }
    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
    await a.ctx.close();
    await b.ctx.close();
  });
});
