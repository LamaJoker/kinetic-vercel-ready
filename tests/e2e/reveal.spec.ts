/**
 * Toucher un bouton qui montre autre chose plus haut dans la page : on y arrive, et son titre
 * se lit sous la barre du haut. Depuis Safari 27, une hauteur qui change au-dessus de l'écran
 * arrête le défilement : « Modifier » une pesée ouvrait un formulaire resté hors de l'écran.
 *
 * Toucher un bouton qui ouvre sa section juste dessous, au bas de l'écran : elle se voit au lieu de
 * rester sous la barre d'onglets (« Modèles » paraissait sans effet sur un petit téléphone, ou avec
 * un texte agrandi), même si une autre se referme plus haut (la page sautait 1600 px plus loin en
 * ouvrant une seconde séance de l'historique). Règle : `revealOpened`, lib/scroll-guard.ts.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';
import { settled } from './support/settled';

const BASE = 'http://localhost:3000';
const EDIT = { name: 'Modifier', exact: true };

test.describe.configure({ timeout: 60_000 });

async function show(page: Page, path: string): Promise<void> {
  await page.goto(BASE + path);
  await page.waitForFunction(() => 'Alpine' in window, null, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

/** Page ouverte avec la démo ; erreurs de page collectées. */
async function openWithDemo(page: Page, path: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  await show(page, '/onboarding');
  await clickDemoAndWaitForReload(page);
  await show(page, path);
  return errors;
}

