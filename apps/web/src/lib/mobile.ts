import { Capacitor } from '@capacitor/core';
import { STORAGE_KEYS } from '@kinetic/core';
// Import statique : le client est déjà chargé au démarrage (store auth). Un import()
// du point d'entrée du paquet garderait TOUS ses exports dans le lot de démarrage.
import { closeAllLocalDatabases, supabase } from '@kinetic/adapters-web';
import { createDeepLinkGate, firstLaunchUrl, maskHealthLink, parseDeepLink } from './deep-link';
import { currentHistoryIdx } from './nav-motion';
import { closeTopOverlay } from './overlay-back';
import { pageBackground } from './palette';
import { notify } from './notify';
import { whenFirstRender } from './performance';
import {
  decodeOAuthParam,
  recallOAuthProvider,
  redactAuthUrl,
  rememberOAuthProvider,
} from './oauth-feedback';

// Structural type — avoids SupabaseClient generic-mismatch errors when
// supabase-js adds new class generics (e.g. ClientOptions in 2.105+).
interface SupabaseAuthLike {
  auth: {
    setSession(tokens: { access_token: string; refresh_token: string }): Promise<{
      data: { user?: { id: string } | null; session?: unknown | null };
      error: { message: string } | null;
    }>;
    getSession(): Promise<{ data: { session: { user: { id: string } } | null }; error?: unknown }>;
    exchangeCodeForSession(codeOrUrl: string): Promise<{ error: { message: string } | null }>;
  };
}

const DEBUG_KEY = STORAGE_KEYS.AUTH_DEBUG;

/**
 * Stocke un message de debug dans localStorage.
 *
 * Activé EN PRODUCTION pour diagnostiquer les bugs OAuth APK chez les vrais
 * utilisateurs. Le log ne contient JAMAIS de jeton ni de code : chaque URL passe
 * par redactAuthUrl (valeurs remplacées par « *** »). Le log est lisible
 * dans Profil → Diagnostic auth, à effacer après diagnostic.
 */
function debugLog(msg: string): void {
  try {
    const prev = localStorage.getItem(DEBUG_KEY) ?? '';
    const stamp = new Date().toISOString().slice(11, 19);
    localStorage.setItem(DEBUG_KEY, `${prev}\n[${stamp}] ${msg}`.slice(-2000));
  } catch {
    /* ignore */
  }
}

