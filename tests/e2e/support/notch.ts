/**
 * iPhone à encoche : les navigateurs d'essai laissent `env(safe-area-inset-*)` à 0. Ces marges sont
 * remplacées par de vraies valeurs dans toutes les règles (feuilles de style et attributs `style`),
 * pour éprouver ce qui se pose en haut ou en bas de l'écran à sa place réelle.
 */
import type { Page } from '@playwright/test';

/** iPhone 14, app installée ou site sur l'écran d'accueil. */
const IPHONE = { top: 47, bottom: 34 } as const;

/** À refaire après chaque chargement de page. `sides` : les marges simulées, les deux par défaut. */
export async function simulateNotch(
  page: Page,
  sides: ReadonlyArray<keyof typeof IPHONE> = ['top', 'bottom'],
): Promise<void> {
  await page.evaluate(
    (margins) => {
      const real = (css: string): string =>
        margins.reduce(
          (text, [side, px]) => text.replaceAll(`env(safe-area-inset-${side})`, `${px}px`),
          css,
        );
      let css = '';
      for (const sheet of [...document.styleSheets]) {
        let rules: CSSRuleList;
        try {
          rules = sheet.cssRules;
        } catch {
          continue;
        }
        for (const { cssText } of [...rules]) if (real(cssText) !== cssText) css += real(cssText);
      }
      const style = document.createElement('style');
      style.dataset['safeArea'] = 'iphone';
      style.textContent = css;
      document.head.append(style);
      for (const el of document.querySelectorAll('[style*="safe-area-inset-"]'))
        el.setAttribute('style', real(el.getAttribute('style') ?? ''));
    },
    sides.map((side) => [side, IPHONE[side]] as const),
  );
}
