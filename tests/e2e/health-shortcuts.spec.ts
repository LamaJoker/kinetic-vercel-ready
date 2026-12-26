/**
 * tests/e2e/health-shortcuts.spec.ts — Apple Santé via l'app Raccourcis (iPhone).
 *
 * Build E2E seulement : `window.__kineticTestIosShortcuts = true` simule l'iPhone,
 * `window.__kineticTestHealthLaunch()` lance l'import (URL gardée au lieu d'ouvrir
 * Raccourcis) et `window.__kineticTestDeepLink(url)` injecte le lien de retour comme s'il
 * arrivait de l'app Raccourcis (lib/mobile.ts).
 *
 * Lot A (import par lien) : aller-retour x-callback simulé (pas, sommeil, pesée), relance
 * sans doublon, pesée manuelle intacte, page Poids ouverte pendant l'import, lien
 * malveillant ou sans jeton refusé, web sans la fonction.
 * Lot B (interface) : section du Profil (import, guide, option quotidienne), retour par
 * « Ouvrir les URL » puis 2e retour ignoré, cartes Récupération, étiquette « Santé » des
 * Pesées ; démo web : cartes et mesures de la montre dans Séances ; web sans la section.
 * Lot C (Kinetic → Santé) : option « Envoyer mes pesées à Santé », lancement de « Kinetic
 * Pesée » avec le JSON de la pesée, retour « Pesée envoyée à Santé » (2e retour ignoré).
 * Les dates sont calculées DANS la page (jour local du navigateur), à une date fixe : lancé à
 * minuit moins une seconde, un parcours importait « aujourd'hui » et le relisait le lendemain.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError, setDemoDate } from './support/demo';

const BASE = 'http://localhost:3000';
const PREFIX = 'com.lamajoker.kinetic://open/sante?d=';

test.skip(({ browserName }) => browserName !== 'chromium', 'Parcours couverts sur Chromium.');

async function waitForApp(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
  await page.waitForFunction(
    () => (document.getElementById('app-outlet')?.childElementCount ?? 0) > 0,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(500);
}

async function goto(page: Page, path: string, iphone: boolean): Promise<void> {
  await setDemoDate(page);
  await page.addInitScript((on) => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
    if (on)
      (window as Window & { __kineticTestIosShortcuts?: boolean }).__kineticTestIosShortcuts = true;
  }, iphone);
  await page.goto(`${BASE}${path}`);
  await waitForApp(page);
}

/** Jour LOCAL du navigateur décalé de `offset` jours (« AAAA-MM-JJ »). */
async function localDay(page: Page, offset: number): Promise<string> {
  return page.evaluate((o) => {
    const d = new Date();
    d.setDate(d.getDate() + o);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }, offset);
}

type TestWindow = Window & {
  __kineticTestDeepLink?: (u: string) => boolean;
  __kineticTestHealthLaunch?: () => Promise<string | null>;
};

/** Lien forgé (sans lancement par Kinetic, donc sans jeton). */
async function injectLink(page: Page, lines: string[]): Promise<boolean> {
  const url = PREFIX + encodeURIComponent(lines.join('\n'));
  return page.evaluate((u) => (window as TestWindow).__kineticTestDeepLink?.(u) ?? false, url);
}

/**
 * Aller-retour comme sur l'iPhone : Kinetic lance le raccourci, puis Raccourcis rouvre
 * l'URL `x-success` du lancement avec le texte en `result`.
 */
async function shortcutReturn(page: Page, lines: string[]): Promise<boolean> {
  return page.evaluate(async (text) => {
    const w = window as TestWindow;
    const launch = await w.__kineticTestHealthLaunch?.();
    if (!launch) return false;
    const success = new URLSearchParams(launch.split('?')[1]).get('x-success');
    return w.__kineticTestDeepLink?.(`${success}&result=${encodeURIComponent(text)}`) ?? false;
  }, lines.join('\n'));
}

