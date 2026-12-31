/**
 * tests/e2e/small-screen.spec.ts — petit téléphone et grand texte : rien ne sort des cartes.
 * Texte agrandi dans les réglages du téléphone : large-text.spec.ts.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';
import { pickExercise } from './support/pick-exercise';
import { missingRoom, share, underMessage } from './support/room';
import { settled } from './support/settled';

const BASE = 'http://localhost:3000';
const SCREENS = ['/', '/nutrition', '/mensurations', '/achievements', '/vitalite', '/seances'];
/** Écrans d'où s'ouvre une feuille. */
const SHEETS = [
  '/',
  '/seances',
  '/progression',
  '/nutrition',
  '/profile',
  '/amis',
  '/photos',
  '/program',
  '/vitalite',
  '/achievements',
];

test.describe.configure({ timeout: 90_000 });

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => 'Alpine' in window, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('kinetic:auth-ready')));
}

/** Textes de la barre d'onglets, des segments et des grandes cartes coupés ou hors de l'écran. */
const cutTexts = (page: Page) =>
  page.evaluate(() => {
    const cut: string[] = [];
    const leaves = document.querySelectorAll<HTMLElement>(
      '.k-tab span, .k-seg-item, .k-hero p, .k-hero dd, .k-hero dt',
    );
    for (const el of leaves) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || !el.textContent?.trim()) continue;
      if (el.closest('.k-seg-scroll')) continue; // défile au doigt, exprès
      if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).display !== 'inline')
        cut.push(el.textContent.trim());
      else if (box.right > window.innerWidth + 1) cut.push(`hors écran : ${el.textContent.trim()}`);
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 1) cut.push('page trop large');
    return cut;
  });

test('320 px : onglets et grandes cartes entiers', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(`${BASE}/onboarding`);
  await ready(page);
  await clickDemoAndWaitForReload(page);
  for (const path of SCREENS) {
    await page.goto(BASE + path);
    await ready(page);
    await expect(page.locator('.k-hero:visible, .k-card:visible').first()).toBeVisible();
    await settled(page);
    await expect.poll(() => cutTexts(page), { message: path }).toEqual([]);
  }
});

/** Libellés trop larges pour leur boîte : coupés, ou recouverts par ce qui suit. */
const squeezed = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((els) =>
    els
      .filter((el) => {
        const card = el.closest('.k-hero, .k-card')?.getBoundingClientRect();
        const row = el.parentElement?.lastElementChild?.getBoundingClientRect();
        const out = !!card && !!row && row.right > card.right + 1;
        return el.getClientRects().length > 0 && (out || el.scrollWidth > el.clientWidth + 1);
      })
      .map((el) => el.textContent?.trim()),
  );

for (const mode of ['taille normale', 'réglage « Très grand »']) {
  test(`360 px, ${mode} : titres, minuteurs, tuiles et records lisibles`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(`${BASE}/onboarding`);
    await ready(page);
    await clickDemoAndWaitForReload(page);
    if (mode.startsWith('réglage'))
      await page.evaluate(() => localStorage.setItem('kinetic:text-size', 'xlarge'));
    for (const [path, selector] of [
      ['/', 'h1, .k-tile-label'],
      ['/minuteurs', '.k-hero .rounded-2xl > span'],
      ['/mobilite', '.k-seg-item'],
      ['/records', 'p.line-clamp-4'],
      ['/program', 'p.line-clamp-2'],
      ['/profile?vue=reglages', '.k-seg-item'],
    ] as const) {
      await page.goto(BASE + path);
      await ready(page);
      await expect(page.locator(selector).filter({ visible: true }).first()).toBeVisible();
      await settled(page);
      await expect.poll(() => squeezed(page, selector), { message: path }).toEqual([]);
    }
  });
}

