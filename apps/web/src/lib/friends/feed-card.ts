/**
 * Carte « Fil des amis » de l'accueil (dashboard.html) : les 3 derniers éléments du fil
 * (séances et records des amis), lien « Tout voir » vers /amis. Chargée à la demande
 * (lib/lazy-component.ts, lot « lib-friends ») et seulement avec un compte connecté et le
 * réseau ; masquée sans un mot (pas d'ami, fil vide, erreur) : jamais d'erreur sur l'accueil.
 */
import { friendsRemote } from './client';
import { feedCardLines, type FeedCardInput, type FeedCardLine } from './feed';

/** Lecture gardée 60 s : revenir sur l'accueil ne relance pas les appels. */
const CACHE_MS = 60_000;
let cache: { at: number; user: string; lines: Promise<FeedCardLine[]> } | null = null;

export function _resetFeedCardCacheForTesting(): void {
  cache = null;
}

function defaultInput(): FeedCardInput {
  return {
    remote: friendsRemote(),
    online: typeof navigator === 'undefined' || navigator.onLine !== false,
    now: new Date(),
  };
}

export function friendsFeedCard(input: () => FeedCardInput = defaultInput) {
  return {
    lines: [] as FeedCardLine[],

    async init(): Promise<void> {
      const now = Date.now();
      const read = input();
      const user = read.remote?.userId ?? '';
      if (!cache || cache.user !== user || now - cache.at > CACHE_MS) {
        const lines = feedCardLines(read);
        cache = { at: now, user, lines };
        // Rien à montrer (hors ligne, erreur…) : réessayé au prochain passage.
        void lines.then((l) => {
          if (l.length === 0 && cache?.lines === lines) cache = null;
        });
      }
      this.lines = await cache.lines;
    },
  };
}
