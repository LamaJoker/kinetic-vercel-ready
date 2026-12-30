/**
 * Partager une séance ou un profil : du bouton « Partager » d'une personne à l'écran de l'autre.
 *
 * Avant la 10.15.1, l'app installée envoyait l'adresse de sa propre page (« localhost »), une
 * séance reçue s'ajoutait sans rien montrer et un profil reçu n'affichait rien.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { DEMO_NOW, clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';
import { textSpill } from './support/room';
import { stored } from './support/stored';

const TEMPLATES = 'kinetic:training:templates';
const OWN = 'kinetic:training:custom-exercises';
const MINE = {
  id: 'custom-tirage-maison',
  name: 'Tirage maison',
  muscles: ['back'],
  equipment: 'other',
  incrementKg: 1,
  custom: true,
};
const LINES = [
  {
    exerciseId: 'row',
    sets: 4,
    targetReps: 8,
    targetRpe: 9,
    rpeChosen: true,
    targetWeightKg: 62.5,
  },
  { exerciseId: 'latraise', sets: 3, targetReps: 12, targetRpe: 8, group: 'ss1' },
  { exerciseId: MINE.id, sets: 3, targetReps: 15, targetRpe: 8, group: 'ss1' },
];
const b64 = (wire: unknown): string => Buffer.from(JSON.stringify(wire)).toString('base64url');
/** Le lien de cette séance, écrit à la main : un lien envoyé un jour doit rester lisible. */
const LINK = [
  `/partage#import=v2.-${b64('Dos du mardi')}`,
  'row.4.8.9.1.62_5.latraise.3.12.8.2.custom-tirage-maison.3.15.8.2',
  `-${b64([MINE.name, MINE.muscles, MINE.equipment, MINE.incrementKg, null, null])}.z`,
].join('.');
/** Le même, envoyé avant la 10.15.3 : il arrive sur l'accueil. */
const LINK_BEFORE = LINK.replace('/partage', '/');
/** Liens écrits par une version d'avant : catalogue seulement. */
const OLD = `v1.${b64({ n: 'Lien d’avant', e: [{ i: 'bp', s: 4, r: 6, p: 8, w: 97.5 }] })}`;
/** Modèle de départ, tel que Kinetic l'envoie ; avant la 10.22, il s'appelait « Push A ». */
const starter = (name: string): string =>
  `v2.-${b64(name)}.bp.4.8.8.fly.3.12.8.ohp.3.8.8.latraise.3.15.8.ohtriext.3.12.8.triext.3.12.8.z`;
const PROFILE = `kp1.${b64({
  p: 'Paul',
  l: 14,
  k: 23,
  t: 187,
  b: [{ i: 'Soulevé de terre', w: 180, r: 3, e: 198 }],
})}`;

type Row = { id: string; name: string; exercises: unknown[] };
type Shared = Window & { __shared: string[] };

const errors: string[] = [];
test.beforeEach(() => void errors.splice(0));
test.afterEach(() => expect(errors).toEqual([]));

/** Téléphone d'une autre personne : rien n'y est partagé avec le premier. */
async function device(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
  await page.clock.install({ time: DEMO_NOW });
  watch(page);
  return page;
}

function watch(page: Page): void {
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|Content Security|is not defined/i.test(m.text()) && m.type() !== 'log')
      errors.push(m.text());
  });
}

/** App déjà utilisée, avec des modèles et des séances. */
async function openDemo(page: Page): Promise<void> {
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);
}

/** « Partager » sans ouvrir la feuille du système : le lien est gardé dans la page. */
async function catchLinks(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as Shared).__shared = [];
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (d: { url: string }) => void (window as unknown as Shared).__shared.push(d.url),
    });
  });
}
const caught = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => (window as unknown as Shared).__shared.at(-1));

const openTemplates = async (page: Page): Promise<void> => {
  await page.goto('/seances');
  await page.getByRole('button', { name: /^Modèles/ }).click();
};
const APP_LINK = 'Ouvrir dans l’app Kinetic';
const PASTE = 'Coller un lien reçu';
/** Texte d'une ligne : ses espaces peuvent être insécables, ou une fin de colonne. */
const says = (text: string): RegExp => new RegExp(`^${text.replaceAll(' ', '\\s*')}$`, 'u');

