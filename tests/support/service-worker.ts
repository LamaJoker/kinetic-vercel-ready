/** Service worker (public/sw.js) exécuté avec de faux caches et un faux réseau. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const SW_SRC = readFileSync(resolve(__dirname, '../../apps/web/public/sw.js'), 'utf8');
export const ORIGIN = 'https://k.test';

type Handler = (event: Record<string, unknown>) => void;
type Key = string | { url: string };

const href = (key: Key) => new URL(typeof key === 'string' ? key : key.url, ORIGIN);

export class FakeCache {
  store = new Map<string, Response>();
  private lost = new Set<string>();
  /** WebKit : les copies d'une installation coupée ne se relisent plus, tant qu'on ne les efface pas. */
  lose() {
    this.lost = new Set(this.store.keys());
  }
  async put(key: Key, resp: Response) {
    if (resp.bodyUsed) throw new TypeError('réponse déjà lue');
    this.store.set(href(key).pathname, resp);
  }
  async match(key: Key, opts?: { ignoreSearch?: boolean }) {
    const url = href(key);
    if (this.lost.has(url.pathname) || (url.search && !opts?.ignoreSearch)) return undefined;
    return this.store.get(url.pathname)?.clone();
  }
  async keys() {
    const paths = [...this.store.keys()].filter((path) => !this.lost.has(path));
    return paths.map((path) => ({ url: ORIGIN + path }));
  }
  async delete(key: Key) {
    this.lost.delete(href(key).pathname);
    return this.store.delete(href(key).pathname);
  }
}

/**
 * Démarre un service worker. `caches` : ceux de l'appareil, à repasser à la version suivante
 * pour jouer une mise à jour. `fetchImpl` reçoit le chemin demandé.
 */
export function bootSw(
  src: string,
  fetchImpl: (path: string) => Promise<Response>,
  caches = new Map<string, FakeCache>(),
) {
  const handlers = new Map<string, Handler>();
  let activatesNow = false;
  const cacheStorage = {
    async open(name: string) {
      if (!caches.has(name)) caches.set(name, new FakeCache());
      return caches.get(name)!;
    },
    async keys() {
      return [...caches.keys()];
    },
    async delete(name: string) {
      return caches.delete(name);
    },
    async match(req: Key, opts?: { ignoreSearch?: boolean }) {
      for (const c of caches.values()) {
        const hit = await c.match(req, opts);
        if (hit) return hit;
      }
      return undefined;
    },
  };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: Handler) => handlers.set(type, fn),
    skipWaiting: async () => {
      activatesNow = true;
    },
    clients: { claim: async () => {}, matchAll: async () => [] },
    registration: {},
  };
  new Function('self', 'caches', 'fetch', src)(self, cacheStorage, (req: Key) =>
    fetchImpl(href(req).pathname),
  );

  const run = async (type: string) => {
    let done: Promise<unknown> = Promise.resolve();
    handlers.get(type)?.({ waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
  };
  return {
    caches,
    install: () => run('install'),
    activate: () => run('activate'),
    /** L'installation est allée au bout : cette version prend la main. */
    ready: () => activatesNow,
    /** Réponse du service worker ; `null` : requête laissée au navigateur. */
    async request(path: string, mode: 'navigate' | 'no-cors' = 'no-cors') {
      let answer: Promise<Response> | null = null;
      handlers.get('fetch')?.({
        request: { method: 'GET', url: ORIGIN + path, mode },
        respondWith: (r: Promise<Response>) => (answer = r),
      });
      return answer as Promise<Response> | null;
    },
  };
}
