/**
 * auth-callback.page.ts
 *
 * Seul un code PKCE (`?code=…`) ouvre une session : il ne vaut rien sans le verifier gardé
 * par l'app ou le navigateur qui a demandé la connexion. Des jetons dans l'adresse
 * (`#access_token=…`) ne sont JAMAIS acceptés : n'importe qui peut envoyer un lien portant
 * les siens, et les données de l'utilisateur partiraient dans ce compte. Pour la même
 * raison, aucun jeton n'est jamais écrit dans un lien `com.lamajoker.kinetic://` (schéma
 * qu'une autre app Android peut déclarer) : seul le code y passe.
 *
 * FIX #7 : Le timer de 10s est stocké et annulé (destroy()) pour éviter les
 *   mutations de state sur un composant démonté.
 *
 * App native : si VITE_PUBLIC_SITE_URL (HTTPS) est défini au build, callbackUrl()
 *   pointe vers <site>/auth-callback?from=apk ; sinon directement vers le lien
 *   profond com.lamajoker.kinetic://auth-callback (cette page n'intervient pas).
 *   Le flow via cette page :
 *     1. Google/Supabase redirige vers https://…/auth-callback?from=apk&code=…
 *        (HTTPS, OK dans CTab)
 *     2. Cette page relaie le code à l'app par le lien profond ; l'app l'échange avec
 *        son verifier
 *     3. Sans `from=apk` (web) → échange ici, puis naviguer vers /
 */
import { STORAGE_KEYS } from '@kinetic/core';
import { Capacitor } from '@capacitor/core';
import { APP_AUTH_CALLBACK_DEEP_LINK, supabase } from '@kinetic/adapters-web';
import {
  decodeOAuthParam,
  recallOAuthProvider,
  rememberOAuthProvider,
} from '../lib/oauth-feedback';
import { oauthFailureMessage } from '../lib/oauth-messages';

/**
 * Vrai seulement dans la WebView de l'app installée. PAS `window.Capacitor` :
 * `@capacitor/core` crée ce global aussi sur le web (et dans le navigateur du
 * téléphone qui affiche cette page) — on raterait le relais vers l'app et on
 * tenterait l'échange sans verifier (« PKCE code verifier not found »).
 */
function _isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Navigateur Android (Chrome, Custom Tabs) : seul à comprendre les adresses
 * `intent://`. Sur iPhone (SFSafariViewController), une telle adresse afficherait
 * « Safari ne peut pas ouvrir la page, adresse non valide ».
 */
function _isAndroidBrowser(): boolean {
  try {
    return /Android/i.test(navigator.userAgent);
  } catch {
    return false;
  }
}

/** Message d'échec en français, avec ce qu'il faut vérifier. */
function _failure(detail: string): string {
  return oauthFailureMessage(recallOAuthProvider(), detail);
}

/**
 * Détecte si la page a été ouverte depuis l'APK via OAuth.
 *
 * `_isNativeApp()` ne suffit PAS : la page /auth-callback tourne dans Chrome
 * Custom Tabs (le navigateur lancé par Browser.open), pas dans la WebView de
 * l'APK → `window.Capacitor` est undefined ici → on raterait le hand-off.
 *
 * Solution : signInWithOAuth/Email passe `?from=apk` dans l'URL de callback.
 * Si on voit ce marqueur, on déclenche le deep link même si _isNativeApp() est
 * faux (cas normal : page chargée dans Chrome, pas dans l'APK).
 */
function _shouldHandoffToApk(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('from') === 'apk' || _isNativeApp();
  } catch {
    return _isNativeApp();
  }
}

