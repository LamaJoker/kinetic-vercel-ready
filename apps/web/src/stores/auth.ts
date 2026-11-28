/**
 * stores/auth.ts
 *
 * FIX #1 : dispatchAuthReady() appelé UNE SEULE FOIS.
 *   Avant : appelé dans finally() ET dans onAuthStateChange → double navigation.
 *   Après : seul le finally() dispatche. onAuthStateChange réagit uniquement
 *   aux changements APRÈS l'init initiale (ex: logout, refresh de token).
 *
 * FIX #4 : Logging explicite si la clé Supabase a un format inconnu — l'app
 *   ne se dégrade pas silencieusement en mode guest sans avertissement console.
 *
 * FIX #5 : Timeout porté à 8s (cold starts Supabase / 3G). Plus important :
 *   si onAuthStateChange arrive APRÈS le timeout (user connecté sur réseau lent),
 *   on rebascule sur HybridStorage au lieu de rester bloqué en mode local.
 */
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import {
  supabase,
  getAuthUser,
  getLocalSessionUser,
  signInWithEmail,
  signInWithGitHub,
  signInWithGoogle,
  signOut,
  authRateLimiter,
  callbackUrl,
} from '@kinetic/adapters-web';
import type { AuthUser } from '@kinetic/adapters-web';
import { STORAGE_KEYS } from '@kinetic/core';
import { isValidEmail } from '../lib/security.js';
import { flushAndResetDeps, resetDeps, pendingAfterFlush } from '../deps';
import { avatarText as computeAvatarText } from '../lib/avatar.js';
import { fullReload } from '../lib/full-reload';
import { rememberOAuthProvider } from '../lib/oauth-feedback';

// FIX #4 : Log explicite plutôt que dégradation silencieuse
const SUPABASE_URL = import.meta.env['VITE_SUPABASE_URL'] as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env['VITE_SUPABASE_ANON_KEY'] as string | undefined;

const GUEST_MODE = supabase === null;

if (GUEST_MODE && SUPABASE_URL && !SUPABASE_URL.includes('xxxxxxxxxxxxxxxxxxxx')) {
  // L'URL est configurée mais le client est null → clé probablement invalide
  console.warn(
    '[auth] Supabase client is null. Check VITE_SUPABASE_ANON_KEY format. ' +
      'Expected: starts with "eyJ" (JWT) or "sb_publishable_". ' +
      `Got: "${SUPABASE_ANON_KEY?.slice(0, 20) ?? 'undefined'}..."`,
  );
}

/** Utilisateur d'une session Supabase (sans appel réseau). */
function sessionUser(session: Session): AuthUser {
  const meta = session.user.user_metadata ?? {};
  return {
    id: session.user.id,
    email: session.user.email ?? null,
    avatar_url: typeof meta['avatar_url'] === 'string' ? meta['avatar_url'] : null,
    full_name: typeof meta['full_name'] === 'string' ? meta['full_name'] : null,
  };
}

let _authReadyDispatched = false; // FIX #1 : guard contre le double dispatch

function dispatchAuthReady(): void {
  if (_authReadyDispatched) return; // FIX #1 : idempotent
  _authReadyDispatched = true;
  window.dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_AUTH_READY));
}

