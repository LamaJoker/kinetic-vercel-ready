/**
 * Fichier de l'app introuvable : un rechargement, jamais deux de suite, et aucun pendant
 * qu'on quitte la page (Safari annule alors les fichiers en cours de chargement).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { fullReload } = vi.hoisted(() => ({ fullReload: vi.fn(async () => {}) }));
vi.mock('../../apps/web/src/lib/full-reload.js', () => ({ fullReload }));

import { forUser, inBackground, initChunkRecovery } from '../../apps/web/src/lib/chunk-recovery.js';

let win: EventTarget;
/** Émet l'erreur de Vite ; rend vrai si l'app l'a prise en charge. */
const chunkError = (): boolean =>
  !win.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-16T12:00:00Z'), toFake: ['Date'] });
  fullReload.mockClear();
  const store = new Map<string, string>();
  win = Object.assign(new EventTarget(), {
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
    location: { reload: vi.fn() },
  });
  initChunkRecovery(win as unknown as Window);
});
afterEach(() => vi.useRealTimers());

describe('fichier de l’app introuvable', () => {
  it('recharge une fois, puis plus avant 30 s', async () => {
    expect(chunkError()).toBe(true);
    await vi.waitFor(() => expect(fullReload).toHaveBeenCalledTimes(1));
    expect(chunkError()).toBe(false);
    vi.setSystemTime(Date.now() + 31_000);
    expect(chunkError()).toBe(true);
    await vi.waitFor(() => expect(fullReload).toHaveBeenCalledTimes(2));
  });

  it.each(['beforeunload', 'pagehide'])('%s : aucun rechargement, la navigation passe', (type) => {
    win.dispatchEvent(new Event(type));
    expect(chunkError()).toBe(false);
    expect(fullReload).not.toHaveBeenCalled();
  });

  it('préchargement en tâche de fond : l’écran utilisé n’est pas rechargé', async () => {
    let fail = (): void => {};
    const prefetch = inBackground(
      () => new Promise<void>((_, no) => (fail = () => no(new Error()))),
    );
    expect(chunkError()).toBe(false);
    expect(fullReload).not.toHaveBeenCalled();
    // Page demandée pendant ce temps : elle, on l'attend.
    await forUser(async () => expect(chunkError()).toBe(true));
    fail();
    await expect(prefetch).rejects.toThrow();
    vi.setSystemTime(Date.now() + 31_000);
    expect(chunkError()).toBe(true); // préchargement terminé : de nouveau active
  });

  it('navigation abandonnée ou page revenue du cache : de nouveau active', () => {
    win.dispatchEvent(new Event('beforeunload'));
    vi.setSystemTime(Date.now() + 11_000);
    expect(chunkError()).toBe(true);
    vi.setSystemTime(Date.now() + 31_000);
    win.dispatchEvent(new Event('pagehide'));
    win.dispatchEvent(new Event('pageshow'));
    expect(chunkError()).toBe(true);
  });
});