export function authCallback() {
  return {
    error: null as string | null,
    /** Deep link à afficher au cas où le redirect automatique est bloqué */
    apkDeepLink: '' as string,
    /** Code PKCE gardé pour le fallback "Continuer sur le web" */
    _pendingCode: '' as string,
    /** Bouton de l'écran d'erreur : /login sur le web, retour dans l'app en relais. */
    retryHref: '/login',
    retryLabel: 'Réessayer la connexion',
    _timeoutId: null as ReturnType<typeof setTimeout> | null,
    _subscription: null as { unsubscribe: () => void } | null,

    async init(): Promise<void> {
      try {
        if (!supabase) {
          // Mode guest — pas de Supabase configuré
          window.history.replaceState({}, '', '/');
          window.dispatchEvent(new PopStateEvent('popstate'));
          return;
        }

        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        const queryParams = new URLSearchParams(window.location.search);

        // Erreur explicite renvoyée par Supabase ou le provider OAuth
        const errorDesc =
          hashParams.get('error_description') ??
          queryParams.get('error_description') ??
          hashParams.get('error') ??
          queryParams.get('error');
        if (errorDesc) {
          const detail = decodeOAuthParam(errorDesc);
          this.error = _failure(detail);
          rememberOAuthProvider(null);
          if (_shouldHandoffToApk() && !_isNativeApp()) {
            // Navigateur du téléphone ouvert par l'app : c'est l'app qui attend le
            // retour. On lui renvoie l'échec (message, fermeture du navigateur,
            // écran de connexion) plutôt que /login dans ce navigateur.
            this.retryHref = `${APP_AUTH_CALLBACK_DEEP_LINK}?error_description=${encodeURIComponent(detail)}`;
            this.retryLabel = 'Revenir dans Kinetic';
            this._tryAutoOpenApk(this.retryHref);
          }
          // Ne pas laisser le code d'erreur dans l'adresse (rechargement, partage).
          window.history.replaceState({}, '', '/auth-callback');
          return;
        }

        // PKCE flow : ?code= → échange contre une session
        const code = queryParams.get('code');
        if (code) {
          if (_shouldHandoffToApk() && !_isNativeApp()) {
            // On est dans Chrome Custom Tabs (pas dans la WebView APK).
            // Le verifier PKCE est dans la WebView APK, pas ici → on NE peut PAS
            // appeler exchangeCodeForSession ici (→ "PKCE code verifier not found").
            // Solution : passer le ?code à l'APK via deep link ; c'est la WebView
            // qui échangera elle-même avec son propre verifier.
            const deepLink = `com.lamajoker.kinetic://auth-callback?code=${encodeURIComponent(code)}`;
            this.apkDeepLink = deepLink;
            this._pendingCode = code;
            this._tryAutoOpenApk(deepLink);
            return;
          }
          // Web normal OU WebView APK recevant le deep link → le verifier est
          // présent dans ce localStorage → échange direct.
          // Timeout 15s : si exchangeCodeForSession hang (réseau, lock interne
          // Supabase), on remonte une erreur explicite au lieu de laisser le
          // user bloqué indéfiniment sur "Connexion en cours".
          const exchangePromise = supabase.auth.exchangeCodeForSession(code);
          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new Error("Délai dépassé pendant l'échange du code (15s).")),
              15_000,
            ),
          );
          const { error } = await Promise.race([exchangePromise, timeoutPromise]);
          if (error) throw error;
          this._navigateHome();
          return;
        }

        // ─── Pas de code ───────────────────────────────────────────────────
        // Force un getSession() pour récupérer la session si elle existe (cas
        // d'un re-load de la page après auth réussie).
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession();
        if (error) throw error;

        if (session) {
          this._navigateHome();
          return;
        }

        // ─── Attendre SIGNED_IN (connexion terminée dans un autre onglet) ──
        const {
          data: { subscription },
        } = supabase.auth.onAuthStateChange((event, s) => {
          if (event === 'SIGNED_IN' && s) {
            this._cleanup();
            this._navigateHome();
          }
        });
        this._subscription = subscription;

        this._timeoutId = setTimeout(() => {
          this._cleanup();
          this.error =
            "La connexion n'a pas abouti : aucun code de connexion reçu en 10 s. Vérifie dans Supabase que cette adresse figure dans Authentication → URL Configuration → Redirect URLs, puis relance la connexion.";
        }, 10_000);
      } catch (e) {
        this._cleanup();
        // Log explicite pour DevTools : sans ça, certaines erreurs disparaissent
        // dans le silence du try/catch et le user voit juste "Connexion en cours"
        // figé sans aucun indice.
        // Message seul (jamais d'URL ni de jeton dans la console).
        console.error('[auth-callback] init() failed:', e instanceof Error ? e.message : e);
        this.error = _failure(e instanceof Error ? e.message : 'erreur inconnue');
      }
    },

    /**
     * Tente d'ouvrir l'APK via plusieurs stratégies. Chrome Custom Tabs bloque
     * `window.location.href` vers un scheme custom sans user gesture. On
     * combine donc trois approches en cascade :
     *   1. <a> programmatique cliqué (gesture simulé — souvent autorisé)
     *   2. Android intent URL (`intent://...;scheme=...;package=...;end`) qui
     *      est nativement supporté par Chrome et bypasse les heuristiques
     *      anti-redirect
     *   3. window.location.href en dernier recours (souvent silencieux mais
     *      coûte rien à essayer)
     *
     * Si aucune des trois ne marche, le bouton "Ouvrir dans Kinetic" affiché
     * dans le template prend le relais (clic utilisateur direct = autorisé).
     */
    _tryAutoOpenApk(deepLink: string): void {
      // Strat 1 : <a> programmatique
      try {
        const a = document.createElement('a');
        a.href = deepLink;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } catch {
        /* ignore */
      }

      // Strat 2 : Android intent URL — décode le deep link et reformule
      // au format intent: que Chrome traite spécialement (ouverture native
      // garantie si le package est trouvé, sinon fallback URL preserve le state).
      // Android seulement : sur iPhone, Safari refuse `intent://`.
      if (!_isAndroidBrowser()) return;
      try {
        // deepLink = "com.lamajoker.kinetic://auth-callback?code=..."
        const match = deepLink.match(/^com\.lamajoker\.kinetic:\/\/(.+)$/);
        if (match) {
          const pathAndQuery = match[1] ?? '';
          const intentUrl =
            `intent://${pathAndQuery}` +
            `#Intent;scheme=com.lamajoker.kinetic;` +
            `package=com.lamajoker.kinetic;` +
            `end`;
          // Petit délai pour laisser strat 1 sa chance avant d'essayer la 2
          setTimeout(() => {
            try {
              window.location.href = intentUrl;
            } catch {
              /* ignore */
            }
          }, 250);
        }
      } catch {
        /* ignore */
      }
    },

    /**
     * Escape hatch : appelé quand l'utilisateur clique "Continuer sur le web
     * à la place" (cas PC sans APK, ou utilisateur qui veut juste tester).
     * Établit la session sur le client web et navigue vers /.
     */
    async continueOnWeb(): Promise<void> {
      try {
        if (this._pendingCode && supabase) {
          const { error } = await supabase.auth.exchangeCodeForSession(this._pendingCode);
          if (error) throw error;
        }
        this._navigateHome();
      } catch (err) {
        this.error = _failure(err instanceof Error ? err.message : 'erreur de session');
      }
    },

    _navigateHome(): void {
      rememberOAuthProvider(null);
      // Effacer le hash OAuth de la barre d'adresse proprement AVANT de naviguer
      // → évite une boucle si l'utilisateur fait "retour arrière"
      // Invitation d'un ami reçue avant la connexion (lib/friends/state.ts) : page Amis.
      let target = '/';
      try {
        if (localStorage.getItem(STORAGE_KEYS.FRIENDS_PENDING_INVITE)) target = '/amis';
      } catch {
        /* stockage indisponible : accueil */
      }
      window.history.replaceState({}, '', target);
      // Déclencher le router SPA (équivalent de navigate(target))
      window.dispatchEvent(new PopStateEvent('popstate'));
    },

    /** FIX #7 : Annuler timer + subscription pour éviter les mutations sur composant démonté */
    _cleanup(): void {
      if (this._timeoutId !== null) {
        clearTimeout(this._timeoutId);
        this._timeoutId = null;
      }
      this._subscription?.unsubscribe();
      this._subscription = null;
      this.apkDeepLink = '';
    },

    /** Appelé par Alpine/router lors du démontage du composant */
    destroy(): void {
      this._cleanup();
    },
  };
}
