/**
 * Récapitulatif animé (v9.99.6) : carte de fin d'année sur l'accueil, histoire plein écran
 * (toucher, clavier, pause, avance automatique, fermeture), mouvement réduit.
 */
import { expect, test, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload, isIgnorablePageError } from './support/demo';
import { drawnEmoji } from './support/emoji';

async function openYear(page: Page, extra = ''): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    // Une page trop haute se réduit elle-même avant d'être montrée (`fitStory`, story.ts). Safari le
    // signale, sans effet : l'app ignore ce message (main.ts), et ce parcours aussi.
    if (/^ResizeObserver loop/.test(e.message)) return;
    if (!isIgnorablePageError(e.message)) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (/Alpine|CSP|is not defined/i.test(m.text()) && m.type() !== 'log') errors.push(m.text());
  });
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page);
  const year = await page.evaluate(() => new Date().getFullYear());
  await page.goto(`/bilan?periode=${year}${extra}`);
  return errors;
}

const barAboveHead = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const top = (sel: string): number =>
      document.querySelector(`.k-story-rack ${sel}`)!.getBoundingClientRect().top;
    return top('.ks-shaft') < top('.ks-head');
  });

for (const [screen, text] of [
  ['', 'normal'],
  [' (petit écran 320 × 568)', 'normal'],
  [' (petit écran, texte « Très grand »)', 'xlarge'],
] as const)
  test(`histoire${screen} : pages, barre chargée, partage à la fin, fermeture`, async ({
    page,
  }) => {
    if (screen) await page.setViewportSize({ width: 320, height: 568 });
    await page.addInitScript((v) => localStorage.setItem('kinetic:text-size', v), text);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors = await openYear(page);
    const open = page.getByRole('button', { name: 'Voir en histoire' });
    await open.click();
    const story = page.getByRole('dialog', { name: 'Ton bilan en histoire' });
    await expect(story).toBeVisible();
    await expect(story).toContainText('Ton année en mouvement');
    const total = Number(/sur (\d+)/.exec(await story.innerText())![1]);
    expect(total).toBeGreaterThan(6);

    await story.getByRole('button', { name: 'Page suivante' }).click();
    await expect(story).toContainText(`Page 2 sur ${total}`);
    await expect(story).toContainText('Tu as fait');
    await story.getByRole('button', { name: 'Page précédente' }).click();
    await expect(story).toContainText(`Page 1 sur ${total}`);

    // Chaque page tient dans l'écran, sans rien couper.
    for (let i = 2; i <= total; i++) {
      await page.keyboard.press('ArrowRight');
      await expect(story).toContainText(`Page ${i} sur ${total}`);
      const cut = await page.evaluate(async () => {
        // Page dessinée : trop haute, elle est réduite juste avant d'être montrée.
        await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
        const el = document.querySelector('.k-story-page')!;
        const rack = document.querySelector('.k-story-rack')!.getBoundingClientRect();
        const all = [...el.children].map((c) => c.getBoundingClientRect()).filter((r) => r.height);
        return {
          bottom: Math.max(...all.map((r) => r.bottom)) - innerHeight,
          top: Math.min(...all.map((r) => r.top)),
          wide: el.scrollWidth - el.clientWidth,
          // La barre reste entière à l'écran, sous le contenu.
          rack: rack.bottom - innerHeight,
          overlap: Math.max(...all.map((r) => r.bottom)) - rack.top,
          plates: document.querySelectorAll('.k-story-rack .ks-right .ks-plate').length,
          // Le texte du disque ne déborde pas de sa jante.
          spill: [...document.querySelectorAll('.k-story-face > *')].some((c) => {
            const f = c.parentElement!.getBoundingClientRect();
            const r = c.getBoundingClientRect();
            return (
              r.width > 0 &&
              (r.left < f.left + f.width * 0.08 || r.right > f.right - f.width * 0.08)
            );
          }),
        };
      });
      expect(cut.bottom, `page ${i}`).toBeLessThanOrEqual(0);
      expect(cut.top, `page ${i}`).toBeGreaterThan(40);
      expect(cut.wide, `page ${i}`).toBeLessThanOrEqual(1);
      expect(cut.rack, `page ${i}`).toBeLessThanOrEqual(0);
      expect(cut.overlap, `page ${i}`).toBeLessThanOrEqual(1);
      expect(cut.spill, `page ${i}`).toBe(false);
      // Sur le disque, un dessin de l'app : le même sur tous les téléphones.
      const art = page.locator('.k-story-face > small');
      if (await art.count()) await expect.poll(() => drawnEmoji(art), `page ${i}`).not.toBe('');
      // Un disque de plus par page (l'ouverture et la fin n'en posent pas).
      expect(cut.plates, `page ${i}`).toBe(Math.min(i - 1, total - 2));
    }
    await expect(story.getByRole('button', { name: 'Partager en image' })).toBeVisible();
    // Mouvement réduit : l'athlète est déjà bras tendus, barre au-dessus de la tête.
    expect(await barAboveHead(page)).toBe(true);
    await story.getByRole('button', { name: 'Revoir depuis le début' }).click();
    await expect(story).toContainText(`Page 1 sur ${total}`);
    await expect(page.locator('.k-story-rack .ks-plate')).toHaveCount(0); // barre vidée
    await page.keyboard.press('Escape');
    await expect(story).toHaveCount(0);
    await expect(open).toBeFocused();
    expect(errors).toEqual([]);
  });

