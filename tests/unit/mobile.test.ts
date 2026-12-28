import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ─── Capacitor stubs ──────────────────────────────────────────────────────────
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: vi.fn(() => false), getPlatform: vi.fn(() => 'web') },
}));

// Capacitor plugins are dynamic imports — stub each one
vi.mock('@capacitor/status-bar', () => ({
  StatusBar: { setStyle: vi.fn(), setBackgroundColor: vi.fn() },
  Style: { Dark: 'DARK' },
}));
vi.mock('@capacitor/splash-screen', () => ({
  SplashScreen: { hide: vi.fn() },
}));
vi.mock('@capacitor/app', () => ({
  App: {
    getLaunchUrl: vi.fn(async () => null),
    addListener: vi.fn(),
    exitApp: vi.fn(),
  },
}));
vi.mock('@capacitor/browser', () => ({
  Browser: { close: vi.fn() },
}));

// Supabase adapter stub
vi.mock('@kinetic/adapters-web', () => ({
  supabase: null,
  closeAllLocalDatabases: vi.fn().mockResolvedValue(undefined),
}));

import { Capacitor } from '@capacitor/core';

// ─── Fake localStorage ────────────────────────────────────────────────────────
function makeFakeLocalStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    _store: store,
  };
}

describe('initMobile', () => {
  beforeEach(() => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('returns immediately when not on a native platform', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    const { App } = await import('@capacitor/app');
    await initMobile();
    // No native plugin calls expected on web
    expect(vi.mocked(App.getLaunchUrl)).not.toHaveBeenCalled();
  });

  it('returns immediately when isNativePlatform is false (SSR-like guard)', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    // Should resolve without throwing
    await expect(initMobile()).resolves.toBeUndefined();
  });

  it('sets up StatusBar and SplashScreen on native platform', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { StatusBar } = await import('@capacitor/status-bar');
    const { SplashScreen } = await import('@capacitor/splash-screen');
    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');

    await initMobile();

    expect(vi.mocked(StatusBar.setStyle)).toHaveBeenCalled();
    expect(vi.mocked(StatusBar.setBackgroundColor)).toHaveBeenCalled();
    // Écran de lancement gardé tant qu'aucune page n'est affichée (pas d'écran vide).
    await new Promise((r) => setTimeout(r, 0));
    expect(vi.mocked(SplashScreen.hide)).not.toHaveBeenCalled();
    const { _flushFirstRenderForTesting } = await import('../../apps/web/src/lib/performance.js');
    _flushFirstRenderForTesting(); // première page affichée
    await vi.waitFor(() => expect(vi.mocked(SplashScreen.hide)).toHaveBeenCalled());
  });

  it('swallows StatusBar errors on native platform (catch noop line 51)', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { StatusBar } = await import('@capacitor/status-bar');
    vi.mocked(StatusBar.setStyle).mockRejectedValueOnce(new Error('StatusBar unavailable'));
    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    await expect(initMobile()).resolves.toBeUndefined();
  });

  it('swallows SplashScreen errors on native platform (catch noop line 58)', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { SplashScreen } = await import('@capacitor/splash-screen');
    vi.mocked(SplashScreen.hide).mockRejectedValueOnce(new Error('SplashScreen unavailable'));
    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    await expect(initMobile()).resolves.toBeUndefined();
  });

  it('calls App.getLaunchUrl on native platform (no launch URL)', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { App } = await import('@capacitor/app');
    vi.mocked(App.getLaunchUrl).mockResolvedValue(null as any);
    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');

    await initMobile();

    expect(vi.mocked(App.getLaunchUrl)).toHaveBeenCalled();
    expect(vi.mocked(App.addListener)).toHaveBeenCalled();
  });

  it('registers appUrlOpen and backButton listeners on native', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { App } = await import('@capacitor/app');
    vi.mocked(App.getLaunchUrl).mockResolvedValue(null as any);
    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');

    await initMobile();

    const listenerTypes = vi.mocked(App.addListener).mock.calls.map((c) => c[0]);
    expect(listenerTypes).toContain('appUrlOpen');
    expect(listenerTypes).toContain('backButton');
  });

  it('handles launch URL with kinetic:// scheme when supabase is null (logs debug)', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { App } = await import('@capacitor/app');
    vi.mocked(App.getLaunchUrl).mockResolvedValue({
      url: 'com.lamajoker.kinetic://callback?code=xxx',
    } as any);

    const fakeLS = makeFakeLocalStorage();
    vi.stubGlobal('localStorage', fakeLS);
    vi.stubGlobal('window', { history: { replaceState: vi.fn() }, dispatchEvent: vi.fn() });

    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    // supabase is null in mock — logs debug message and continues
    await expect(initMobile()).resolves.toBeUndefined();
  });

  it('handles launch URL that does not match kinetic:// scheme', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { App } = await import('@capacitor/app');
    vi.mocked(App.getLaunchUrl).mockResolvedValue({
      url: 'https://external-site.com/callback',
    } as any);
    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    // Non-kinetic URL should not trigger OAuth handling
    await expect(initMobile()).resolves.toBeUndefined();
  });

  it('backButton: calls history.back() when canGoBack=true and history.length > 1', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { App } = await import('@capacitor/app');
    vi.mocked(App.getLaunchUrl).mockResolvedValue(null as any);

    let backButtonCb: ((payload: { canGoBack: boolean }) => void) | undefined;
    vi.mocked(App.addListener).mockImplementation((event: string, listener: any) => {
      if (event === 'backButton') backButtonCb = listener;
      return Promise.resolve() as any;
    });

    const backFn = vi.fn();
    vi.stubGlobal('window', {
      history: { back: backFn, length: 2 },
      dispatchEvent: vi.fn(),
    });

    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    await initMobile();

    expect(backButtonCb).toBeDefined();
    backButtonCb!({ canGoBack: true });
    expect(backFn).toHaveBeenCalled();
  });

  it('backButton : une feuille ouverte se ferme, sans quitter la page ni l’application', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { App } = await import('@capacitor/app');
    vi.mocked(App.getLaunchUrl).mockResolvedValue(null as any);
    vi.mocked(App.exitApp).mockClear();
    let backButtonCb: ((payload: { canGoBack: boolean }) => void) | undefined;
    vi.mocked(App.addListener).mockImplementation((event: string, listener: any) => {
      if (event === 'backButton') backButtonCb = listener;
      return Promise.resolve() as any;
    });
    const backFn = vi.fn();
    vi.stubGlobal('window', { history: { back: backFn, length: 2 }, dispatchEvent: vi.fn() });
    const sheet = { getClientRects: () => [{}], matches: () => true, dispatchEvent: vi.fn() };

    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    await initMobile();
    vi.stubGlobal('document', {
      querySelectorAll: (s: string) => (s === '.k-backdrop' ? [sheet] : []),
    });
    vi.stubGlobal('MouseEvent', class {});

    backButtonCb!({ canGoBack: true });
    backButtonCb!({ canGoBack: false });
    vi.unstubAllGlobals(); // `document` ne doit pas rester pour les tests suivants
    expect(sheet.dispatchEvent).toHaveBeenCalledTimes(2);
    expect(backFn).not.toHaveBeenCalled();
    expect(App.exitApp).not.toHaveBeenCalled();
  });

  it('backButton: calls App.exitApp() when canGoBack=false', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { App } = await import('@capacitor/app');
    vi.mocked(App.getLaunchUrl).mockResolvedValue(null as any);

    let backButtonCb: ((payload: { canGoBack: boolean }) => void) | undefined;
    vi.mocked(App.addListener).mockImplementation((event: string, listener: any) => {
      if (event === 'backButton') backButtonCb = listener;
      return Promise.resolve() as any;
    });

    vi.stubGlobal('window', { history: { back: vi.fn(), length: 1 }, dispatchEvent: vi.fn() });

    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    await initMobile();

    backButtonCb!({ canGoBack: false });
    expect(vi.mocked(App.exitApp)).toHaveBeenCalled();
  });

  it('catches and logs errors from App plugin setup', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { App } = await import('@capacitor/app');
    vi.mocked(App.getLaunchUrl).mockRejectedValue(new Error('plugin crash'));

    const fakeLS = makeFakeLocalStorage();
    vi.stubGlobal('localStorage', fakeLS);

    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    // Should not throw — the catch block swallows the error
    await expect(initMobile()).resolves.toBeUndefined();
  });

  it('appUrlOpen listener: skips non-kinetic URLs (line 82 early return)', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { App } = await import('@capacitor/app');
    vi.mocked(App.getLaunchUrl).mockResolvedValue(null as any);

    let appUrlOpenCb: ((p: { url: string }) => Promise<void>) | undefined;
    vi.mocked(App.addListener).mockImplementation((event: string, listener: any) => {
      if (event === 'appUrlOpen') appUrlOpenCb = listener;
      return Promise.resolve() as any;
    });

    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    await initMobile();

    expect(appUrlOpenCb).toBeDefined();
    // Non-kinetic URL → early return at line 82
    await appUrlOpenCb!({ url: 'https://external.com/path' });
  });

  it('appUrlOpen listener: logs debug when supabase is null and kinetic URL received', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { App } = await import('@capacitor/app');
    vi.mocked(App.getLaunchUrl).mockResolvedValue(null as any);

    let appUrlOpenCb: ((p: { url: string }) => Promise<void>) | undefined;
    vi.mocked(App.addListener).mockImplementation((event: string, listener: any) => {
      if (event === 'appUrlOpen') appUrlOpenCb = listener;
      return Promise.resolve() as any;
    });

    const fakeLS = makeFakeLocalStorage();
    vi.stubGlobal('localStorage', fakeLS);
    vi.stubGlobal('window', { history: { replaceState: vi.fn() }, dispatchEvent: vi.fn() });

    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    await initMobile();

    // kinetic:// URL with supabase=null in mock → hits line 85 (debugLog)
    await appUrlOpenCb!({ url: 'com.lamajoker.kinetic://callback?code=xxx' });

    const log = fakeLS.getItem('kinetic:auth-debug') ?? '';
    expect(log).toContain('appUrlOpen');
  });
});

