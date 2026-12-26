/**
 * Tests pour la lib pwa-install — bannière d'installation PWA.
 *
 * On stub :
 *   - `window.addEventListener` pour capter `beforeinstallprompt`
 *   - `window.matchMedia` pour le test standalone
 *   - `navigator.userAgent` pour la détection iOS
 *   - `localStorage` pour le dismiss persistant
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

if (typeof localStorage === 'undefined') {
  const store: Record<string, string> = {};
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = String(v);
    },
    removeItem: (k: string) => {
      delete store[k];
    },
    clear: () => {
      for (const k of Object.keys(store)) delete store[k];
    },
  } as Storage;
}

// Stub window avec event listener et matchMedia
type Listener = (ev: Event) => void;
const windowListeners = new Map<string, Set<Listener>>();
let mqStandaloneMatches = false;

function installWindow(): void {
  (globalThis as Record<string, unknown>).window = {
    addEventListener(name: string, cb: Listener) {
      if (!windowListeners.has(name)) windowListeners.set(name, new Set());
      windowListeners.get(name)!.add(cb);
    },
    removeEventListener(name: string, cb: Listener) {
      windowListeners.get(name)?.delete(cb);
    },
    matchMedia(_q: string) {
      return { matches: mqStandaloneMatches } as MediaQueryList;
    },
    MSStream: undefined,
  };
}

function installNavigator(opts: { ua: string; standalone?: boolean; touch?: number }): void {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    writable: true,
    value: {
      userAgent: opts.ua,
      standalone: opts.standalone ?? false,
      maxTouchPoints: opts.touch ?? 0,
    },
  });
}

beforeEach(() => {
  try {
    localStorage.clear();
  } catch {
    /* noop */
  }
  windowListeners.clear();
  mqStandaloneMatches = false;
  installWindow();
  installNavigator({ ua: 'Mozilla/5.0 (Chrome) Chrome/120' });
  vi.resetModules();
  vi.useRealTimers();
});

afterEach(() => {
  vi.restoreAllMocks();
  windowListeners.clear();
});