test('une séance part de chez l’un et rejoint les modèles de l’autre', async ({
  page,
  browser,
}) => {
  watch(page);
  await openDemo(page);
  await stored(page, OWN, [MINE]);
  await stored(page, TEMPLATES, [
    { id: 'mardi', name: 'Dos du mardi', createdAt: '2026-12-01T08:00:00.000Z', exercises: LINES },
  ]);
  await catchLinks(page);
  await openTemplates(page);
  await page.getByRole('button', { name: 'Partager ce modèle' }).click();
  await expect.poll(() => caught(page)).toBe(`http://localhost:3000${LINK}`);

  const other = await device(browser);
  await openDemo(other);
  const before = (await stored<Row[]>(other, TEMPLATES))?.length;
  await other.goto(LINK);
  const sheet = other.getByRole('dialog', { name: 'Dos du mardi' });
  await expect(sheet).toContainText('Séance reçue : 3 exercices, 10 séries.');
  await expect(sheet).toContainText('Celui que tu n’as pas rejoindra « Mes exercices ».');
  const rows = sheet.getByRole('listitem');
  await expect(rows.nth(0)).toHaveText(says('Rowing barre 4 × 8 62,5 kg visés · RPE 9'));
  await expect(rows.nth(2)).toHaveText(says('Tirage maison 3 × 15 superset A2'));
  // Le lien a quitté l'adresse, et rien n'est ajouté sans accord.
  await expect(other).toHaveURL('http://localhost:3000/');
  expect((await stored<Row[]>(other, TEMPLATES))?.length).toBe(before);

  await sheet.getByRole('button', { name: 'Ajouter à mes modèles' }).dblclick();
  const added = other.getByRole('button', { name: /^Dos du mardi \(partagé\) 3 exercices$/ });
  await expect(added).toBeInViewport();
  await expect(other).toHaveURL('http://localhost:3000/seances');
  const kept = (await stored<Row[]>(other, TEMPLATES))!.filter((t) => /^Dos du/.test(t.name));
  expect(kept.map((t) => t.exercises)).toEqual([LINES]);
  expect(await stored(other, OWN)).toEqual([MINE]);
  await other.context().close();
});

