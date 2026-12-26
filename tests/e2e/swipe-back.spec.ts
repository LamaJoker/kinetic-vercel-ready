/**
 * iPhone : retour en glissant le doigt depuis le bord gauche (lib/native-gestures.ts). La page
 * d'avant vient en copie sous le doigt, et reste jusqu'à ce que la vraie soit complète. Avant, on
 * voyait un instant « Aucune séance enregistrée », puis la page sautait ; et sur la copie, les
 * titres n'avaient pas leur taille, ni les boutons choisis leur couleur.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, setDemoDate } from './support/demo';
import { follow, record, still, type Recorded } from './support/recorder';

const BASE = 'http://localhost:3000';

test.skip(({ hasTouch }) => !hasTouch, 'Geste tactile : projets mobiles seulement.');

test.beforeEach(async ({ page }) => {
  // Le geste existe dans l'app iPhone et sur le site posé sur son écran d'accueil.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { get: () => true });
  });
  await record(page);
  await setDemoDate(page);
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page, { ownClock: true });
});

/** Doigt posé au bord gauche, puis tiré au-delà du milieu de l'écran. */
async function pull(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const touch = (type: string, x: number): void => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      document.body.dispatchEvent(
        Object.assign(event, { touches: [{ clientX: x, clientY: 420 }] }),
      );
    };
    touch('touchstart', 4);
    for (const x of [16, 60, 140, 240]) {
      touch('touchmove', x);
      await new Promise(requestAnimationFrame);
    }
  });
  await expect(page.locator('.k-swipe-ghost')).toHaveCount(1);
}

/** Doigt levé ; rend le nombre de copies à l'écran une fois la page remplacée. */
function release(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const swapped = new Promise<void>((done) => {
      window.addEventListener('k-page-swap', () => setTimeout(done), { once: true });
    });
    document.body.dispatchEvent(
      Object.assign(new Event('touchend', { bubbles: true }), { touches: [] }),
    );
    await swapped;
    return document.querySelectorAll('.k-swipe-ghost').length;
  });
}

/** Page ouverte, déroulée jusqu'à `top` et posée ; rend sa hauteur et sa place exactes. */
async function leaveAt(page: Page, path: string, top: number, next: string) {
  await follow(page, path);
  await still(page);
  await page.evaluate((top) => {
    window.dispatchEvent(new Event('wheel')); // comme un vrai geste : l'app ne remontera pas la page
    window.scrollTo(0, top);
  }, top);
  await still(page);
  const left = await page.evaluate(() => ({
    height: document.getElementById('app-outlet')!.offsetHeight,
    top: window.scrollY,
  }));
  expect(left.top, path).toBeGreaterThan(0);
  await follow(page, next);
  await still(page);
  return left;
}

test('la page d’avant reste à l’écran jusqu’à être complète', async ({ page }) => {
  test.setTimeout(90_000); // plusieurs pages à la suite, chacune attendue jusqu'à être posée
  const wrong: Record<string, string[]> = {};
  for (const [path, top, next] of [
    ['/seances', 1500, '/program'],
    ['/progression', 500, '/records'],
    ['/nutrition', 400, '/nutrition-historique'],
    ['/', 300, '/achievements'],
  ] as const) {
    const left = await leaveAt(page, path, top, next);
    await pull(page);
    const seen = await page.evaluate(async (left) => {
      const { recorder } = window as unknown as Recorded;
      Object.assign(recorder, { readDelay: 40, held: true });
      const outlet = document.getElementById('app-outlet')!;
      const leaving = outlet.firstElementChild;
      /** Après l'image : ce qu'elle a montré. */
      const painted = (): Promise<void> =>
        new Promise((done) => {
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = () => done();
          requestAnimationFrame(() => port2.postMessage(0));
        });
      document.body.dispatchEvent(
        Object.assign(new Event('touchend', { bubbles: true }), { touches: [] }),
      );
      const faults = new Set<string>();
      let covered = 0;
      let copy: Element | null;
      do {
        await painted();
        copy = document.querySelector('.k-swipe-ghost');
        if (outlet.firstElementChild === leaving) continue; // le doigt vient de se lever
        const page = outlet.firstElementChild!;
        const missing = [
          page.matches('.k-wait') && 'données pas lues',
          outlet.offsetHeight < left.height - 1 && `${outlet.offsetHeight} px sur ${left.height}`,
          Math.abs(window.scrollY - left.top) > 1 && `à ${window.scrollY} px et non ${left.top}`,
        ].filter(Boolean);
        // Copie opaque et au-dessus de tout : elle cache la page, et reçoit les touchers.
        const hidden =
          copy !== null &&
          getComputedStyle(copy).opacity === '1' &&
          copy.contains(document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2));
        if (missing.length && hidden) covered++;
        else if (missing.length) faults.add(missing.join(', '));
        recorder.held = false; // une image peinte sans les données : elles peuvent arriver
      } while (copy);
      recorder.readDelay = 0;
      return { faults: [...faults], covered };
    }, left);
    expect(seen.covered, `${path} : page en attente, cachée par la copie`).toBeGreaterThan(0);
    if (seen.faults.length) wrong[path] = seen.faults;
  }
  expect(wrong).toEqual({});
  // La page répond, une fois la copie partie.
  await page.getByRole('button', { name: /Personnaliser l.accueil/ }).click();
  await expect(page.getByRole('dialog', { name: /Personnaliser l.accueil/ })).toBeVisible();
});

