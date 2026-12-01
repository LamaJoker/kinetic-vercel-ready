/**
 * Amis : petit état local par compte (localStorage), sans donnée d'entraînement.
 *
 * - `visibility` connue (dernier réglage lu ou choisi) : décide de ce qui est publié ;
 * - `statsDay` / `statsFp` : stats publiées au plus une fois par jour, ou si elles changent ;
 * - `pendingPublish` / `pendingUnpublish` : séances à (dé)publier au prochain réseau.
 *
 * Le drapeau FRIENDS_ACTIVE (id du compte) est le SEUL lu au démarrage (main.ts) : sans
 * partage actif, aucun module des amis n'est chargé et aucun appel n'est fait.
 */
import { STORAGE_KEYS, normalizeInviteCode, type SocialVisibility } from '@kinetic/core';

export type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface FriendsLocalState {
  visibility: SocialVisibility;
  statsDay: string | null;
  statsFp: string | null;
  pendingPublish: string[];
  pendingUnpublish: string[];
}

/** Au-delà, les plus anciens envois en attente sont oubliés (le serveur en garde 30). */
export const PENDING_MAX = 30;
/** Une invitation reçue avant connexion est proposée pendant 7 jours. */
export const PENDING_INVITE_TTL_MS = 7 * 86_400_000;

export function defaultStore(): KeyValue | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

const EMPTY: FriendsLocalState = {
  visibility: 'none',
  statsDay: null,
  statsFp: null,
  pendingPublish: [],
  pendingUnpublish: [],
};

const ids = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-PENDING_MAX) : [];

export function readFriendsState(
  userId: string,
  store: KeyValue | null = defaultStore(),
): FriendsLocalState {
  try {
    const raw = store?.getItem(STORAGE_KEYS.FRIENDS_STATE(userId));
    const o = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const v = o['visibility'];
    return {
      visibility: v === 'stats' || v === 'sessions' ? v : 'none',
      statsDay: typeof o['statsDay'] === 'string' ? o['statsDay'] : null,
      statsFp: typeof o['statsFp'] === 'string' ? o['statsFp'] : null,
      pendingPublish: ids(o['pendingPublish']),
      pendingUnpublish: ids(o['pendingUnpublish']),
    };
  } catch {
    return { ...EMPTY, pendingPublish: [], pendingUnpublish: [] };
  }
}

/** Enregistre l'état et le drapeau de démarrage (actif si quelque chose est partagé). */
export function writeFriendsState(
  userId: string,
  state: FriendsLocalState,
  store: KeyValue | null = defaultStore(),
): void {
  if (!store) return;
  try {
    const clean: FriendsLocalState = {
      ...state,
      pendingPublish: [...new Set(state.pendingPublish)].slice(-PENDING_MAX),
      pendingUnpublish: [...new Set(state.pendingUnpublish)].slice(-PENDING_MAX),
    };
    store.setItem(STORAGE_KEYS.FRIENDS_STATE(userId), JSON.stringify(clean));
    const busy = clean.pendingUnpublish.length > 0;
    if (clean.visibility !== 'none' || busy) store.setItem(STORAGE_KEYS.FRIENDS_ACTIVE, userId);
    else if (store.getItem(STORAGE_KEYS.FRIENDS_ACTIVE) === userId)
      store.removeItem(STORAGE_KEYS.FRIENDS_ACTIVE);
  } catch {
    /* stockage plein ou refusé : la publication reprendra au prochain passage sur Amis */
  }
}

/** Oublie tout pour ce compte (profil social supprimé, compte supprimé). */
export function clearFriendsState(userId: string, store: KeyValue | null = defaultStore()): void {
  try {
    store?.removeItem(STORAGE_KEYS.FRIENDS_STATE(userId));
    if (store?.getItem(STORAGE_KEYS.FRIENDS_ACTIVE) === userId)
      store.removeItem(STORAGE_KEYS.FRIENDS_ACTIVE);
  } catch {
    /* ignore */
  }
}

/** Compte dont le partage est actif sur cet appareil ('' sinon). */
export function activeFriendsAccount(store: KeyValue | null = defaultStore()): string {
  try {
    return store?.getItem(STORAGE_KEYS.FRIENDS_ACTIVE) ?? '';
  } catch {
    return '';
  }
}

// ─── Invitation reçue avant connexion ────────────────────────────────────────

export function rememberPendingInvite(
  code: string,
  now = Date.now(),
  store: KeyValue | null = defaultStore(),
): void {
  const clean = normalizeInviteCode(code);
  if (!clean || !store) return;
  try {
    store.setItem(STORAGE_KEYS.FRIENDS_PENDING_INVITE, JSON.stringify({ code: clean, at: now }));
  } catch {
    /* ignore */
  }
}

/** Code d'invitation encore valable, sans l'effacer. */
export function peekPendingInvite(
  now = Date.now(),
  store: KeyValue | null = defaultStore(),
): string | null {
  try {
    const raw = store?.getItem(STORAGE_KEYS.FRIENDS_PENDING_INVITE);
    if (!raw) return null;
    const o = JSON.parse(raw) as { code?: unknown; at?: unknown };
    const code = normalizeInviteCode(o.code);
    const fresh = typeof o.at === 'number' && now - o.at >= 0 && now - o.at < PENDING_INVITE_TTL_MS;
    if (code && fresh) return code;
    store?.removeItem(STORAGE_KEYS.FRIENDS_PENDING_INVITE);
  } catch {
    /* ignore */
  }
  return null;
}

export function forgetPendingInvite(store: KeyValue | null = defaultStore()): void {
  try {
    store?.removeItem(STORAGE_KEYS.FRIENDS_PENDING_INVITE);
  } catch {
    /* ignore */
  }
}