/** Affiche une page de l'application sans recharger (widget, notification). */
function openRoute(route: string): void {
  // kIdx conservé : le sens des transitions (nav-motion.ts) reste juste ensuite.
  // Adresse entière : « /nutrition » depuis « /nutrition?date=… » revient bien à aujourd'hui.
  if (window.location.pathname + (window.location.search ?? '') !== route) {
    window.history.replaceState({ kIdx: currentHistoryIdx() }, '', route);
  }
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** Un même lien reçu deux fois de suite (lancement à froid) n'est traité qu'une fois. */
const deepLinkGate = createDeepLinkGate();

/**
 * Lien interne (widget, notification, raccourci) : ouvre la page et lance
 * l'action éventuelle. Faux si ce n'est pas un lien interne (retour OAuth…).
 */
export function handleDeepLink(url: string): boolean {
  const link = parseDeepLink(url);
  if (!link) return false;
  if (!deepLinkGate(url)) return true;
  if (!link.action) {
    openRoute(link.route);
    return true;
  }
  const action = link.action;
  void import('./shortcut-actions')
    .then(({ runShortcutAction }) => runShortcutAction(action, openRoute, link.url))
    .catch((err) => {
      debugLog(`shortcut ${action}: ${String(err).slice(0, 200)}`);
      // Route vide (retour de Santé) : on reste sur la page en cours.
      if (link.route) openRoute(link.route);
    });
  return true;
}

/** URL écrite dans le journal de debug : retour de Santé masqué, jetons retirés. */
export function debugUrl(url: string): string {
  return maskHealthLink(url) ?? redactAuthUrl(url).slice(0, 200);
}

// Build E2E seulement (absent du bundle de production) : lancement de l'import Santé et
// lien profond simulé, comme s'il arrivait de l'app Raccourcis
// (tests/e2e/health-shortcuts.spec.ts).
if (import.meta.env.VITE_E2E === 'true' && typeof window !== 'undefined') {
  Object.assign(window, {
    __kineticTestDeepLink: handleDeepLink,
    __kineticTestHealthLaunch: () =>
      import('./health-shortcut').then(({ launchHealthImport }) => launchHealthImport()),
  });
}

function sessionMemory(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * initMobile — initialise les plugins Capacitor natifs.
 * Gère aussi le retour OAuth (deep link ou launch URL).
 */
export async function initMobile(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  // Barre d'état assortie au thème (sombre ou clair), y compris quand il change.
  const syncStatusBar = async (): Promise<void> => {
    try {
      const { StatusBar, Style } = await import('@capacitor/status-bar');
      const light =
        typeof document !== 'undefined' &&
        document.documentElement.getAttribute('data-mode') === 'light';
      await StatusBar.setStyle({ style: light ? Style.Light : Style.Dark });
      await StatusBar.setBackgroundColor({ color: pageBackground(light ? 'light' : 'dark') });
    } catch {
      /* ignore */
    }
  };
  await syncStatusBar();
  try {
    window.addEventListener(STORAGE_KEYS.EVENT_THEME_CHANGED, () => void syncStatusBar());
  } catch {
    /* ignore */
  }

  void import('./autotest')
    .then(({ runAutotest }) => runAutotest(openRoute))
    .catch((err) => debugLog(`autotest: ${String(err).slice(0, 200)}`));

  // Écran de lancement retiré quand la première page est réellement affichée (et non
  // dès l'arrivée du script) : plus d'écran vide entre le logo et l'application sur un
  // téléphone lent. Filets : masquage automatique natif (launchShowDuration) et
  // FIRST_RENDER_FALLBACK_MS si aucune page ne s'affiche.
  void whenFirstRender()
    .then(async () => {
      const { SplashScreen } = await import('@capacitor/splash-screen');
      await SplashScreen.hide({ fadeOutDuration: 200 });
    })
    .catch(() => undefined);

  try {
    const { App: CapApp } = await import('@capacitor/app');

    // ── Cas 1 : app FERMÉE → lancée via deep link ──────────────────────
    // (appUrlOpen ne se déclenche PAS dans ce cas)
    const launch = await CapApp.getLaunchUrl();
    if (launch?.url) {
      debugLog(`launchUrl: ${debugUrl(launch.url)}`);
      if (parseDeepLink(launch.url)) {
        // Après un rechargement de la page, le même lien revient : ne pas rejouer l'action.
        if (firstLaunchUrl(launch.url, sessionMemory())) handleDeepLink(launch.url);
      } else if (launch.url.startsWith('com.lamajoker.kinetic://')) {
        if (!supabase) {
          debugLog('launchUrl: supabase=null !');
        } else if (firstLaunchUrl(launch.url, sessionMemory())) {
          // Un code PKCE ne s'échange qu'une fois : après un rechargement de la
          // page, le même lien de lancement revient et ne doit pas être rejoué.
          // Pas de `return` : les écouteurs ci-dessous (retour arrière, liens
          // suivants) doivent être posés même après un lancement par lien.
          await handleOAuthCallback(supabase, launch.url);
        }
      }
    }

    // ── Cas 2 : app en ARRIÈRE-PLAN → deep link reçu ───────────────────
    CapApp.addListener('appUrlOpen', async ({ url }) => {
      debugLog(`appUrlOpen: ${debugUrl(url)}`);
      if (handleDeepLink(url)) return;
      if (!url.startsWith('com.lamajoker.kinetic://')) return;
      if (supabase) await handleOAuthCallback(supabase, url);
      else debugLog('appUrlOpen: supabase=null !');
    });

    // Rafraîchissement du jeton seulement app au premier plan (recommandation Supabase pour
    // les apps natives) : iOS suspend l'app en arrière-plan, une requête de rafraîchissement
    // coupée en vol laisse sur l'appareil un jeton que le serveur a déjà remplacé.
    // Au retour : rafraîchi tout de suite s'il expire bientôt.
    if (supabase) {
      const auth = supabase.auth;
      CapApp.addListener('appStateChange', ({ isActive }) => {
        void (isActive ? auth.startAutoRefresh() : auth.stopAutoRefresh()).catch((err: unknown) =>
          debugLog(`autoRefresh: ${String(err).slice(0, 120)}`),
        );
      });
    }

    CapApp.addListener('backButton', ({ canGoBack }) => {
      // Feuille, menu ou visite ouverts : le retour les ferme, sans quitter la page.
      if (closeTopOverlay()) return;
      if (canGoBack && window.history.length > 1) {
        window.history.back();
      } else {
        CapApp.exitApp();
      }
    });
  } catch (err) {
    debugLog(`initMobile error: ${String(err).slice(0, 200)}`);
  }

  // Appui sur un rappel : ouvrir la page concernée.
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    await LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      const route = (action.notification.extra as { route?: unknown } | undefined)?.route;
      if (typeof route === 'string' && /^\/[a-z-]*$/.test(route)) openRoute(route);
    });
  } catch {
    /* ignore */
  }
}

