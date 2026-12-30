/**
 * tests/e2e/support/phone-text.ts — téléphones simulés : largeur, et texte agrandi dans les
 * réglages du téléphone (KineticTextSizePlugin.java). Sert à lire toute l'app, du petit écran au
 * plus grand texte (large-text.spec.ts, friends-connected.spec.ts).
 */
import { expect, type Page } from '@playwright/test';

/** Largeur du téléphone (px), agrandissement de son texte, taille du texte attendue (px). */
export const PHONES = [
  [320, 1, 16],
  [390, 1, 16],
  [320, 1.1, 17.5], // « Grand » : la page garde sa forme, les lignes y sont les plus serrées
  [320, 2, 20], // le plus serré : un seizième de l'écran
  [360, 1.3, 20.8], // Android courant, texte un cran au-dessus
  [411, 2, 25.7], // l'agrandissement le plus fort
] as const;

/**
 * Réglage changé pendant que l'app est ouverte (KineticTextSizePlugin.java). Avec les animations
 * réduites, la page suit d'un coup : la moindre transition retient l'ancienne taille.
 */
export const setScale = async (page: Page, scale: number): Promise<void> => {
  const moving = await page.evaluate(async (value) => {
    Object.assign(window, { KineticTextSize: { scale: () => value } });
    window.dispatchEvent(new Event('kinetic:phone-text-size'));
    const started = document.getAnimations().filter((a) => a instanceof CSSTransition).length;
    // Ce qui se mesure soi-même (ResizeObserver) s'ajuste à l'image suivante.
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    return started;
  }, scale);
  expect(moving, 'transitions lancées').toBe(0);
};