const toast = (page: Page, text: string | RegExp) =>
  page.getByLabel('Notifications').getByText(text);

async function healthLines(page: Page): Promise<string[]> {
  const today = await localDay(page, 0);
  const yesterday = await localDay(page, -1);
  return [
    'v=1',
    'r=1',
    `pas=${yesterday}_6 240;${today}_9 100`,
    `som=${yesterday}T23:00_${today}T06:40_Sommeil essentiel`,
    `fcr=${today}T07:00_58`,
    `poids=${yesterday}T07:30_80,2`,
  ];
}

test.describe('Apple Santé via Raccourcis', () => {
  test('import simulé : pesée, pas et sommeil ; relance sans doublon', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await goto(page, '/vitalite', true);
    const lines = await healthLines(page);

    expect(await shortcutReturn(page, lines)).toBe(true);
    await expect(toast(page, 'Santé importée : 2 jours, 1 pesée')).toBeVisible();
    // Routine : pas et sommeil d'aujourd'hui sous leurs tâches, objectif de pas atteint.
    await expect(page.getByText(/9\s100 \/ 8\s000 pas aujourd'hui/)).toBeVisible();
    await expect(page.getByText('7 h 40 de sommeil cette nuit')).toBeVisible();

    // Même import une 2e fois : rien de nouveau.
    await page.waitForTimeout(3200);
    expect(await shortcutReturn(page, lines)).toBe(true);
    await expect(toast(page, 'Rien de nouveau dans Santé')).toBeVisible();

    await page.goto(`${BASE}/bodyweight`);
    await waitForApp(page);
    await page.getByRole('button', { name: 'Tout', exact: true }).click();
    await expect(page.getByText('1 pesée', { exact: true })).toBeVisible();
    await expect(page.getByText('80,2 kg').first()).toBeVisible();
    expect(errors.filter((e) => /Content Security Policy|Alpine/i.test(e))).toEqual([]);
  });

  test('une pesée saisie à la main n’est jamais remplacée', async ({ page }) => {
    await goto(page, '/bodyweight', true);
    await page.locator('input[x-model\\.number="newWeight"]').fill('81');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.getByText('81,0 kg').first()).toBeVisible();
    const today = await localDay(page, 0);

    expect(await shortcutReturn(page, ['v=1', `poids=${today}T07:30_79,5`])).toBe(true);
    await expect(toast(page, 'Rien de nouveau dans Santé')).toBeVisible();
    await page.reload();
    await waitForApp(page);
    await expect(page.locator('li.k-row', { hasText: '81,0 kg' })).toBeVisible();
    await expect(page.getByText('79,5 kg')).toHaveCount(0);
  });

  test('page Poids ouverte pendant l’import : pesée affichée, gardée à la saisie suivante', async ({
    page,
  }) => {
    await goto(page, '/bodyweight', true);
    const yesterday = await localDay(page, -1);
    expect(await shortcutReturn(page, ['v=1', `poids=${yesterday}T07:30_80,2`])).toBe(true);
    // Pesée seule : pas de « 1 jour » en doublon.
    await expect(toast(page, 'Santé importée : 1 pesée')).toBeVisible();
    await expect(page.locator('li.k-row', { hasText: '80,2 kg' })).toBeVisible();
    await page.getByRole('button', { name: '+ Pesée' }).click();
    await page.locator('input[x-model\\.number="newWeight"]').fill('79.8');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.locator('li.k-row', { hasText: '79,8 kg' })).toBeVisible();
    await expect(page.locator('li.k-row', { hasText: '80,2 kg' })).toBeVisible();
    await page.reload();
    await waitForApp(page);
    await expect(page.locator('li.k-row', { hasText: '80,2 kg' })).toBeVisible();
    await expect(page.locator('li.k-row', { hasText: '79,8 kg' })).toBeVisible();
  });

  test('lien ouvert par une autre app (sans jeton) : refusé, rien d’écrit', async ({ page }) => {
    await goto(page, '/vitalite', true);
    const lines = await healthLines(page);
    expect(await injectLink(page, lines)).toBe(true);
    await expect(toast(page, "Lien Santé expiré. Relance l'import depuis Kinetic.")).toBeVisible();
    await expect(page.getByText(/pas aujourd'hui/)).toHaveCount(0);
  });

  test('lien malveillant : message d’erreur, rien d’écrit ni d’injecté', async ({ page }) => {
    let dialog = false;
    page.on('dialog', (d) => {
      dialog = true;
      void d.dismiss();
    });
    await goto(page, '/vitalite', true);
    const today = await localDay(page, 0);

    expect(await shortcutReturn(page, ['v=7', `pas=${today}_99999`])).toBe(true);
    await expect(toast(page, /^Ton raccourci «\sKinetic Santé\s» est trop ancien/)).toBeVisible();

    await page.waitForTimeout(3200);
    expect(
      await shortcutReturn(page, [
        'v=1',
        `pas=${today}_<img src=x onerror=alert(1)>;${today}_250000`,
        `som=${today}T01:00_${today}T02:00_<script>alert(1)</script>`,
        '__proto__=<script>alert(1)</script>',
      ]),
    ).toBe(true);
    await expect(toast(page, /Rien de nouveau dans Santé \(3 valeurs ignorées\)/)).toBeVisible();
    await expect(page.locator('img[src="x"], script:has-text("alert(1)")')).toHaveCount(0);
    await expect(page.getByText(/pas aujourd'hui/)).toHaveCount(0);
    expect(dialog).toBe(false);
  });

  test('web (sans iPhone) : le lien est ignoré, comme avant', async ({ page }) => {
    await goto(page, '/vitalite', false);
    const lines = await healthLines(page);
    expect(await injectLink(page, lines)).toBe(true);
    await page.waitForTimeout(800);
    await expect(page.getByLabel('Notifications').getByText(/Santé/)).toHaveCount(0);
    await expect(page.getByText(/pas aujourd'hui/)).toHaveCount(0);
    await expect(page).toHaveURL(`${BASE}/vitalite`);
  });

  test('Profil iPhone : import, guide, option ; puis Récupération et Pesées', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => {
      if (!isIgnorablePageError(e.message)) errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await goto(page, '/profile?vue=reglages', true);
    const section = page.locator('section', {
      has: page.getByRole('heading', { name: 'Apple Santé (via Raccourcis)' }),
    });
    await section.scrollIntoViewIfNeeded();
    await expect(section.getByText('Jamais importé')).toBeVisible();

    // « Importer maintenant » : URL de Raccourcis gardée (mode test) avec du JSON en entrée.
    await section.getByRole('button', { name: /Importer maintenant/ }).click();
    const launch = await page.waitForFunction(
      () => (window as Window & { __kineticLastShortcutUrl?: string }).__kineticLastShortcutUrl,
    );
    const url = String(await launch.jsonValue());
    expect(url).toMatch(/^shortcuts:\/\/x-callback-url\/run-shortcut\?name=Kinetic%20Sant%C3%A9&/);
    const input = JSON.parse(new URLSearchParams(url.split('?')[1]).get('text')!) as {
      v: number;
      jours: number;
      seances: unknown[];
      n: string;
    };
    expect(input).toMatchObject({ v: 1, jours: 14, seances: [] });
    expect(input.n).toMatch(/^[0-9a-f]{32}$/);

    // Le raccourci rouvre Kinetic lui-même (« Ouvrir les URL », d=…), puis Raccourcis
    // appelle encore x-success : ce 2e retour est ignoré sans message.
    const today = await localDay(page, 0);
    const yesterday = await localDay(page, -1);
    const fcr = [`${today}T07:00_58`];
    for (let i = 1; i <= 6; i++) fcr.push(`${await localDay(page, -i)}T07:00_${57 + (i % 2)}`);
    const lines = [
      'v=1',
      `pas=${today}_9 100`,
      `fcr=${fcr.join(';')}`,
      `poids=${yesterday}T07:30_80,2`,
    ];
    await page.evaluate(
      ({ n, text }) => {
        const w = window as TestWindow;
        w.__kineticTestDeepLink?.(
          `com.lamajoker.kinetic://open/sante?n=${n}&d=${encodeURIComponent(text)}`,
        );
      },
      { n: input.n, text: lines.join('\n') },
    );
    await expect(toast(page, 'Santé importée : 7 jours, 1 pesée')).toBeVisible();
    await expect(section.getByText(/^Dernier import\s: aujourd’hui à \d+\sh \d{2}$/)).toBeVisible();
    const success = new URLSearchParams(url.split('?')[1]).get('x-success')!;
    await page.evaluate(
      (u) => (window as TestWindow).__kineticTestDeepLink?.(u),
      `${success}&result=`,
    );
    await page.waitForTimeout(800);
    await expect(toast(page, /expiré/)).toHaveCount(0);

    // Guide d'installation (feuille).
    await section.getByRole('button', { name: 'Installer le raccourci' }).click();
    const guide = page.getByRole('dialog', { name: 'Installer les raccourcis Santé' });
    await expect(guide).toBeVisible();
    await expect(guide.getByText(/«\sToujours autoriser\s»/)).toBeVisible();
    // Adresses de retour (« Kinetic Santé », « Kinetic Pesée ») : un bouton « Copier » chacune ;
    // lien vers le guide détaillé (section Raccourcis).
    const copy = guide.getByRole('button', { name: 'Copier' });
    await expect(copy).toHaveCount(2);
    await expect(copy.first()).toBeVisible();
    await expect(
      guide.getByText('Raccourcis › + › nomme-le «\u00a0Kinetic Pesée\u00a0».'),
    ).toBeVisible();
    await expect(guide.getByText(/fais-le aussi dans l'app Santé/)).toBeVisible();
    await expect(guide.getByRole('link', { name: /Guide détaillé/ })).toHaveAttribute(
      'href',
      /docs\/iphone\.md#apple-santé-via-raccourcis$/,
    );
    await guide.getByRole('button', { name: 'OK' }).click();
    await expect(guide).toBeHidden();
    // « Fermer » en haut de la feuille.
    await section.getByRole('button', { name: 'Installer le raccourci' }).click();
    await expect(guide).toBeVisible();
    await guide.getByRole('button', { name: 'Fermer' }).click();
    await expect(guide).toBeHidden();

    // Option quotidienne : gardée sur l'appareil.
    const auto = section.getByRole('checkbox', { name: /Importer chaque jour/ });
    await section.getByText("Importer chaque jour à l'ouverture").click();
    await expect(auto).toBeChecked();
    expect(await page.evaluate(() => localStorage.getItem('kinetic:health:shortcut'))).toContain(
      '"auto":true',
    );

    // Récupération : carte « Cœur et récupération », sans défilement horizontal.
    await page.goto(`${BASE}/vitalite`);
    await waitForApp(page);
    const heart = page.locator('section', {
      has: page.getByRole('heading', { name: 'Cœur et récupération' }),
    });
    await expect(heart).toBeVisible();
    await expect(heart.getByText(/^58\sbpm/)).toBeVisible();
    await expect(heart.getByRole('img', { name: 'FC au repos, 14 derniers jours' })).toBeVisible();
    const act = page.locator('section', {
      has: page.getByRole('heading', { name: 'Activités · 7 jours' }),
    });
    await expect(act.getByText(/9\s100\spas/)).toBeVisible();
    await expect(act.getByText('Chaque jour : pas · kcal actives · min d’exercice')).toBeVisible();
    await expect(act.getByText('Ces activités ne comptent pas', { exact: false })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    // Pesées : étiquette « Santé ».
    await page.goto(`${BASE}/bodyweight`);
    await waitForApp(page);
    await page.getByRole('button', { name: 'Tout', exact: true }).click();
    const row = page.locator('li.k-row', { hasText: '80,2 kg' });
    await expect(row.getByText('Santé', { exact: true })).toBeVisible();
    expect(errors.filter((e) => /Content Security Policy|Alpine|is not defined/i.test(e))).toEqual(
      [],
    );
  });

  test('raccourci mal construit : « code n », puis essai échoué gardé dans le Profil', async ({
    page,
  }) => {
    await goto(page, '/profile?vue=reglages', true);
    const section = page.locator('section', {
      has: page.getByRole('heading', { name: 'Apple Santé (via Raccourcis)' }),
    });
    await section.scrollIntoViewIfNeeded();
    await section.getByRole('button', { name: /Importer maintenant/ }).click();
    const launch = await page.waitForFunction(
      () => (window as Window & { __kineticLastShortcutUrl?: string }).__kineticLastShortcutUrl,
    );
    const url = String(await launch.jsonValue());
    const today = await localDay(page, 0);
    // « [n] » resté tel quel dans « Ouvrir les URL » : message précis, rien d'écrit.
    await page.evaluate(
      (text) =>
        (window as TestWindow).__kineticTestDeepLink?.(
          `com.lamajoker.kinetic://open/sante?n=[n]&d=${encodeURIComponent(text)}`,
        ),
      ['v=1', `pas=${today}_9100`].join('\n'),
    );
    await expect(
      toast(page, "Le raccourci n'a pas renvoyé le code n. Vérifie la dernière étape du guide."),
    ).toBeVisible();
    await expect(section.getByText('Jamais importé')).toBeVisible();
    // Puis Raccourcis signale l'erreur (x-error) : ligne « échoué » gardée sous le bouton.
    const error = new URLSearchParams(url.split('?')[1]).get('x-error')!;
    await page.evaluate((u) => (window as TestWindow).__kineticTestDeepLink?.(u), error);
    await expect(toast(page, /n'a pas marché/)).toBeVisible();
    await expect(section.getByText('Dernier essai : échoué.')).toBeVisible();
    await section.getByRole('button', { name: 'Voir le guide' }).click();
    await expect(page.getByRole('dialog', { name: /Installer/ })).toBeVisible();
  });

  test('pesée saisie : envoyée à Santé par « Kinetic Pesée » (option du Profil)', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => {
      if (!isIgnorablePageError(e.message)) errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await goto(page, '/profile?vue=reglages', true);
    const section = page.locator('section', {
      has: page.getByRole('heading', { name: 'Apple Santé (via Raccourcis)' }),
    });
    await section.scrollIntoViewIfNeeded();
    const send = section.getByRole('checkbox', { name: /Envoyer mes pesées à Santé/ });
    await expect(send).not.toBeChecked();
    await expect(
      section.getByText(/écrit dans Santé avec le raccourci «\sKinetic Pesée\s»/),
    ).toBeVisible();
    await section.getByText('Envoyer mes pesées à Santé').click();
    await expect(send).toBeChecked();
    expect(await page.evaluate(() => localStorage.getItem('kinetic:health:shortcut'))).toContain(
      '"sendWeights":true',
    );
    // Guide : étapes du 2e raccourci (lien iCloud pas encore publié : pas de bouton).
    await section.getByRole('button', { name: 'Installer le raccourci' }).click();
    const guide = page.getByRole('dialog', { name: /Installer/ });
    await expect(guide.getByRole('heading', { name: /Kinetic Pesée/ })).toBeVisible();
    await expect(guide.getByText(/open\/sante-pesee\?n=\[n\]&ok=1/)).toBeVisible();
    await expect(guide.getByRole('button', { name: /lien iCloud/ })).toBeHidden();
    await guide.getByRole('button', { name: 'OK' }).click();

    await page.goto(`${BASE}/bodyweight?saisie=1`);
    await waitForApp(page);
    await page.locator('input[x-model\\.number="newWeight"]').fill('72.4');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.getByText('72,4 kg').first()).toBeVisible();
    const launch = await page.waitForFunction(
      () => (window as Window & { __kineticLastShortcutUrl?: string }).__kineticLastShortcutUrl,
    );
    const url = String(await launch.jsonValue());
    expect(url).toMatch(/^shortcuts:\/\/x-callback-url\/run-shortcut\?name=Kinetic%20Pes%C3%A9e&/);
    const query = new URLSearchParams(url.split('?')[1]);
    const input = JSON.parse(query.get('text')!) as Record<string, unknown>;
    const today = await localDay(page, 0);
    expect(input).toMatchObject({ v: 1, kg: 72.4 });
    expect(input).not.toHaveProperty('mg');
    expect(String(input.date)).toMatch(new RegExp(`^${today} \\d{2}:\\d{2}$`));
    expect(input.n).toMatch(/^[0-9a-f]{32}$/);

    // Le raccourci rouvre Kinetic (« Ouvrir les URL »), puis Raccourcis appelle x-error
    // (iOS 26.5) : un seul message, la pesée reste.
    await page.evaluate(
      (n) =>
        (window as TestWindow).__kineticTestDeepLink?.(
          `com.lamajoker.kinetic://open/sante-pesee?n=${n}&ok=1`,
        ),
      String(input.n),
    );
    await expect(toast(page, 'Pesée envoyée à Santé')).toBeVisible();
    await page.evaluate(
      (u) => (window as TestWindow).__kineticTestDeepLink?.(u),
      query.get('x-error')!,
    );
    await page.waitForTimeout(800);
    await expect(toast(page, /pas envoyée à Santé/)).toHaveCount(0);
    await expect(page).toHaveURL(`${BASE}/bodyweight?saisie=1`);
    await expect(page.locator('li.k-row', { hasText: '72,4 kg' })).toBeVisible();
    expect(errors.filter((e) => /Content Security Policy|Alpine|is not defined/i.test(e))).toEqual(
      [],
    );
  });

  test('option coupée : la pesée n’ouvre pas Raccourcis', async ({ page }) => {
    await goto(page, '/bodyweight', true);
    await page.locator('input[x-model\\.number="newWeight"]').fill('81');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.getByText('81,0 kg').first()).toBeVisible();
    await page.waitForTimeout(800);
    expect(
      await page.evaluate(
        () => (window as Window & { __kineticLastShortcutUrl?: string }).__kineticLastShortcutUrl,
      ),
    ).toBeUndefined();
  });

  test('web : pas de section Raccourcis dans le Profil', async ({ page }) => {
    await goto(page, '/profile?vue=reglages', false);
    await expect(page.getByRole('heading', { name: 'Profil' }).first()).toBeVisible();
    await expect(page.getByText('Apple Santé (via Raccourcis)')).toHaveCount(0);
  });

  test('démo web : cartes Récupération et mesures de la montre dans Séances', async ({ page }) => {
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
    await page.goto(`${BASE}/vitalite`);
    await waitForApp(page);
    await expect(page.getByRole('heading', { name: 'Cœur et récupération' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Activités · 7 jours' })).toBeVisible();

    await page.goto(`${BASE}/seances`);
    await waitForApp(page);
    const row = page.locator('[id^="history-"]', { hasText: '318 kcal' }).first();
    await row.scrollIntoViewIfNeeded();
    await expect(row.getByText('~318 kcal')).toHaveCount(0);
    await row.locator('button').first().click();
    await expect(row.getByText('Montre : 318 kcal · FC moy. 126')).toBeVisible();
    await expect(row.getByText('Santé', { exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });
});
