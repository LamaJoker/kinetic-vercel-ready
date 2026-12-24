/**
 * Service worker : les schémas de la mobilité (/exercises/*.svg) sont précachés
 * à l'installation dans un cache persistant et servis hors ligne.
 */
import { describe, it, expect } from 'vitest';
import { MOBILITY_DRILLS } from '@kinetic/core';
import { injectSwTokens, offlineDrawings } from '../../apps/web/vite.config';
import { FakeCache, SW_SRC, bootSw } from '../support/service-worker';

const svg = (body = '<svg></svg>') =>
  new Response(body, { status: 200, headers: { 'Content-Type': 'image/svg+xml' } });

describe('injectSwTokens', () => {
  it('remplace version et liste triée, filtre les noms suspects', () => {
    const out = injectSwTokens("'__SW_BUILD__' '__SW_EXERCISES__'", 'v1', [
      'squat',
      'curl',
      '../x',
    ]);
    expect(out).toBe("'v1' 'curl,squat'");
  });
});

describe('offlineDrawings', () => {
  it('tous les schémas de la page Mobilité, y compris ceux empruntés aux exercices', () => {
    const used = new Set(MOBILITY_DRILLS.map((d) => d.illustration).filter(Boolean));
    expect(offlineDrawings().sort()).toEqual([...used].sort());
    expect(used).toContain('goblet-squat');
  });
});

describe('sw.js — schémas hors ligne', () => {
  const src = injectSwTokens(SW_SRC, 'kinetic-vtest', ['squat', 'curl']);

  it('précache tous les schémas à l’installation, dans un cache persistant', async () => {
    const sw = bootSw(src, async (url) =>
      url.endsWith('.svg') ? svg(url) : new Response('ok', { status: 200 }),
    );
    await sw.install();
    const ex = sw.caches.get('kinetic-exercises-v1')!;
    expect([...ex.store.keys()].sort()).toEqual(['/exercises/curl.svg', '/exercises/squat.svg']);
  });

  it('garde le cache des schémas à l’activation d’une nouvelle version', async () => {
    const sw = bootSw(src, async () => svg());
    await sw.install();
    sw.caches.set('kinetic-vOLD-runtime', new FakeCache());
    await sw.activate();
    expect(sw.caches.has('kinetic-exercises-v1')).toBe(true);
    expect(sw.caches.has('kinetic-vOLD-runtime')).toBe(false);
  });

  it('sert le schéma depuis le cache quand le réseau est coupé', async () => {
    let online = true;
    const sw = bootSw(src, async () => {
      if (!online) throw new Error('offline');
      return svg('<svg id="squat"></svg>');
    });
    await sw.install();
    online = false;
    const resp = await sw.request('/exercises/squat.svg');
    expect(await resp!.text()).toBe('<svg id="squat"></svg>');
  });

  it('ne met jamais en cache une page HTML de repli', async () => {
    const sw = bootSw(src, async (url) =>
      url.startsWith('/exercises/')
        ? new Response('<html>', { headers: { 'Content-Type': 'text/html' } })
        : new Response('ok'),
    );
    await sw.install();
    expect(sw.caches.get('kinetic-exercises-v1')!.store.size).toBe(0);
    await sw.request('/exercises/squat.svg');
    expect(sw.caches.get('kinetic-exercises-v1')!.store.size).toBe(0);
  });

  it('sans jeton injecté (dev), aucune liste et pas d’erreur', () => {
    expect(() => bootSw(SW_SRC, async () => svg())).not.toThrow();
  });
});