test('toucher l’écran retire la copie, même si la page attend encore', async ({ page }) => {
  await leaveAt(page, '/bodyweight', 200, '/records');
  await pull(page);
  await page.evaluate(() => {
    (window as unknown as Recorded).recorder.stuckKey = 'kinetic:bodyweight:goal';
    document.body.dispatchEvent(
      Object.assign(new Event('touchend', { bubbles: true }), { touches: [] }),
    );
  });
  const root = page.locator('#app-outlet > [x-data=bodyweight]');
  await expect(root).toHaveClass(/k-wait/);
  await expect(page.locator('.k-swipe-ghost')).toHaveCount(1);
  await page.touchscreen.tap(195, 420);
  // Relevé dans la page : la copie est partie AVANT la fin de l'attente (2 s).
  const waiting = await page.evaluate(async () => {
    while (document.querySelector('.k-swipe-ghost')) await new Promise(requestAnimationFrame);
    return document.querySelector('#app-outlet > *')!.matches('.k-wait');
  });
  expect(waiting).toBe(true);
  await expect(root).not.toHaveClass(/k-wait/, { timeout: 5000 });
});

test('onglet touché pendant le retour : sa page s’ouvre, et y reste', async ({ page }) => {
  test.setTimeout(90_000); // plusieurs pages à la suite, chacune attendue jusqu'à être posée
  const profile = page.getByRole('heading', { name: 'Profil', level: 1 });
  const tapProfile = () =>
    page.evaluate(() => document.querySelector<HTMLElement>('.k-tab[href="/profile"]')!.click());

  // La page finit de glisser. Avant, l'app revenait aussitôt en arrière.
  await leaveAt(page, '/seances', 200, '/program');
  await pull(page);
  await page.evaluate(() => {
    document.body.dispatchEvent(
      Object.assign(new Event('touchend', { bubbles: true }), { touches: [] }),
    );
  });
  await tapProfile();
  await expect(profile).toBeVisible();
  await still(page);
  await expect(page).toHaveURL(`${BASE}/profile`);
  await expect(page.locator('.k-swipe-ghost')).toHaveCount(0);

  // La copie couvre encore la page d'avant, qui attend ses données : elle part avec elle.
  await leaveAt(page, '/seances', 200, '/program');
  await pull(page);
  await page.evaluate(() => {
    (window as unknown as Recorded).recorder.held = true;
  });
  expect(await release(page)).toBe(1);
  await tapProfile();
  await expect(profile).toBeAttached();
  expect(await page.locator('.k-swipe-ghost').count()).toBe(0); // tout de suite, sans attendre
  await page.evaluate(() => {
    (window as unknown as Recorded).recorder.held = false;
  });
  await still(page);
  await expect(page).toHaveURL(`${BASE}/profile`);
});

test('app rechargée depuis : aucune copie, la page s’affiche sans être couverte', async ({
  page,
}) => {
  await leaveAt(page, '/seances', 200, '/program');
  await page.reload();
  await still(page);
  await pull(page);
  expect(await release(page)).toBe(0);
  await expect(page).toHaveURL(`${BASE}/seances`);
  await expect(page.getByRole('heading', { name: 'Séances', level: 1 })).toBeVisible();
});

test('la copie sous le doigt est la page telle qu’on l’a laissée', async ({ page }) => {
  test.setTimeout(90_000); // plusieurs pages à la suite, chacune attendue jusqu'à être posée
  // Barre de défilement d'ordinateur : elle n'existe pas sur iPhone, et rétrécit la copie.
  await page.addStyleTag({ content: '::-webkit-scrollbar { display: none }' });
  const different: Record<string, string[]> = {};
  for (const path of ['/seances', '/profile', '/nutrition', '/progression']) {
    await follow(page, path);
    await still(page);
    await page.evaluate(() => {
      const look = (el: Element, base: Element) => {
        const box = el.getBoundingClientRect();
        const { fontSize, fontWeight, color, backgroundColor } = getComputedStyle(el);
        const top = box.top - base.getBoundingClientRect().top;
        return { top, height: box.height, style: [fontSize, fontWeight, color, backgroundColor] };
      };
      const outlet = document.getElementById('app-outlet')!;
      const left = [...outlet.querySelectorAll('*')].map((el, i) => {
        el.setAttribute('data-place', String(i));
        return look(el, outlet);
      });
      Object.assign(window, {
        compare: (copy: Element) =>
          [...copy.querySelectorAll('[data-place]')].flatMap((el) => {
            const was = left[Number(el.getAttribute('data-place'))]!;
            const is = look(el, copy);
            const same =
              Math.abs(is.top - was.top) <= 1 &&
              Math.abs(is.height - was.height) <= 1 &&
              is.style.join() === was.style.join();
            if (same || (!is.height && !was.height)) return [];
            const text = el.textContent!.replace(/\s+/g, ' ').trim().slice(0, 30);
            return `${el.tagName} « ${text} » : ${JSON.stringify(was)} → ${JSON.stringify(is)}`;
          }),
      });
    });
    await follow(page, '/records');
    await still(page);
    await pull(page);
    const found = await page.evaluate(() =>
      (window as unknown as { compare: (copy: Element) => string[] }).compare(
        document.querySelector('.k-swipe-ghost-page')!,
      ),
    );
    if (found.length) different[path] = found.slice(0, 5);
    // Doigt ramené au bord : on reste sur la page, la copie est retirée.
    await page.evaluate(() => {
      const event = new Event('touchmove', { bubbles: true, cancelable: true });
      document.body.dispatchEvent(
        Object.assign(event, { touches: [{ clientX: 6, clientY: 420 }] }),
      );
      document.body.dispatchEvent(
        Object.assign(new Event('touchcancel', { bubbles: true }), { touches: [] }),
      );
    });
    await expect(page.locator('.k-swipe-ghost')).toHaveCount(0);
    await expect(page).toHaveURL(`${BASE}/records`);
  }
  expect(different).toEqual({});
});
