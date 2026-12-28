/**
 * Téléphone lent : chaque page se montre complète. Avant, le temps de lire les données, on voyait
 * « Aucune séance enregistrée », « Configurer mon profil » ou « 0 % », puis tout changeait.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, DEMO_NOW, setDemoDate } from './support/demo';
import { follow, record, still, type Recorded } from './support/recorder';
import { editStored } from './support/stored';

const BASE = 'http://localhost:3000';

/** Démo ouverte, avec de vraies images : on regarde ce qui est peint. */
async function openDemo(page: Page): Promise<void> {
  await setDemoDate(page);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // sans défilement des chiffres
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page, { ownClock: true });
}

/** Ouvre une page depuis l'app, et rend les textes aperçus qui n'y sont plus une fois posée. */
async function passing(page: Page, path: string): Promise<string[]> {
  await page.evaluate(() => {
    const { recorder } = window as unknown as Recorded;
    recorder.readDelay = 60;
    // Relevé à partir de la nouvelle page : une dernière image de celle qu'on quitte n'en est pas.
    window.addEventListener('k-page-swap', () => recorder.seen.clear(), { once: true });
  });
  await follow(page, path);
  await expect(page).toHaveURL(`${BASE}${path}`);
  return settled(page);
}

/** Attend que la page soit posée : textes aperçus puis disparus. */
async function settled(page: Page): Promise<string[]> {
  await still(page);
  return page.evaluate(() => {
    const { recorder } = window as unknown as Recorded;
    recorder.readDelay = 0;
    const now = recorder.now();
    return [...recorder.seen].filter((text) => !now.includes(text));
  });
}

test('toutes les pages : rien de faux pendant la lecture des données', async ({ page }) => {
  test.setTimeout(90_000); // plusieurs pages à la suite, chacune attendue jusqu'à être posée
  await record(page);
  await openDemo(page);
  await page.goto(`${BASE}/program`);
  const split = page.getByRole('button', { name: /^Haut \/ Bas/ });
  await split.click();
  await expect(split).toHaveAttribute('aria-pressed', 'true'); // choix enregistré
  // Suivi depuis trois semaines : la semaine en cours a déjà des séances faites.
  await editStored<{ createdAt: string }>(page, 'kinetic:program:active', (split) => {
    split.createdAt = new Date(DEMO_NOW.getTime() - 20 * 86_400_000).toISOString();
  });

  const FALSE_TEXTS: [path: string, texts: RegExp][] = [
    ['/seances', /Aucune séance enregistrée|^0 (séance|modèle)/],
    ['/nutrition', /Tes objectifs t.attendent|Configurer mon profil|^0 kcal/],
    ['/mensurations', /Pas encore (mesuré|de courbe)|C.est le moment de te mesurer|^—$/],
    ['/bodyweight', /Aucune pesée|Enregistre ton poids pour commencer/],
    ['/photos', /Aucune photo pour l.instant/],
    ['/mobilite', /Aucune routine ces 7 derniers jours/],
    ['/program', /séances? cette semaine|^\d+$/],
    ['/exercices', /Nouveau modèle/],
    ['/profile', /Choisir mon objectif/],
    ['/progression', /Il faut au moins 2 séances/],
    ['/achievements', /^\d+ sur \d+ débloqués/],
    ['/', /^0 (ml|verre)/],
  ];
  const wrong: Record<string, string[]> = {};
  for (const [path, texts] of FALSE_TEXTS) {
    const found = (await passing(page, path)).filter((text) => texts.test(text));
    if (found.length) wrong[path] = found;
  }
  expect(wrong).toEqual({});
});

test('ouverture directe : rien de faux non plus au premier affichage', async ({ page }) => {
  await openDemo(page);
  await record(page, 60); // à chaque chargement, dès la première lecture
  const FALSE_TEXTS: [path: string, texts: RegExp][] = [
    ['/achievements', /^\d+ sur \d+ débloqués|^\d+ séances terminées/],
    ['/nutrition', /Tes objectifs t.attendent|Configurer mon profil/],
    ['/seances', /Aucune séance enregistrée|^0 (séance|modèle)/],
  ];
  const wrong: Record<string, string[]> = {};
  for (const [path, texts] of FALSE_TEXTS) {
    await page.goto(`${BASE}${path}`);
    const found = (await settled(page)).filter((text) => texts.test(text));
    if (found.length) wrong[path] = found;
  }
  expect(wrong).toEqual({});
});

