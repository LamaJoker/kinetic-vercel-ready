// apps/web/public/sw.js
// Service Worker Kinetic — offline-first PWA avec SPA routing.
//
// Tout ou rien : une version ne s'active que complète (page, données et TOUS ses fichiers
// /static/). La copie hors ligne est donc toujours celle d'une seule version entière, même
// quand une mise à jour s'arrête en route.

// __SW_BUILD__ is replaced at build time by the Vite injectSwVersion plugin
// with a unique timestamp, guaranteeing a new cache name on every deployment.
const VERSION       = '__SW_BUILD__';
const STATIC_CACHE  = `${VERSION}-static`;
// Assets hashés (/static/*) : noms uniques et immuables → cache PARTAGÉ entre
// versions. Un onglet encore ouvert sur l'ancienne version peut ainsi toujours
// charger ses chunks après un déploiement (sinon : 404 → index.html → erreur MIME),
// et une mise à jour ne télécharge que les fichiers qui ont changé.
const ASSETS_CACHE  = 'kinetic-assets-v1';
// Fichiers d'anciennes versions gardés pour ces onglets (une version : ~180 fichiers).
const OLD_ASSETS_KEPT = 200;
// Adresse de la liste (JSON) des fichiers /static/ de cette version, écrite au build.
const FILE_LIST = '__SW_FILES__';
// Schémas (/exercises/*.svg) : cache PERSISTANT entre versions (pas vidé à l'activation)
// pour qu'ils marchent hors ligne même juste après une mise à jour. Ceux de la page Mobilité
// sont précachés à l'installation (~30 petits SVG) ; les autres, qui ne remplacent la 3D des
// fiches d'exercice que sur un appareil sans elle, au premier affichage. Rafraîchis ensuite
// en arrière-plan (stale-while-revalidate).
const EXERCISES_CACHE = 'kinetic-exercises-v1';
// __SW_EXERCISES__ : noms séparés par des virgules, injectés au build (vite.config.ts).
const EXERCISE_LIST = '__SW_EXERCISES__';
const EXERCISE_URLS = EXERCISE_LIST.startsWith('__')
  ? []
  : EXERCISE_LIST.split(',').filter(Boolean).map((n) => `/exercises/${n}.svg`);

// Page et fichiers sans empreinte dans leur nom : une copie par version (STATIC_CACHE).
const SHELL_URLS = [
  '/',
  '/manifest.json',
  '/compat.js',
  '/favicon.svg',
  '/icons/icon-96.png',
  '/icons/icon-192.png',
  // Fiches d'exercice, recherche d'aliments, catalogue : hors ligne dès la première fois.
  '/exercise-cues.fr.json',
  '/foods.fr.json',
  '/exercises.v1.json',
];

// Réseau muet (« connecté sans Internet », signal très faible) : au-delà, copie locale.
const NAVIGATION_WAIT_MS = 3000;

// ─── Install ────────────────────────────────────────────────
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(STATIC_CACHE);
      await each(SHELL_URLS, async (url) => save(shell, url, await download(url, 'no-cache')));
      const files = await downloadList();
      // Page d'un autre déploiement que ce sw.js (publié entre-temps) : incomplète hors ligne.
      const html = await (await shell.match('/')).text();
      const foreign = (html.match(/\/static\/[^"]+/g) || []).find((f) => !files.includes(f));
      if (foreign) throw new Error(`[SW] ${foreign} absent de ${VERSION}`);
      // Déjà là (version précédente, installation interrompue) : pas retéléchargé.
      const assets = await caches.open(ASSETS_CACHE);
      await each(files, async (url) => {
        if (!(await assets.match(url))) await save(assets, url, await download(url));
      });
      // Schémas : nouvelle copie à chaque version (non bloquant si l'un manque).
      const exercises = await caches.open(EXERCISES_CACHE);
      await each(EXERCISE_URLS, async (url) => {
        try {
          await save(exercises, url, await download(url, 'no-cache'));
        } catch {
          /* mis en cache au premier usage */
        }
      });
      await self.skipWaiting();
    })(),
  );
});

/** Six téléchargements à la fois ; s'arrête à la première erreur. */
async function each(items, task) {
  const queue = [...items];
  const worker = async () => {
    while (queue.length) await task(queue.shift());
  };
  await Promise.all([1, 2, 3, 4, 5, 6].map(worker));
}

async function download(url, cache = 'default') {
  const resp = await fetch(url, { cache });
  if (url === '/' ? resp.ok : isFile(resp)) return resp;
  throw new Error(`[SW] ${url} : ${resp.status}`);
}

/**
 * Écrit une copie. Sous WebKit, celle d'une installation coupée reste illisible, même
 * réécrite : on l'efface d'abord, sinon la mise à jour suivante échoue ou se croit complète.
 */
async function save(cache, req, resp) {
  if (!(await cache.match(req))) await cache.delete(req);
  await cache.put(req, resp);
}

