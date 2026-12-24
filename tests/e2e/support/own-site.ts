/**
 * Le build, servi par un serveur à soi : vraie panne, réseau muet, nouvelle version publiée.
 * `context.setOffline` ne suffit pas : sous WebKit, il coupe aussi les réponses du service
 * worker.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { extname, join, resolve } from 'node:path';

const DIST = resolve(__dirname, '../../../apps/web/dist');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
const VERSION = /kinetic-v\d+/g;
const MAIN = /main-[\w-]{8}\.js/g;

export interface OwnSite {
  url: string;
  /** Plus de réseau : connexions coupées, puis refusées. */
  stop(): void;
  /** Le réseau revient. */
  start(): void;
  /** « Connecté sans Internet » : les demandes partent, rien ne revient. */
  mute(): void;
  /** Ces fichiers répondent en erreur : l'installation qui les demande s'arrête là. */
  refuse(files: RegExp | null): void;
  /** Publie une autre version : service worker, liste et script principal changent de nom. */
  publish(): void;
  close(): Promise<void>;
}

export async function ownSite(): Promise<OwnSite> {
  const state = { stopped: false, muted: false, next: false, refused: null as RegExp | null };
  const sockets = new Set<Socket>();

  /** Contenu à une adresse ; inconnue : la page de l'app, comme sur Vercel. */
  function read(path: string): { file: string; body: Buffer | string } {
    // Deuxième version : les mêmes fichiers, sous d'autres noms.
    const known = state.next ? path.replace(/-suite(?=\.)/, '') : path;
    const missing = state.next && known === path && /\/(main-|kinetic-v)[^/]+$/.test(path);
    const found = join(DIST, known);
    const file =
      !missing && existsSync(found) && statSync(found).isFile() ? found : join(DIST, 'index.html');
    const body = readFileSync(file);
    if (!state.next || !/\.(html|json)$|sw\.js$/.test(file)) return { file, body };
    return {
      file,
      body: body
        .toString()
        .replace(VERSION, '$&-suite')
        .replace(MAIN, (name) => name.replace('.js', '-suite.js')),
    };
  }

  function answer(path: string, res: ServerResponse): void {
    if (state.muted) return;
    if (state.refused?.test(path)) {
      res.statusCode = 503;
      res.end();
      return;
    }
    const { file, body } = read(path);
    res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store'); // le cache du navigateur ne masque rien
    res.end(body);
  }

  const server = createServer((req, res) => {
    answer(new URL(req.url ?? '/', 'http://localhost').pathname, res);
  });
  server.on('connection', (socket) => {
    if (state.stopped) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((done) => server.listen(0, done));
  const cutAll = () => sockets.forEach((s) => s.destroy());

  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    stop() {
      state.stopped = true;
      cutAll();
    },
    start() {
      state.stopped = false;
    },
    mute() {
      state.muted = true;
    },
    refuse(files) {
      state.refused = files;
    },
    publish() {
      state.next = true;
    },
    close() {
      cutAll();
      return new Promise((done) => server.close(() => done()));
    },
  };
}
