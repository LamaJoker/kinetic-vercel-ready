/**
 * Téléphone lent : chaque page se montre complète. Avant, le temps de lire les données, on voyait
 * « Aucune séance enregistrée », « Configurer mon profil » ou « 0 % », puis tout changeait.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, DEMO_NOW, setDemoDate } from './support/demo';
import { editStored } from './support/stored';

const BASE = 'http://localhost:3000';

interface Recorder {
  /** Attente ajoutée à chaque lecture du téléphone (ms). */
  readDelay: number;
  /** Clé dont la lecture n'aboutit pas. */
  stuckKey: string;
  /** Textes vus à l'écran depuis l'ouverture. */
  seen: Set<string>;
  now: () => string[];
}
type Recorded = Window & { recorder: Recorder };

/** Démo ouverte, avec de vraies images : on regarde ce qui est peint. */
async function openDemo(page: Page): Promise<void> {
  await setDemoDate(page);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // sans défilement des chiffres
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page, { ownClock: true });
}

/** Lectures ralenties à la demande, et relevé de ce qui est peint, image par image. */
async function record(page: Page, readDelay = 0): Promise<void> {
  await page.addInitScript((readDelay) => {
    const recorder: Recorder = {
      readDelay,
      stuckKey: '',
      seen: new Set(),
      now: () => {
        const shown = new Map<Element, boolean>();
        /** À l'écran : ni masqué, ni transparent (lui ou un bloc qui le contient). */
        const visible = (el: Element | null): boolean => {
          if (!el || el.id === 'app-outlet') return true;
          let is = shown.get(el);
          if (is === undefined) {
            is = getComputedStyle(el).opacity !== '0' && visible(el.parentElement);
            shown.set(el, is);
          }
          return is;
        };
        const outlet = document.getElementById('app-outlet');
        const texts: string[] = [];
        if (!outlet) return texts;
        const nodes = document.createTreeWalker(outlet, NodeFilter.SHOW_TEXT);
        while (nodes.nextNode()) {
          const text = nodes.currentNode.textContent!.replace(/\s+/g, ' ').trim();
          const el = nodes.currentNode.parentElement!;
          if (text && el.getClientRects().length && visible(el)) texts.push(text);
        }
        return texts;
      },
    };
    (window as unknown as Recorded).recorder = recorder;
    // Après l'image, pas avant : un texte remplacé juste avant d'être peint n'a jamais été vu.
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => recorder.now().forEach((text) => recorder.seen.add(text));
    const look = (): void => {
      port2.postMessage(0);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);

    const read = IDBObjectStore.prototype.get;
    const keys = new WeakMap<IDBRequest, unknown>();
    IDBObjectStore.prototype.get = function (key) {
      const request = read.call(this, key);
      // Pas dans une écriture : elle serait close avant la réponse.
      if (this.transaction.mode === 'readonly') keys.set(request, key);
      return request;
    };
    const event = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess')!;
    Object.defineProperty(IDBRequest.prototype, 'onsuccess', {
      ...event,
      set(this: IDBRequest, run: (e: Event) => void) {
        event.set!.call(this, (e: Event) => {
          const key = keys.get(this);
          if (recorder.stuckKey && key === recorder.stuckKey) return;
          if (key === undefined || !recorder.readDelay) run.call(this, e);
          else setTimeout(() => run.call(this, e), recorder.readDelay);
        });
      },
    });
  }, readDelay);
}

/** Ouvre une page depuis l'app, et rend les textes aperçus qui n'y sont plus une fois posée. */
async function passing(page: Page, path: string): Promise<string[]> {
  await page.evaluate((path) => {
    const { recorder } = window as unknown as Recorded;
    recorder.readDelay = 60;
    recorder.seen.clear();
    document.querySelector('#app-outlet > *')!.id = 'left-page';
    const link = document.createElement('a');
    link.href = path;
    document.body.append(link);
    link.click();
    link.remove();
  }, path);
  await expect(page.locator('#left-page')).toHaveCount(0);
  await expect(page).toHaveURL(`${BASE}${path}`);
  return settled(page);
}

/** Page posée (plus rien ne change pendant une demi-seconde) : textes aperçus puis disparus. */
async function settled(page: Page): Promise<string[]> {
  await expect(page.locator('#app-outlet > [x-data]')).not.toHaveClass(/k-wait/);
  let last = '';
  await expect(async () => {
    const before = last;
    last = await page.evaluate(() => (window as unknown as Recorded).recorder.now().join('|'));
    expect(last).toBe(before);
  }).toPass({ intervals: [500], timeout: 15_000 });
  return page.evaluate(() => {
    const { recorder } = window as unknown as Recorded;
    recorder.readDelay = 0;
    const now = recorder.now();
    return [...recorder.seen].filter((text) => !now.includes(text));
  });
}

test('toutes les pages : rien de faux pendant la lecture des données', async ({ page }) => {
  await record(page);
  await openDemo(page);
  await page.goto(`${BASE}/program`);
  await page.getByRole('button', { name: /^Haut \/ Bas/ }).click();
  await expect(page.getByRole('heading', { name: 'Changer de programme' })).toBeVisible();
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
