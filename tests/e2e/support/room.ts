/** Un texte se lit-il en entier ? Petit écran, texte « Très grand ». Résultats en pixels ; 0 : oui. */
import type { Locator, Page } from '@playwright/test';

/**
 * Largeur que demande `text` dans un champ, et celle qu'il y trouve. Mesuré sur la boîte du champ,
 * moins ses marges et bordures : `clientWidth` les compte ou non selon le navigateur.
 */
const widths = (field: Locator, text: string, part?: '::placeholder') =>
  field.evaluate(
    (el, { sample, part }) => {
      const st = getComputedStyle(el, part);
      const copy = document.createElement('span');
      copy.style.cssText = 'position:absolute;white-space:nowrap;visibility:hidden';
      // Un à un : `font` est vide dès que les chiffres sont de même largeur (tabular-nums).
      const { fontFamily, fontSize, fontWeight, fontStyle, fontVariantNumeric, letterSpacing } = st;
      const font = { fontFamily, fontSize, fontWeight, fontStyle };
      Object.assign(copy.style, font, { fontVariantNumeric, letterSpacing });
      copy.textContent = sample;
      document.body.append(copy);
      const need = copy.getBoundingClientRect().width;
      copy.remove();
      const box = getComputedStyle(el);
      const edges = [box.paddingLeft, box.paddingRight, box.borderLeftWidth, box.borderRightWidth];
      const room = edges.reduce((w, e) => w - parseFloat(e), el.getBoundingClientRect().width);
      return { need, room };
    },
    { sample: text, part },
  );

/** Pixels qui manquent pour lire `text`, saisi ou en indication (`::placeholder`, souvent plus petite). */
export async function missingRoom(
  field: Locator,
  text: string,
  part?: '::placeholder',
): Promise<number> {
  const { need, room } = await widths(field, text, part);
  return Math.max(0, Math.round(need - room));
}

/** Part du champ que prend `text` : au-delà de 97 %, un vieux Safari le coupe déjà (« 102,5 » → « 10… »). */
export async function share(field: Locator, text: string): Promise<number> {
  const { need, room } = await widths(field, text);
  return need / room;
}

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

/** Le texte dessiné (qui peut dépasser de sa boîte) recouvre-t-il cet élément ? */
export async function covers(text: Locator, other: Locator): Promise<boolean> {
  const target = await other.boundingBox();
  if (!target) throw new Error('élément absent de l’écran');
  return text.evaluate((node, box) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    const x = Math.min(r.right, box.x + box.width) - Math.max(r.left, box.x);
    const y = Math.min(r.bottom, box.y + box.height) - Math.max(r.top, box.y);
    return x > 1 && y > 1;
  }, target);
}

/**
 * Boutons et champs de la feuille ouverte que les messages brefs cachent, même en partie. Mesuré
 * une fois la feuille et eux à leur place : pendant qu'elle monte, rien n'est encore caché.
 */
export const underMessage = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    // L'app range le message avant de dessiner la feuille : mesuré plus tôt (navigateur chargé,
    // aucune image depuis une demi-seconde), il était encore à une place que personne ne voit.
    await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
    const box = (el: Element): DOMRect => el.getBoundingClientRect();
    const stack = document.querySelector('.k-toast-stack')!;
    const sheet = [...document.querySelectorAll('.k-sheet')].find((s) => box(s).height > 0)!;
    const moving = [stack, sheet]
      .flatMap((el) => el.getAnimations({ subtree: true }))
      .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity);
    await Promise.allSettled(moving.map((a) => a.finished));
    const messages = [...stack.querySelectorAll('.k-toast')].map(box).filter((m) => m.height > 0);
    if (messages.length === 0) throw new Error('aucun message affiché');
    return [...sheet.querySelectorAll('button, a, input, select, textarea, label')].flatMap(
      (el) => {
        const [r, s] = [box(el), box(sheet)];
        const hidden = messages.some((m) => {
          const width = Math.min(r.right, m.right) - Math.max(r.left, m.left);
          const height = Math.min(r.bottom, s.bottom, m.bottom) - Math.max(r.top, s.top, m.top);
          return width > 1 && height > 1;
        });
        return hidden ? [(el.ariaLabel ?? el.textContent ?? '').trim()] : [];
      },
    );
  });