test('lien ouvert dans un onglet où Kinetic tourne déjà : montré, et le suivant le remplace', async ({
  page,
}) => {
  watch(page);
  // Safari chargé : « hashchange » n'arrive qu'une fois la page réaffichée. Le premier lien
  // n'ouvrait rien, et il revenait à la place du second.
  await page.addInitScript(() =>
    window.addEventListener(
      'hashchange',
      (e) => {
        if (!e.isTrusted) return;
        e.stopImmediatePropagation();
        setTimeout(() => window.dispatchEvent(new HashChangeEvent('hashchange')), 1500);
      },
      true,
    ),
  );
  await openDemo(page);
  await page.goto(`/#profile=${PROFILE}`);
  await expect(page.getByRole('dialog', { name: 'Profil de Paul' })).toBeVisible();
  await page.goto(LINK_BEFORE);
  await expect(page.getByRole('dialog', { name: 'Dos du mardi' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page).toHaveURL('http://localhost:3000/');

  // Lien d'aujourd'hui : sa propre adresse, donc une page chargée à neuf.
  await page.goto(`/partage#profile=${PROFILE}`);
  await expect(page.getByRole('dialog', { name: 'Profil de Paul' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page).toHaveURL('http://localhost:3000/');
});

test('séance reçue : le même lien rouvert la reconnaît, et elle se lance', async ({ page }) => {
  watch(page);
  await openDemo(page);
  await stored(page, OWN, [MINE]);
  const name = 'Dos du mardi (partagé)';
  await stored(page, TEMPLATES, [
    { id: 'recue', name, createdAt: '2026-12-16T11:00:00.000Z', exercises: LINES },
  ]);
  await page.goto(LINK);
  const sheet = page.getByRole('dialog', { name: 'Dos du mardi' });
  await expect(sheet).toContainText('Elle est déjà dans tes modèles.');
  await sheet.getByRole('button', { name: 'Voir mes modèles' }).click();
  const added = page.getByRole('button', { name: /^Dos du mardi \(partagé\) 3 exercices$/ });
  await expect(added).toBeInViewport();
  expect(await stored<Row[]>(page, TEMPLATES)).toHaveLength(1);

  // Avec l'exercice créé par l'autre.
  await added.click();
  await expect(page.getByRole('heading', { name: 'Séance en cours' })).toBeVisible();
  await expect(page.getByText('Tirage maison').first()).toBeVisible();
});

test('jamais venu : la séance se regarde tout de suite, et attend l’entrée dans l’app', async ({
  page,
  isMobile,
}) => {
  watch(page);
  await page.goto(`/#import=${OLD}`);
  const sheet = page.getByRole('dialog', { name: 'Lien d’avant' });
  await expect(sheet).toContainText('Développé couché');
  await expect(sheet.getByRole('button', { name: 'Ajouter à mes modèles' })).toHaveCount(0);
  // Téléphone : l'app installée est peut-être juste à côté.
  if (isMobile)
    await expect(sheet.getByRole('link', { name: APP_LINK })).toHaveAttribute(
      'href',
      `com.lamajoker.kinetic://open/seances?import=${OLD}`,
    );
  await sheet.getByRole('button', { name: isMobile ? 'Continuer ici' : 'C’est noté' }).click();
  await expect(sheet).toHaveCount(0);

  await clickDemoAndWaitForReload(page);
  await sheet.getByRole('button', { name: 'Non merci' }).click();
  await expect(sheet).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Séance du jour' })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(sheet).toHaveCount(0);
  expect((await stored<Row[]>(page, TEMPLATES))?.some((t) => /avant/.test(t.name))).toBeFalsy();
});

test('jamais venu, séance fournie par Kinetic : elle l’attend dans ses modèles, sans doublon', async ({
  page,
  isMobile,
}) => {
  watch(page);
  // « Poussée A » telle que Kinetic la fournit : envoyée sans l'avoir changée.
  await page.goto(`/#import=${starter('Poussée A')}`);
  const sheet = page.getByRole('dialog', { name: 'Poussée A' });
  await expect(sheet).toContainText('Séance reçue : 6 exercices, 19 séries.');
  // Rien n'est encore à lui.
  await expect(sheet).not.toContainText('déjà dans tes modèles');
  await expect(sheet).toContainText(
    isMobile
      ? 'Pas encore l’app ? Continue ici : tu la trouveras dans tes modèles.'
      : 'Une fois dans Kinetic, tu la trouveras dans tes modèles.',
  );
  await sheet.getByRole('button', { name: isMobile ? 'Continuer ici' : 'C’est noté' }).click();

  await clickDemoAndWaitForReload(page);
  await expect(sheet).toContainText('Elle est déjà dans tes modèles.');
  await sheet.getByRole('button', { name: 'Voir mes modèles' }).click();
  const mine = page.getByRole('button', { name: /^Poussée A 6 exercices$/ });
  await expect(mine).toBeInViewport();

  // Envoyée par une version d'avant, sous son nom anglais : c'est la même.
  await page.goto(`/#import=${starter('Push A')}`);
  await expect(sheet).toContainText('Elle est déjà dans tes modèles.');
  await sheet.getByRole('button', { name: 'Voir mes modèles' }).click();
  await expect(mine).toBeInViewport();
  await expect(page.getByRole('button', { name: /partagé/ })).toHaveCount(0);
});

test('liens d’avant, et lien coupé par une messagerie', async ({ page }) => {
  watch(page);
  await openDemo(page);
  await page.goto(`/seances?import=${OLD}`);
  const sheet = page.getByRole('dialog', { name: 'Lien d’avant' });
  await expect(sheet).toContainText('97,5');
  await expect(page).toHaveURL('http://localhost:3000/seances');
  // Échap, ou le retour du téléphone : la séance est laissée.
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  await page.goto(`/?profile=${PROFILE}`);
  await expect(page.getByRole('dialog', { name: 'Profil de Paul' })).toBeVisible();
  // Coupé dans son contenu, ou juste après l'adresse : dit, et l'accueil s'affiche.
  for (const cut of [
    `/#import=${OLD.slice(0, 40)}`,
    `/partage#import=${OLD.slice(0, 40)}`,
    '/partage',
  ]) {
    await page.goto(cut);
    await expect(page.getByText('Ce lien de partage est abîmé ou coupé')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL('http://localhost:3000/');
    await expect(page.getByRole('region', { name: 'Séance du jour' })).toBeVisible();
  }
});

test('lien collé : du message entier au modèle ajouté', async ({ page }) => {
  watch(page);
  await openDemo(page);
  await openTemplates(page);
  // Presse-papiers refusé ou sans lien : un champ où coller.
  await page.getByRole('button', { name: PASTE }).click();
  const paste = page.getByRole('dialog', { name: PASTE });
  const field = paste.getByRole('textbox', { name: 'Lien reçu' });
  await expect(field).toBeFocused();
  await field.fill('On se voit demain ?');
  await expect(paste.getByRole('status')).toHaveText('Il n’y a pas de lien Kinetic dans ce texte.');
  await field.fill('');
  await expect(paste.getByRole('status')).toHaveText('Colle ici le lien, ou tout le message reçu.');
  await field.fill(`Ma séance de mardi : https://kinetic-xi-ten.vercel.app${LINK} Bonne séance !`);

  const sheet = page.getByRole('dialog', { name: 'Dos du mardi' });
  await expect(sheet).toContainText('Séance reçue : 3 exercices, 10 séries.');
  await expect(paste).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Ajouter à mes modèles' }).click();
  await expect(
    page.getByRole('button', { name: /^Dos du mardi \(partagé\) 3 exercices$/ }),
  ).toBeInViewport();

  // Un profil se colle au même endroit.
  await page.getByRole('button', { name: PASTE }).click();
  await field.fill(`com.lamajoker.kinetic://open/seances?profile=${PROFILE}`);
  await expect(page.getByRole('dialog', { name: 'Profil de Paul' })).toBeVisible();
});

test('lien copié : un seul appui l’ouvre, sans rien à coller', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'Presse-papiers lisible dans Chromium seulement');
  watch(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openDemo(page);
  await openTemplates(page);
  await page.evaluate(
    (text) => navigator.clipboard.writeText(text),
    `Regarde : https://kinetic-xi-ten.vercel.app/#import=${OLD}`,
  );
  await page.getByRole('button', { name: PASTE }).click();
  await expect(page.getByRole('dialog', { name: 'Lien d’avant' })).toBeVisible();
});

test('iPhone : du navigateur au site posé sur l’écran d’accueil', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Sur un iPhone');
  watch(page);
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.assign(window, { __copied: copied });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => void copied.push(text) },
    });
  });
  await openDemo(page);
  await page.goto(`/#import=${OLD}`);
  const sheet = page.getByRole('dialog', { name: 'Lien d’avant' });
  await expect(sheet).toContainText('Copie le lien, puis colle-le dans l’app : Séances, Modèles.');
  await sheet.getByRole('button', { name: 'Copier le lien' }).click();
  await expect(page.getByText('Lien copié.').first()).toBeVisible();
  const copied = await page.evaluate(
    () => (window as unknown as { __copied: string[] }).__copied[0]!,
  );
  expect(copied).toBe(`http://localhost:3000/partage#import=${OLD}`);
  await sheet.getByRole('button', { name: 'Non merci' }).click();

  // Le site ouvert depuis l'écran d'accueil : on est déjà dans l'app.
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'standalone', { configurable: true, value: true }),
  );
  await openTemplates(page);
  await page.getByRole('button', { name: PASTE }).click();
  await page.getByRole('textbox', { name: 'Lien reçu' }).fill(copied);
  await expect(sheet.getByRole('button', { name: 'Ajouter à mes modèles' })).toBeVisible();
  await expect(sheet.getByRole('link', { name: APP_LINK })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Copier le lien' })).toHaveCount(0);
});