/** Touché comme avec le doigt : amené à l'écran, page immobile, puis toucher. */
async function tapFarDown(target: Locator, title: Locator): Promise<void> {
  await expect(async () => {
    await target.scrollIntoViewIfNeeded();
    // Le titre à montrer n'est pas déjà à l'écran : sinon l'essai ne prouverait rien.
    await expect(title).not.toBeInViewport({ timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await target.click();
}

/** Le titre est à l'écran, et rien ne le couvre (barre du haut comprise). */
async function expectReadable(title: Locator): Promise<void> {
  await expect(title).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      title.evaluate((h) => {
        const text = document.createRange();
        text.selectNodeContents(h);
        const r = text.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!hit && h.contains(hit);
      }),
    )
    .toBe(true);
}

test('Poids : « Modifier » une pesée ancienne montre son formulaire', async ({ page }) => {
  const errors = await openWithDemo(page, '/bodyweight');
  await page.getByRole('button', EDIT).click();
  const title = page.getByRole('heading', { name: /^Modifier la pesée/ });
  await tapFarDown(page.getByRole('button', { name: /^Modifier la pesée du / }).nth(5), title);
  await expectReadable(title);
  await expect(page.locator('#f-bodyweight-1')).toBeInViewport();
  expect(errors).toEqual([]);
});

test('Mensurations : « Modifier » une date montre son formulaire', async ({ page }) => {
  const errors = await openWithDemo(page, '/mensurations');
  await page.getByRole('button', EDIT).click();
  const title = page.getByRole('heading', { name: /^Modifier la mesure/ });
  await tapFarDown(page.getByRole('button', { name: /^Modifier les mesures du / }).nth(2), title);
  await expectReadable(title);
  await expect(page.locator('#f-mensurations-1')).toBeInViewport();
  expect(errors).toEqual([]);
});

test('Mensurations, saisie ouverte : une mesure touchée plus bas montre son résultat', async ({
  page,
}) => {
  const errors = await openWithDemo(page, '/mensurations');
  await page.getByRole('button', { name: '+ Mesures' }).click();
  const title = page.locator('#mens-active-title');
  // Jamais mesuré dans la démo : le haut de la page perd sa courbe, donc change de hauteur.
  await tapFarDown(page.getByRole('button', { name: /^Mollet G/ }), title);
  await expect(title).toHaveText('Mollet G');
  await expectReadable(title);
  expect(errors).toEqual([]);
});

/** Pages qui ont des sections à ouvrir avec la démo : repli, ou bouton qui dit s'il est ouvert. */
const FOLDING = [
  '/',
  '/seances',
  '/seances?vue=historique',
  '/vitalite',
  '/mobilite',
  '/nutrition',
  '/nutrition-historique',
  '/profile',
  '/bodyweight',
  '/mensurations',
  '/plates',
  '/glossaire',
  '/explorer',
];

/** Dans la page : bas utile de l'écran (barres comprises), et ce que l'appui a ajouté. */
function screenTools(): void {
  const rects = (selector: string) =>
    [...document.querySelectorAll(selector)].map((e) => e.getBoundingClientRect());
  /** Tout ce qui se voit dans la page : textes, images et champs. */
  const content = () => {
    const walker = document.createTreeWalker(document.getElementById('app-outlet')!);
    const found: Node[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const el = node instanceof Element ? node : node.parentElement!;
      const counts =
        el === node ? el.matches('canvas, img, input, select') : node.nodeValue!.trim();
      if (counts && !el.closest('.sr-only') && el.checkVisibility()) found.push(node);
    }
    return found;
  };
  let before = new Set<Node>();
  Object.assign(window, {
    floor: () =>
      Math.min(
        innerHeight,
        ...rects('.k-tabbar, .k-session-banner').map((r) => r.top || innerHeight),
      ),
    /** Prochaine section fermée (trois par sorte), posée juste au-dessus de la barre du bas. */
    placeNext(): string {
      const closed = '#app-outlet :is(summary, [aria-expanded="false"]:not([aria-haspopup]))';
      const next = [...document.querySelectorAll<HTMLElement>(closed)].find(
        (el) =>
          !el.dataset.seen &&
          el.checkVisibility() &&
          !(el.matches('summary') && el.closest('details')!.open) &&
          document.querySelectorAll(`[data-seen="${CSS.escape(el.className)}"]`).length < 3,
      );
      document.querySelector('[data-next]')?.removeAttribute('data-next');
      if (!next) return '';
      next.dataset.seen = next.className;
      next.dataset.next = '';
      const { bottom } = next.getBoundingClientRect();
      scrollBy({ top: bottom + 12 - window.floor(), behavior: 'instant' });
      before = new Set(content());
      return (next.getAttribute('aria-label') ?? next.innerText).replace(/\s+/g, ' ').slice(0, 40);
    },
    /** Hauteur de ce que l'appui a ajouté : ce qui s'en voit, et le tout (px). */
    added(): [number, number] {
      const [roof, floor] = [
        Math.max(0, ...rects('.k-topbar').map((r) => r.bottom)),
        window.floor(),
      ];
      const range = document.createRange();
      const fresh = content().flatMap((node) => {
        if (before.has(node)) return [];
        range.selectNode(node);
        return [...range.getClientRects()].filter((r) => r.height > 1);
      });
      const height = (boxes: { top: number; bottom: number }[]) =>
        boxes.length &&
        Math.max(...boxes.map((r) => r.bottom)) - Math.min(...boxes.map((r) => r.top));
      const seen = fresh
        .map((r) => ({ top: Math.max(r.top, roof), bottom: Math.min(r.bottom, floor) }))
        .filter((r) => r.bottom > r.top);
      return [Math.round(height(seen)), Math.round(height(fresh))];
    },
  });
}
declare global {
  interface Window {
    floor(): number;
    placeNext(): string;
    added(): [number, number];
  }
}

test.describe('section ouverte au bas de l’écran', () => {
  test.skip(({ isMobile }) => !isMobile, 'petit écran');

  /** Page de la démo sur un téléphone de `height` px de haut, texte agrandi `scale` fois. */
  async function openPhone(page: Page, path: string, height: number, scale: number) {
    await page.setViewportSize({ width: 360, height });
    await page.addInitScript((value) => {
      Object.assign(window, { KineticTextSize: { scale: () => value } });
      localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now()));
    }, scale);
    const errors = await openWithDemo(page, path);
    await settled(page);
    return errors;
  }
  /** Chaque section fermée, touchée juste au-dessus de la barre du bas. */
  async function openEach(page: Page, path: string, height: number, scale: number) {
    // Séances montre jusqu'à six gestes en 3D à la fois : sous Safari, sans carte graphique, une
    // demi-minute à lui seul, et le double à côté de trois autres essais.
    test.slow();
    const errors = await openPhone(page, path, height, scale);
    await page.evaluate(screenTools);
    const opened: string[] = [];
    for (;;) {
      const name = await page.evaluate(() => window.placeNext());
      if (!name) break;
      await page.locator('[data-next]').click();
      // Un sixième de l'écran, ou toute la section si elle est plus courte.
      await expect
        .poll(
          async () => {
            const [seen, all] = await page.evaluate(() => window.added());
            return all > 0 && seen >= Math.min(height / 6, all)
              ? 'se voit'
              : `${seen} px sur ${all}`;
          },
          { message: `${path} › ${name}` },
        )
        .toBe('se voit');
      opened.push(name);
    }
    expect(opened, 'sections ouvertes').not.toEqual([]);
    expect(errors).toEqual([]);
  }

  for (const path of FOLDING)
    test(`${path} : elle se voit, avec le plus grand texte du téléphone`, ({ page }) =>
      openEach(page, path, 740, 2));

  test('/seances : elle se voit, petit téléphone et texte normal', ({ page }) =>
    openEach(page, '/seances', 640, 1));

  test('« Générer une séance » ouvert, puis « Modèles » : le haut de la liste se lit', async ({
    page,
  }) => {
    await openPhone(page, '/seances', 740, 2);
    const [first, second] = [/^Générer une séance/, /^Modèles/].map((name) =>
      page.getByRole('button', { name }),
    );
    await first!.click();
    await expect(page.getByRole('button', { name: 'Poussée', exact: true })).toBeInViewport();
    await second!.click();
    // Le premier panneau se referme en fondu au-dessus du second, qui remonte d'autant.
    await expect(page.locator('#seances-generate')).toBeHidden();
    await expectReadable(page.getByRole('heading', { name: 'Modèles', exact: true }));
    await expect(second!).toBeInViewport({ ratio: 1 });
  });
});
