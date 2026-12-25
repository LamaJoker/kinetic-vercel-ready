/**
 * Fichier de l'app qui ne se charge pas : l'échec est retenu sans toucher à l'écran utilisé ;
 * un rechargement, jamais deux de suite, et aucun pendant qu'on quitte la page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { fullReload } = vi.hoisted(() => ({ fullReload: vi.fn(async () => {}) }));
vi.mock('../../apps/web/src/lib/full-reload.js', () => ({ fullReload }));

import {
  hasFailedChunk,
  initChunkRecovery,
  reloadOnce,
} from '../../apps/web/src/lib/chunk-recovery.js';

const refetch = vi.fn(async () => new Response(null));
const navigator = { onLine: true };
let win: Window;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-16T12:00:00Z'), toFake: ['Date'] });
  fullReload.mockClear();
  refetch.mockClear();
  navigator.onLine = true;
  const store = new Map<string, string>();
  win = Object.assign(new EventTarget(), {
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
    location: { reload: vi.fn() },
    navigator,
    fetch: refetch,
  }) as unknown as Window;
  initChunkRecovery(win);
});
afterEach(() => vi.useRealTimers());

describe('fichier de l’app introuvable', () => {
  it('échec retenu, l’écran utilisé n’est pas rechargé', async () => {
    expect(hasFailedChunk()).toBe(false);
    win.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    expect(hasFailedChunk()).toBe(true);
    await vi.dynamicImportSettled();
    expect(fullReload).not.toHaveBeenCalled();
  });

  it('recharge une fois, puis plus avant 30 s', async () => {
    expect(reloadOnce(win)).toBe(true);
    await vi.waitFor(() => expect(fullReload).toHaveBeenCalledTimes(1));
    expect(reloadOnce(win)).toBe(false);
    vi.setSystemTime(Date.now() + 31_000);
    expect(reloadOnce(win)).toBe(true);
    await vi.waitFor(() => expect(fullReload).toHaveBeenCalledTimes(2));
  });

  it('fichier préchargé en échec : redemandé au réseau avant de recharger (Safari)', async () => {
    const fail = (target: object): void => {
      const event = new Event('error');
      Object.defineProperty(event, 'target', { value: target });
      win.dispatchEvent(event);
    };
    fail({ rel: 'modulepreload', href: '/static/chunks/a.js' });
    fail({ rel: 'preload', href: '/static/chunks/b.js' }); // Safari avant 17
    fail({ rel: 'icon', href: '/icon.png' });
    refetch.mockImplementation(async () => {
      expect(fullReload).not.toHaveBeenCalled();
      throw new TypeError('Load failed'); // toujours en échec : on recharge quand même
    });
    expect(reloadOnce(win)).toBe(true);
    await vi.waitFor(() => expect(fullReload).toHaveBeenCalledTimes(1));
    expect(refetch.mock.calls).toEqual([
      ['/static/chunks/a.js', { cache: 'reload' }],
      ['/static/chunks/b.js', { cache: 'reload' }],
    ]);
  });

  it.each(['beforeunload', 'pagehide'])('%s : aucun rechargement, la navigation passe', (type) => {
    win.dispatchEvent(new Event(type));
    expect(reloadOnce(win)).toBe(false);
  });

  it('navigation abandonnée ou page revenue du cache : de nouveau actif', () => {
    win.dispatchEvent(new Event('beforeunload'));
    vi.setSystemTime(Date.now() + 11_000);
    expect(reloadOnce(win)).toBe(true);
    vi.setSystemTime(Date.now() + 31_000);
    win.dispatchEvent(new Event('pagehide'));
    win.dispatchEvent(new Event('pageshow'));
    expect(reloadOnce(win)).toBe(true);
  });

  it('hors ligne ou garde indisponible : jamais de boucle', () => {
    navigator.onLine = false;
    expect(reloadOnce(win)).toBe(false);
    navigator.onLine = true;
    win.sessionStorage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    expect(reloadOnce(win)).toBe(false);
  });
});
