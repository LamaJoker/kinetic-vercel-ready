/**
 * Page /auth-callback : retour OAuth / lien magique sur le web et relais vers
 * l'app installée (?from=apk), dans le navigateur du téléphone (Chrome Custom
 * Tabs sur Android, SFSafariViewController sur iPhone).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const exchangeCodeForSession = vi.fn(async (_code: string) => ({ error: null }));
const setSession = vi.fn(async (_tokens: unknown) => ({ error: null }));
type Session = { access_token: string; refresh_token: string; user: { id: string } };
/** Session du site dans ce navigateur (null : déconnecté). */
let webSession: Session | null = null;
/** Écouteurs posés par la page (connexion reçue pendant l'attente). */
let authListeners: Array<(event: string, session: Session | null) => void> = [];

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: vi.fn(() => false) } }));
vi.mock('@kinetic/adapters-web', () => ({
  APP_AUTH_CALLBACK_DEEP_LINK: 'com.lamajoker.kinetic://auth-callback',
  supabase: {
    auth: {
      exchangeCodeForSession: (code: string) => exchangeCodeForSession(code),
      getSession: async () => ({ data: { session: webSession }, error: null }),
      setSession: (tokens: unknown) => setSession(tokens),
      onAuthStateChange: (listener: (typeof authListeners)[number]) => {
        authListeners.push(listener);
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
  },
}));

const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

let navigations: string[];
let clicked: string[];
let replaceState: ReturnType<typeof vi.fn>;

function setup(url: string, userAgent: string): void {
  const parsed = new URL(url);
  navigations = [];
  clicked = [];
  replaceState = vi.fn();
  const location = {
    pathname: parsed.pathname,
    search: parsed.search,
    hash: parsed.hash,
    origin: parsed.origin,
    get href(): string {
      return parsed.href;
    },
    set href(next: string) {
      navigations.push(next);
    },
  };
  const store = new Map<string, string>();
  const memory = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  vi.stubGlobal('sessionStorage', memory);
  vi.stubGlobal('navigator', { userAgent });
  vi.stubGlobal('window', {
    location,
    history: { replaceState },
    dispatchEvent: () => true,
    sessionStorage: memory,
  });
  vi.stubGlobal('document', {
    body: { appendChild: vi.fn(), removeChild: vi.fn() },
    createElement: () => {
      const a = {
        href: '',
        style: {} as Record<string, string>,
        click: () => clicked.push(a.href),
      };
      return a;
    },
  });
  vi.stubGlobal(
    'PopStateEvent',
    class extends Event {
      constructor(type: string) {
        super(type);
      }
    },
  );
}

async function runPage(): Promise<
  ReturnType<typeof import('../../apps/web/src/pages/auth-callback.page').authCallback>
> {
  const { authCallback } = await import('../../apps/web/src/pages/auth-callback.page');
  const page = authCallback();
  const ready = page.init();
  await vi.advanceTimersByTimeAsync(1_000);
  await ready;
  return page;
}

describe('page /auth-callback', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    exchangeCodeForSession.mockClear();
    setSession.mockClear();
    webSession = null;
    authListeners = [];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('web : échange le code une fois, puis accueil', async () => {
    setup('https://kinetic.example.com/auth-callback?code=c0de', ANDROID_UA);
    const page = await runPage();
    expect(exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(exchangeCodeForSession).toHaveBeenCalledWith('c0de');
    expect(page.error).toBeNull();
    expect(replaceState).toHaveBeenLastCalledWith({}, '', '/');
  });

  it('relais Android : pas d’échange ici (verifier dans l’app), lien profond + intent://', async () => {
    setup('https://kinetic.example.com/auth-callback?from=apk&code=c0de', ANDROID_UA);
    const page = await runPage();
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(page.apkDeepLink).toBe('com.lamajoker.kinetic://auth-callback?code=c0de');
    expect(clicked).toEqual(['com.lamajoker.kinetic://auth-callback?code=c0de']);
    expect(navigations).toEqual([
      'intent://auth-callback?code=c0de#Intent;scheme=com.lamajoker.kinetic;package=com.lamajoker.kinetic;end',
    ]);
  });

  it('relais iPhone : jamais d’adresse intent:// (Safari afficherait « adresse non valide »)', async () => {
    setup('https://kinetic.example.com/auth-callback?from=apk&code=c0de', IPHONE_UA);
    const page = await runPage();
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(page.apkDeepLink).toBe('com.lamajoker.kinetic://auth-callback?code=c0de');
    expect(clicked).toEqual(['com.lamajoker.kinetic://auth-callback?code=c0de']);
    expect(navigations.some((u) => u.startsWith('intent:'))).toBe(false);
  });

  it('web : erreur GitHub affichée en français, adresse nettoyée, retour à /login', async () => {
    setup(
      'https://kinetic.example.com/auth-callback?error=access_denied&error_description=The+user+has+denied+your+application+access.',
      ANDROID_UA,
    );
    window.sessionStorage.setItem('kinetic:oauth-provider', 'github');
    const page = await runPage();
    expect(page.error).toMatch(/^La connexion GitHub n'a pas abouti : l'accès a été refusé/);
    expect(replaceState).toHaveBeenCalledWith({}, '', '/auth-callback');
    expect(page.retryHref).toBe('/login');
    expect(page.retryLabel).toBe('Réessayer la connexion');
  });

  it("relais : l'erreur est renvoyée à l'app (pas de /login dans le navigateur du téléphone)", async () => {
    setup(
      'https://kinetic.example.com/auth-callback?from=apk&error=access_denied&error_description=The+user+has+denied+your+application+access.',
      ANDROID_UA,
    );
    const page = await runPage();
    expect(page.error).toMatch(/n'a pas abouti/);
    const back =
      'com.lamajoker.kinetic://auth-callback?error_description=The%20user%20has%20denied%20your%20application%20access.';
    expect(page.retryHref).toBe(back);
    expect(page.retryLabel).toBe('Revenir dans Kinetic');
    // Tentative d'ouverture automatique : l'app affiche le message et ferme le navigateur.
    expect(clicked).toEqual([back]);
  });

  // Lien envoyé par quelqu'un d'autre : accepter ses jetons connecterait l'app à SON compte,
  // où partiraient ensuite les séances, repas et pesées.
  it.each([
    'https://kinetic.example.com/auth-callback#access_token=eyJ.autre.compte&refresh_token=refr3sh&token_type=bearer',
    'https://kinetic.example.com/auth-callback?access_token=eyJ.autre.compte&refresh_token=refr3sh',
    'https://kinetic.example.com/auth-callback?from=apk#access_token=eyJ.autre.compte&refresh_token=refr3sh',
  ])('jetons dans l’adresse : jamais acceptés ni relayés à l’app (%s)', async (url) => {
    setup(url, ANDROID_UA);
    const page = await runPage();
    expect(setSession).not.toHaveBeenCalled();
    expect(page.apkDeepLink).toBe('');
    expect(clicked).toEqual([]);
    expect(navigations).toEqual([]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(page.error).toMatch(/aucun code de connexion reçu/);
  });

  // com.lamajoker.kinetic:// peut être déclaré par une autre app Android : la session du site
  // ne doit jamais y être écrite.
  it('relais sans code, déjà connecté sur le site : aucun jeton dans un lien vers l’app', async () => {
    webSession = { access_token: 'eyJ.ma.session', refresh_token: 'refr3sh', user: { id: 'moi' } };
    setup('https://kinetic.example.com/auth-callback?from=apk', ANDROID_UA);
    const page = await runPage();
    expect(page.apkDeepLink).toBe('');
    expect([...clicked, ...navigations]).toEqual([]);
    expect(replaceState).toHaveBeenLastCalledWith({}, '', '/');
  });

  it('relais sans code, connexion au site pendant l’attente : toujours aucun jeton dans un lien', async () => {
    setup('https://kinetic.example.com/auth-callback?from=apk', ANDROID_UA);
    const page = await runPage();
    const session = {
      access_token: 'eyJ.ma.session',
      refresh_token: 'refr3sh',
      user: { id: 'moi' },
    };
    authListeners.forEach((listener) => listener('SIGNED_IN', session));
    await vi.advanceTimersByTimeAsync(500);
    expect(page.apkDeepLink).toBe('');
    expect([...clicked, ...navigations]).toEqual([]);
    expect(replaceState).toHaveBeenLastCalledWith({}, '', '/');
  });
});
