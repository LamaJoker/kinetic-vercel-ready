/**
 * App native : rafraîchissement automatique du jeton seulement au premier plan
 * (appStateChange → startAutoRefresh / stopAutoRefresh, recommandation Supabase).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  listeners: new Map<string, (arg: unknown) => unknown>(),
  auth: {
    startAutoRefresh: vi.fn(async () => undefined),
    stopAutoRefresh: vi.fn(async () => undefined),
  },
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: vi.fn(() => true) } }));
vi.mock('@capacitor/status-bar', () => ({
  StatusBar: { setStyle: vi.fn(), setBackgroundColor: vi.fn() },
  Style: { Dark: 'DARK', Light: 'LIGHT' },
}));
vi.mock('@capacitor/splash-screen', () => ({ SplashScreen: { hide: vi.fn() } }));
vi.mock('@capacitor/browser', () => ({ Browser: { close: vi.fn() } }));
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: { addListener: vi.fn() },
}));
vi.mock('@capacitor/app', () => ({
  App: {
    getLaunchUrl: vi.fn(async () => null),
    addListener: vi.fn((name: string, cb: (arg: unknown) => unknown) => {
      h.listeners.set(name, cb);
      return Promise.resolve({ remove: vi.fn() });
    }),
    exitApp: vi.fn(),
  },
}));
vi.mock('../../apps/web/src/lib/autotest', () => ({ runAutotest: vi.fn() }));
vi.mock('@kinetic/adapters-web', () => ({
  supabase: { auth: h.auth },
  closeAllLocalDatabases: vi.fn().mockResolvedValue(undefined),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  h.listeners.clear();
});

describe('initMobile — rafraîchissement du jeton', () => {
  it('arrière-plan : arrêté ; premier plan : relancé', async () => {
    vi.stubGlobal('window', { addEventListener: vi.fn(), location: { pathname: '/' } });
    vi.stubGlobal('document', { documentElement: { getAttribute: () => 'dark' } });
    const { initMobile } = await import('../../apps/web/src/lib/mobile.js');
    await initMobile();
    const onState = h.listeners.get('appStateChange');
    expect(onState).toBeDefined();
    onState!({ isActive: false });
    expect(h.auth.stopAutoRefresh).toHaveBeenCalledTimes(1);
    onState!({ isActive: true });
    expect(h.auth.startAutoRefresh).toHaveBeenCalledTimes(1);
  });
});