test('appui dès que la page se montre : il finit sur le bouton visé', async ({ page }) => {
  await openDemo(page);
  // Téléphone chargé : un bloc qu'Alpine affiche « à l'image suivante » arrive bien plus tard.
  await page.addInitScript(() => {
    const draw = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => window.setTimeout(() => draw(callback), 500);
  });
  await page.goto(`${BASE}/seances`);
  // Première position où le bouton prend les appuis.
  const target = await page.waitForFunction(
    () => {
      const button = [...document.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Séance libre'),
      );
      const { x, y, width, height } = button?.getBoundingClientRect() ?? new DOMRect();
      const at = { x: x + width / 2, y: y + height / 2 };
      return width > 0 && button?.contains(document.elementFromPoint(at.x, at.y)) ? at : null;
    },
    null,
    { polling: 10 },
  );
  const { x, y } = (await target.jsonValue())!;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(700); // le temps que le reste s'affiche, s'il restait quelque chose
  await page.mouse.up();
  await expect(
    page
      .getByRole('searchbox', { name: 'Chercher un exercice à ajouter' })
      .filter({ visible: true }),
  ).toBeVisible();
});

test('téléphone très lent : ce qui arrive ensuite ne pousse pas le bouton qu’on allait toucher', async ({
  page,
}) => {
  await record(page);
  await openDemo(page);
  await still(page); // l'accueil retient la hauteur de son haut de page
  // Ensuite, une page ouverte ne lit rien avant qu'on le permette : elle se montre sans données.
  await page.addInitScript(() => {
    new MutationObserver((_, opening) => {
      if (!document.querySelector('#app-outlet > [x-data]')) return;
      (window as unknown as Recorded).recorder.held = true;
      opening.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  for (const [path, target] of [
    ['/', page.locator('#form-title')],
    ['/seances', page.getByRole('button', { name: /^Séance libre/ })],
  ] as const) {
    await page.goto(`${BASE}${path}`);
    await expect(target).toBeVisible();
    await expect(page.locator('#app-outlet > .k-wait')).toHaveCount(0);
    const before = (await target.boundingBox())!.y;
    const early = await page.evaluate(() => (window as unknown as Recorded).recorder.now());
    expect(
      early.filter((text) => /Aucune séance enregistrée|^0 (séance|modèle)/.test(text)),
    ).toEqual([]);
    await page.evaluate(() => ((window as unknown as Recorded).recorder.held = false));
    await still(page);
    const after = (await target.boundingBox())!.y;
    // Une ligne de plus dans l'avis du coach, selon le jour : pas de quoi manquer le bouton.
    expect(Math.abs(after - before), path).toBeLessThanOrEqual(20);
  }
});

test('vrai nouveau profil : les écrans vides s’affichent toujours', async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
  });
  await record(page, 60);
  for (const [path, text] of [
    ['/seances', 'Aucune séance enregistrée.'],
    ['/nutrition', 'Configurer mon profil'],
    ['/bodyweight', 'Aucune pesée'],
    ['/profile', 'Choisir mon objectif'],
  ] as const) {
    await page.goto(`${BASE}${path}`);
    await expect(page.getByText(text, { exact: true }).first()).toBeVisible();
    await settled(page);
    const shown = await page.evaluate(() => (window as unknown as Recorded).recorder.now());
    expect(shown, path).toContain(text);
  }
});

test('lecture qui n’aboutit pas : la page se montre quand même', async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
  });
  await record(page);
  await page.goto(`${BASE}/`);
  await expect(page.locator('#app-outlet > [x-data=dashboard]')).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as Recorded).recorder.stuckKey = 'kinetic:bodyweight:goal';
    const link = document.createElement('a');
    link.href = '/bodyweight';
    document.body.append(link);
    link.click();
  });
  const root = page.locator('#app-outlet > [x-data=bodyweight]');
  await expect(root).toHaveClass(/k-wait/);
  await expect(page.getByRole('heading', { name: 'Poids corporel' })).toBeVisible();
  await expect(root).not.toHaveClass(/k-wait/, { timeout: 5000 });
  const shown = await page.evaluate(() => (window as unknown as Recorded).recorder.now());
  expect(shown).toContain('Aucune pesée');
});
