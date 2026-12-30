import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types.js';

const SUPABASE_URL = import.meta.env['VITE_SUPABASE_URL'] as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env['VITE_SUPABASE_ANON_KEY'] as string | undefined;

// Vérifier que les variables ne sont pas des placeholders
const isValidUrl =
  typeof SUPABASE_URL === 'string' &&
  SUPABASE_URL.startsWith('https://') &&
  SUPABASE_URL.includes('.supabase.co') &&
  !SUPABASE_URL.includes('xxxxxxxxxxxxxxxxxxxx');

// FIX #4 : Validation élargie — accepte tous les formats Supabase connus
const _knownKeyPrefixes = ['eyJ', 'sb_publishable_', 'sb_anon_', 'sbp_'];
const isValidKey =
  typeof SUPABASE_ANON_KEY === 'string' &&
  SUPABASE_ANON_KEY.length > 20 &&
  _knownKeyPrefixes.some((p) => SUPABASE_ANON_KEY!.startsWith(p));

// Log explicite si le format est inconnu (nouveau format Supabase ?)
if (typeof SUPABASE_ANON_KEY === 'string' && SUPABASE_ANON_KEY.length > 20 && !isValidKey) {
  console.warn(
    '[Supabase] VITE_SUPABASE_ANON_KEY has an unrecognized format. ' +
      `Starts with: "${SUPABASE_ANON_KEY.slice(0, 15)}...". ` +
      'Known prefixes: eyJ (JWT), sb_publishable_, sb_anon_, sbp_. ' +
      'The Supabase client will NOT be initialized. ' +
      'Update the isValidKey check in adapter-web/src/supabase/auth.ts if Supabase changed their key format.',
  );
}

/** Clé de stockage de la session Supabase (option `storageKey` du client). */
export const AUTH_STORAGE_KEY = 'kinetic-auth';

/**
 * Vrai dans l'application installée (APK Android, app iOS), faux sur le web.
 * Évalué à l'appel : `window.Capacitor` existe AUSSI sur le web dès que
 * `@capacitor/core` est chargé (il crée ce global) — seul `isNativePlatform()`
 * distingue l'app native d'un navigateur.
 */
export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  try {
    return typeof cap?.isNativePlatform === 'function' && cap.isNativePlatform() === true;
  } catch {
    return false;
  }
}

/**
 * URL publique canonique de l'app (configurée via env var).
 * Évite que `window.location.origin` capture une URL Vercel preview/branch
 * (ex: kinetic-vercel-ready-eckiemzif-…vercel.app) au lieu de l'alias prod.
 * N'est utilisée que dans l'app native (voir resolveCallbackUrl).
 */
const PUBLIC_SITE_URL = import.meta.env['VITE_PUBLIC_SITE_URL'] as string | undefined;

/**
 * Lien profond de retour vers l'app installée (schéma déclaré dans
 * AndroidManifest.xml et Info.plist). À autoriser dans Supabase
 * (Authentication → URL Configuration → Redirect URLs).
 */
export const APP_AUTH_CALLBACK_DEEP_LINK = 'com.lamajoker.kinetic://auth-callback';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '::1']);

/**
 * Vrai si `url` est une adresse HTTPS publique, joignable depuis le navigateur
 * du téléphone : jamais `https://localhost` (Android), `capacitor://localhost`
 * (iOS), `file://` ni `http://`.
 */
export function isPublicHttpsUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return !LOCAL_HOSTS.has(host) && !host.endsWith('.localhost');
  } catch {
    return false;
  }
}

/**
 * Adresse de retour OAuth / lien magique (fonction pure, testée).
 *
 * - Web : `<origine courante>/auth-callback`. CRITIQUE : PAS l'URL publique,
 *   sinon le verifier PKCE est stocké sur le domaine A, l'OAuth redirige vers le
 *   domaine B et l'échange échoue (« PKCE code verifier not found »).
 * - App native avec une URL publique HTTPS : `<site>/auth-callback?from=apk`.
 *   Cette page (ouverte dans le navigateur du téléphone) renvoie le `?code=` à
 *   l'app par le lien profond ; l'app fait l'échange avec SON verifier.
 * - App native sans URL publique valide : directement le lien profond
 *   `com.lamajoker.kinetic://auth-callback`. Avant, on retombait sur l'origine
 *   de la WebView (`https://localhost`, `capacitor://localhost`) : adresse
 *   refusée par Supabase ou injoignable, l'app n'était jamais rappelée.
 */
