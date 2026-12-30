/**
 * tests/e2e/page-names.spec.ts — chaque nom lu par une page existe dans ses données, et aucun
 * emoji n'y reste écrit en texte (chaque téléphone a les siens ; l'app dessine : emoji-art.spec.ts).
 *
 * Les gabarits sont du texte : ni TypeScript ni le navigateur ne signalent un nom mal écrit, la
 * page laisse juste un vide. Les pages d'un compte connecté : friends-connected.spec.ts.
 */
import { test, expect, type Page } from '@playwright/test';
import { clickDemoAndWaitForReload } from './support/demo';
import { writtenEmojis } from './support/emoji';
import { namesRead } from './support/names';
import { settled } from './support/settled';

const BASE = 'http://localhost:3000';
/** Page, et ce qu'elle lit au moins : une page restée vide ne prouverait rien. */
const SCREENS: [path: string, least: number][][] = [
  [
    ['/', 90],
    ['/seances', 900],
    ['/program', 150],
    ['/programs', 15],
    ['/modele', 250],
    ['/exercices', 70],
    ['/minuteurs', 10],
    ['/plates', 15],
  ],
  [
    ['/nutrition', 200],
    ['/nutrition-historique', 300],
    ['/bodyweight', 80],
    ['/mensurations', 500],
    ['/photos', 30],
    ['/profile', 70],
    ['/profile?vue=reglages', 40],
    ['/glossaire', 90],
  ],
  [
    ['/vitalite', 90],
    ['/mobilite', 250],
    ['/progression', 700],
    ['/records', 50],
    ['/achievements', 800],
    ['/bilan', 15],
    ['/explorer', 80],
    ['/outils', 300],
    ['/amis', 35],
  ],
];

test.skip(({ isMobile, browserName }) => !isMobile || browserName !== 'chromium', 'mêmes gabarits');
test.describe.configure({ timeout: 90_000 });

async function openDemo(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${BASE}/onboarding`);
  await clickDemoAndWaitForReload(page);
}

for (const screens of SCREENS) {
  test(`aucun nom sans valeur : ${screens.map(([path]) => path).join(' ')}`, async ({ page }) => {
    await openDemo(page);
    for (const [path, least] of screens) {
      await page.goto(BASE + path);
      await settled(page);
      // Tout ce qui se déplie : son contenu n'est lu qu'une fois ouvert.
      const folded = page.locator('#app-outlet button[aria-expanded="false"]');
      for (const button of await folded.filter({ visible: true }).all())
        await button.click({ timeout: 1000 }).catch(() => {}); // refermé ou remplacé par le précédent
      await settled(page);
      const { read, missing } = await namesRead(page);
      expect(missing, path).toEqual([]);
      expect(read, `${path} : noms lus`).toBeGreaterThanOrEqual(least);
      expect(await writtenEmojis(page), `${path} : emojis en texte`).toEqual([]);
    }
  });
}

test('le contrôle voit un nom mal écrit, et un emoji en texte', async ({ page }) => {
  await openDemo(page);
  await page.goto(`${BASE}/records`);
  await settled(page);
  expect((await namesRead(page)).missing).toEqual([]);
  await page
    .locator('#app-outlet [x-text="r.exerciseName"]')
    .first()
    .evaluate((el) => el.setAttribute('x-text', 'r.exercice'));
  expect((await namesRead(page)).missing).toEqual(['r.exercice : « exercice » (x-text)']);

  expect(await writtenEmojis(page)).toEqual([]);
  await page
    .locator('h1')
    .first()
    .evaluate((el) => el.append(' 🏆'));
  expect(await writtenEmojis(page)).toEqual(['🏆']);
});