/**
 * Liens de retour avec code ou jetons déjà pris en charge dans ce contexte JS :
 * sur iOS, le même lien arrive à froid par getLaunchUrl ET par appUrlOpen, et
 * la page /auth-callback?from=apk peut l'envoyer deux fois (ouverture
 * automatique puis bouton). Un code PKCE ne s'échange qu'une fois — le second
 * échange échouerait et afficherait une erreur alors que la connexion a réussi.
 */
const handledCallbacks = new Set<string>();

/**
 * Liens d'erreur (?error_description=…) : un doublon immédiat (lancement à
 * froid) est ignoré, mais la même erreur lors d'un nouvel essai, plus tard,
 * doit de nouveau être signalée (sinon : aucun message, navigateur resté ouvert).
 */
const errorCallbackGate = createDeepLinkGate(5000, () => Date.now());

/** Retour avec code PKCE ou jetons : à ne jamais traiter deux fois. */
function carriesCredential(url: string): boolean {
  return /[?#&](?:code|access_token)=/.test(url);
}

/** Ferme la vue navigateur (SFSafariViewController, Custom Tab) ; sans effet si déjà fermée. */
async function closeAuthBrowser(): Promise<void> {
  try {
    const { Browser } = await import('@capacitor/browser');
    await Browser.close();
  } catch {
    /* déjà fermée ou plugin indisponible */
  }
}

/** Signale l'échec à l'utilisateur (toast) avec ce qu'il faut vérifier. */
async function reportOAuthFailure(detail: string): Promise<void> {
  try {
    // Chargé seulement en cas d'échec (hors du lot de démarrage).
    const { oauthFailureMessage } = await import('./oauth-messages');
    notify('error', oauthFailureMessage(recallOAuthProvider(), detail));
  } catch {
    /* ignore */
  }
}

/**
 * handleOAuthCallback — établit la session à partir du lien de retour
 * (com.lamajoker.kinetic://auth-callback?code=… ou #access_token=…).
 * PKCE : ?code= → exchangeCodeForSession(code), UNE seule fois : auth-js
 *   efface le verifier après toute tentative, même ratée (un 2e essai
 *   échouerait toujours avec « code verifier not found »).
 * Jetons dans le hash (relais de la page /auth-callback) → setSession().
 * Erreur (?error_description=) → message clair, retour à l'écran de connexion.
 */
export async function handleOAuthCallback(supabase: SupabaseAuthLike, url: string): Promise<void> {
  if (carriesCredential(url) ? handledCallbacks.has(url) : !errorCallbackGate(url)) {
    debugLog('callback déjà traité — ignoré');
    await closeAuthBrowser();
    return;
  }
  if (carriesCredential(url)) handledCallbacks.add(url);
  let failed = false;
  /** Lien déjà utilisé, session déjà ouverte : rien à faire (voir sessionAlreadyOpen). */
  let replayed = false;
  /** Échec d'un échange : si une session existe déjà, c'est un lien rejoué, pas un échec. */
  const failOrReplay = async (detail: string): Promise<void> => {
    if (await sessionAlreadyOpen(supabase)) {
      debugLog('lien déjà utilisé, session déjà ouverte : ignoré');
      replayed = true;
      return;
    }
    failed = true;
    await reportOAuthFailure(detail);
  };
  try {
    debugLog(`handleOAuthCallback start: ${redactAuthUrl(url).slice(0, 150)}`);

    const normalized = url.replace(/^com\.lamajoker\.kinetic:\/\//, 'https://app/');
    const parsed = new URL(normalized);

    // Hash params : #access_token=XXX (relais de /auth-callback)
    const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    const accessToken = hashParams.get('access_token') ?? parsed.searchParams.get('access_token');
    const refreshToken =
      hashParams.get('refresh_token') ?? parsed.searchParams.get('refresh_token');

    // Query params : ?code=XXX (PKCE flow)
    const code = parsed.searchParams.get('code');

    // Erreurs Supabase / GitHub / Google : notifiées à l'utilisateur, sinon le
    // navigateur se ferme et il reste sans aucun retour (il croit que ça marche).
    const errorDesc =
      hashParams.get('error_description') ??
      parsed.searchParams.get('error_description') ??
      hashParams.get('error') ??
      parsed.searchParams.get('error');
    if (errorDesc) {
      const decoded = decodeOAuthParam(errorDesc);
      debugLog(`OAuth error from provider: ${decoded.slice(0, 200)}`);
      failed = true;
      await reportOAuthFailure(decoded);
    } else if (accessToken && refreshToken) {
      debugLog(`setSession (tokenLen=${accessToken.length}/${refreshToken.length})`);
      const { data, error } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (error) {
        debugLog(`setSession err: ${error.message}`);
        await failOrReplay(error.message);
      } else debugLog(`setSession OK uid=${data?.user?.id?.slice(0, 8) ?? 'none'}`);

      // Vérification : la session est-elle bien persistée et lisible immédiatement ?
      try {
        const {
          data: { session: verify },
        } = await supabase.auth.getSession();
        debugLog(`verify session: ${verify ? `uid=${verify.user.id.slice(0, 8)}` : 'NULL!'}`);
      } catch (e) {
        debugLog(`verify err: ${String(e).slice(0, 100)}`);
      }
    } else if (code) {
      debugLog(`exchangeCodeForSession`);
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        debugLog(`exchange err final: ${error.message}`);
        await failOrReplay(error.message);
      } else debugLog(`exchange OK`);
    } else {
      debugLog(`no token/code in URL`);
    }
  } catch (err) {
    debugLog(`callback exception: ${String(err).slice(0, 200)}`);
    failed = true;
    await reportOAuthFailure(err instanceof Error ? err.message : String(err));
  } finally {
    // Ferme la vue navigateur (SFSafariViewController sur iOS ; sans effet si
    // déjà fermée — Android la ferme en revenant à l'app).
    await closeAuthBrowser();
    // Connexion terminée : le fournisseur ne doit pas nommer un échec suivant
    // (lien e-mail, autre fournisseur).
    rememberOAuthProvider(null);
    // Lien rejoué : l'utilisateur reste où il est, toujours connecté.
    if (!replayed) await navigateAfterCallback(failed);
  }
}

/**
 * Navigation SPA plutôt que rechargement complet : le client Supabase garde en mémoire la
 * session tout juste posée (le flush localStorage de la WebView n'est pas garanti avant un
 * rechargement).
 */
async function navigateAfterCallback(failed: boolean): Promise<void> {
  // Invitation d'un ami reçue avant la connexion : page Amis (lib/friends/state.ts).
  let target = failed ? '/login' : '/';
  try {
    if (!failed && localStorage.getItem(STORAGE_KEYS.FRIENDS_PENDING_INVITE)) target = '/amis';
  } catch {
    /* accueil */
  }
  debugLog(`SPA-nav to ${target}`);
  try {
    window.history.replaceState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
    // Notifier les stores Alpine pour reload (les deps doivent passer en
    // mode HybridStorage maintenant que l'utilisateur est authentifié).
    if (!failed) window.dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_AUTH_CHANGED));
  } catch (e) {
    debugLog(`SPA-nav err, fallback hard reload: ${String(e).slice(0, 80)}`);
    // Bases IndexedDB fermées avant la navigation pleine page (sync.md § 4.11 bis).
    await closeAllLocalDatabases();
    window.location.href = target;
  }
}

/**
 * Une session est-elle déjà ouverte ? Un lien de retour (code PKCE à usage unique) peut être
 * REJOUÉ : sur iOS, `getLaunchUrl` renvoie le dernier lien reçu tant que le processus natif
 * vit, et la WebView est rechargée quand iOS arrête son processus en arrière-plan. L'échange
 * échoue alors (code déjà utilisé, verifier effacé) : ce n'est pas un échec de connexion et
 * l'app ne doit ni afficher d'erreur ni renvoyer à l'écran de connexion (l'utilisateur se
 * croyait déconnecté). Appelé hors de tout écouteur onAuthStateChange.
 */
async function sessionAlreadyOpen(supabase: SupabaseAuthLike): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    return Boolean(data?.session?.user?.id);
  } catch {
    return false;
  }
}

/** Récupère et efface le log de debug (à appeler depuis le profil) */
export function readAuthDebugLog(): string {
  try {
    const log = localStorage.getItem(DEBUG_KEY) ?? '';
    return log.trim();
  } catch {
    return '';
  }
}

export function clearAuthDebugLog(): void {
  try {
    localStorage.removeItem(DEBUG_KEY);
  } catch {
    /* ignore — localStorage indisponible */
  }
}