test('minuteur AMRAP, 320 et 375 px : « Pause » et « Passer » restent à l’écran', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto(`${BASE}/onboarding`);
  await ready(page);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/minuteurs`);
  await ready(page);
  await page.getByRole('button', { name: /^AMRAP/ }).click();
  await page.getByRole('button', { name: 'Démarrer', exact: true }).click();
  const run = page.getByRole('timer', { name: 'Minuteur en cours' });
  for (const [width, height] of [
    [375, 667],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const name of ['Arrêter le minuteur', /^Tour fini/, 'Pause', 'Passer'])
      await expect(run.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  }
});

for (const width of [320, 360]) {
  test(`${width} px, « Très grand » : on lit ce qu’on tape dans chaque formulaire`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto(`${BASE}/onboarding`);
    await ready(page);
    await clickDemoAndWaitForReload(page);
    await page.evaluate(() => localStorage.setItem('kinetic:text-size', 'xlarge'));
    const open = async (path: string) => {
      await page.goto(BASE + path);
      await ready(page);
      await page.evaluate(() => document.fonts.ready);
    };
    const fits = (selector: string, text: string) =>
      expect
        .poll(() => missingRoom(page.locator(selector).filter({ visible: true }), text), {
          message: selector,
        })
        .toBe(0);

    // Le poids s'affichait « 10 » pour 102,5 kg (360 px), et plus du tout en 320 px.
    await open('/bodyweight');
    await page.getByRole('button', { name: '+ Pesée ou objectif' }).click();
    await fits('#f-bodyweight-1', '102,5');
    await fits('#f-bodyweight-date', '26/12/2026');
    await fits('#f-bodyweight-2', 'Optionnel');

    await open('/profile');
    await fits('[name="profilePseudo"]', 'Alexandrine');

    await open('/vitalite');
    await page.getByRole('button', { name: 'Modifier', exact: true }).first().click();
    await page
      .getByRole('button', { name: /^Modifier / })
      .filter({ visible: true })
      .first()
      .click();
    await fits('#vit-edit-xp', '200');
    await fits('#vit-edit-prio', 'Moyenne');

    await open('/nutrition');
    await page
      .getByRole('button', { name: /^\+ Repas|^Ajouter un (repas|aliment)/ })
      .first()
      .click();
    await page.getByRole('button', { name: 'Chercher', exact: true }).first().click();
    await fits('[name="foodQuery"]', 'Pizza reine');
    await page.locator('[name="foodQuery"]').fill('Pizza');
    // Ni nom d'aliment sous sa portion, ni libellé d'onglet coupé en plein mot.
    const rows = page.getByTestId('food-results').locator('button.k-row').filter({ visible: true });
    await expect(rows.first()).toBeVisible();
    expect(
      await rows.evaluateAll((els) =>
        els
          .filter((el) => el.children.length > 1)
          .filter((el) => {
            const text = document.createRange();
            text.selectNodeContents(el.children[0]!);
            const name = text.getBoundingClientRect();
            const portion = el.children[1]!.getBoundingClientRect(); // à côté, ou à la ligne
            return name.right > portion.left && name.bottom > portion.top;
          })
          .map((el) => el.textContent?.trim()),
      ),
    ).toEqual([]);
    const lines = (name: string) =>
      page
        .getByRole('button', { name, exact: true })
        .filter({ visible: true })
        .first()
        .evaluate((el) => {
          const text = document.createRange();
          text.selectNodeContents(el);
          return text.getClientRects().length;
        });
    for (const name of ['Déjeuner', 'Chercher']) expect(await lines(name), name).toBe(1);

    await open('/seances');
    await page
      .getByRole('button', { name: /Commencer/ })
      .first()
      .click();
    await fits('#f-seances-template', 'Haut du corps');
  });
}

for (const width of [320, 360, 390]) {
  test(`${width} px : 1RM d’un programme, chiffre entier à côté du nom du mouvement`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.addInitScript(() => {
      (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
    });
    await page.goto(`${BASE}/programs`);
    await ready(page);
    await page.getByRole('button', { name: /5\/3\/1 BBB/ }).click();
    await page.getByRole('button', { name: 'Suivre ce programme' }).click();
    await expect(page.getByText('Programme suivi ✓')).toBeVisible();
    for (const size of ['xlarge', 'normal']) {
      await page.evaluate((v) => localStorage.setItem('kinetic:text-size', v), size);
      await page.reload();
      await ready(page);
      // Le programme suivi se rouvre : ses quatre mouvements, nommés en français.
      await expect(page.getByLabel('Développé militaire', { exact: true })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      for (const lift of ['overhead_press', 'deadlift', 'bench', 'squat'])
        expect(
          await missingRoom(page.locator(`#f-programs-${lift}`), '102,5'),
          `${lift}, texte ${size}`,
        ).toBe(0);
      expect(await squeezed(page, 'label[for^="f-programs-"]'), `texte ${size}`).toEqual([]);
    }
  });
}