test('un profil part de chez l’un et s’affiche chez l’autre', async ({ page, browser }) => {
  watch(page);
  await openDemo(page);
  await catchLinks(page);
  await page.goto('/profile');
  await page.getByLabel('Pseudo affiché sur le profil partagé').fill('Paul');
  const card = page.locator('.k-card', { hasText: 'Partager mon profil' });
  await card.getByRole('button', { name: 'Partager' }).click();
  await expect.poll(() => caught(page)).toMatch(/\/partage#profile=kp2\.[\w.-]+\.z$/);
  await expect(card).not.toContainText('kp1.');

  const other = await device(browser);
  await other.goto((await caught(page))!);
  const sheet = other.getByRole('dialog', { name: 'Profil de Paul' });
  await expect(sheet).toContainText('Meilleures charges');
  await expect(sheet.getByRole('listitem')).toHaveCount(3);
  await expect(sheet.getByRole('listitem').first()).toHaveText(
    says('[\\p{L} ]+ [\\d,]+ kg × \\d+ ≈ [\\d,]+ kg sur une seule répétition'),
  );
  await sheet.getByRole('button', { name: 'Fermer' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(other.getByRole('heading', { name: 'Bienvenue' })).toBeVisible();
  await other.context().close();
});

test('app installée : le lien envoyé s’ouvre ailleurs, et celui reçu s’ouvre dans l’app', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'Presse-papiers lisible dans Chromium seulement');
  watch(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openDemo(page);
  await page.addInitScript(() => {
    // `@capacitor/core` réécrit ces fonctions à son chargement : valeurs figées.
    const cap = {};
    Object.defineProperty(cap, 'isNativePlatform', { get: () => () => true, set() {} });
    Object.defineProperty(cap, 'getPlatform', { get: () => () => 'android', set() {} });
    Object.assign(window, { Capacitor: cap });
  });
  await openTemplates(page);
  // Sans la feuille du téléphone (absente ici), le lien est copié : on le lit.
  await page.getByRole('button', { name: 'Partager ce modèle' }).first().click();
  await expect(page.getByText('Lien copié').first()).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/^com\.lamajoker\.kinetic:\/\/open\/seances\?import=v2\./);
  expect(link).not.toContain('localhost');

  const open = (url: string): Promise<boolean> =>
    page.evaluate(
      (u) =>
        (window as Window & { __kineticTestDeepLink?: (u: string) => boolean })
          .__kineticTestDeepLink!(u),
      url,
    );
  expect(await open(link)).toBe(true);
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText('Séance reçue');
  await expect(sheet.getByRole('link', { name: APP_LINK })).toHaveCount(0);

  // Lien du site touché dans un message : Android le donne à l'app installée.
  const site = 'https://kinetic-xi-ten.vercel.app';
  expect(await open(site + LINK)).toBe(true);
  await expect(page.getByRole('dialog', { name: 'Dos du mardi' })).toBeVisible();
  await expect(sheet).toHaveCount(1);
  expect(await open(`${site}/partage#profile=${PROFILE}`)).toBe(true);
  await expect(page.getByRole('dialog', { name: 'Profil de Paul' })).toBeVisible();
  await expect(page).toHaveURL('http://localhost:3000/profile');
  // Invitation d'un ami : la page Amis, où son compte est peut-être déjà ouvert.
  expect(await open(`${site}/amis?invite=ABCD-2345`)).toBe(true);
  await expect(page).toHaveURL(/\/amis/);
  await expect(page.getByRole('heading', { name: 'Amis', exact: true })).toBeVisible();
  expect(await open(`${site}/seances`)).toBe(false);
});

/** Feuille ouverte : rien ne déborde, tout se touche, contrastes et noms corrects. */
async function readable(page: Page): Promise<void> {
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  for (const action of await sheet.locator('button, a').all()) {
    await action.scrollIntoViewIfNeeded();
    await expect(action).toBeInViewport({ ratio: 0.97 });
    expect(await textSpill(action), (await action.textContent()) ?? '').toBeLessThanOrEqual(1);
  }
  await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const axe = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(axe.violations.map((v) => `${v.id} ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
}

for (const mode of ['dark', 'light'] as const)
  test.describe(`petit écran, texte « Très grand » : tout se lit et se touche (${mode})`, () => {
    test.beforeEach(async ({ page }) => {
      watch(page);
      await page.setViewportSize({ width: 320, height: 568 });
      await page.addInitScript((m) => {
        localStorage.setItem('kinetic:text-size', 'xlarge');
        localStorage.setItem('kinetic:theme-mode', m);
      }, mode);
      await openDemo(page);
    });

    test('séance et profil reçus', async ({ page }) => {
      await page.goto(`/#import=${OLD}`);
      await readable(page);
      await page.goto(`/#profile=${PROFILE}`);
      await expect(page.getByRole('dialog', { name: 'Profil de Paul' })).toBeVisible();
      await readable(page);
    });

    test('lien à coller', async ({ page }) => {
      await openTemplates(page);
      await page.getByRole('button', { name: PASTE }).click();
      await expect(page.getByRole('dialog', { name: PASTE })).toBeVisible();
      await readable(page);
    });
  });