describe('pwa-install', () => {
  it('initPwaInstallPrompt enregistre un listener beforeinstallprompt', async () => {
    const { initPwaInstallPrompt } = await import('../../apps/web/src/lib/pwa-install.js');
    initPwaInstallPrompt();
    expect(windowListeners.get('beforeinstallprompt')?.size).toBe(1);
  });

  it("pwaInstallPrompt n'affiche pas la bannière si déjà installé en standalone", async () => {
    mqStandaloneMatches = true;
    const { pwaInstallPrompt } = await import('../../apps/web/src/lib/pwa-install.js');
    const inst = pwaInstallPrompt();
    inst.init();
    vi.useFakeTimers();
    vi.advanceTimersByTime(5000);
    expect(inst.visible).toBe(false);
  });

  it('jamais dans l’application iPhone, déjà installée', async () => {
    installNavigator({
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
    });
    vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
    try {
      const { isIosWeb, pwaInstallPrompt } = await import('../../apps/web/src/lib/pwa-install.js');
      const inst = pwaInstallPrompt();
      vi.useFakeTimers();
      inst.init();
      vi.advanceTimersByTime(5000);
      expect(inst.visible).toBe(false);
      expect(isIosWeb()).toBe(false);
    } finally {
      vi.doUnmock('@capacitor/core');
    }
  });

  it("pwaInstallPrompt n'affiche pas la bannière si dismissé récemment", async () => {
    localStorage.setItem('kinetic:pwa:install-dismissed', String(Date.now() - 60_000));
    const { initPwaInstallPrompt, pwaInstallPrompt } =
      await import('../../apps/web/src/lib/pwa-install.js');
    initPwaInstallPrompt();
    // Simule l'événement beforeinstallprompt pour avoir deferredPrompt
    const fakeEvt = {
      preventDefault: vi.fn(),
      prompt: vi.fn(),
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    } as unknown as Event;
    windowListeners.get('beforeinstallprompt')?.forEach((cb) => cb(fakeEvt));

    const inst = pwaInstallPrompt();
    inst.init();
    vi.useFakeTimers();
    vi.advanceTimersByTime(5000);
    expect(inst.visible).toBe(false);
  });

  it('pwaInstallPrompt affiche la bannière sur iOS Safari (sans beforeinstallprompt)', async () => {
    installNavigator({
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Safari',
    });
    const { pwaInstallPrompt } = await import('../../apps/web/src/lib/pwa-install.js');
    const inst = pwaInstallPrompt();
    vi.useFakeTimers();
    inst.init();
    vi.advanceTimersByTime(5000);
    expect(inst.isIos).toBe(true);
    expect(inst.visible).toBe(true);
  });

  it('jamais pendant une séance (recouvrait « + Série » et le repos) ; de retour après', async () => {
    installNavigator({
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Safari',
    });
    const { pwaInstallPrompt } = await import('../../apps/web/src/lib/pwa-install.js');
    const { STORAGE_KEYS } = await import('@kinetic/core');
    const session = (detail: unknown) =>
      windowListeners
        .get(STORAGE_KEYS.EVENT_ACTIVE_SESSION_CHANGED)
        ?.forEach((cb) => cb({ detail } as unknown as Event));
    const inst = pwaInstallPrompt();
    vi.useFakeTimers();
    inst.init();
    session({ name: 'Push A' });
    vi.advanceTimersByTime(5000);
    expect(inst.visible).toBe(false);
    session(null);
    expect(inst.visible).toBe(true);
    session({ name: 'Push A' });
    expect(inst.visible).toBe(false);
  });

  it('à l’arrivée, laisse passer un appui déjà parti vers le bouton du dessous', async () => {
    installNavigator({
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Safari',
    });
    const { pwaInstallPrompt } = await import('../../apps/web/src/lib/pwa-install.js');
    const inst = pwaInstallPrompt();
    vi.useFakeTimers();
    inst.init();
    vi.advanceTimersByTime(4000);
    expect(inst).toMatchObject({ visible: true, arriving: true });
    vi.advanceTimersByTime(500);
    expect(inst.arriving).toBe(true);
    vi.advanceTimersByTime(200);
    expect(inst).toMatchObject({ visible: true, arriving: false });
  });

  it('attend la fin d’un appui en cours : relâché sur elle, il ne ferait rien', async () => {
    installNavigator({
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Safari',
    });
    const { pwaInstallPrompt } = await import('../../apps/web/src/lib/pwa-install.js');
    const inst = pwaInstallPrompt();
    const finger = (type: string) =>
      windowListeners.get(type)!.forEach((listener) => listener(new Event(type)));
    vi.useFakeTimers();
    inst.init();
    vi.advanceTimersByTime(4000);
    finger('pointerdown');
    vi.advanceTimersByTime(5000);
    expect(inst).toMatchObject({ visible: true, arriving: true });
    finger('pointerup');
    vi.advanceTimersByTime(600);
    expect(inst).toMatchObject({ visible: true, arriving: false });
    // Défilement : l'appui est annulé, pas relâché.
    inst._evaluate();
    finger('pointerdown');
    finger('pointercancel');
    vi.advanceTimersByTime(600);
    expect(inst.arriving).toBe(false);
  });

  it('Chrome sur iPhone : bannière iOS avec le conseil Safari', async () => {
    installNavigator({
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/120.0 Mobile/15E148 Safari/604.1',
    });
    const { pwaInstallPrompt } = await import('../../apps/web/src/lib/pwa-install.js');
    const inst = pwaInstallPrompt();
    vi.useFakeTimers();
    inst.init();
    vi.advanceTimersByTime(5000);
    expect(inst.visible).toBe(true);
    expect(inst.isIos).toBe(true);
    expect(inst.iosOther).toBe(true);
  });

  it('iosBrowserKind : iPhone, iPad (annoncé comme un Mac), autres navigateurs', async () => {
    const { iosBrowserKind } = await import('../../apps/web/src/lib/pwa-install.js');
    const safari =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
    const ipad =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15';
    expect(iosBrowserKind(safari)).toBe('safari');
    expect(iosBrowserKind(ipad, 5)).toBe('safari');
    expect(iosBrowserKind(ipad, 0)).toBeNull(); // vrai Mac
    expect(iosBrowserKind(safari.replace('Version/17.0', 'FxiOS/120.0'))).toBe('other');
    expect(iosBrowserKind(safari.replace(' Safari/604.1', ' Instagram 300.0'))).toBe('other');
    expect(iosBrowserKind('Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari')).toBeNull();
  });

  it('isIosWeb : vrai dans le navigateur de l’iPhone, faux une fois installé', async () => {
    const ua =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Safari';
    installNavigator({ ua });
    let mod = await import('../../apps/web/src/lib/pwa-install.js');
    expect(mod.isIosWeb()).toBe(true);
    installNavigator({ ua, standalone: true });
    vi.resetModules();
    mod = await import('../../apps/web/src/lib/pwa-install.js');
    expect(mod.isIosWeb()).toBe(false);
  });

  it('pwaInstallPrompt affiche la bannière quand beforeinstallprompt a été émis', async () => {
    const { initPwaInstallPrompt, pwaInstallPrompt } =
      await import('../../apps/web/src/lib/pwa-install.js');
    initPwaInstallPrompt();
    const fakeEvt = {
      preventDefault: vi.fn(),
      prompt: vi.fn(async () => undefined),
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    } as unknown as Event;
    windowListeners.get('beforeinstallprompt')?.forEach((cb) => cb(fakeEvt));

    const inst = pwaInstallPrompt();
    vi.useFakeTimers();
    inst.init();
    vi.advanceTimersByTime(5000);
    expect(inst.visible).toBe(true);
  });

  it('install() appelle prompt() et masque la bannière sur acceptation', async () => {
    const { initPwaInstallPrompt, pwaInstallPrompt } =
      await import('../../apps/web/src/lib/pwa-install.js');
    initPwaInstallPrompt();
    const prompt = vi.fn(async () => undefined);
    const fakeEvt = {
      preventDefault: vi.fn(),
      prompt,
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    } as unknown as Event;
    windowListeners.get('beforeinstallprompt')?.forEach((cb) => cb(fakeEvt));

    const inst = pwaInstallPrompt();
    vi.useFakeTimers();
    inst.init();
    vi.advanceTimersByTime(5000);
    vi.useRealTimers();
    expect(inst.visible).toBe(true);

    await inst.install();
    expect(prompt).toHaveBeenCalled();
    expect(inst.visible).toBe(false);
  });

  it("install() marque dismissed quand l'utilisateur refuse le prompt natif", async () => {
    const { initPwaInstallPrompt, pwaInstallPrompt } =
      await import('../../apps/web/src/lib/pwa-install.js');
    initPwaInstallPrompt();
    const fakeEvt = {
      preventDefault: vi.fn(),
      prompt: vi.fn(async () => undefined),
      userChoice: Promise.resolve({ outcome: 'dismissed' }),
    } as unknown as Event;
    windowListeners.get('beforeinstallprompt')?.forEach((cb) => cb(fakeEvt));

    const inst = pwaInstallPrompt();
    vi.useFakeTimers();
    inst.init();
    vi.advanceTimersByTime(5000);
    vi.useRealTimers();
    await inst.install();
    expect(localStorage.getItem('kinetic:pwa:install-dismissed')).not.toBeNull();
    expect(inst.visible).toBe(false);
  });

  it('dismiss() pose le timestamp et masque', async () => {
    installNavigator({
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Safari',
    });
    const { pwaInstallPrompt } = await import('../../apps/web/src/lib/pwa-install.js');
    const inst = pwaInstallPrompt();
    vi.useFakeTimers();
    inst.init();
    vi.advanceTimersByTime(5000);
    vi.useRealTimers();
    inst.dismiss();
    expect(localStorage.getItem('kinetic:pwa:install-dismissed')).not.toBeNull();
    expect(inst.visible).toBe(false);
  });

  it('install() no-op si aucune subscription en attente (iOS pur)', async () => {
    installNavigator({
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Safari',
    });
    const { pwaInstallPrompt } = await import('../../apps/web/src/lib/pwa-install.js');
    const inst = pwaInstallPrompt();
    vi.useFakeTimers();
    inst.init();
    vi.advanceTimersByTime(5000);
    vi.useRealTimers();
    await inst.install();
    // Aucun deferredPrompt → on ne masque pas, l'instruction iOS reste affichée
    expect(inst.visible).toBe(true);
  });
});
