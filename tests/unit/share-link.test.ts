/**
 * Liens de partage : adresses envoyées (site, app installée) et lecture à l'arrivée.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STORAGE_KEYS,
  decodeWorkout,
  encodeWorkout,
  isShareAddress,
  shareAppLink,
  shareWebLink,
  sharedText,
} from '@kinetic/core';
import { parseDeepLink } from '../../apps/web/src/lib/deep-link.js';

// La page Séances importe Alpine (MutationObserver absent sous Node) ; la feuille est vue au navigateur.
vi.mock('alpinejs', () => ({ default: { store: () => undefined, data: () => undefined } }));
const pasted = vi.hoisted(() => vi.fn());
vi.mock('../../apps/web/src/lib/received-share', () => ({ pasteShare: pasted }));

const TOKEN = encodeWorkout({
  name: 'Push A',
  exercises: [{ exerciseId: 'bp', sets: 4, targetReps: 8, targetRpe: 8 }],
});

describe('adresses', () => {
  it('site : contenu après le « # », jamais envoyé au serveur', () => {
    expect(shareWebLink('https://kinetic.app/', 'import', 'v1.abc')).toBe(
      'https://kinetic.app/partage#import=v1.abc',
    );
    const url = new URL(shareWebLink('https://kinetic.app', 'profile', 'kp1.abc'));
    expect([url.pathname, url.search, url.hash]).toEqual(['/partage', '', '#profile=kp1.abc']);
  });

  it('app installée : le lien du site et celui de l’app ouvrent la même page', () => {
    for (const [kind, route] of [
      ['import', '/seances'],
      ['profile', '/profile'],
    ] as const)
      for (const link of [
        shareAppLink(kind, TOKEN),
        shareWebLink('https://kinetic.app', kind, TOKEN),
      ])
        expect(parseDeepLink(link), link).toEqual({ route, action: null });
  });

  it('adresse réservée : celle des liens envoyés, rien d’autre du site', () => {
    for (const address of [
      shareWebLink('https://k.app', 'import', TOKEN),
      shareWebLink('http://localhost:3000', 'profile', TOKEN),
      'https://k.app/partage',
      'https://k.app/partage/?fbclid=abc',
    ])
      expect(isShareAddress(address), address).toBe(true);
    for (const address of [
      `https://k.app/#import=${TOKEN}`,
      'https://k.app/partager',
      'https://k.app/seances?de=/partage',
      'com.lamajoker.kinetic://open/partage',
      'Regarde https://k.app/partage',
    ])
      expect(isShareAddress(address), address).toBe(false);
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

  it('lien neuf, liens d’avant, paramètre ajouté par une messagerie', () => {
    for (const address of [
      shareWebLink('https://k.app', 'import', TOKEN),
      `https://k.app/partage?fbclid=abc#import=${TOKEN}`,
      `https://k.app/partage/#import=${TOKEN}.`,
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

  it('lien coupé avant son contenu : gardé pour le dire, et l’accueil s’affiche', () => {
    for (const address of [
      'https://k.app/partage',
      'https://k.app/partage#',
      'https://k.app/partage#impo',
      'https://k.app/partage#import=',
    ]) {
      href = address;
      load.initSharedLink();
      const { kind, token } = load.pendingShare()!;
      expect(kind).toBe('import');
      expect(decodeWorkout(token), address).toBeNull();
      expect(href).toBe('https://k.app/');
      load.clearShare();
    }
  });

  it('message collé en entier : le lien y est trouvé, quoi qu’il y ait autour', () => {
    const link = shareWebLink('https://k.app', 'import', TOKEN);
    for (const text of [
      `Lien d’avant la 10.15.3 : https://k.app/#import=${TOKEN} !`,
      `Ma séance de mardi : ${link} Bonne séance !`,
      `${link}\n\nEnvoyé de mon iPhone`,
      `Regarde (${link}).`,
      shareAppLink('import', TOKEN),
    ]) {
      expect(load.takeShare(text), text).toBe(true);
      expect(load.pendingShare()).toEqual({ kind: 'import', token: TOKEN });
      load.clearShare();
    }
    for (const text of [
      '',
      'On se voit demain ?',
      'https://k.app/seances',
      'Le partage : https://k.app/partage',
      TOKEN,
    ])
      expect(load.takeShare(text), text).toBe(false);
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
    listeners.get('popstate')!();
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

describe('« Coller un lien reçu »', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('Safari ne laisse lire ce qui est copié que pendant l’appui : lu tout de suite', async () => {
    const { seances } = await import('../../apps/web/src/pages/seances.page.js');
    const readText = vi.fn(async () => 'copié');
    vi.stubGlobal('navigator', { clipboard: { readText } });
    const opening = seances().pasteShare();
    expect(readText).toHaveBeenCalledTimes(1);
    await opening;
    expect(pasted).toHaveBeenLastCalledWith('copié');
  });

  it('lecture refusée, ou impossible sur cet appareil : la feuille s’ouvre, champ vide', async () => {
    const { seances } = await import('../../apps/web/src/pages/seances.page.js');
    const refused = async (): Promise<string> => {
      throw new DOMException('refusé', 'NotAllowedError');
    };
    for (const nav of [{ clipboard: { readText: refused } }, { clipboard: {} }, {}]) {
      pasted.mockClear();
      vi.stubGlobal('navigator', nav);
      await seances().pasteShare();
      expect(pasted.mock.calls).toEqual([['']]);
    }
  });
});
