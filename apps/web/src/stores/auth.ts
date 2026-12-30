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
  verifyEmailCode,
  signInWithGitHub,
  signInWithGoogle,
  signOut,
  authRateLimiter,
  callbackUrl,
} from '@kinetic/adapters-web';
import type { AuthUser } from '@kinetic/adapters-web';
import { STORAGE_KEYS } from '@kinetic/core';
import { isValidEmail } from '../lib/security.js';
import { readDevice } from '../lib/device-store';
import { flushAndResetDeps, getDeps, resetDeps, pendingAfterFlush } from '../deps';
import { asAvatarPhoto, avatarText as computeAvatarText, type AvatarPhoto } from '../lib/avatar.js';
import { fullReload } from '../lib/full-reload';
import { rememberOAuthProvider } from '../lib/oauth-feedback';
import { isNativeShell } from '../lib/platform';
import { normalizeEmailCode, emailCodeError } from '../lib/email-code';
import {
  forgetDeviceAccount,
  readDeviceAccount,
  rememberDeviceAccount,
  type DeviceAccount,
} from '../lib/device-account';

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
    /** Adresse à laquelle le dernier lien / code a été envoyé. */
    codeEmail: '',
    codeInput: '',
    codeBusy: false,
    /** FIX #5 : track si on est déjà allé chercher l'user une fois */
    _initDone: false,
    /** H5 FIX : handle pour unsubscribe à la destruction */
    _authSubscription: null as { unsubscribe: () => void } | null,
    /** Nom de profil local (Profil → prénom), renseigné par les pages accueil et profil. */
    profileName: '',
    /** Photo de profil (data URL), '' : aucune. */
    photo: '',
    /** Elle peut être montrée aux amis : seulement si la personne l'a demandé. */
    photoShared: false,
    /** Déconnexion demandée alors que des modifications ne sont pas encore dans le cloud. */
    showLogoutWarning: false,
    logoutPendingCount: 0,
    loggingOut: false,
    /**
     * Session disparue SANS déconnexion volontaire (jeton refusé, session révoquée) : l'app
     * reste sur la base du compte de l'appareil, les saisies y sont gardées en attente et
     * un bandeau demande de se reconnecter (sync.md § 4.12).
     */
    sessionExpired: false,
    /** Déconnexion volontaire en cours : aucun événement de session ne doit la contrarier. */
    _signingOut: false,

    /** Session perdue : on reste sur le compte de l'appareil (pas de bascule en invité). */
    _keepDeviceAccount(account: DeviceAccount): void {
      this.user = account;
      this.sessionExpired = true;
    },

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
        if (localUser) rememberDeviceAccount(localUser);
        // Pas de session mais un compte mémorisé sur l'appareil : la session a disparu sans
        // déconnexion volontaire. Base du compte gardée, saisies en attente (sync.md § 4.12).
        const deviceAccount = isAuthCallbackWithCode ? null : readDeviceAccount();
        if (!localUser && deviceAccount) this._keepDeviceAccount(deviceAccount);
        if (localUser || deviceAccount) {
          if (localUser) this.user = localUser;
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
        // Hors-ligne ou réseau lent : la session locale reste valable. Mais auth-js a pu
        // SUPPRIMER la session pendant son initialisation (rafraîchissement refusé : jeton
        // déjà utilisé, session révoquée), avant que l'écouteur ci-dessous existe : relue ici.
        const stillLocal = isAuthCallbackWithCode ? null : getLocalSessionUser();
        const account = readDeviceAccount();
        if (user) {
          this.user = user;
          this.sessionExpired = false;
          rememberDeviceAccount(user);
        } else if (stillLocal) {
          this.user = stillLocal;
          this.sessionExpired = false;
        } else if (account) {
          this._keepDeviceAccount(account);
        } else {
          this.user = null;
        }
        this._initDone = true;

        // FIX #1 : onAuthStateChange NE dispatche plus authReady.
        //   Il gère uniquement les transitions POST-init :
        //   - SIGNED_IN après un magic link / OAuth (si l'init a timeout)
        //   - SIGNED_OUT sur logout
        //   - TOKEN_REFRESHED en arrière-plan
        const {
          data: { subscription },
        } = supabase!.auth.onAuthStateChange(
          // CRITIQUE : AUCUN appel à supabase.auth (getUser, getSession…) attendu ici. auth-js
          // appelle cet écouteur en tenant son verrou (échange du code OAuth, rafraîchissement
          // du jeton) : un `await supabase.auth.getUser()` attendait la fin de l'opération qui
          // l'attendait elle-même → blocage définitif du client (connexion jamais terminée,
          // jeton plus jamais rafraîchi, synchro figée). L'utilisateur vient de la session.
          async (event: AuthChangeEvent, session: Session | null) => {
            if (session?.user && this._signingOut) {
              // Événement retardé (INITIAL_SESSION…) pendant la déconnexion volontaire : ignoré,
              // sinon le compte serait de nouveau mémorisé.
            } else if (session?.user) {
              const user = sessionUser(session);
              const recovered = this.sessionExpired || this.user?.id !== user.id;
              this.user = user;
              this.sessionExpired = false;
              rememberDeviceAccount(user);

              // FIX #5 : si l'init n'était pas terminée, les deps sont reconstruites sur la
              // base du compte de la session.
              if (!this._initDone) {
                this._initDone = true;
                resetDeps();
              }
              // Connexion, reconnexion après une session expirée ou autre compte : la base
              // est changée si besoin, sinon la synchro reprend (deps.ts).
              if (_authReadyDispatched && (event === 'SIGNED_IN' || recovered)) {
                window.dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_AUTH_CHANGED));
              }
            } else {
              // Plus de session. Déconnexion volontaire (compte de l'appareil déjà oublié par
              // forceLogout) : mode invité. Sinon (jeton refusé, session révoquée) : la base
              // du compte est GARDÉE, rien n'est perdu ni basculé en invité (sync.md § 4.12).
              if (this._signingOut) forgetDeviceAccount();
              const account = this._signingOut ? null : readDeviceAccount();
              // Session toujours ENREGISTRÉE (lecture locale, aucun appel auth) : ce n'est pas
              // une perte. auth-js émet INITIAL_SESSION `null` quand getSession échoue sur une
              // erreur réseau (hors-ligne au relancement, jeton d'accès expiré) et GARDE la
              // session ; seul SIGNED_OUT suit sa suppression (stockage vidé avant l'événement).
              const stored =
                event === 'SIGNED_OUT' || this._signingOut ? null : getLocalSessionUser();
              if (stored && (!account || stored.id === account.id)) {
                if (this.user?.id !== stored.id) this.user = stored;
                rememberDeviceAccount(stored);
              } else if (account) {
                this._keepDeviceAccount(account);
              } else {
                this.user = null;
                this.sessionExpired = false;
                // NE PAS réinitialiser les deps sur INITIAL_SESSION null : état normal d'un
                // invité au démarrage (double getDeps() avant le premier rendu).
                if (event === 'SIGNED_OUT') await flushAndResetDeps();
              }
            }
            this.loading = false;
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
        this.error = 'Adresse e-mail invalide';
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
        this.codeEmail = email;
        this.codeInput = '';
        this.magicLinkSent = true;
      } catch (err) {
        this.error = err instanceof Error ? err.message : 'Erreur inconnue';
      }
    },

    /** Connexion par le code du mail, sans quitter l'app (iPhone, écran d'accueil). */
    async loginWithCode(): Promise<void> {
      if (this.codeBusy) return;
      this.error = null;
      const code = normalizeEmailCode(this.codeInput);
      if (!code) {
        this.error = 'Entre les chiffres du code reçu par mail.';
        return;
      }
      if (!this.codeEmail) {
        this.error = 'Demande d’abord un lien de connexion.';
        return;
      }
      this.codeBusy = true;
      try {
        await verifyEmailCode(this.codeEmail, code);
        this.magicLinkSent = false;
        this.codeInput = '';
        // Comme le retour du lien (auth-callback) : accueil, ou Amis si une invitation attend.
        const target = readDevice(STORAGE_KEYS.FRIENDS_PENDING_INVITE) ? '/amis' : '/';
        window.history.replaceState({}, '', target);
        window.dispatchEvent(new PopStateEvent('popstate'));
      } catch (err) {
        this.error = emailCodeError(err instanceof Error ? err.message : '');
      } finally {
        this.codeBusy = false;
      }
    },

    /** Revenir au formulaire pour corriger l'adresse ou renvoyer un lien. */
    resetEmailLogin(): void {
      this.magicLinkSent = false;
      this.codeInput = '';
      this.error = null;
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
      // Déconnexion VOLONTAIRE : l'appareil n'a plus de compte, retour au mode invité.
      // Les modifications non envoyées restent dans la base de ce compte (sync.md § 4.1).
      this._signingOut = true;
      forgetDeviceAccount();
      this.sessionExpired = false;
      await flushAndResetDeps();
      await signOut();
      // Hors-ligne, la session est effacée sans événement SIGNED_OUT (signOut, adapter-web).
      this.user = null;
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
        return callbackUrl({ capacitor: isNativeShell() });
      } catch {
        return '(erreur)';
      }
    },

    /** Diagnostic : URL Supabase configurée */
    _diagSupabaseUrl(): string {
      return SUPABASE_URL ?? '(non définie)';
    },

    /** Bandeau « Session expirée » (jamais en mode invité). */
    get showSessionExpired(): boolean {
      return this.sessionExpired && !GUEST_MODE;
    },

    /** Adresse du compte (session ou compte de l'appareil), '' sinon. */
    get accountEmail(): string {
      return this.user?.email ?? '';
    },

    get isAuthenticated(): boolean {
      return this.user !== null;
    },

    /** Mode invité (aucun compte) : données uniquement sur cet appareil. */
    get isGuest(): boolean {
      return this.user?.id === 'guest';
    },

    /** Prénom et photo de l'avatar, lus dans la base ouverte. */
    async loadProfile(): Promise<void> {
      const { storage } = await getDeps();
      const [profile, photo] = await Promise.all([
        storage.get<{ displayName?: string }>(STORAGE_KEYS.PROFILE),
        storage.get<unknown>(STORAGE_KEYS.AVATAR),
      ]);
      this.setProfileName(profile?.displayName);
      const picture = asAvatarPhoto(photo);
      this.photo = picture?.src ?? '';
      this.photoShared = picture?.shared ?? false;
    },

    /** Change la photo de profil ('' : retirée), ou dit si elle est montrée aux amis. */
    async setPhoto(change: Partial<Omit<AvatarPhoto, 'at'>>): Promise<void> {
      const { storage } = await getDeps();
      const now = asAvatarPhoto(await storage.get<unknown>(STORAGE_KEYS.AVATAR));
      // Toujours après le changement précédent, même si l'horloge du téléphone a reculé : la
      // synchro et le serveur des amis gardent le plus récent.
      const after = Date.parse(now?.at ?? '') + 1 || 0;
      await storage.set<AvatarPhoto>(STORAGE_KEYS.AVATAR, {
        src: now?.src ?? '',
        shared: now?.shared ?? false,
        ...change,
        at: new Date(Math.max(Date.now(), after)).toISOString(),
      });
      await this.loadProfile();
    },

    /** Mémorise le nom de profil local (pour l'initiale de l'avatar). */
    setProfileName(name: string | null | undefined): void {
      this.profileName = typeof name === 'string' ? name.trim() : '';
    },

    /** Texte de l'avatar : initiale du prénom local, sinon du compte ; '' → photo ou silhouette. */
    get avatarText(): string {
      return this.photo ? '' : computeAvatarText(this.profileName, this.user);
    },

    /** Ni photo ni initiale : l'avatar affiche une silhouette. */
    get showAvatarIcon(): boolean {
      return !this.photo && this.avatarText === '';
    },
  };
}
