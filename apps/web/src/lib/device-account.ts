/**
 * Compte de la dernière session de CET appareil (docs/architecture/sync.md § 4.12).
 *
 * Mémorisé (localStorage, lecture synchrone, aucun jeton) dès qu'une session de compte est
 * vue. Si la session disparaît SANS déconnexion volontaire (rafraîchissement du jeton refusé
 * par le serveur, session révoquée), l'app ne bascule pas sur la base invité : elle garde la
 * base de ce compte, y enregistre les saisies (outbox en attente, rien n'est envoyé sans
 * session) et demande de se reconnecter. Effacé uniquement par la déconnexion volontaire et
 * la suppression du compte.
 */
import { STORAGE_KEYS } from '@kinetic/core';

export interface DeviceAccount {
  id: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
}

type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const KEY = STORAGE_KEYS.DEVICE_ACCOUNT;
const GUEST_ID = 'guest';

function defaultStore(): KeyValueStore | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null; // accès refusé (navigation privée, WebView restreinte)
  }
}

const textOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** Compte mémorisé, ou `null` (aucun, illisible, invité). */
export function readDeviceAccount(
  store: KeyValueStore | null = defaultStore(),
): DeviceAccount | null {
  if (!store) return null;
  try {
    const raw = store.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    const id = parsed?.['id'];
    if (typeof id !== 'string' || id.length === 0 || id === GUEST_ID) return null;
    return {
      id,
      email: textOrNull(parsed?.['email']),
      full_name: textOrNull(parsed?.['full_name']),
      avatar_url: textOrNull(parsed?.['avatar_url']),
    };
  } catch {
    return null;
  }
}

/** Mémorise le compte de la session courante (identité seulement, jamais de jeton). */
export function rememberDeviceAccount(
  user: DeviceAccount | null | undefined,
  store: KeyValueStore | null = defaultStore(),
): void {
  if (!store || !user || typeof user.id !== 'string' || !user.id || user.id === GUEST_ID) return;
  const value: DeviceAccount = {
    id: user.id,
    email: user.email ?? null,
    full_name: user.full_name ?? null,
    avatar_url: user.avatar_url ?? null,
  };
  try {
    const next = JSON.stringify(value);
    if (store.getItem(KEY) !== next) store.setItem(KEY, next);
  } catch {
    /* stockage plein ou refusé : la session elle-même reste la référence */
  }
}

/** Déconnexion volontaire, suppression du compte : l'appareil n'a plus de compte. */
export function forgetDeviceAccount(store: KeyValueStore | null = defaultStore()): void {
  try {
    store?.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Propriétaire de la base locale à ouvrir : compte de la session enregistrée, sinon compte
 * mémorisé de l'appareil (session expirée), sinon `null` (mode invité).
 */
export function deviceOwnerId(
  sessionUserId: string | null,
  store: KeyValueStore | null = defaultStore(),
): string | null {
  return sessionUserId ?? readDeviceAccount(store)?.id ?? null;
}
