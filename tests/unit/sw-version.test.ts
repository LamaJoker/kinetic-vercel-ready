/**
 * Service worker : la copie hors ligne est toujours celle d'UNE version entière. Une visite
 * suffit pour tout ouvrir sans réseau ; une mise à jour qui s'arrête en route ne casse rien.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { injectSwTokens, staticUrls } from '../../apps/web/vite.config';
import { FakeCache, SW_SRC, bootSw } from '../support/service-worker';

const ASSETS = 'kinetic-assets-v1';
const html = (body: string) => new Response(body, { headers: { 'Content-Type': 'text/html' } });

/** Site publié sur Vercel : une adresse inconnue renvoie la page de l'app (200, HTML). */
function site(version: string, files: string[]) {
  const list = `/static/kinetic-${version}.json`;
  const urls = [`/static/main-${version}.js`, ...files];
  const page = `<!doctype html><script type="module" src="/static/main-${version}.js"></script>`;
  const asked: string[] = [];
  return {
    asked,
    page,
    src: injectSwTokens(SW_SRC, `kinetic-${version}`, [], list),
    async fetch(path: string): Promise<Response> {
      asked.push(path);
      if (path === list) return new Response(JSON.stringify(urls));
      if (urls.includes(path)) return new Response(`code ${path}`);
      if (/^\/(manifest|foods|exercises|exercise-cues|compat|favicon|icons\/)/.test(path)) {
        return new Response(`donnée ${path} ${version}`);
      }
      return html(page);
    },
  };
}

const offline = async (): Promise<Response> => {
  throw new TypeError('Failed to fetch');
};

/** Réseau qu'on peut changer en cours de route. */
function network(first: (path: string) => Promise<Response>) {
  const net = { now: first, fetch: (path: string) => net.now(path) };
  return net;
}

const V1 = site('v1', ['/static/chunks/commun.js', '/static/chunks/seance-1.js']);
const V2 = site('v2', ['/static/chunks/commun.js', '/static/chunks/seance-2.js']);

async function installed(from = V1) {
  const net = network(from.fetch);
  const sw = bootSw(from.src, net.fetch);
  await sw.install();
  await sw.activate();
  return { net, sw };
}

afterEach(() => vi.useRealTimers());

describe('hors ligne après une seule visite', () => {
  it('toute la version est là, même ce que la visite n’a pas ouvert', async () => {
    const { net, sw } = await installed();
    net.now = offline;
    expect(await (await sw.request('/seances', 'navigate'))!.text()).toBe(V1.page);
    for (const path of ['/static/main-v1.js', '/static/chunks/seance-1.js', '/foods.fr.json']) {
      expect((await sw.request(path))!.status, path).toBe(200);
    }
  });

  it('liste du build : tous les fichiers de /static/, dossiers exclus', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kinetic-static-'));
    mkdirSync(join(dir, 'static/chunks'), { recursive: true });
    writeFileSync(join(dir, 'static/main-a.js'), '');
    writeFileSync(join(dir, 'static/chunks/page-b.js'), '');
    expect(staticUrls(dir)).toEqual(['/static/chunks/page-b.js', '/static/main-a.js']);
  });
});