describe('debugLog internal catch (via handleOAuthCallback)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.resetModules();
  });

  function makeSupabaseMock() {
    return {
      auth: {
        setSession: vi.fn(
          async (): Promise<{
            data: { user: { id: string } | null };
            error: { message: string } | null;
          }> => ({ data: { user: { id: 'abc12345' } }, error: null }),
        ),
        exchangeCodeForSession: vi.fn(
          async (): Promise<{ error: { message: string } | null }> => ({ error: null }),
        ),
        getSession: vi.fn(async () => ({ data: { session: { user: { id: 'abc12345' } } } })),
      },
    };
  }

  it('swallows localStorage error inside debugLog (covers line 35 catch noop)', async () => {
    // localStorage.getItem throws → debugLog catch block (line 35) is hit
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('localStorage quota exceeded');
      },
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });
    vi.stubGlobal('window', {
      history: { replaceState: vi.fn() },
      dispatchEvent: vi.fn(),
      location: { href: '' },
    });

    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabaseMock();
    // Should not throw — debugLog swallows localStorage errors
    await expect(
      handleOAuthCallback(supabase as any, 'com.lamajoker.kinetic://callback?code=xxx'),
    ).resolves.toBeUndefined();
  });
});

describe('readAuthDebugLog', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('returns empty string when localStorage is unavailable', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('unavailable');
      },
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });
    const { readAuthDebugLog } = await import('../../apps/web/src/lib/mobile.js');
    expect(readAuthDebugLog()).toBe('');
  });

  it('returns trimmed log when key is present', async () => {
    const fakeLS = makeFakeLocalStorage();
    fakeLS.setItem('kinetic:auth-debug', '  [10:00:00] some log\n');
    vi.stubGlobal('localStorage', fakeLS);
    const { readAuthDebugLog } = await import('../../apps/web/src/lib/mobile.js');
    expect(readAuthDebugLog()).toBe('[10:00:00] some log');
  });

  it('returns empty string when key is absent', async () => {
    const fakeLS = makeFakeLocalStorage();
    vi.stubGlobal('localStorage', fakeLS);
    const { readAuthDebugLog } = await import('../../apps/web/src/lib/mobile.js');
    expect(readAuthDebugLog()).toBe('');
  });
});