for (const width of [320, 360, 390]) {
  test(`${width} px : charge visée, 1RM et poids de plus de 100 kg se lisent en entier`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.addInitScript(() => {
      (window as Window & { __kineticSkipOnboarding?: boolean }).__kineticSkipOnboarding = true;
    });
    for (const size of ['xlarge', 'normal'])
      for (const [path, id] of [
        ['/plates', '#f-plates-1'],
        ['/outils', '#f-tools-kg'],
        ['/outils?tab=pct', '#f-tools-max'],
      ] as const) {
        await page.goto(BASE + path);
        await page.evaluate((v) => localStorage.setItem('kinetic:text-size', v), size);
        await page.reload();
        await ready(page);
        const field = page.locator(id);
        await expect(field).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        for (const text of ['101.25', '102.5']) {
          await field.fill(text);
          await expect
            .poll(() => share(field, text), {
              message: `${path}, texte ${size} : « ${text} » coupé`,
            })
            .toBeLessThan(0.97);
        }
      }
    // Table de pourcentages : tous les disques de chaque ligne, sans « … ».
    const discs = page.getByText(/^Par côté\s: /);
    await expect(discs.first()).toBeVisible();
    expect(
      await discs.evaluateAll((l) => l.filter((el) => el.scrollWidth > el.clientWidth + 1).length),
    ).toBe(0);

    await page.evaluate(
      () =>
        new Promise<void>((done, fail) => {
          const p = (n: number) => String(n).padStart(2, '0');
          const day = (o: number) => {
            const d = new Date();
            d.setDate(d.getDate() + o);
            return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
          };
          const req = indexedDB.open('kinetic-guest');
          req.onerror = () => fail(req.error);
          req.onsuccess = () => {
            const tx = req.result.transaction('kv', 'readwrite');
            tx.objectStore('kv').put(
              [-20, 0].map((o) => ({ date: day(o), weight: 102.6 - o / 5, bodyFatPct: null })),
              'kinetic:bodyweight:entries',
            );
            tx.objectStore('kv').put(95, 'kinetic:bodyweight:goal');
            tx.oncomplete = () => done();
            tx.onerror = () => fail(tx.error);
          };
        }),
    );
    await page.goto(`${BASE}/bodyweight`);
    await ready(page);
    const ring = page.locator('.k-hero .k-ring-box:visible').first();
    await expect(ring).toBeVisible();
    const unit = page.locator('.k-hero .k-unit:visible').first();
    await expect(page.locator('.k-hero')).toContainText('102,6');
    const [u, r] = [await unit.boundingBox(), await ring.boundingBox()];
    expect(u!.x + u!.width, '« kg » sous l’anneau').toBeLessThanOrEqual(r!.x);
  });
}

