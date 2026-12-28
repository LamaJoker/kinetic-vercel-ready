/**
 * Liens de partage : adresses envoyées (site, app installée) et lecture à l'arrivée.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STORAGE_KEYS,
  decodeWorkout,
  encodeWorkout,
  shareAppLink,
  shareWebLink,
  sharedText,
} from '@kinetic/core';
import { parseDeepLink } from '../../apps/web/src/lib/deep-link.js';

const TOKEN = encodeWorkout({
  name: 'Push A',
  exercises: [{ exerciseId: 'bp', sets: 4, targetReps: 8, targetRpe: 8 }],
});

describe('adresses', () => {
  it('site : contenu après le « # », jamais envoyé au serveur', () => {
    expect(shareWebLink('https://kinetic.app/', 'import', 'v1.abc')).toBe(
      'https://kinetic.app/#import=v1.abc',
    );
    const url = new URL(shareWebLink('https://kinetic.app', 'profile', 'kp1.abc'));
    expect([url.pathname, url.search, url.hash]).toEqual(['/', '', '#profile=kp1.abc']);
  });

  it('app installée : ouvre la bonne page, aussi dans une version plus ancienne', () => {
    expect(parseDeepLink(shareAppLink('import', TOKEN))).toEqual({
      route: '/seances',
      action: null,
    });
    expect(parseDeepLink(shareAppLink('profile', 'kp1.a'))).toEqual({
      route: '/profile',
      action: null,
    });
  });

  it('un lien ne se termine jamais par un tiret : les messageries le couperaient', () => {
    for (let n = 1; n < 40; n++) {
      const token = encodeWorkout({
        name: '~'.repeat(n),
        exercises: [{ exerciseId: 'bp', sets: 1, targetReps: 1, targetRpe: 8 }],
      });
      expect(token).toMatch(/^v2\.[\w.-]*\w$/);
      expect(decodeWorkout(token)!.name).toBe('~'.repeat(n));
    }
  });

  it('texte : une ligne, sans contrôle, inversion ni moitié d’emoji ; limite en caractères', () => {
    expect(sharedText(' a\u0007\n\u202eb \ud83d', 10)).toBe('a b');
    expect(sharedText('💪💪💪', 2)).toBe('💪💪');
    expect(sharedText(42, 5)).toBe('');
  });
});

describe('arrivée : le partage est retiré de l’adresse et gardé', () => {
  const kept = new Map<string, string>();
  const listeners = new Map<string, () => void>();
  let href = '';
  let load: typeof import('../../apps/web/src/lib/shared-link.js');

  beforeEach(async () => {
    kept.clear();
    listeners.clear();
    vi.resetModules();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    });
    vi.stubGlobal('window', {
      location: {
        get href() {
          return href;
        },
        get pathname() {
          return new URL(href).pathname;
        },
      },
      history: {
        state: { kIdx: 3 },
        replaceState: vi.fn((_s: unknown, _t: string, path: string) => {
          href = new URL(path, href).href;
        }),
      },
      addEventListener: (type: string, cb: () => void) => void listeners.set(type, cb),
    });
    load = await import('../../apps/web/src/lib/shared-link.js');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lien neuf, lien d’avant, paramètre ajouté par une messagerie', () => {
    for (const address of [
      `https://k.app/#import=${TOKEN}`,
      `https://k.app/?import=${TOKEN}`,
      `https://k.app/seances?import=${TOKEN}`,
      `https://k.app/?fbclid=abc#import=${TOKEN}`,
      `https://k.app/#import=${TOKEN}.`,
      `https://k.app/#import=${TOKEN}&x=1`,
    ]) {
      href = address;
      load.initSharedLink();
      expect(load.pendingShare()).toEqual({ kind: 'import', token: TOKEN });
      expect(href).toBe(`https://k.app${address.includes('seances') ? '/seances' : '/'}`);
      expect(window.history.replaceState).toHaveBeenLastCalledWith(
        { kIdx: 3 },
        '',
        expect.any(String),
      );
      load.clearShare();
      expect(load.pendingShare()).toBeNull();
    }
  });

  it('les autres adresses ne sont pas touchées (connexion, pages, lien vide)', () => {
    for (const address of [
      'https://k.app/auth-callback?code=abc&state=xyz',
      'https://k.app/auth-callback#access_token=abc',
      'https://k.app/profile?x=1',
      'https://k.app/seances?seance=s1',
      'https://k.app/#import=',
    ]) {
      href = address;
      load.initSharedLink();
      expect(load.pendingShare()).toBeNull();
      expect(href).toBe(address);
    }
  });

  it('page rechargée (démo, connexion) : toujours là ; onglet déjà ouvert : reçu aussi', async () => {
    expect(load.takeShare(shareAppLink('profile', 'kp1.abc'))).toBe(true);
    vi.resetModules();
    const again = await import('../../apps/web/src/lib/shared-link.js');
    expect(again.pendingShare()).toEqual({ kind: 'profile', token: 'kp1.abc' });
    again.clearShare();
    expect(kept.size).toBe(0);

    href = 'https://k.app/';
    again.initSharedLink();
    href = `https://k.app/#import=${TOKEN}`;
    listeners.get('hashchange')!();
    expect(again.pendingShare()?.token).toBe(TOKEN);
    expect(kept.get(STORAGE_KEYS.PENDING_SHARE)).toBe(`import=${TOKEN}`);
  });

  it('mémoire de l’onglet refusée (navigation privée) : gardé quand même', () => {
    const refuse = (): never => {
      throw new Error('SecurityError');
    };
    vi.stubGlobal('sessionStorage', { getItem: refuse, setItem: refuse, removeItem: refuse });
    expect(load.pendingShare()).toBeNull();
    load.takeShare(`https://k.app/#import=${TOKEN}`);
    expect(load.pendingShare()?.token).toBe(TOKEN);
    load.clearShare();
    expect(load.pendingShare()).toBeNull();
  });
});