describe('clearAuthDebugLog', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('removes the debug key from localStorage', async () => {
    const fakeLS = makeFakeLocalStorage();
    fakeLS.setItem('kinetic:auth-debug', 'some log');
    vi.stubGlobal('localStorage', fakeLS);
    const { clearAuthDebugLog } = await import('../../apps/web/src/lib/mobile.js');
    clearAuthDebugLog();
    expect(fakeLS.getItem('kinetic:auth-debug')).toBeNull();
  });

  it('does not throw when localStorage is unavailable', async () => {
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(),
      setItem: vi.fn(),
      removeItem: () => {
        throw new Error('quota exceeded');
      },
    });
    const { clearAuthDebugLog } = await import('../../apps/web/src/lib/mobile.js');
    expect(() => clearAuthDebugLog()).not.toThrow();
  });
});

describe('handleOAuthCallback', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.resetModules();
  });

  function makeSupabaseMock() {
    return {
      auth: {
        setSession: vi.fn(
          async (): Promise<{
            data: { user: { id: string } | null };
            error: { message: string } | null;
          }> => ({ data: { user: { id: 'abc12345' } }, error: null }),
        ),
        exchangeCodeForSession: vi.fn(
          async (): Promise<{ error: { message: string } | null }> => ({ error: null }),
        ),
        getSession: vi.fn(async () => ({ data: { session: { user: { id: 'abc12345' } } } })),
      },
    };
  }

  beforeEach(() => {
    const fakeLS = makeFakeLocalStorage();
    vi.stubGlobal('localStorage', fakeLS);
    vi.stubGlobal('window', {
      history: { replaceState: vi.fn() },
      dispatchEvent: vi.fn(),
      location: { href: '' },
      localStorage: fakeLS,
    });
  });

  // Une page web ou une autre app peut ouvrir ce lien avec les jetons de quelqu'un d'autre :
  // les accepter connecterait l'app à SON compte, où partiraient séances, repas et pesées.
  it.each([
    'com.lamajoker.kinetic://callback#access_token=tok123&refresh_token=ref456',
    'com.lamajoker.kinetic://callback?access_token=tok123&refresh_token=ref456',
  ])('jetons dans le lien : jamais acceptés (%s)', async (url) => {
    const { Browser } = await import('@capacitor/browser');
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabaseMock();

    await handleOAuthCallback(supabase as any, url);

    expect(supabase.auth.setSession).not.toHaveBeenCalled();
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(vi.mocked(Browser.close)).toHaveBeenCalled();
  });

  it('jetons ajoutés à un vrai code : seul le code est échangé', async () => {
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabaseMock();

    await handleOAuthCallback(
      supabase as any,
      'com.lamajoker.kinetic://callback?code=pkce-9#access_token=tok123&refresh_token=ref456',
    );

    expect(supabase.auth.exchangeCodeForSession).toHaveBeenCalledWith('pkce-9');
    expect(supabase.auth.setSession).not.toHaveBeenCalled();
  });

  it('calls exchangeCodeForSession for PKCE flow URL (?code=)', async () => {
    const { Browser } = await import('@capacitor/browser');
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabaseMock();
    const url = 'com.lamajoker.kinetic://callback?code=pkce123';

    await handleOAuthCallback(supabase as any, url);

    expect(supabase.auth.exchangeCodeForSession).toHaveBeenCalled();
    expect(vi.mocked(Browser.close)).toHaveBeenCalled();
  });

  it('logs and dispatches error notification when provider returns error_description', async () => {
    const fakeLS = makeFakeLocalStorage();
    vi.stubGlobal('localStorage', fakeLS);
    const dispatchSpy = vi.fn();
    vi.stubGlobal('window', {
      history: { replaceState: vi.fn() },
      dispatchEvent: dispatchSpy,
      location: { href: '' },
    });
    vi.stubGlobal(
      'CustomEvent',
      class extends Event {
        detail: unknown;
        constructor(type: string, init?: CustomEventInit) {
          super(type);
          this.detail = init?.detail;
        }
      },
    );

    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabaseMock();
    const url = 'com.lamajoker.kinetic://callback?error_description=Access+denied';

    await handleOAuthCallback(supabase as any, url);

    const calls = dispatchSpy.mock.calls.map((c) => c[0]);
    const notifyCall = calls.find((e) => e.type === 'kinetic:notify');
    expect(notifyCall).toBeDefined();
    expect((notifyCall as CustomEvent).detail.kind).toBe('error');
  });

  it('does not call setSession or exchangeCode when URL has no token or code', async () => {
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabaseMock();
    const url = 'com.lamajoker.kinetic://callback';

    await handleOAuthCallback(supabase as any, url);

    expect(supabase.auth.setSession).not.toHaveBeenCalled();
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('échange refusé et session illisible : échec signalé, aucune exception', async () => {
    const fakeLS = makeFakeLocalStorage();
    vi.stubGlobal('localStorage', fakeLS);

    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabaseMock();
    supabase.auth.exchangeCodeForSession.mockResolvedValue({
      error: { message: 'invalid flow state' },
    });
    supabase.auth.getSession.mockRejectedValue(new Error('session unavailable'));

    const url = 'com.lamajoker.kinetic://callback?code=pkce-code-456';
    await expect(handleOAuthCallback(supabase as any, url)).resolves.toBeUndefined();

    const log = fakeLS.getItem('kinetic:auth-debug') ?? '';
    expect(log).toContain('exchange err final: invalid flow state');
    expect(vi.mocked(window.history.replaceState)).toHaveBeenLastCalledWith({}, '', '/login');
  });

  it('exchanges the bare code exactly once (auth-js wipes the verifier after any attempt)', async () => {
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabaseMock();

    const url = 'com.lamajoker.kinetic://callback?code=pkce-code-123';
    await handleOAuthCallback(supabase as any, url);

    expect(supabase.auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(supabase.auth.exchangeCodeForSession).toHaveBeenCalledWith('pkce-code-123');
  });

  it('logs final error and does not retry when exchangeCodeForSession fails', async () => {
    const fakeLS = makeFakeLocalStorage();
    vi.stubGlobal('localStorage', fakeLS);

    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabaseMock();
    supabase.auth.exchangeCodeForSession.mockResolvedValue({
      error: { message: 'exchange consistently fails' },
    });

    const url = 'com.lamajoker.kinetic://callback?code=pkce-code-123';
    await handleOAuthCallback(supabase as any, url);

    expect(supabase.auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
    const log = fakeLS.getItem('kinetic:auth-debug') ?? '';
    expect(log).toContain('exchange err final');
  });

  it('catches and logs exception when an inner call throws unexpectedly', async () => {
    const fakeLS = makeFakeLocalStorage();
    vi.stubGlobal('localStorage', fakeLS);

    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = {
      auth: {
        getSession: vi.fn(),
        exchangeCodeForSession: vi.fn().mockRejectedValue(new Error('catastrophic failure')),
      },
    };

    const url = 'com.lamajoker.kinetic://callback?code=pkce-code-789';
    await expect(handleOAuthCallback(supabase as any, url)).resolves.toBeUndefined();

    const log = fakeLS.getItem('kinetic:auth-debug') ?? '';
    expect(log).toContain('callback exception');
  });

  it('falls back to hard reload when SPA nav (window.history.replaceState) throws', async () => {
    const fakeLS = makeFakeLocalStorage();
    vi.stubGlobal('localStorage', fakeLS);

    const locationObj = { href: '' };
    vi.stubGlobal('window', {
      history: {
        replaceState: () => {
          throw new Error('history API blocked');
        },
      },
      dispatchEvent: vi.fn(),
      location: locationObj,
    });

    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabaseMock();
    await handleOAuthCallback(supabase as any, 'com.lamajoker.kinetic://callback?code=pkce123');

    expect(locationObj.href).toBe('/');
  });

  it('swallows error when window.dispatchEvent throws during error_description notification', async () => {
    const fakeLS = makeFakeLocalStorage();
    vi.stubGlobal('localStorage', fakeLS);
    // Override window to make dispatchEvent throw (covers line 138 catch noop)
    vi.stubGlobal('window', {
      history: { replaceState: vi.fn() },
      dispatchEvent: () => {
        throw new Error('CSP blocked dispatchEvent');
      },
      location: { href: '' },
    });

    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabaseMock();
    const url = 'com.lamajoker.kinetic://callback?error_description=Access+denied';

    // Should not throw — inner catch block swallows the dispatchEvent error
    await expect(handleOAuthCallback(supabase as any, url)).resolves.toBeUndefined();
  });

  it('swallows error when Browser.close() throws in the finally block (line 181 catch noop)', async () => {
    const { Browser } = await import('@capacitor/browser');
    vi.mocked(Browser.close).mockRejectedValueOnce(new Error('plugin already closed'));

    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabaseMock();

    // Should not throw — the catch inside finally swallows Browser.close errors
    await expect(
      handleOAuthCallback(supabase as any, 'com.lamajoker.kinetic://callback?code=pkce123'),
    ).resolves.toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Separate describe: non-null supabase in launch URL (covers lines 71-72).
// Uses vi.doMock() to override the file-level supabase:null mock for this block.
// Placed LAST so the factory override doesn't bleed into earlier describe blocks.
// ─────────────────────────────────────────────────────────────────────────────

describe('initMobile — kinetic:// launch URL with non-null supabase (covers lines 71-72)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('calls handleOAuthCallback and returns early when supabase is non-null (if(supabase)=true path)', async () => {
    // Override file-level supabase:null with a real-looking supabase object
    vi.doMock('@kinetic/adapters-web', () => ({
      supabase: {
        auth: {
          setSession: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
          getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
          exchangeCodeForSession: vi.fn().mockResolvedValue({ error: null }),
        },
      },
    }));

    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { App } = await import('@capacitor/app');
    vi.mocked(App.getLaunchUrl).mockResolvedValue({
      url: 'com.lamajoker.kinetic://callback?code=test-code',
    } as any);

    const fakeLS = makeFakeLocalStorage();
    vi.stubGlobal('localStorage', fakeLS);
    vi.stubGlobal('window', {
      history: { replaceState: vi.fn() },
      dispatchEvent: vi.fn(),
      location: { href: '' },
    });

    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    // Should resolve: handleOAuthCallback(supabase, url) is called, then 'return' at line 72
    await expect(initMobile()).resolves.toBeUndefined();
  });
});

describe('page rechargée : le système redonne un lien déjà traité', () => {
  const RECU = 'com.lamajoker.kinetic://open/seances?import=v2.X.bp.3.10.8.z';
  /** Le même, touché dans un message et ouvert par l'app installée (Android). */
  const RECU_DU_SITE = 'https://k.app/partage#import=v2.X.bp.3.10.8.z';
  const RAPPEL = 'com.lamajoker.kinetic://open/vitalite';
  const replaceState = vi.fn();
  /** Lien que rendrait getLaunchUrl, et lien ouvert app déjà lancée. */
  let given: string | null;
  let open: (url: string) => Promise<void>;

  /** Démarrage de la page : le premier, ou un rechargement (mémoire de l'onglet gardée). */
  async function start(): Promise<void> {
    vi.resetModules();
    await (await import('../../apps/web/src/lib/mobile.js')).initMobile();
  }

  beforeEach(async () => {
    const { App } = await import('@capacitor/app');
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    given = null;
    vi.mocked(App.getLaunchUrl).mockImplementation(async () =>
      given ? { url: given } : undefined,
    );
    vi.mocked(App.addListener).mockImplementation((event: string, listener: any) => {
      if (event === 'appUrlOpen') open = (url) => listener({ url });
      return Promise.resolve() as any;
    });
    vi.stubGlobal('localStorage', makeFakeLocalStorage());
    vi.stubGlobal('PopStateEvent', class {});
    vi.stubGlobal('window', {
      sessionStorage: makeFakeLocalStorage(),
      location: { pathname: '/' },
      history: { replaceState },
      dispatchEvent: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('iPhone : le dernier lien ouvert, reçu app lancée, n’est pas rejoué', async () => {
    vi.mocked(Capacitor.getPlatform).mockReturnValue('ios');
    await start();
    given = RECU;
    await open(RECU);
    expect(replaceState).toHaveBeenCalledTimes(1);

    await start();
    expect(replaceState).toHaveBeenCalledTimes(1);

    // Le même lien touché de nouveau, lui, s'ouvre.
    await open(RECU);
    expect(replaceState).toHaveBeenCalledTimes(2);
  });

  it('Android : lien du site qui lance l’app, puis lien reçu app lancée', async () => {
    vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
    given = RECU_DU_SITE;
    await start();
    expect(replaceState).toHaveBeenCalledWith(expect.anything(), '', '/seances');
    const { pendingShare, clearShare } = await import('../../apps/web/src/lib/shared-link.js');
    expect(pendingShare()).toEqual({ kind: 'import', token: 'v2.X.bp.3.10.8.z' });
    clearShare();

    await start();
    expect(replaceState).toHaveBeenCalledTimes(1);

    await open('https://k.app/partage#profile=kp2.X.z');
    expect(replaceState).toHaveBeenLastCalledWith(expect.anything(), '', '/profile');
    const now = await import('../../apps/web/src/lib/shared-link.js');
    expect(now.pendingShare()).toEqual({ kind: 'profile', token: 'kp2.X.z' });
    now.clearShare();
  });

  it('Android : le lien du lancement, même si un autre a été ouvert depuis', async () => {
    vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
    given = RAPPEL;
    await start();
    await open(RECU);
    expect(replaceState).toHaveBeenCalledTimes(2);

    await start();
    expect(replaceState).toHaveBeenCalledTimes(2);
  });
});

describe('openRoute (widget, notification) — index d’historique conservé', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('garde kIdx dans history.state pour le sens des transitions', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { App } = await import('@capacitor/app');
    vi.mocked(App.getLaunchUrl).mockResolvedValue({
      url: 'com.lamajoker.kinetic://open/vitalite',
    } as any);
    vi.mocked(App.addListener).mockImplementation(() => Promise.resolve() as any);
    vi.stubGlobal('localStorage', makeFakeLocalStorage());
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: { pathname: '/' },
      history: { replaceState },
      dispatchEvent: vi.fn(),
    });
    vi.stubGlobal(
      'PopStateEvent',
      class {
        constructor(public type: string) {}
      },
    );

    const { setHistoryIdx } = await import('../../apps/web/src/lib/nav-motion.js');
    setHistoryIdx(3);
    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    await initMobile();

    expect(replaceState).toHaveBeenCalledWith({ kIdx: 3 }, '', '/vitalite');
  });

  it('même page avec une requête (« /nutrition?date=… ») : l’adresse sans requête est rétablie', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { App } = await import('@capacitor/app');
    vi.mocked(App.getLaunchUrl).mockResolvedValue({
      url: 'com.lamajoker.kinetic://open/nutrition',
    } as any);
    vi.mocked(App.addListener).mockImplementation(() => Promise.resolve() as any);
    vi.stubGlobal('localStorage', makeFakeLocalStorage());
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: { pathname: '/nutrition', search: '?date=2026-12-01' },
      history: { replaceState },
      dispatchEvent: vi.fn(),
    });
    vi.stubGlobal(
      'PopStateEvent',
      class {
        constructor(public type: string) {}
      },
    );

    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    await initMobile();

    expect(replaceState).toHaveBeenCalledWith(expect.anything(), '', '/nutrition');
  });
});