test('Nutrition : les anneaux du jour restent à côté des calories, de 320 à 412 px', async ({
  page,
}) => {
  await page.goto(BASE);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/nutrition`);
  await ready(page);
  const rings = page.locator('[data-nutrition-rings]');
  const kcal = page.locator('.k-hero .k-stat:visible').first();
  await expect(kcal).toHaveText(/^\s*\d\s\d{3}\s*kcal\s*$/); // le cas le plus large
  for (const width of [320, 344, 360, 375, 384, 390, 412]) {
    await page.setViewportSize({ width, height: 800 });
    await expect
      .poll(
        async () => {
          const [r, k] = [await rings.boundingBox(), await kcal.boundingBox()];
          return {
            beside: r!.x + r!.width <= k!.x,
            round: Math.abs(r!.width - r!.height) < 1,
            readable: r!.width >= 88 && r!.width <= 132.5,
          };
        },
        { message: `${width} px` },
      )
      .toEqual({ beside: true, round: true, readable: true });
  }
  // Le chiffre défile de 0 à sa valeur à l'ouverture : les anneaux ne changent pas de taille.
  await page.setViewportSize({ width: 360, height: 800 });
  // Taille dans la page, sans l'effet d'entrée de la carte (un léger zoom), parfois encore en cours.
  const size = () => rings.evaluate((el) => (el as HTMLElement).offsetWidth);
  await expect.poll(size).toBeLessThan(110);
  const full = await size();
  await kcal
    .locator('span')
    .first()
    .evaluate((el) => (el.textContent = '0'));
  await expect(kcal).toHaveText(/^\s*0\s*kcal\s*$/);
  expect(await size()).toBe(full);
});

/** Textes posés l'un sur l'autre, ou qui sortent de leur ligne ou de leur bouton. */
const collisions = (page: Page) =>
  page.locator('#app-outlet').evaluate((root) => {
    // Tout ce qui se déplie est lu aussi (replié, son texte garde une place sans être affiché).
    root.querySelectorAll('details').forEach((d) => (d.open = true));
    type Box = { left: number; right: number; top: number; bottom: number };
    const cross = (a: Box, b: Box): Box => ({
      left: Math.max(a.left, b.left),
      right: Math.min(a.right, b.right),
      top: Math.max(a.top, b.top),
      bottom: Math.min(a.bottom, b.bottom),
    });
    const texts: { el: Element; label: string; boxes: Box[] }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement!;
      const label = walker.currentNode.nodeValue!.trim();
      if (!label || el.closest('svg, select, .sr-only, [aria-hidden="true"]')) continue;
      range.selectNodeContents(walker.currentNode);
      let boxes: Box[] = [...range.getClientRects()];
      let shown = true;
      // Partie visible : un cadre qui coupe ou défile cache le reste ; les barres flottent.
      for (let up: Element | null = el; up && up !== root; up = up.parentElement) {
        const st = getComputedStyle(up);
        if (st.position === 'fixed' || st.position === 'sticky' || st.opacity === '0')
          shown = false;
        if (/hidden|clip|auto|scroll/.test(st.overflowX + st.overflowY)) {
          const frame = up.getBoundingClientRect();
          boxes = boxes.map((b) => cross(b, frame));
        }
      }
      boxes = boxes.filter((b) => b.right - b.left > 1 && b.bottom - b.top > 1);
      if (shown && boxes.length > 0) texts.push({ el, label: label.slice(0, 30), boxes });
    }
    // Boutons à icône seule (flèches, corbeille…), − et + : jamais posés sur un mot ni l'un sur
    // l'autre. Un bouton sans icône couvre exprès toute sa carte (photo à modifier).
    for (const part of root.querySelectorAll('button[aria-label] > svg, .k-step-btn')) {
      const el = part.closest('button')!;
      const box = el.getBoundingClientRect();
      if (box.width > 0 && /^[−+]?$/.test(el.textContent!.trim()) && !el.closest('.fixed, .sticky'))
        texts.push({ el, label: el.getAttribute('aria-label')!, boxes: [box] });
    }
    const found = new Set<string>();
    texts.forEach((a, i) => {
      const inside = a.el.matches('button') ? a.el.parentElement! : a.el;
      const line = inside
        .closest('button, a, li, .k-row, .k-card, .k-hero')
        ?.getBoundingClientRect();
      if (line && a.boxes.some((b) => b.right > line.right + 1 || b.left < line.left - 1))
        found.add(`« ${a.label} » sort de sa ligne`);
      for (const b of texts.slice(i + 1))
        for (const p of a.boxes)
          for (const q of b.boxes) {
            const both = cross(p, q);
            const height = Math.min(p.bottom - p.top, q.bottom - q.top);
            if (a.el !== b.el && both.right - both.left > 1.5)
              if (both.bottom - both.top > height * 0.45)
                found.add(`« ${a.label} » sur « ${b.label} »`);
          }
    });
    return [...found];
  });

/** Saisie des mensurations : onze noms à côté de leurs boutons, et une figure ouverte. */
async function openMeasures(page: Page): Promise<void> {
  await page.getByRole('button', { name: '+ Mesures' }).click();
  await page.getByRole('button', { name: 'Où placer le ruban : Taille' }).click();
  await expect(page.getByRole('button', { name: 'Tourner la vue' })).toBeVisible();
}

for (const [width, size, label] of [
  [320, 'normal', 'taille normale'],
  [360, 'xlarge', '« Très grand »'],
] as const) {
  test(`${width} px, ${label} : aucun texte sur un autre, même en modifiant`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 740 });
    await page.goto(`${BASE}/onboarding`);
    await ready(page);
    await clickDemoAndWaitForReload(page);
    await page.evaluate((v) => localStorage.setItem('kinetic:text-size', v), size);
    for (const [path, edit] of [
      ['/bodyweight', true],
      ['/vitalite', true],
      ['/photos', false],
      ['/progression', false],
      ['/nutrition', false],
      ['/mensurations', false],
      ['/mobilite', false],
      ['/achievements', false],
      ['/profile?vue=donnees', false],
      ['/program', false],
    ] as const) {
      await page.goto(BASE + path);
      await ready(page);
      const outlet = page.locator('#app-outlet');
      await expect(outlet.locator('.k-row:visible, .k-card:visible').first()).toBeVisible();
      if (edit) {
        const buttons = outlet.getByRole('button', { name: /^Modifier/ });
        await buttons.first().click();
        await expect(buttons.filter({ visible: true }).nth(3)).toBeVisible();
      }
      if (path === '/program')
        await expect(outlet.getByRole('list', { name: 'Jours de la semaine' })).toBeVisible();
      if (path === '/mensurations') await openMeasures(page);
      await page.evaluate(() => document.fonts.ready);
      await expect.poll(() => collisions(page), { message: path }).toEqual([]);
    }
  });
}

for (const [width, size] of [
  [320, 'xlarge'],
  [360, 'normal'],
] as const) {
  test(`${width} px, texte ${size} : modèles, séance et mensurations, noms entiers et boutons à leur place`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto(`${BASE}/onboarding`);
    await ready(page);
    await clickDemoAndWaitForReload(page);
    await page.evaluate((v) => localStorage.setItem('kinetic:text-size', v), size);
    const tidy = async (where: string) => {
      await page.evaluate(() => document.fonts.ready);
      await expect.poll(() => collisions(page), { message: where }).toEqual([]);
      const wide = () => page.evaluate(() => document.documentElement.scrollWidth);
      expect(await wide(), where).toBeLessThanOrEqual(width);
    };
    await page.goto(`${BASE}/mensurations`);
    await ready(page);
    await openMeasures(page);
    await tidy('saisie des mensurations');

    await page.goto(`${BASE}/seances`);
    await ready(page);
    await page.getByRole('button', { name: /^Modèles/ }).click();
    const edit = page.getByRole('button', { name: 'Modifier ce modèle' }).first();
    await expect(edit).toBeVisible();
    await tidy('liste des modèles');
    await edit.click();
    await expect(page.locator('.k-stepper').first()).toBeVisible();
    await tidy('modèle ouvert');

    // Séance : l'image et trois boutons à côté du nom, qui reste entier.
    await page.goto(`${BASE}/seances`);
    await ready(page);
    await page.getByRole('button', { name: /^Séance libre Commencer/ }).click();
    await pickExercise(page, 'développé épaules smith', 'smith_ohp');
    const name = page.locator('.k-ex-name').filter({ visible: true });
    await expect(name).toHaveText('Développé épaules à la Smith machine');
    expect(await name.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await tidy('séance');

    // Record passé à la ligne : son « · » disparaît, au lieu de rester seul au bord.
    await pickExercise(page, 'développé couché', 'bp');
    const record = page.getByText(/Record\s101/).filter({ visible: true });
    await expect(record).toBeVisible();
    const [below, dot] = await record.evaluate((el) => {
      const side = (e: Element) => e.getBoundingClientRect();
      const line = el.parentElement!;
      return [
        side(el).top - side(line.firstElementChild!).bottom,
        side(el.firstElementChild!).right - side(line.parentElement!).left,
      ];
    });
    expect(below, 'record sous le nombre de séries').toBeGreaterThan(-1);
    expect(dot, '« · » hors du cadre').toBeLessThanOrEqual(0.5);

    // iPhone 12 à 14 : l'image ne prend rien au nom ni au record, une ligne chacun.
    if (size !== 'normal') return;
    await page.setViewportSize({ width: 390, height: 844 });
    const header = page.locator('.k-hero h3').filter({ hasText: 'Développé couché' }).locator('..');
    await expect(header.getByText(/^0 série/)).toBeVisible();
    expect(await header.evaluate((el) => el.clientHeight), 'en-tête').toBeLessThan(50);
  });
}

test('records : l’image ne prend rien au nom, qui se lit en entier à toutes les tailles', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`${BASE}/onboarding`);
  await ready(page);
  await clickDemoAndWaitForReload(page);
  await page.goto(`${BASE}/records`);
  await ready(page);
  const record = page
    .locator('a.k-card')
    .filter({ has: page.locator('.k-thumb') })
    .first();
  const name = record.locator('p').first();
  await expect(name).toHaveText(/\S/);

  // La place du trophée, pas un pixel de plus : sur iPhone, quatre de trop faisaient passer
  // « Soulevé de terre roumain » à la ligne.
  const image = record.locator('.k-thumb');
  expect(await image.evaluate((el: HTMLElement) => el.offsetWidth)).toBeLessThanOrEqual(44);

  // Un mot court ne se coupe jamais (« rou-main »). Les navigateurs de test n'ont pas de
  // dictionnaire français : on vérifie la règle, le téléphone l'applique.
  const shortest = await name.evaluate((el) => {
    const css = getComputedStyle(el);
    const chars = css.getPropertyValue('hyphenate-limit-chars');
    return chars || css.getPropertyValue('-webkit-hyphenate-limit-before');
  });
  expect(shortest).toMatch(/^(12 6 6|6)$/);

  // « Grand » et « Très grand » : le nom le plus long du catalogue, sans « … ».
  for (const size of ['large', 'xlarge']) {
    await page.evaluate((v) => localStorage.setItem('kinetic:text-size', v), size);
    await page.reload();
    await ready(page);
    await expect(name).toHaveText(/\S/);
    await page.evaluate(() => document.fonts.ready);
    const hidden = await name.evaluate((el) => {
      el.textContent = 'Extension triceps au-dessus de la tête, poulie';
      return el.scrollHeight - el.clientHeight;
    });
    expect(hidden, size).toBeLessThanOrEqual(1);
  }
});

test('320 px, « Très grand » : un long message se lit en entier ; ni lui ni un second ne cachent un bouton d’une feuille', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${BASE}/onboarding`);
  await ready(page);
  await clickDemoAndWaitForReload(page);
  await page.evaluate(() => localStorage.setItem('kinetic:text-size', 'xlarge'));

  const message = page.locator('.k-toast-stack > .k-toast');
  const say = async (text: string): Promise<void> => {
    await page.evaluate((message) => {
      const detail = { kind: 'info', message, duration: 60_000 };
      window.dispatchEvent(new CustomEvent('kinetic:notify', { detail }));
    }, text);
    await expect(message.last()).toBeVisible();
  };
  const hidden: string[] = [];
  const seen = new Set<string>();
  for (const path of SHEETS) {
    await page.goto(BASE + path);
    await ready(page);
    await settled(page);
    // Le nom d'un produit scanné peut être très long : c'est lui qui est coupé. Deux à la fois.
    for (const name of ['Yaourt à la grecque nature sans sucres ajoutés ', 'Lait demi-écrémé bio '])
      await say(`${name.repeat(4)}ajouté ✓`);
    const sheets = page.locator('#app-outlet .k-backdrop:has(.k-sheet)');
    for (let i = 0; i < (await sheets.count()); i++) {
      const name = await sheets.nth(i).evaluate((el: HTMLElement) => {
        el.style.display = 'flex';
        const panel = el.querySelector('.k-sheet')!;
        const label = panel.getAttribute('aria-labelledby') ?? panel.getAttribute('aria-label');
        return el.getClientRects().length > 0 ? label! : null; // sinon dans un volet replié
      });
      if (name && !seen.has(name)) {
        seen.add(name);
        await expect(page.locator('html')).toHaveClass(/k-sheet-open/);
        hidden.push(...(await underMessage(page)).map((label) => `${path}, ${name} : ${label}`));
      }
      await sheets.nth(i).evaluate((el: HTMLElement) => {
        el.style.display = 'none';
      });
    }
  }
  expect(hidden).toEqual([]);
  expect(seen.size).toBeGreaterThanOrEqual(20); // toutes les feuilles, pas une page à moitié lue

  // Le plus long texte de l'app qui s'affiche là (tests/unit/notify-duration.test.ts) : entier.
  await page.goto(`${BASE}/nutrition`);
  await ready(page);
  await page
    .getByRole('button', { name: /^\+ Repas|^Ajouter un (repas|aliment)/ })
    .first()
    .click();
  // Avant elle, les messages sont en bas de l'écran, tous affichés.
  await expect(page.locator('html')).toHaveClass(/k-sheet-open/);
  await say('Aucune séance dans ce fichier. Choisis l’export .csv de Strong ou Hevy.');
  const cut = await message.locator('.flex-1').evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(cut).toBeLessThanOrEqual(1);

  // Un second au même moment : il se lit seul ; fermé, il rend la place au premier.
  await say('Valeurs invalides (doivent être ≥ 0).');
  const shown = message.filter({ visible: true });
  await expect(shown).toHaveText(/^\s*Valeurs invalides/);
  await shown.getByRole('button', { name: 'Fermer la notification' }).click();
  await expect(shown).toHaveText(/^\s*Aucune séance dans ce fichier/);
  await page.getByRole('dialog').getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
});
