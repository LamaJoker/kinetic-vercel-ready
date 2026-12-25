/**
 * tests/e2e/support/recorder.ts — téléphone lent, et ce qu'on y voit : lectures ralenties à la
 * demande, textes relevés à chaque image peinte.
 */
import { expect, type Page } from '@playwright/test';

interface Recorder {
  /** Attente ajoutée à chaque lecture du téléphone (ms). */
  readDelay: number;
  /** Lectures retenues, le temps qu'une image soit peinte sans elles. */
  held: boolean;
  /** Clé dont la lecture n'aboutit pas. */
  stuckKey: string;
  /** Textes vus à l'écran depuis l'ouverture. */
  seen: Set<string>;
  now: () => string[];
}
export type Recorded = Window & { recorder: Recorder };

/** Lectures ralenties à la demande, et relevé de ce qui est peint, image par image. */
export async function record(page: Page, readDelay = 0): Promise<void> {
  await page.addInitScript((readDelay) => {
    const recorder: Recorder = {
      readDelay,
      held: false,
      stuckKey: '',
      seen: new Set(),
      now: () => {
        const shown = new Map<Element, boolean>();
        /** À l'écran : ni masqué, ni transparent (lui ou un bloc qui le contient). */
        const visible = (el: Element | null): boolean => {
          if (!el || el.id === 'app-outlet') return true;
          let is = shown.get(el);
          if (is === undefined) {
            is = getComputedStyle(el).opacity !== '0' && visible(el.parentElement);
            shown.set(el, is);
          }
          return is;
        };
        const outlet = document.getElementById('app-outlet');
        const texts: string[] = [];
        if (!outlet) return texts;
        const nodes = document.createTreeWalker(outlet, NodeFilter.SHOW_TEXT);
        while (nodes.nextNode()) {
          const text = nodes.currentNode.textContent!.replace(/\s+/g, ' ').trim();
          const el = nodes.currentNode.parentElement!;
          if (text && el.getClientRects().length && visible(el)) texts.push(text);
        }
        return texts;
      },
    };
    (window as unknown as Recorded).recorder = recorder;
    // Après l'image, pas avant : un texte remplacé juste avant d'être peint n'a jamais été vu.
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => recorder.now().forEach((text) => recorder.seen.add(text));
    const look = (): void => {
      port2.postMessage(0);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);

    const read = IDBObjectStore.prototype.get;
    const keys = new WeakMap<IDBRequest, unknown>();
    IDBObjectStore.prototype.get = function (key) {
      const request = read.call(this, key);
      // Pas dans une écriture : elle serait close avant la réponse.
      if (this.transaction.mode === 'readonly') keys.set(request, key);
      return request;
    };
    const event = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess')!;
    Object.defineProperty(IDBRequest.prototype, 'onsuccess', {
      ...event,
      set(this: IDBRequest, run: (e: Event) => void) {
        event.set!.call(this, (e: Event) => {
          const key = keys.get(this);
          if (recorder.stuckKey && key === recorder.stuckKey) return;
          if (key === undefined || !(recorder.readDelay || recorder.held)) {
            run.call(this, e);
            return;
          }
          const answer = (): void => {
            if (recorder.held) setTimeout(answer, 10);
            else run.call(this, e);
          };
          setTimeout(answer, recorder.readDelay);
        });
      },
    });
  }, readDelay);
}

/** Suit un lien vers `path`, sans recharger l'app ; rend la main une fois la page remplacée. */
export async function follow(page: Page, path: string): Promise<void> {
  await page.evaluate((path) => {
    document.querySelector('#app-outlet > *')!.id = 'left-page';
    const link = document.createElement('a');
    link.href = path;
    document.body.append(link);
    link.click();
    link.remove();
  }, path);
  await expect(page.locator('#left-page')).toHaveCount(0);
}

/**
 * Page posée : plus rien ne change pendant une demi-seconde, d'une image peinte à l'autre. Sur une
 * machine chargée, le Safari de Playwright reste parfois plus d'une seconde sans peindre : la page
 * n'y change pas, mais elle n'a pas encore sa hauteur.
 */
export async function still(page: Page): Promise<void> {
  await expect(page.locator('#app-outlet [x-data]')).not.toHaveCount(0); // pas une adresse inconnue
  await expect(page.locator('#app-outlet > .k-wait')).toHaveCount(0);
  let last = '';
  await expect(async () => {
    const before = last;
    last = await page.evaluate(async () => {
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      const { recorder } = window as unknown as Recorded;
      return [...recorder.now(), document.documentElement.scrollHeight].join('|');
    });
    expect(last).toBe(before);
  }).toPass({ intervals: [500], timeout: 15_000 });
}
