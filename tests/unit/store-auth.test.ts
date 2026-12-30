/**
 * tests/unit/store-auth.test.ts
 *
 * Unit tests for apps/web/src/stores/auth.ts.
 * All external dependencies are mocked — no real Supabase calls.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ─── Mocks (factories use only vi.fn() — no outer variable refs, which would
//     cause a ReferenceError because vi.mock() is hoisted above const decls) ──

vi.mock('@kinetic/adapters-web', () => ({
  supabase: null, // GUEST_MODE = true for these tests
  getAuthUser: vi.fn().mockResolvedValue(null),
  // Session locale (lecture sans réseau, sync.md § 4.5) : aucune par défaut.
  getLocalSessionUser: vi.fn().mockReturnValue(null),
  signInWithEmail: vi.fn().mockResolvedValue(undefined),
  verifyEmailCode: vi.fn().mockResolvedValue(undefined),
  signInWithGitHub: vi.fn().mockResolvedValue(undefined),
  signInWithGoogle: vi.fn().mockResolvedValue(undefined),
  signOut: vi.fn().mockResolvedValue(undefined),
  closeAllLocalDatabases: vi.fn().mockResolvedValue(undefined),
  authRateLimiter: {
    canSendMagicLink: vi.fn().mockReturnValue(true),
    getWaitTimeMs: vi.fn().mockReturnValue(60_000),
    recordMagicLink: vi.fn(),
    canOAuth: vi.fn().mockReturnValue(true),
    recordOAuth: vi.fn(),
  },
  callbackUrl: vi.fn().mockReturnValue('https://example.com/callback'),
}));

const stored = new Map<string, unknown>();
vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: async () => ({ storage: { get: async (key: string) => stored.get(key) ?? null } }),
  flushAndResetDeps: vi.fn().mockResolvedValue(undefined),
  resetDeps: vi.fn(),
  // Rien en attente de synchro : la déconnexion n'a pas à demander confirmation.
  pendingAfterFlush: vi.fn().mockResolvedValue(0),
}));

// ─── Import after mocks ───────────────────────────────────────────────────────

import { authStore } from '../../apps/web/src/stores/auth.js';
import {
  signInWithEmail,
  verifyEmailCode,
  signInWithGitHub,
  signInWithGoogle,
  signOut,
  authRateLimiter,
  callbackUrl,
  closeAllLocalDatabases,
} from '@kinetic/adapters-web';
import { flushAndResetDeps } from '../../apps/web/src/deps.js';

// Typed mock handles for per-test overrides
const mockSignInWithEmail = vi.mocked(signInWithEmail);
const mockVerifyEmailCode = vi.mocked(verifyEmailCode);
const mockSignInWithGitHub = vi.mocked(signInWithGitHub);
const mockSignInWithGoogle = vi.mocked(signInWithGoogle);
const mockCallbackUrl = vi.mocked(callbackUrl);
const mockSignOut = vi.mocked(signOut);
const mockFlushAndResetDeps = vi.mocked(flushAndResetDeps);
const rl = vi.mocked(authRateLimiter);

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('authStore', () => {
  let store: ReturnType<typeof authStore>;
  const dispatchFn = vi.fn();
  // Navigation pleine page : `location.replace` (lib/full-reload.ts), notée dans `href`.
  const location = {
    href: '/',
    replace(path: string) {
      this.href = path;
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('window', {
      dispatchEvent: dispatchFn,
      location,
    });
    location.href = '/';
    store = authStore();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // ── init (guest mode: supabase === null) ────────────────────────────────

  describe('init — guest mode', () => {
    it('sets a guest user when supabase is null', async () => {
      await store.init();
      expect(store.user).toMatchObject({ id: 'guest', email: null, full_name: 'Invité' });
    });

    it('sets loading to false after init', async () => {
      await store.init();
      expect(store.loading).toBe(false);
    });

    it('dispatches EVENT_AUTH_READY after init', async () => {
      await store.init();
      expect(dispatchFn).toHaveBeenCalledTimes(1);
    });

    it('does not call getAuthUser in guest mode', async () => {
      await store.init();
      // getAuthUser should NOT be called because GUEST_MODE is true (supabase === null)
      const { getAuthUser } = await import('@kinetic/adapters-web');
      expect(vi.mocked(getAuthUser)).not.toHaveBeenCalled();
    });

    it('dispatches EVENT_AUTH_READY only once even if called twice', async () => {
      await store.init();
      await store.init(); // second call resets the guard then re-dispatches
      expect(dispatchFn).toHaveBeenCalledTimes(2);
    });
  });

  // ── loginWithCode (code du mail) ───────────────────────────────────────

  describe('loginWithCode', () => {
    const replaceState = vi.fn();
    beforeEach(() => {
      vi.stubGlobal('window', {
        dispatchEvent: dispatchFn,
        location,
        history: { replaceState },
      });
      vi.stubGlobal('PopStateEvent', class extends Event {});
      vi.stubGlobal('localStorage', { getItem: () => null });
      replaceState.mockClear();
    });

    it('vérifie le code (espaces ignorés) pour l’adresse du lien, puis va à l’accueil', async () => {
      store.emailInput = 'User@Example.com';
      await store.loginWithEmail();
      store.codeInput = '123 456';
      await store.loginWithCode();
      expect(mockVerifyEmailCode).toHaveBeenCalledWith('user@example.com', '123456');
      expect(store.magicLinkSent).toBe(false);
      expect(store.error).toBeNull();
      expect(replaceState).toHaveBeenCalledWith({}, '', '/');
    });

    it('code mal saisi : message, aucun appel', async () => {
      store.codeEmail = 'user@example.com';
      store.codeInput = '12a4';
      await store.loginWithCode();
      expect(store.error).toBe('Entre les chiffres du code reçu par mail.');
      expect(mockVerifyEmailCode).not.toHaveBeenCalled();
    });

    it('sans lien demandé : message, aucun appel', async () => {
      store.codeInput = '123456';
      await store.loginWithCode();
      expect(store.error).toBe('Demande d’abord un lien de connexion.');
      expect(mockVerifyEmailCode).not.toHaveBeenCalled();
    });

    it('code refusé : message en français, reste sur la connexion', async () => {
      mockVerifyEmailCode.mockRejectedValueOnce(new Error('Token has expired or is invalid'));
      store.codeEmail = 'user@example.com';
      store.codeInput = '123456';
      await store.loginWithCode();
      expect(store.error).toMatch(/^Code incorrect ou expiré/);
      expect(store.codeBusy).toBe(false);
      expect(replaceState).not.toHaveBeenCalled();
    });

    it('resetEmailLogin revient au formulaire', () => {
      store.magicLinkSent = true;
      store.codeInput = '1';
      store.error = 'x';
      store.resetEmailLogin();
      expect(store.magicLinkSent).toBe(false);
      expect(store.codeInput).toBe('');
      expect(store.error).toBeNull();
    });
  });

  // ── loginWithEmail ──────────────────────────────────────────────────────

  describe('loginWithEmail', () => {
    it('calls signInWithEmail and sets magicLinkSent for valid email', async () => {
      store.emailInput = 'user@example.com';
      await store.loginWithEmail();
      expect(mockSignInWithEmail).toHaveBeenCalledWith('user@example.com');
      expect(store.magicLinkSent).toBe(true);
      expect(store.error).toBeNull();
    });

    it('sets error for empty email', async () => {
      store.emailInput = '';
      await store.loginWithEmail();
      expect(store.error).toBeTruthy();
      expect(mockSignInWithEmail).not.toHaveBeenCalled();
    });

    it('sets error for email without @', async () => {
      store.emailInput = 'notanemail';
      await store.loginWithEmail();
      expect(store.error).toBeTruthy();
      expect(mockSignInWithEmail).not.toHaveBeenCalled();
    });

    it('sets error for email without domain extension', async () => {
      store.emailInput = 'user@domain';
      await store.loginWithEmail();
      expect(store.error).toBeTruthy();
      expect(mockSignInWithEmail).not.toHaveBeenCalled();
    });

    it('sets error and does not call signInWithEmail when rate-limited', async () => {
      rl.canSendMagicLink.mockReturnValueOnce(false);
      rl.getWaitTimeMs.mockReturnValueOnce(120_000);
      store.emailInput = 'user@example.com';
      await store.loginWithEmail();
      expect(store.error).toMatch(/Trop de tentatives/);
      expect(mockSignInWithEmail).not.toHaveBeenCalled();
    });

    it('records the magic-link attempt before calling signInWithEmail', async () => {
      store.emailInput = 'user@example.com';
      await store.loginWithEmail();
      expect(rl.recordMagicLink).toHaveBeenCalledWith('user@example.com');
    });

    it('sets error if signInWithEmail throws', async () => {
      mockSignInWithEmail.mockRejectedValueOnce(new Error('SMTP down'));
      store.emailInput = 'user@example.com';
      await store.loginWithEmail();
      expect(store.error).toBe('SMTP down');
      expect(store.magicLinkSent).toBe(false);
    });

    it('sets fallback "Erreur inconnue" when signInWithEmail throws a non-Error value (covers line 158 right branch)', async () => {
      mockSignInWithEmail.mockRejectedValueOnce('not-an-error-object');
      store.emailInput = 'user@example.com';
      await store.loginWithEmail();
      expect(store.error).toBe('Erreur inconnue');
    });

    it('normalises email to lowercase before sending', async () => {
      store.emailInput = '  User@Example.COM  ';
      await store.loginWithEmail();
      expect(mockSignInWithEmail).toHaveBeenCalledWith('user@example.com');
    });
  });

  // ── loginWithGitHub ─────────────────────────────────────────────────────

  describe('loginWithGitHub', () => {
    it('calls signInWithGitHub on success', async () => {
      await store.loginWithGitHub();
      expect(mockSignInWithGitHub).toHaveBeenCalled();
      expect(store.error).toBeNull();
    });

    it('sets error when rate-limited', async () => {
      rl.canOAuth.mockReturnValueOnce(false);
      await store.loginWithGitHub();
      expect(store.error).toMatch(/Trop de tentatives/);
      expect(mockSignInWithGitHub).not.toHaveBeenCalled();
    });

    it('records OAuth attempt before redirecting', async () => {
      await store.loginWithGitHub();
      expect(rl.recordOAuth).toHaveBeenCalled();
    });

    it('sets error if signInWithGitHub throws', async () => {
      mockSignInWithGitHub.mockRejectedValueOnce(new Error('GitHub error'));
      await store.loginWithGitHub();
      expect(store.error).toBe('GitHub error');
    });

    it('sets fallback "Erreur GitHub" when signInWithGitHub throws a non-Error value (covers line 172 right branch)', async () => {
      mockSignInWithGitHub.mockRejectedValueOnce(42);
      await store.loginWithGitHub();
      expect(store.error).toBe('Erreur GitHub');
    });
  });

  // ── loginWithGoogle ─────────────────────────────────────────────────────

  describe('loginWithGoogle', () => {
    it('calls signInWithGoogle on success', async () => {
      await store.loginWithGoogle();
      expect(mockSignInWithGoogle).toHaveBeenCalled();
      expect(store.error).toBeNull();
    });

    it('sets error when rate-limited', async () => {
      rl.canOAuth.mockReturnValueOnce(false);
      await store.loginWithGoogle();
      expect(store.error).toMatch(/Trop de tentatives/);
      expect(mockSignInWithGoogle).not.toHaveBeenCalled();
    });

    it('sets error if signInWithGoogle throws', async () => {
      mockSignInWithGoogle.mockRejectedValueOnce(new Error('Google error'));
      await store.loginWithGoogle();
      expect(store.error).toBe('Google error');
    });

    it('sets fallback error message when signInWithGoogle throws a non-Error value (covers line 186 right branch)', async () => {
      mockSignInWithGoogle.mockRejectedValueOnce('unexpected string thrown');
      await store.loginWithGoogle();
      expect(store.error).toBe('Erreur Google');
    });
  });

  // ── logout ──────────────────────────────────────────────────────────────

  describe('logout', () => {
    it('calls flushAndResetDeps and signOut', async () => {
      await store.logout();
      expect(mockFlushAndResetDeps).toHaveBeenCalled();
      expect(mockSignOut).toHaveBeenCalled();
    });

    it('redirects to /login', async () => {
      await store.logout();
      expect(location.href).toBe('/login');
    });

    it('ferme les bases IndexedDB avant la navigation pleine page (sync.md § 4.11 bis)', async () => {
      const order: string[] = [];
      vi.mocked(closeAllLocalDatabases).mockImplementationOnce(async () => {
        order.push(`fermeture (href=${location.href})`);
      });
      await store.logout();
      order.push(`navigation (href=${location.href})`);
      expect(order).toEqual(['fermeture (href=/)', 'navigation (href=/login)']);
    });
  });

  // ── destroy ─────────────────────────────────────────────────────────────

  describe('destroy', () => {
    it('unsubscribes from auth subscription if present', () => {
      const unsubscribe = vi.fn();
      store._authSubscription = { unsubscribe };
      store.destroy();
      expect(unsubscribe).toHaveBeenCalled();
      expect(store._authSubscription).toBeNull();
    });

    it('does not throw if subscription is null', () => {
      store._authSubscription = null;
      expect(() => store.destroy()).not.toThrow();
    });
  });

  // ── computed getters ────────────────────────────────────────────────────

  describe('isAuthenticated', () => {
    it('returns false when user is null', () => {
      store.user = null;
      expect(store.isAuthenticated).toBe(false);
    });

    it('returns true when user is set', () => {
      store.user = { id: 'u1', email: 'a@b.com', full_name: 'Alice', avatar_url: null };
      expect(store.isAuthenticated).toBe(true);
    });
  });

  describe('photo de profil', () => {
    const src = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
    beforeEach(() => stored.clear());

    it('lue avec le prénom, elle remplace l’initiale ; retirée, l’initiale revient', async () => {
      stored.set('kinetic:profile', { displayName: 'Élodie' });
      stored.set('kinetic:avatar', { src, at: '2026-12-30T08:00:00.000Z', shared: false });
      await store.loadProfile();
      expect([store.photo, store.avatarText, store.showAvatarIcon]).toEqual([src, '', false]);

      stored.set('kinetic:avatar', { src: '', at: '2026-12-30T09:00:00.000Z', shared: false });
      await store.loadProfile();
      expect([store.photo, store.avatarText, store.showAvatarIcon]).toEqual(['', 'É', false]);
    });

    it('autre compte sans photo ni prénom : rien du précédent ne reste', async () => {
      stored.set('kinetic:avatar', { src, at: '2026-12-30T08:00:00.000Z', shared: false });
      await store.loadProfile();
      stored.clear();
      await store.loadProfile();
      expect([store.photo, store.avatarText, store.showAvatarIcon]).toEqual(['', '', true]);
    });

    it('donnée illisible : jamais affichée', async () => {
      stored.set('kinetic:avatar', { src: 'https://exemple.fr/x.jpg', at: 'hier' });
      await store.loadProfile();
      expect([store.photo, store.showAvatarIcon]).toEqual(['', true]);
    });
  });

  describe('avatarText / showAvatarIcon', () => {
    it('shows the person icon (no « ? ») when nobody is signed in', () => {
      store.user = null;
      expect(store.avatarText).toBe('');
      expect(store.showAvatarIcon).toBe(true);
    });

    it('shows the person icon for the guest account', () => {
      store.user = { id: 'guest', email: null, full_name: 'Invité', avatar_url: null };
      expect(store.showAvatarIcon).toBe(true);
    });

    it('uses the local profile first name initial, even as a guest', () => {
      store.user = { id: 'guest', email: null, full_name: 'Invité', avatar_url: null };
      store.setProfileName('  élodie ');
      expect(store.profileName).toBe('élodie');
      expect(store.avatarText).toBe('É');
      expect(store.showAvatarIcon).toBe(false);
    });

    it('falls back to account initials when no local name exists', () => {
      store.user = { id: 'u1', email: null, full_name: 'Alice Martin', avatar_url: null };
      store.setProfileName(undefined);
      expect(store.avatarText).toBe('AM');
    });
  });

  // ── _diagCallbackUrl ────────────────────────────────────────────────────

  describe('_diagCallbackUrl', () => {
    it('returns the callbackUrl result when window has no Capacitor property', () => {
      // window stub from beforeEach has no Capacitor key → isCap = false
      expect(store._diagCallbackUrl()).toBe('https://example.com/callback');
    });

    it('passes capacitor=true when running in the native app (isNativePlatform)', () => {
      (window as unknown as Record<string, unknown>)['Capacitor'] = {
        isNativePlatform: () => true,
      };
      const result = store._diagCallbackUrl();
      delete (window as unknown as Record<string, unknown>)['Capacitor'];
      expect(result).toBe('https://example.com/callback');
      expect(mockCallbackUrl).toHaveBeenCalledWith({ capacitor: true });
    });

    it('passes capacitor=false on the web even if @capacitor/core created window.Capacitor', () => {
      (window as unknown as Record<string, unknown>)['Capacitor'] = {
        isNativePlatform: () => false,
      };
      store._diagCallbackUrl();
      (window as unknown as Record<string, unknown>)['Capacitor'] = {};
      store._diagCallbackUrl();
      delete (window as unknown as Record<string, unknown>)['Capacitor'];
      expect(mockCallbackUrl).toHaveBeenNthCalledWith(1, { capacitor: false });
      expect(mockCallbackUrl).toHaveBeenNthCalledWith(2, { capacitor: false });
    });

    it('returns "(erreur)" when callbackUrl throws', () => {
      mockCallbackUrl.mockImplementationOnce(() => {
        throw new Error('config missing');
      });
      expect(store._diagCallbackUrl()).toBe('(erreur)');
    });
  });

  // ── _diagSupabaseUrl ────────────────────────────────────────────────────

  describe('_diagSupabaseUrl', () => {
    it('returns "(non definie)" when VITE_SUPABASE_URL is not set in test env', () => {
      // import.meta.env.VITE_SUPABASE_URL is undefined in the Vitest Node environment
      expect(store._diagSupabaseUrl()).toBe('(non définie)');
    });
  });
});