export function authStore() {
  return {
    user: null as AuthUser | null,
    loading: true,
    error: null as string | null,
    magicLinkSent: false,
    emailInput: '',
    /** FIX #5 : track si on est déjà allé chercher l'user une fois */
    _initDone: false,
    /** H5 FIX : handle pour unsubscribe à la destruction */
    _authSubscription: null as { unsubscribe: () => void } | null,
    /** Nom de profil local (Profil → prénom), renseigné par les pages accueil et profil. */
    profileName: '',
    /** Déconnexion demandée alors que des modifications ne sont pas encore dans le cloud. */
    showLogoutWarning: false,
    logoutPendingCount: 0,
    loggingOut: false,

    async init(): Promise<void> {
      _authReadyDispatched = false; // reset au cas où le store est réinstancié

      try {
        if (GUEST_MODE) {
          this.user = { id: 'guest', email: null, full_name: 'Invité', avatar_url: null };
          return;
        }

        // CRITIQUE : sur /auth-callback?code=..., NE PAS appeler getAuthUser ici.
        // getAuthUser → getUser → getSession dans Supabase auth-js, et getSession
        // wipe le code-verifier PKCE si elle trouve UN truc invalide sous
        // `kinetic-auth` dans localStorage (data corrompue, ancienne version, etc.).
        // Si on wipe le verifier AVANT que auth-callback.page.ts appelle
        // exchangeCodeForSession, l'échange échoue avec "PKCE code verifier not
        // found in storage". On laisse auth-callback faire l'échange en premier,
        // puis onAuthStateChange ci-dessous capture le SIGNED_IN et set this.user.
        const isAuthCallbackWithCode =
          typeof window !== 'undefined' &&
          typeof window.location?.pathname === 'string' &&
          window.location.pathname.startsWith('/auth-callback') &&
          new URLSearchParams(window.location.search ?? '').has('code');

        // Session enregistrée sur l'appareil (lecture locale, sans réseau, même expirée) :
        // l'app démarre tout de suite sur la base du compte, même hors-ligne
        // (docs/architecture/sync.md § 4.5). Le premier écran n'attend plus le réseau.
        const localUser = isAuthCallbackWithCode ? null : getLocalSessionUser();
        if (localUser) {
          this.user = localUser;
          this._initDone = true;
          this.loading = false;
          dispatchAuthReady();
        }

        let user: AuthUser | null = null;
        if (!isAuthCallbackWithCode) {
          // Validation réseau (profil à jour), hors du chemin critique quand une session
          // locale existe. FIX #5 : timeout 8 s pour les connexions lentes.
          const userPromise = getAuthUser();
          const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000));
          user = await Promise.race([userPromise, timeout]);
        }
        // Hors-ligne ou réseau lent : la session locale reste valable. Une session
        // révoquée est signalée par SIGNED_OUT (rafraîchissement refusé).
        this.user = user ?? localUser;
        this._initDone = true;

        // FIX #1 : onAuthStateChange NE dispatche plus authReady.
        //   Il gère uniquement les transitions POST-init :
        //   - SIGNED_IN après un magic link / OAuth (si l'init a timeout)
        //   - SIGNED_OUT sur logout
        //   - TOKEN_REFRESHED en arrière-plan
        const {
          data: { subscription },
        } = supabase!.auth.onAuthStateChange(
          async (event: AuthChangeEvent, session: Session | null) => {
            if (session?.user) {
              const freshUser = await getAuthUser();
              // Hors-ligne, getAuthUser échoue : l'utilisateur de la session fait foi.
              this.user = freshUser ?? sessionUser(session);

              // FIX #5 : Si l'init avait timeout (user null), on rebascule les deps
              // sur HybridStorage maintenant qu'on sait que l'user est connecté.
              if (!this._initDone || !freshUser) {
                this._initDone = true;
                resetDeps(); // force la reconstruction avec SupabaseStorage
                // Note : les stores Alpine rechargeront leurs données au prochain getDeps()
              }
            } else if (event === 'SIGNED_OUT') {
              // Déconnexion explicite : réinitialiser les deps vers le mode local.
              // NE PAS appeler resetDeps() sur INITIAL_SESSION null — ce serait
              // l'état normal d'un utilisateur non connecté au démarrage.
              // Appeler resetDeps() sur INITIAL_SESSION force un double getDeps()
              // (8s Supabase timeout × 2) avant que la page se rende.
              this.user = null;
              await flushAndResetDeps();
            } else if (!session?.user) {
              // INITIAL_SESSION, TOKEN_REFRESHED, etc. sans session active :
              // mettre à jour l'état local sans invalider le cache deps.
              this.user = null;
            }
            this.loading = false;

            // FIX #1 : Pas de dispatchAuthReady ici — le finally() s'en charge.
            // Exception : si l'init a timeout ET que SIGNED_IN arrive après, on
            // dispatche une notification de mise à jour pour que les composants
            // qui en ont besoin puissent se recharger (ex: dashboard).
            if (event === 'SIGNED_IN' && _authReadyDispatched) {
              window.dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_AUTH_CHANGED));
            }
          },
        );
        this._authSubscription = subscription;
      } catch (err) {
        console.error('[auth] init failed:', err);
        this.error = err instanceof Error ? err.message : 'Erreur auth';
        // Session locale présente : on la garde (erreur réseau ≠ déconnexion).
        if (this.user === null || this.user.id === 'guest') {
          this.user = { id: 'guest', email: null, full_name: 'Invité', avatar_url: null };
        }
      } finally {
        this.loading = false;
        dispatchAuthReady(); // FIX #1 : dispatché UNE SEULE FOIS ici
      }
    },

    async loginWithEmail(): Promise<void> {
      this.error = null;
      const email = this.emailInput.trim().toLowerCase();

      if (!email || !isValidEmail(email)) {
        this.error = 'Adresse email invalide';
        return;
      }

      if (!authRateLimiter.canSendMagicLink(email)) {
        const waitSec = Math.ceil(authRateLimiter.getWaitTimeMs(email) / 1000);
        this.error = `Trop de tentatives. Réessaie dans ${waitSec}s.`;
        return;
      }

      try {
        authRateLimiter.recordMagicLink(email);
        rememberOAuthProvider(null); // un échec du lien ne doit pas être attribué à GitHub/Google
        await signInWithEmail(email);
        this.magicLinkSent = true;
      } catch (err) {
        this.error = err instanceof Error ? err.message : 'Erreur inconnue';
      }
    },

    async loginWithGitHub(): Promise<void> {
      this.error = null;
      if (!authRateLimiter.canOAuth()) {
        this.error = 'Trop de tentatives. Attends un moment.';
        return;
      }
      try {
        authRateLimiter.recordOAuth();
        rememberOAuthProvider('github');
        await signInWithGitHub();
      } catch (err) {
        this.error = err instanceof Error ? err.message : 'Erreur GitHub';
      }
    },

    async loginWithGoogle(): Promise<void> {
      this.error = null;
      if (!authRateLimiter.canOAuth()) {
        this.error = 'Trop de tentatives. Attends un moment.';
        return;
      }
      try {
        authRateLimiter.recordOAuth();
        rememberOAuthProvider('google');
        await signInWithGoogle();
      } catch (err) {
        this.error = err instanceof Error ? err.message : 'Erreur Google';
      }
    },

    /**
     * Déconnexion : envoie d'abord ce qui attend ; s'il reste des modifications non
     * enregistrées dans le cloud, demande confirmation (sync.md § 4.1). Elles restent
     * dans la base de ce compte et partiront à sa prochaine connexion.
     */
    async logout(): Promise<void> {
      if (this.loggingOut) return;
      this.loggingOut = true;
      let pending = 0;
      try {
        pending = await pendingAfterFlush();
      } catch (err) {
        console.warn('[auth] état de synchro avant déconnexion :', err);
      }
      this.loggingOut = false;
      if (pending > 0) {
        this.logoutPendingCount = pending;
        this.showLogoutWarning = true;
        return;
      }
      await this.forceLogout();
    },

    /** « Se déconnecter quand même » : les modifications partiront à la prochaine connexion. */
    async forceLogout(): Promise<void> {
      this.showLogoutWarning = false;
      await flushAndResetDeps();
      await signOut();
      await fullReload('/login');
    },

    /** « Rester connecté ». */
    cancelLogout(): void {
      this.showLogoutWarning = false;
    },

    get logoutWarningText(): string {
      const n = this.logoutPendingCount;
      return n > 1
        ? `${n} modifications ne sont pas encore enregistrées dans le cloud.`
        : '1 modification n’est pas encore enregistrée dans le cloud.';
    },

    destroy(): void {
      this._authSubscription?.unsubscribe();
      this._authSubscription = null;
    },

    /** Diagnostic : adresse de retour envoyée à Supabase (lien profond ou ?from=apk dans l'app) */
    _diagCallbackUrl(): string {
      try {
        // `window.Capacitor` existe aussi sur le web : seul isNativePlatform() fait foi.
        const cap =
          typeof window !== 'undefined'
            ? (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
            : undefined;
        return callbackUrl({ capacitor: cap?.isNativePlatform?.() === true });
      } catch {
        return '(erreur)';
      }
    },

    /** Diagnostic : URL Supabase configurée */
    _diagSupabaseUrl(): string {
      return SUPABASE_URL ?? '(non définie)';
    },

    get isAuthenticated(): boolean {
      return this.user !== null;
    },

    /** Mode invité (aucun compte) : données uniquement sur cet appareil. */
    get isGuest(): boolean {
      return this.user?.id === 'guest';
    },

    /** Mémorise le nom de profil local (pour l'initiale de l'avatar). */
    setProfileName(name: string | null | undefined): void {
      this.profileName = typeof name === 'string' ? name.trim() : '';
    },

    /** Texte de l'avatar : initiale du prénom local, sinon du compte ; '' → silhouette. */
    get avatarText(): string {
      return computeAvatarText(this.profileName, this.user);
    },

    /** Aucune initiale connue : l'avatar affiche une silhouette. */
    get showAvatarIcon(): boolean {
      return this.avatarText === '';
    },

    get initials(): string {
      const name = this.user?.full_name ?? this.user?.email ?? '?';
      return (
        name
          .split(/\s+|@/)
          .filter(Boolean)
          .map((n) => n[0] ?? '')
          .join('')
          .toUpperCase()
          .slice(0, 2) || '?'
      );
    },
  };
}