/** Liste des fichiers /static/ de la version, gardée avec elle pour l'activation. */
async function downloadList() {
  if (FILE_LIST.startsWith('__')) return [];
  const shell = await caches.open(STATIC_CACHE);
  await save(shell, FILE_LIST, await download(FILE_LIST));
  return versionFiles();
}

async function versionFiles() {
  const list = await (await caches.open(STATIC_CACHE)).match(FILE_LIST);
  return list ? list.json() : [];
}

// ─── Activate ───────────────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const kept = [STATIC_CACHE, ASSETS_CACHE, EXERCISES_CACHE];
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => !kept.includes(k)).map((k) => caches.delete(k)));
      await dropOldAssets();
      await self.clients.claim();
    })(),
  );
});

/** Retire les plus vieux fichiers d'anciennes versions, jamais ceux de la version active. */
async function dropOldAssets() {
  try {
    const own = await versionFiles();
    const cache = await caches.open(ASSETS_CACHE);
    const old = (await cache.keys()).filter((r) => !own.includes(new URL(r.url).pathname));
    const excess = old.slice(0, Math.max(0, old.length - OLD_ASSETS_KEPT));
    await Promise.all(excess.map((r) => cache.delete(r)));
  } catch {
    /* noop */
  }
}

// ─── Fetch — routing par type ───────────────────────────────
self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Non-GET → passthrough
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Ignore cross-origin (Supabase, analytics, etc.) → passthrough
  if (url.origin !== self.location.origin) return;

  // Navigations (SPA) → page du réseau, ou copie locale : le routeur prend le relais.
  if (req.mode === 'navigate') {
    event.respondWith(handleNavigation(req));
    return;
  }

  // Schémas d'exercices → cache persistant, stale-while-revalidate
  if (url.pathname.startsWith('/exercises/') && url.pathname.endsWith('.svg')) {
    event.respondWith(exerciseSvg(req));
    return;
  }

  // Fichiers de la version (hashés, ou copiés avec elle) → cache first
  if (url.pathname.startsWith('/static/')) {
    event.respondWith(cacheFirst(req, ASSETS_CACHE));
  } else if (SHELL_URLS.includes(url.pathname)) {
    event.respondWith(cacheFirst(req, STATIC_CACHE));
  }
  // Le reste (icônes de l'écran d'accueil…) : réseau, sans copie.
});

// ─── Stratégies ─────────────────────────────────────────────

/**
 * Le réseau d'abord : en ligne, la dernière version publiée. La copie locale n'est jamais
 * remplacée ici : seule l'installation l'écrit, avec tous les fichiers dont elle a besoin.
 */
async function handleNavigation(req) {
  const page = await (await caches.open(STATIC_CACHE)).match('/');
  if (!page) return fetch(req);
  const network = fetch(req).then(
    // Redirection (/seances/ → /seances) : au navigateur de la suivre.
    (resp) => (resp.ok || resp.type === 'opaqueredirect' ? resp : page),
    () => page,
  );
  const late = new Promise((done) => setTimeout(done, NAVIGATION_WAIT_MS, page));
  return Promise.race([network, late]);
}

async function cacheFirst(req, cacheName) {
  const cached = await caches.match(req, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const resp = await fetch(req);
    if (isFile(resp)) {
      const copy = resp.clone();
      caches.open(cacheName).then((c) => save(c, req, copy)).catch(() => {});
    }
    return resp;
  } catch {
    return new Response('Offline', { status: 503 });
  }
}

/**
 * Jamais la page de repli HTML (réécriture SPA) servie à la place d'un fichier disparu :
 * elle empoisonnerait le cache.
 */
function isFile(resp) {
  return resp.ok && !(resp.headers.get('content-type') || '').includes('text/html');
}

async function exerciseSvg(req) {
  const cache = await caches.open(EXERCISES_CACHE);
  // ignoreSearch : « ?v=… » éventuel ne doit pas rater la copie hors ligne.
  const cached = await cache.match(req, { ignoreSearch: true });
  const network = fetch(req)
    .then((resp) => {
      if (isFile(resp)) save(cache, req, resp.clone()).catch(() => {});
      return resp;
    })
    .catch(() => null);
  if (cached) return cached;
  return (await network) || new Response('Offline', { status: 503 });
}

// ─── Background sync (optionnel) ────────────────────────────
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-storage') {
    event.waitUntil(
      (async () => {
        const clients = await self.clients.matchAll();
        clients.forEach((c) => c.postMessage({ type: 'SYNC_REQUESTED' }));
      })(),
    );
  }
});

// ─── Push notifications ─────────────────────────────────────
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data?.json() ?? {}; } catch { /* noop */ }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Kinetic', {
      body:  data.body  || "Ta routine t'attend !",
      icon:  '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag:   data.tag   || 'kinetic-reminder',
      data:  { url: data.url || '/' },
      actions: [
        { action: 'open',    title: 'Ouvrir' },
        { action: 'dismiss', title: 'Plus tard' },
      ],
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;
  event.waitUntil(self.clients.openWindow(event.notification.data?.url || '/'));
});