test('lien de l’accueil : l’histoire s’ouvre, avance seule, se met en pause', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const errors = await openYear(page, '&histoire=1');
  const story = page.getByRole('dialog', { name: 'Ton bilan en histoire' });
  await expect(story).toContainText('Page 1 sur');
  await expect(story).toContainText('Page 2 sur', { timeout: 9_000 });
  await story.getByRole('button', { name: 'Mettre en pause' }).click();
  await expect(story.getByRole('button', { name: 'Reprendre' })).toBeVisible();
  await page.waitForTimeout(6_500);
  await expect(story).toContainText('Page 2 sur');
  // Le lien ne rouvre pas l'histoire au rechargement.
  expect(page.url()).not.toContain('histoire');
  await story.getByRole('button', { name: 'Fermer' }).click();
  await expect(story).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('retour pendant l’histoire : elle se ferme, le Bilan reste ; puis l’accueil', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const now = new Date('2026-12-22T12:00:00');
  await page.clock.install({ time: now });
  await page.goto('/onboarding');
  await clickDemoAndWaitForReload(page, { ownClock: true });
  await page.getByRole('link', { name: /Ton année 2026 en mouvement/ }).click();
  const story = page.getByRole('dialog', { name: 'Ton bilan en histoire' });
  await expect(story).toBeVisible();
  await page.evaluate(() => window.history.back());
  await expect(story).toHaveCount(0);
  await expect(page).toHaveURL(/\/bilan\?periode=2026$/);
  await expect(page.getByRole('button', { name: 'Voir en histoire' })).toBeVisible();
  await page.evaluate(() => window.history.back());
  await expect(page).toHaveURL(/:3000\/$/);
});

test('dernière page : l’athlète soulève la barre, la pause l’arrête', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const errors = await openYear(page, '&histoire=1');
  const story = page.getByRole('dialog', { name: 'Ton bilan en histoire' });
  await expect(story).toBeVisible();
  const total = Number(/sur (\d+)/.exec(await story.innerText())![1]);
  for (let i = 2; i <= 3; i++) await page.keyboard.press('ArrowRight');
  // Page des mois : les barres poussent.
  await expect(page.locator('.k-story-month.is-top')).toHaveCSS('animation-name', 'k-story-grow');
  for (let i = 4; i <= total; i++) await page.keyboard.press('ArrowRight');
  await expect(story).toContainText(`Page ${total} sur ${total}`);
  await story.getByRole('button', { name: 'Mettre en pause' }).click();
  const pose = (): Promise<string | null> => page.locator('.ks-bar').getAttribute('transform');
  await page.waitForTimeout(200);
  const held = await pose();
  await page.waitForTimeout(1_500);
  expect(await pose()).toBe(held);
  expect(await barAboveHead(page)).toBe(false);
  await story.getByRole('button', { name: 'Reprendre' }).click();
  await expect.poll(() => barAboveHead(page), { timeout: 20_000 }).toBe(true);
  expect(errors).toEqual([]);
});

test('thème clair : les textes de l’histoire restent clairs sur le fond noir', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('kinetic:theme-mode', 'light'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openYear(page, '&histoire=1');
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'light');
  const story = page.getByRole('dialog', { name: 'Ton bilan en histoire' });
  const total = Number(/sur (\d+)/.exec(await story.innerText())![1]);
  for (let i = 1; i <= total; i++) {
    await expect(story).toContainText(`Page ${i} sur ${total}`);
    const dark = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.k-story-page p, .k-story-page span')]
        .filter((el) => el.offsetHeight > 0 && el.childElementCount === 0 && el.textContent)
        .filter((el) => {
          const [r = 0, g = 0, b = 0, a = 1] = getComputedStyle(el)
            .color.match(/[\d.]+/g)!
            .map(Number);
          return (0.2126 * r + 0.7152 * g + 0.0722 * b) * a < 120;
        })
        .map((el) => el.textContent),
    );
    expect(dark, `page ${i}`).toEqual([]);
    await page.keyboard.press('ArrowRight');
  }
});