export function resolveCallbackUrl(opts: {
  native: boolean;
  origin: string;
  siteUrl?: string | undefined;
}): string {
  if (!opts.native) return `${opts.origin}/auth-callback`;
  const site = opts.siteUrl?.trim().replace(/\/+$/, '');
  if (site && isPublicHttpsUrl(site)) return `${site}/auth-callback?from=apk`;
  return APP_AUTH_CALLBACK_DEEP_LINK;
}

/**
 * URL de callback selon l'environnement (exportée pour diagnostic).
 * `capacitor` : forcer le mode app native ou web ; par défaut, détection réelle.
 */
export function callbackUrl(opts: { capacitor?: boolean } = {}): string {
  return resolveCallbackUrl({
    native: opts.capacitor ?? isNativeApp(),
    origin: typeof window !== 'undefined' ? window.location.origin : '',
    siteUrl: PUBLIC_SITE_URL,
  });
}

/**
 * Client Supabase singleton.
 * null si les variables d'env sont absentes ou invalides (mode guest).
 */
// PKCE partout — y compris sur Capacitor.
// Pourquoi : Google a déprécié l'implicit flow ; Supabase retourne toujours ?code=
// (même si on demande implicit). Le verifier PKCE est généré par signInWithOAuth()
// dans la WebView APK et stocké dans son localStorage (clé "kinetic-auth-code-verifier").
// Chrome Custom Tabs n'y a pas accès — c'est pourquoi auth-callback.page.ts passe
// le ?code= à l'APK via deep link (com.lamajoker.kinetic://auth-callback?code=...) et
// c'est la WebView APK qui appelle exchangeCodeForSession() avec son propre verifier.
//
// detectSessionInUrl: false — on parse l'URL manuellement dans auth-callback.page.ts.
// Évite la double-tentative d'échange (Supabase auto + notre code) qui produirait
// "PKCE code verifier not found" dans Chrome Custom Tabs ou "code already used" dans APK.

export const supabase =
  isValidUrl && isValidKey && SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false, // géré manuellement dans auth-callback.page.ts
          storageKey: AUTH_STORAGE_KEY,
          flowType: 'pkce', // toujours pkce ; verifier stocké dans la WebView APK
        },
      })
    : null;

/**
 * auth-js retient une minute l'échec d'un renouvellement du jeton, même s'il ne manquait que
 * le réseau. Au retour du réseau, la synchro recevrait cet échec au lieu d'un jeton neuf et
 * attendrait son essai suivant (jusqu'à 5 min) : l'échec est donc oublié à ce moment-là.
 */
export function forgetRefreshFailure(client: Pick<SupabaseClient<Database>, 'auth'>): void {
  (client.auth as unknown as { lastRefreshFailure: unknown }).lastRefreshFailure = null;
}

// Posé à l'import, donc avant l'écouteur de la synchro (SyncedStorage) : appelé avant lui.
if (supabase && typeof window !== 'undefined') {
  const client = supabase;
  window.addEventListener('online', () => forgetRefreshFailure(client));
}

export type AuthUser = {
  id: string;
  email: string | null;
  avatar_url: string | null;
  full_name: string | null;
};

function toAuthUser(raw: unknown): AuthUser | null {
  if (!raw || typeof raw !== 'object') return null;
  const u = raw as { id?: unknown; email?: unknown; user_metadata?: Record<string, unknown> };
  if (typeof u.id !== 'string' || u.id.length === 0) return null;
  const meta = u.user_metadata ?? {};
  return {
    id: u.id,
    email: typeof u.email === 'string' ? u.email : null,
    avatar_url: typeof meta['avatar_url'] === 'string' ? meta['avatar_url'] : null,
    full_name: typeof meta['full_name'] === 'string' ? meta['full_name'] : null,
  };
}

/**
 * Utilisateur de la session enregistrée SUR L'APPAREIL (lecture locale synchrone du
 * stockage `kinetic-auth`, aucun appel réseau, session expirée comprise).
 * Sert à choisir la base locale du compte au démarrage, même hors-ligne
 * (docs/architecture/sync.md § 4.5) : jamais `getUser()` (réseau, jusqu'à 8 s).
 */
