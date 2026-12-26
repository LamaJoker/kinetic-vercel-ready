/** Un texte se lit-il en entier ? Petit écran, texte « Très grand ». Résultats en pixels ; 0 : oui. */
import type { Locator } from '@playwright/test';

/**
 * Pixels qui manquent pour lire `text` dans un champ. Mesuré sur la boîte du champ, moins ses
 * marges et bordures : `clientWidth` les compte ou non selon le navigateur.
 */
export const missingRoom = (field: Locator, text: string): Promise<number> =>
  field.evaluate((el, sample) => {
    const st = getComputedStyle(el);
    const copy = document.createElement('span');
    copy.style.cssText = `position:absolute;white-space:nowrap;visibility:hidden;font:${st.font};font-variant-numeric:${st.fontVariantNumeric};letter-spacing:${st.letterSpacing}`;
    copy.textContent = sample;
    document.body.append(copy);
    const need = copy.getBoundingClientRect().width;
    copy.remove();
    const edges = [st.paddingLeft, st.paddingRight, st.borderLeftWidth, st.borderRightWidth];
    const room = edges.reduce((w, e) => w - parseFloat(e), el.getBoundingClientRect().width);
    return Math.max(0, Math.round(need - room));
  }, text);

/** Pixels dont le texte d'un bouton sort de son cadre (trois lignes là où deux tiennent). */
export const textSpill = (button: Locator): Promise<number> =>
  button.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const out = [
      box.top - text.top,
      text.bottom - box.bottom,
      box.left - text.left,
      text.right - box.right,
    ];
    return Math.max(0, Math.round(Math.max(...out)));
  });
