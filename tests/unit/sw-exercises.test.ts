/**
 * Service worker : les schémas d'exercices et de mobilité (un seul fichier du build) sont copiés à
 * l'installation, servis hors ligne, et l'ancienne copie, un fichier par schéma, est effacée.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { injectSwTokens, staticUrls } from '../../apps/web/vite.config';
import { PACKED_DRAWINGS } from '../support/drawings';
import { FakeCache, SW_SRC, bootSw } from '../support/service-worker';

const FILE = '/static/assets/exercise-illustrations-abc123.json';
const LIST = '/static/kinetic-vtest.json';

/** Site publié : la page de l'app répond à toute adresse inconnue. */
const site = async (path: string): Promise<Response> => {
  if (path === LIST) return new Response(JSON.stringify([FILE]));
  if (path === FILE) return new Response(PACKED_DRAWINGS);
  if (/^\/(manifest|foods|exercises|exercise-cues|compat|favicon|icons\/)/.test(path)) {
    return new Response('donnée');
  }
  return new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } });
};

describe('injectSwTokens', () => {
  it('remplace la version et l’adresse de la liste des fichiers', () => {
    const out = injectSwTokens("'__SW_BUILD__' '__SW_FILES__'", 'v1', '/static/v1.json');
    expect(out).toBe("'v1' '/static/v1.json'");
  });

  it('le service worker livré ne garde aucun jeton', () => {
    expect(injectSwTokens(SW_SRC, 'v1', LIST)).not.toMatch(/'__SW_\w+__'(?!\))/);
  });
});

describe('sw.js — schémas hors ligne', () => {
  const src = injectSwTokens(SW_SRC, 'kinetic-vtest', LIST);

  it('le fichier des schémas fait partie de la liste du build', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kinetic-dessins-'));
    mkdirSync(join(dir, 'static/assets'), { recursive: true });
    writeFileSync(join(dir, FILE), PACKED_DRAWINGS);
    expect(staticUrls(dir)).toEqual([FILE]);
  });

  it('copié à l’installation, servi réseau coupé', async () => {
    let online = true;
    const sw = bootSw(src, async (path) => {
      if (!online) throw new TypeError('Failed to fetch');
      return site(path);
    });
    await sw.install();
    await sw.activate();
    online = false;
    expect(await (await sw.request(FILE))!.text()).toBe(PACKED_DRAWINGS);
  });

  it('efface la copie des versions d’avant, un fichier par schéma', async () => {
    const sw = bootSw(src, site);
    sw.caches.set('kinetic-exercises-v1', new FakeCache());
    sw.caches.set('kinetic-vOLD-runtime', new FakeCache());
    await sw.install();
    // Version pas encore active : l'ancienne sert toujours ses fichiers.
    expect(sw.caches.has('kinetic-exercises-v1')).toBe(true);
    await sw.activate();
    expect(sw.caches.has('kinetic-exercises-v1')).toBe(false);
    expect(sw.caches.has('kinetic-vOLD-runtime')).toBe(false);
  });

  it('jamais la page HTML de repli à la place du fichier', async () => {
    const sw = bootSw(src, async (path) => site(path === FILE ? '/inconnu' : path));
    await expect(sw.install()).rejects.toThrow(FILE);
    expect(sw.ready()).toBe(false);
  });

  it('sans jeton injecté (dev), aucune liste et pas d’erreur', () => {
    expect(() => bootSw(SW_SRC, site)).not.toThrow();
  });
});