export function getLocalSessionUser(
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined'
    ? localStorage
    : null,
  storageKey: string = AUTH_STORAGE_KEY,
): AuthUser | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      user?: unknown;
      currentSession?: { user?: unknown };
      refresh_token?: unknown;
    };
    return toAuthUser(parsed.user ?? parsed.currentSession?.user);
  } catch {
    return null;
  }
}

export async function getAuthUser(): Promise<AuthUser | null> {
  if (!supabase) return null;
  try {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) return null;
    return {
      id: user.id,
      email: user.email ?? null,
      avatar_url: user.user_metadata['avatar_url'] as string | null,
      full_name: user.user_metadata['full_name'] as string | null,
    };
  } catch {
    return null;
  }
}

export async function signInWithEmail(email: string): Promise<void> {
  if (!supabase) throw new Error('Supabase non configuré');
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: callbackUrl() },
  });
  if (error) throw new Error(error.message);
}

/**
 * Connexion par le code reçu dans le mail (même envoi que le lien). Utile sur
 * iPhone quand Kinetic est sur l'écran d'accueil : le lien du mail s'ouvre dans
 * Safari, dont la session n'est pas partagée avec l'app installée.
 */
export async function verifyEmailCode(email: string, code: string): Promise<void> {
  if (!supabase) throw new Error('Supabase non configuré');
  const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' });
  if (error) throw new Error(error.message);
}

/**
 * OAuth avec support Capacitor.
 * Sur mobile : ouvre un vrai navigateur (Chrome Custom Tabs, SFSafariViewController)
 * via @capacitor/browser pour contourner le blocage Google/GitHub dans les WebViews.
 * Le retour arrive par le lien profond : handleOAuthCallback (apps/web/src/lib/mobile.ts)
 * échange le code UNE fois, ferme le navigateur puis affiche l'app. Pas d'écouteur
 * `browserFinished` : il rechargeait la page pendant ou juste après l'échange.
 */
async function signInWithOAuth(provider: 'google' | 'github'): Promise<void> {
  if (!supabase) throw new Error('Supabase non configuré');
  const native = isNativeApp();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: callbackUrl({ capacitor: native }),
      skipBrowserRedirect: native, // on gère la redirection nous-mêmes sur mobile
    },
  });

  if (error) throw new Error(error.message);

  // windowName omis intentionnellement — '_self' forcerait la WebView au lieu du Custom Tab
  if (native && data.url) {
    const { Browser } = await import('@capacitor/browser');
    await Browser.open({ url: data.url });
  }
}

export async function signInWithGitHub(): Promise<void> {
  return signInWithOAuth('github');
}

export async function signInWithGoogle(): Promise<void> {
  return signInWithOAuth('google');
}

/**
 * Déconnexion VOLONTAIRE. auth-js ne supprime la session de l'appareil qu'après réponse du
 * serveur : hors-ligne ou serveur en erreur, `signOut()` renvoie une erreur et GARDE la
 * session — au rechargement l'app serait de nouveau connectée alors que l'utilisateur a
 * demandé à se déconnecter. Dans ce cas la session est effacée du stockage local
 * directement, avec tout ce qu'auth-js range sous le même nom (`kinetic-auth-user`,
 * `kinetic-auth-code-verifier`, `kinetic-auth-flow-…`) ; le jeton de rafraîchissement reste
 * valide côté serveur jusqu'à son expiration, mais n'existe plus sur l'appareil.
 * Pas de second `signOut({ scope: 'local' })` : hors-ligne avec un jeton expiré, il
 * essaierait d'abord de le renouveler, pendant 30 s.
 */
export async function signOut(
  client: Pick<SupabaseClient<Database>, 'auth'> | null = supabase,
  storage: Pick<Storage, 'removeItem' | 'key' | 'length'> | null = typeof localStorage !==
  'undefined'
    ? localStorage
    : null,
  storageKey: string = AUTH_STORAGE_KEY,
): Promise<void> {
  if (!client) return;
  let failed = false;
  try {
    failed = Boolean((await client.auth.signOut()).error);
  } catch {
    failed = true;
  }
  if (!failed || !storage) return;
  try {
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
    for (const key of keys) {
      if (key === storageKey || key?.startsWith(`${storageKey}-`)) storage.removeItem(key);
    }
  } catch {
    /* stockage refusé */
  }
}
