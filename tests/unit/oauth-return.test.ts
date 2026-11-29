import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  APP_AUTH_CALLBACK_DEEP_LINK,
  isNativeApp,
  isPublicHttpsUrl,
  resolveCallbackUrl,
} from '../../packages/adapter-web/src/supabase/auth';
import {
  decodeOAuthParam,
  recallOAuthProvider,
  redactAuthUrl,
  rememberOAuthProvider,
} from '../../apps/web/src/lib/oauth-feedback';
import { oauthFailureMessage } from '../../apps/web/src/lib/oauth-messages';

vi.mock('@capacitor/browser', () => ({ Browser: { close: vi.fn(async () => undefined) } }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: vi.fn(() => true) } }));
vi.mock('@kinetic/adapters-web', () => ({
  supabase: null,
  closeAllLocalDatabases: vi.fn().mockResolvedValue(undefined),
}));

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

/** Origines de WebView ou de développement : jamais une adresse de retour native. */
const LOCAL_ORIGINS = [
  'https://localhost',
  'capacitor://localhost',
  'http://localhost',
  'file://',
  'ionic://localhost',
];

describe('resolveCallbackUrl', () => {
  it('web : origine courante + /auth-callback (le verifier PKCE est sur ce domaine)', () => {
    expect(
      resolveCallbackUrl({
        native: false,
        origin: 'https://kinetic.example.com',
        siteUrl: 'https://autre.example.com',
      }),
    ).toBe('https://kinetic.example.com/auth-callback');
  });

  it('app native avec URL publique HTTPS : relais /auth-callback?from=apk', () => {
    expect(
      resolveCallbackUrl({
        native: true,
        origin: 'https://localhost',
        siteUrl: 'https://kinetic.example.com/',
      }),
    ).toBe('https://kinetic.example.com/auth-callback?from=apk');
  });

  it.each([undefined, '', '   ', 'http://kinetic.example.com', 'https://localhost', 'pas une url'])(
    'app native sans URL publique valide (%s) : lien profond direct',
    (siteUrl) => {
      for (const origin of LOCAL_ORIGINS) {
        expect(resolveCallbackUrl({ native: true, origin, siteUrl })).toBe(
          APP_AUTH_CALLBACK_DEEP_LINK,
        );
      }
    },
  );

  it("app native : jamais d'origine locale (localhost, capacitor://, file://, http://)", () => {
    const sites = [
      undefined,
      'https://localhost:3000',
      'http://192.168.1.2',
      'https://x.localhost',
    ];
    for (const origin of LOCAL_ORIGINS) {
      for (const siteUrl of sites) {
        const url = resolveCallbackUrl({ native: true, origin, siteUrl });
        expect(url).not.toMatch(/localhost|^capacitor:|^file:|^http:|^ionic:/);
        expect(url.startsWith('https://') || url === APP_AUTH_CALLBACK_DEEP_LINK).toBe(true);
      }
    }
  });

  it('le lien profond correspond au schéma déclaré (Android et iOS)', () => {
    expect(APP_AUTH_CALLBACK_DEEP_LINK).toBe('com.lamajoker.kinetic://auth-callback');
  });
});

describe('isPublicHttpsUrl / isNativeApp', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('ne retient que les adresses HTTPS publiques', () => {
    expect(isPublicHttpsUrl('https://kinetic.example.com')).toBe(true);
    for (const bad of [...LOCAL_ORIGINS, 'https://127.0.0.1', null, undefined, '']) {
      expect(isPublicHttpsUrl(bad)).toBe(false);
    }
  });

  it('window.Capacitor seul (créé par @capacitor/core sur le web) ne suffit pas', () => {
    vi.stubGlobal('window', { Capacitor: {} });
    expect(isNativeApp()).toBe(false);
    vi.stubGlobal('window', { Capacitor: { isNativePlatform: () => false } });
    expect(isNativeApp()).toBe(false);
    vi.stubGlobal('window', { Capacitor: { isNativePlatform: () => true } });
    expect(isNativeApp()).toBe(true);
  });
});