describe('mise à jour', () => {
  it('interrompue : l’ancienne version reste entière, la suite reprend où elle s’est arrêtée', async () => {
    const { net, sw } = await installed();
    let cut = true;
    const update = async (path: string) => {
      if (cut && path === '/static/chunks/seance-2.js') throw new TypeError('coupure');
      return V2.fetch(path);
    };
    const next = bootSw(V2.src, update, sw.caches);
    await expect(next.install()).rejects.toThrow('coupure');
    expect(next.ready()).toBe(false);

    net.now = offline;
    expect(await (await sw.request('/', 'navigate'))!.text()).toBe(V1.page);
    expect((await sw.request('/static/chunks/seance-1.js'))!.status).toBe(200);

    cut = false;
    V2.asked.length = 0;
    const retry = bootSw(V2.src, update, sw.caches);
    await retry.install();
    expect(retry.ready()).toBe(true);
    expect(V2.asked).toContain('/static/chunks/seance-2.js');
    expect(V2.asked).not.toContain('/static/main-v2.js'); // déjà copié à l'essai précédent
    expect(V2.asked).not.toContain('/static/chunks/commun.js'); // inchangé depuis la v1
  });

  it('copies illisibles d’une installation coupée (WebKit) : la suivante les remplace', async () => {
    const net = network(async (path) => {
      if (path === '/static/chunks/seance-1.js') throw new TypeError('coupure');
      return V1.fetch(path);
    });
    const first = bootSw(V1.src, net.fetch);
    await expect(first.install()).rejects.toThrow('coupure');
    first.caches.forEach((cache) => cache.lose());

    net.now = V1.fetch;
    const sw = bootSw(V1.src, net.fetch, first.caches);
    await sw.install();
    net.now = offline;
    for (const path of ['/static/main-v1.js', '/static/chunks/commun.js', '/foods.fr.json']) {
      expect((await sw.request(path))!.status, path).toBe(200);
    }
  });

  it('nouvelle page vue en ligne : la copie hors ligne reste celle dont on a les fichiers', async () => {
    const { net, sw } = await installed();
    net.now = V2.fetch;
    expect(await (await sw.request('/', 'navigate'))!.text()).toBe(V2.page);
    net.now = offline;
    expect(await (await sw.request('/', 'navigate'))!.text()).toBe(V1.page);
  });

  it('publication pendant l’installation : page et fichiers de deux versions refusés', async () => {
    const mixed = bootSw(V1.src, (path) => (path === '/' ? V2.fetch(path) : V1.fetch(path)));
    await expect(mixed.install()).rejects.toThrow('/static/main-v2.js absent de kinetic-v1');
    expect(mixed.ready()).toBe(false);
  });

  it('page de repli HTML à la place d’un fichier : installation refusée', async () => {
    const broken = bootSw(V1.src, (path) =>
      path === '/foods.fr.json' ? V1.fetch('/inconnu') : V1.fetch(path),
    );
    await expect(broken.install()).rejects.toThrow('/foods.fr.json');
  });

  it('ménage : jamais un fichier de la version active, 200 anciens gardés pour un onglet ouvert', async () => {
    const caches = new Map([[ASSETS, new FakeCache()]]);
    const assets = caches.get(ASSETS)!;
    // Police inchangée depuis la toute première version : la plus vieille entrée du cache.
    await assets.put('/static/chunks/commun.js', new Response('commun'));
    for (let i = 0; i < 300; i++) await assets.put(`/static/vieux-${i}.js`, new Response('x'));
    const sw = bootSw(V1.src, V1.fetch, caches);
    await sw.install();
    await sw.activate();
    const kept = [...assets.store.keys()];
    expect(kept).toEqual(
      expect.arrayContaining([
        '/static/main-v1.js',
        '/static/chunks/commun.js',
        '/static/chunks/seance-1.js',
      ]),
    );
    expect(kept.filter((k) => k.includes('vieux'))).toHaveLength(200);
    expect(kept).toContain('/static/vieux-299.js');
  });
});

describe('réseau capricieux', () => {
  it('connecté sans Internet : la copie locale s’ouvre au bout de 3 s', async () => {
    const { net, sw } = await installed();
    vi.useFakeTimers();
    net.now = () => new Promise<Response>(() => {});
    let shown = '';
    void sw.request('/seances', 'navigate').then(async (r) => (shown = await (await r!).text()));
    await vi.advanceTimersByTimeAsync(2900);
    expect(shown).toBe('');
    await vi.advanceTimersByTimeAsync(200);
    expect(shown).toBe(V1.page);
  });

  it('serveur en erreur : la copie locale', async () => {
    const { net, sw } = await installed();
    net.now = async () => new Response('panne', { status: 500 });
    expect(await (await sw.request('/', 'navigate'))!.text()).toBe(V1.page);
  });

  it('redirection du site (/seances/ → /seances) : laissée au navigateur', async () => {
    const { net, sw } = await installed();
    const redirect = { ok: false, status: 0, type: 'opaqueredirect' } as Response;
    net.now = async () => redirect;
    expect(await (await sw.request('/seances/', 'navigate'))!).toBe(redirect);
  });

  it('fichier disparu remplacé par la page de l’app : jamais gardé', async () => {
    const { sw } = await installed();
    await (await sw.request('/static/chunks/disparu.js'))!.text();
    expect([...sw.caches.get(ASSETS)!.store.keys()]).not.toContain('/static/chunks/disparu.js');
  });

  it('adresse étrangère à la version (photo de l’app installée…) : ni servie ni copiée', async () => {
    const { sw } = await installed();
    expect(await sw.request('/_capacitor_file_/photo.jpg')).toBeNull();
  });
});
