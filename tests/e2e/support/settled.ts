/**
 * tests/e2e/support/settled.ts — page complète, avant de la mesurer.
 *
 * `aria-busy="false"` dit que le routeur a posé la page, pas que ses données sont lues. Entre les
 * deux, une page presque vide n'a ni texte pâle, ni mot coupé, ni bouton caché : l'essai passait
 * sans l'avoir regardée (Succès, machine lente : 7 textes au lieu de 100).
 *
 * La démo fige la date (`page.clock`), et cette horloge joue aussi les images : les blocs qu'Alpine
 * montre et cache ensemble y changent l'un après l'autre. Mesurée à cet instant, Progression avait
 * sa liste d'objectifs et le cadre d'attente l'un sous l'autre (288 px de trop), ce que l'app,
 * elle, ne montre jamais : tout change sur la même image.
 */
import { expect, type Page } from '@playwright/test';

/** Ce que montre la page, ou rien tant qu'elle charge (squelette, `k-wait`). */
const shown = async (): Promise<string> => {
  await document.fonts.ready;
  for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
  const outlet = document.getElementById('app-outlet')!;
  const loading = [...outlet.querySelectorAll('.k-wait, .k-skeleton')];
  if (outlet.getAttribute('aria-busy') !== 'false') return '';
  if (loading.some((el) => el.getClientRects().length > 0)) return '';
  const height = document.documentElement.scrollHeight;
  return `${outlet.innerText}\n${outlet.querySelectorAll('*').length} éléments, ${height} px`;
};

/** Données lues, puis plus rien qui change pendant une demi-seconde. */
export async function settled(page: Page): Promise<void> {
  let last = '';
  await expect(async () => {
    const before = last;
    last = await page.evaluate(shown);
    expect(last, 'page encore en chargement').not.toBe('');
    expect(last, 'page qui change encore').toBe(before);
  }).toPass({ intervals: [500], timeout: 20_000 });
}