describe('oauth-feedback', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('masque codes et jetons dans le journal', () => {
    const out = redactAuthUrl(
      'com.lamajoker.kinetic://auth-callback?code=abc123&from=apk#access_token=eyJsecret&refresh_token=r3fr3sh&token_type=bearer',
    );
    expect(out).not.toMatch(/abc123|eyJsecret|r3fr3sh/);
    expect(out).toContain('code=***');
    expect(out).toContain('access_token=***');
    expect(out).toContain('from=apk');
    expect(out).toContain('token_type=bearer');
  });

  it('nomme le fournisseur et dit quoi vérifier', () => {
    expect(oauthFailureMessage('github', 'Unsupported provider: provider is not enabled')).toMatch(
      /^La connexion GitHub n'a pas abouti : GitHub n'est pas activé dans Supabase/,
    );
    expect(
      oauthFailureMessage('github', 'The redirect_uri is not associated with this application.'),
    ).toMatch(/Redirect URLs.*auth\/v1\/callback/);
    expect(oauthFailureMessage('google', 'PKCE code verifier not found in storage')).toMatch(
      /^La connexion Google n'a pas abouti : la demande de connexion a expiré/,
    );
    expect(oauthFailureMessage(null, 'Boom')).toBe("La connexion n'a pas abouti : Boom");
  });

  it('lien e-mail expiré : demander un nouveau lien (pas « adresse e-mail non transmise »)', () => {
    const msg = oauthFailureMessage(null, 'Email link is invalid or has expired');
    expect(msg).toMatch(/^La connexion n'a pas abouti : le lien reçu par e-mail a expiré/);
    expect(msg).not.toMatch(/n'a pas transmis/);
    expect(oauthFailureMessage(null, 'otp_expired')).toMatch(/lien reçu par e-mail/);
    // Le cas « pas d'e-mail vérifié » reste reconnu.
    expect(
      oauthFailureMessage('github', 'Error getting user email from external provider'),
    ).toMatch(/GitHub n'a pas transmis d'adresse e-mail/);
  });

  it('décode error_description sans lever sur un % isolé', () => {
    expect(decodeOAuthParam('Access+denied%21')).toBe('Access denied!');
    expect(decodeOAuthParam('100%+sûr')).toBe('100% sûr');
  });

  it('mémorise le fournisseur pour la session', () => {
    vi.stubGlobal('sessionStorage', memoryStorage());
    expect(recallOAuthProvider()).toBeNull();
    rememberOAuthProvider('github');
    expect(recallOAuthProvider()).toBe('github');
    rememberOAuthProvider(null);
    expect(recallOAuthProvider()).toBeNull();
  });
});

describe('handleOAuthCallback (lien profond)', () => {
  let dispatched: Event[];
  let replaceState: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    dispatched = [];
    replaceState = vi.fn();
    const ls = memoryStorage();
    const ss = memoryStorage();
    vi.stubGlobal('localStorage', ls);
    vi.stubGlobal('sessionStorage', ss);
    vi.stubGlobal('window', {
      history: { replaceState },
      dispatchEvent: (e: Event) => {
        dispatched.push(e);
        return true;
      },
      location: { href: '' },
      localStorage: ls,
      sessionStorage: ss,
    });
    vi.stubGlobal(
      'PopStateEvent',
      class extends Event {
        constructor(type: string) {
          super(type);
        }
      },
    );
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
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.resetModules();
  });

  function makeSupabase(exchangeError: string | null = null) {
    return {
      auth: {
        setSession: vi.fn(async () => ({ data: { user: { id: 'abc12345' } }, error: null })),
        exchangeCodeForSession: vi.fn(async () => ({
          error: exchangeError ? { message: exchangeError } : null,
        })),
        getSession: vi.fn(async () => ({ data: { session: null } })),
      },
    };
  }

  function notified(): { kind: string; message: string } | undefined {
    const e = dispatched.find((ev) => ev.type === 'kinetic:notify') as
      | (Event & { detail: { kind: string; message: string } })
      | undefined;
    return e?.detail;
  }

  it('?code= : un seul échange avec le code nu, navigateur fermé, accueil', async () => {
    const { Browser } = await import('@capacitor/browser');
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabase();

    await handleOAuthCallback(supabase, `${APP_AUTH_CALLBACK_DEEP_LINK}?code=c0de`);

    expect(supabase.auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(supabase.auth.exchangeCodeForSession).toHaveBeenCalledWith('c0de');
    expect(vi.mocked(Browser.close)).toHaveBeenCalledTimes(1);
    expect(replaceState).toHaveBeenCalledWith({}, '', '/');
    expect(dispatched.some((e) => e.type === 'kinetic:auth-changed')).toBe(true);
    expect(notified()).toBeUndefined();
  });

  it('même lien reçu deux fois (getLaunchUrl + appUrlOpen) : pas de double échange', async () => {
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabase();
    const url = `${APP_AUTH_CALLBACK_DEEP_LINK}?code=c0de`;

    await Promise.all([handleOAuthCallback(supabase, url), handleOAuthCallback(supabase, url)]);
    await handleOAuthCallback(supabase, url);

    expect(supabase.auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
  });

  it('error_description : message clair, pas d’échange, retour à /login', async () => {
    window.sessionStorage.setItem('kinetic:oauth-provider', 'github');
    const { Browser } = await import('@capacitor/browser');
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabase();

    await handleOAuthCallback(
      supabase,
      `${APP_AUTH_CALLBACK_DEEP_LINK}?error=access_denied&error_description=The+user+has+denied+your+application+access.`,
    );

    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(notified()?.kind).toBe('error');
    expect(notified()?.message).toMatch(
      /^La connexion GitHub n'a pas abouti : l'accès a été refusé/,
    );
    expect(vi.mocked(Browser.close)).toHaveBeenCalled();
    expect(replaceState).toHaveBeenCalledWith({}, '', '/login');
  });

  it('échange refusé : message affiché, jamais le code dans le journal', async () => {
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabase('invalid flow state, no valid flow state found');

    await handleOAuthCallback(supabase, `${APP_AUTH_CALLBACK_DEEP_LINK}?code=s3cr3t-code`);

    expect(notified()?.message).toMatch(/n'a pas abouti : la demande de connexion a expiré/);
    expect(replaceState).toHaveBeenCalledWith({}, '', '/login');
    const log = localStorage.getItem('kinetic:auth-debug') ?? '';
    expect(log).toContain('code=***');
    expect(log).not.toContain('s3cr3t-code');
  });

  it('Browser.close qui échoue (vue déjà fermée) : aucune erreur', async () => {
    const { Browser } = await import('@capacitor/browser');
    vi.mocked(Browser.close).mockRejectedValueOnce(new Error('not open'));
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    await expect(
      handleOAuthCallback(makeSupabase(), `${APP_AUTH_CALLBACK_DEEP_LINK}?code=x`),
    ).resolves.toBeUndefined();
    expect(replaceState).toHaveBeenCalledWith({}, '', '/');
  });

  it('même erreur reçue plus tard (nouvel essai) : message à nouveau, navigateur fermé', async () => {
    const { Browser } = await import('@capacitor/browser');
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabase();
    const url = `${APP_AUTH_CALLBACK_DEEP_LINK}?error=access_denied&error_description=denied`;
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);

    await handleOAuthCallback(supabase, url);
    now.mockReturnValue(1_000_000 + 60_000);
    vi.mocked(Browser.close).mockClear();
    dispatched = [];
    await handleOAuthCallback(supabase, url);

    expect(notified()?.kind).toBe('error');
    expect(vi.mocked(Browser.close)).toHaveBeenCalledTimes(1);
    expect(replaceState).toHaveBeenLastCalledWith({}, '', '/login');
  });

  it('même erreur reçue deux fois au lancement (getLaunchUrl + appUrlOpen) : un seul message', async () => {
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabase();
    const url = `${APP_AUTH_CALLBACK_DEEP_LINK}?error_description=denied`;
    await handleOAuthCallback(supabase, url);
    await handleOAuthCallback(supabase, url);
    expect(dispatched.filter((e) => e.type === 'kinetic:notify')).toHaveLength(1);
  });

  it('code déjà échangé reçu à nouveau : pas de 2e échange, navigateur quand même fermé', async () => {
    const { Browser } = await import('@capacitor/browser');
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabase();
    const url = `${APP_AUTH_CALLBACK_DEEP_LINK}?code=c0de`;
    await handleOAuthCallback(supabase, url);
    vi.mocked(Browser.close).mockClear();
    await handleOAuthCallback(supabase, url);
    expect(supabase.auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(vi.mocked(Browser.close)).toHaveBeenCalledTimes(1);
    expect(notified()).toBeUndefined();
  });

  it('retour traité : le fournisseur mémorisé est oublié (pas de « GitHub » sur un échec de lien e-mail suivant)', async () => {
    const { rememberOAuthProvider: remember, recallOAuthProvider: recall } =
      await import('../../apps/web/src/lib/oauth-feedback.js');
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    remember('github');
    await handleOAuthCallback(makeSupabase(), `${APP_AUTH_CALLBACK_DEEP_LINK}?code=c0de-2`);
    expect(recall()).toBeNull();
  });

  it('jetons dans le hash : jamais écrits dans le journal', async () => {
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabase();
    await handleOAuthCallback(
      supabase,
      `${APP_AUTH_CALLBACK_DEEP_LINK}#access_token=eyJ.secret.sig&refresh_token=refr3sh&token_type=bearer`,
    );
    expect(supabase.auth.setSession).toHaveBeenCalledWith({
      access_token: 'eyJ.secret.sig',
      refresh_token: 'refr3sh',
    });
    const log = localStorage.getItem('kinetic:auth-debug') ?? '';
    expect(log).not.toMatch(/eyJ\.secret|refr3sh/);
  });
  it('lien rejoué au relancement (code déjà utilisé) avec une session ouverte : pas de déconnexion, pas d’erreur', async () => {
    // iOS : la WebView rechargée relit le dernier lien (getLaunchUrl) ; le code est déjà échangé.
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabase('invalid flow state, no valid flow state found');
    supabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: 'abc12345' } } },
    } as never);

    await handleOAuthCallback(supabase, `${APP_AUTH_CALLBACK_DEEP_LINK}?code=deja-utilise`);

    expect(notified()).toBeUndefined(); // aucun message d'échec
    expect(replaceState).not.toHaveBeenCalled(); // reste où il est, pas d'écran de connexion
    expect(dispatched.some((e) => e.type === 'kinetic:auth-changed')).toBe(false);
    const log = localStorage.getItem('kinetic:auth-debug') ?? '';
    expect(log).toContain('session déjà ouverte');
    expect(log).not.toContain('deja-utilise');
  });

  it('code refusé SANS session ouverte : échec signalé comme avant', async () => {
    const { handleOAuthCallback } = await import('../../apps/web/src/lib/mobile.js');
    const supabase = makeSupabase('invalid flow state, no valid flow state found');
    await handleOAuthCallback(supabase, `${APP_AUTH_CALLBACK_DEEP_LINK}?code=refuse`);
    expect(notified()?.kind).toBe('error');
    expect(replaceState).toHaveBeenCalledWith({}, '', '/login');
  });
});
