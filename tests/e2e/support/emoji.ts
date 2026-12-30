/** Emojis dessinés par l'app (`x-emoji`) : reconnaître un dessin, trouver ceux restés en texte. */
import type { Locator, Page } from '@playwright/test';
import { emojiDrawing } from '../../../apps/web/src/lib/emoji/drawing';
import { EMOJI_ART } from '../../../apps/web/src/lib/emoji/emoji-art';

const paths = (svg: string): string => [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]).join();
const BY_DRAWING = new Map(Object.keys(EMOJI_ART).map((e) => [paths(emojiDrawing(e)), e]));

/** L'emoji dont `place` montre le dessin ; '' : aucun dessin, ou un autre que ceux de l'app. */
export async function drawnEmoji(place: Locator): Promise<string> {
  const shown = await place.evaluate((el) =>
    [...el.querySelectorAll('path')].map((p) => p.getAttribute('d')).join(),
  );
  return BY_DRAWING.get(shown) ?? '';
}

/** Emojis que le téléphone dessinerait lui-même, chacun à sa façon : le texte qui en contient. */
export const writtenEmojis = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    while (texts.nextNode()) {
      const { data, parentElement } = texts.currentNode as Text;
      if (parentElement?.closest('script, style')) continue;
      if (/\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/u.test(data))
        found.push(data.trim().slice(0, 60));
    }
    return found;
  });
