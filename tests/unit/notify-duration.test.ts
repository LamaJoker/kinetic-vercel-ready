/** notify() : durée d'affichage facultative transmise au store des toasts. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';
import { notify } from '../../apps/web/src/lib/notify.js';

afterEach(() => vi.unstubAllGlobals());

describe('notify', () => {
  it('transmet la durée quand elle est donnée, rien sinon', () => {
    const events: CustomEvent[] = [];
    vi.stubGlobal('window', { dispatchEvent: (e: CustomEvent) => events.push(e) });
    notify('success', 'long', 10000);
    notify('info', 'court');
    expect(events.map((e) => e.type)).toEqual([
      STORAGE_KEYS.EVENT_NOTIFY,
      STORAGE_KEYS.EVENT_NOTIFY,
    ]);
    expect(events[0]!.detail).toEqual({ kind: 'success', message: 'long', duration: 10000 });
    expect(events[1]!.detail).toEqual({ kind: 'info', message: 'court' });
  });
});
