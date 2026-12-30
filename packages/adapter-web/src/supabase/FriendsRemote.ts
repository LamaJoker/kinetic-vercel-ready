/**
 * Amis : appels typés aux RPC de la migration 012 (docs/architecture/friends.md § 4).
 *
 * - Refus AVANT tout appel réseau sans session du compte attendu (invité, déconnecté,
 *   autre compte sur le client partagé).
 * - Erreurs traduites en `FriendsError` (sorte + message en français) ; le détail du
 *   serveur n'est jamais affiché et rien n'est journalisé ici (ni jeton, ni charge).
 * - Réponses relues défensivement : un champ inattendu donne une valeur neutre, jamais
 *   une exception au rendu. Les textes restent du texte (affichés par x-text).
 *
 * Chargé à la demande (lot « kinetic-friends », apps/web/vite.config.ts).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  SharedSession,
  SharedSet,
  SharedStats,
  SharedRecord,
  SocialVisibility,
} from '@kinetic/core';
import type { Database, Json } from './database.types.js';

type Functions = Database['public']['Functions'];
export type FriendsRpcName =
  | 'ensure_social_profile'
  | 'set_social_visibility'
  | 'regenerate_invite_code'
  | 'delete_social_profile'
  | 'send_friend_request'
  | 'respond_friend_request'
  | 'remove_friend'
  | 'publish_shared_stats'
  | 'publish_shared_session'
  | 'unpublish_shared_session'
  | 'list_friends'
  | 'friend_profile'
  | 'friends_feed'
  | 'react'
  | 'react_with'
  | 'set_social_photo'
  | 'friend_photos';

/** Sous-ensemble du client Supabase utilisé (permet un faux client en test). */
export type FriendsRpcClient = Pick<SupabaseClient<Database>, 'rpc'>;

// ─── Erreurs ─────────────────────────────────────────────────────────────────

export type FriendsErrorKind =
  | 'auth' // pas de session (ou session d'un autre compte, ou jeton refusé)
  | 'offline' // réseau indisponible
  | 'forbidden' // 42501 avec session : profil ou séance inaccessible
  | 'invalid' // 22023
  | 'no_profile' // KF005
  | 'visibility' // KF006
  | 'limit' // KF007
  | 'rate' // KF008
  | 'gone' // KF009
  | 'unavailable' // serveur sans migration 012
  | 'unknown';

export class FriendsError extends Error {
  constructor(
    readonly kind: FriendsErrorKind,
    message: string,
    readonly code: string | null = null,
    readonly retryAfterSec: number | null = null,
  ) {
    super(message);
    this.name = 'FriendsError';
  }
}

interface PgError {
  code?: string | undefined;
  message?: string | undefined;
  details?: string | null | undefined;
}

const MESSAGES: Record<Exclude<FriendsErrorKind, 'rate'>, string> = {
  auth: 'Connecte-toi pour utiliser les amis.',
  offline: 'Hors ligne : réessaie quand tu auras du réseau.',
  forbidden: "Ce profil n'est pas accessible.",
  invalid: 'Données invalides.',
  no_profile: "Choisis d'abord ton pseudo.",
  visibility: 'Ton réglage de confidentialité ne permet pas ce partage.',
  limit: 'Limite atteinte : 300 amis ou 50 demandes en attente.',
  gone: "Cette demande n'existe plus.",
  unavailable: 'Les amis ne sont pas encore disponibles sur ce serveur.',
  unknown: 'Une erreur est survenue. Réessaie.',
};

function rateMessage(sec: number | null): string {
  if (sec === null) return 'Trop de tentatives, réessaie plus tard.';
  const min = Math.max(1, Math.ceil(sec / 60));
  return `Trop de tentatives, réessaie dans ${min} min.`;
}

/** Erreur PostgREST / réseau → FriendsError (fonction pure, testée). */
export function toFriendsError(error: PgError, status: number): FriendsError {
  const code = error.code ?? '';
  const msg = error.message ?? '';
  if (code === 'KF008') {
    const m = /retry_after_seconds=(\d+)/.exec(error.details ?? '');
    const sec = m ? Number(m[1]) : null;
    return new FriendsError('rate', rateMessage(sec), code, sec);
  }
  const byCode: Record<string, Exclude<FriendsErrorKind, 'rate'>> = {
    '22023': 'invalid',
    KF005: 'no_profile',
    KF006: 'visibility',
    KF007: 'limit',
    KF009: 'gone',
    PGRST202: 'unavailable',
  };
  const known = byCode[code];
  if (known) return new FriendsError(known, MESSAGES[known], code);
  if (status === 401 || code.startsWith('PGRST30') || /jwt/i.test(msg)) {
    return new FriendsError('auth', MESSAGES.auth, code || null);
  }
  if (code === '42501' || status === 403)
    return new FriendsError('forbidden', MESSAGES.forbidden, code);
  if (status === 0 || status === 408 || status >= 500 || /fetch|network|timeout|abort/i.test(msg)) {
    return new FriendsError('offline', MESSAGES.offline, code || null);
  }
  return new FriendsError('unknown', MESSAGES.unknown, code || null);
}

/** Message à afficher pour n'importe quelle erreur levée par FriendsRemote. */
export function friendsErrorMessage(err: unknown): string {
  return err instanceof FriendsError ? err.message : MESSAGES.unknown;
}

// ─── Types renvoyés ──────────────────────────────────────────────────────────

export interface SocialProfile {
  user_id: string;
  handle: string;
  avatar_emoji: string;
  avatar_color: string;
  /** Date de la photo montrée aux amis, null sans photo ; absente : serveur avant la migration 014. */
  photo_at?: string | null;
}
export interface MyProfile extends SocialProfile {
  visibility: SocialVisibility;
  invite_code: string;
}
export interface FriendEntry extends SocialProfile {
  visibility: SocialVisibility;
  since: string;
}
export interface FriendRequest extends SocialProfile {
  requested_at: string;
}
export interface FriendsList {
  me: MyProfile | null;
  friends: FriendEntry[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
}
export interface SharedSessionView {
  id: string;
  session_id: string;
  started_at: string;
  session: SharedSession;
  reactions: number;
  reacted_by_me: boolean;
  /** Décompte par réaction (migration 013) ; null : serveur sans réactions rapides (💪 seul). */
  reaction_counts: Record<string, number> | null;
  /** Ma réaction (013), null sinon. */
  my_reaction: string | null;
}
export interface FriendProfile extends SocialProfile {
  visibility: SocialVisibility;
  since: string;
  stats: (SharedStats & { updated_at: string }) | null;
  sessions: SharedSessionView[];
}
export type FeedItem = SocialProfile & SharedSessionView;
export interface FeedCursor {
  before: string;
  before_id: string;
}
export interface FeedPage {
  items: FeedItem[];
  next: FeedCursor | null;
}
export type SendRequestStatus =
  | 'pending'
  | 'accepted'
  | 'already_requested'
  | 'already_friends'
  | 'self'
  | 'unknown_code';
export interface SendRequestResult {
  status: SendRequestStatus;
  profile: SocialProfile | null;
}

// ─── Lecture défensive ───────────────────────────────────────────────────────

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const nb = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const VISIBILITIES: readonly SocialVisibility[] = ['none', 'stats', 'sessions'];
const visibilityOf = (v: unknown): SocialVisibility =>
  VISIBILITIES.includes(v as SocialVisibility) ? (v as SocialVisibility) : 'none';
const colorOf = (v: unknown): string =>
  typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '#6366f1';

const photoAtOf = (raw: unknown): string | null =>
  isObj(raw) && typeof raw['photo_at'] === 'string' ? raw['photo_at'] : null;

function profileOf(raw: unknown): SocialProfile {
  const o = isObj(raw) ? raw : {};
  return {
    user_id: str(o['user_id']),
    handle: str(o['handle'], '?'),
    avatar_emoji: str(o['avatar_emoji'], '💪') || '💪',
    avatar_color: colorOf(o['avatar_color']),
    ...('photo_at' in o ? { photo_at: photoAtOf(o) } : {}),
  };
}

function myProfileOf(raw: unknown): MyProfile | null {
  if (!isObj(raw) || typeof raw['user_id'] !== 'string') return null;
  return {
    ...profileOf(raw),
    visibility: visibilityOf(raw['visibility']),
    invite_code: str(raw['invite_code']),
  };
}

function setOf(raw: unknown): SharedSet | null {
  if (!isObj(raw)) return null;
  const out: SharedSet = {};
  for (const k of ['weightKg', 'reps', 'durationSec', 'distanceM'] as const) {
    if (typeof raw[k] === 'number') out[k] = nb(raw[k]);
  }
  return out;
}

function sessionOf(raw: unknown): SharedSession {
  const o = isObj(raw) ? raw : {};
  const out: SharedSession = {
    name: str(o['name'], 'Séance'),
    templateName: typeof o['templateName'] === 'string' ? o['templateName'] : null,
    startedAt: str(o['startedAt']),
    durationMin: nb(o['durationMin']),
    topExercises: arr(o['topExercises']).map((e) => {
      const x = isObj(e) ? e : {};
      return { name: str(x['name'], 'Exercice'), sets: nb(x['sets']), best: setOf(x['best']) };
    }),
  };
  if (typeof o['setCount'] === 'number') out.setCount = nb(o['setCount']);
  if (typeof o['tonnageKg'] === 'number') out.tonnageKg = nb(o['tonnageKg']);
  return out;
}

function sessionViewOf(raw: unknown): SharedSessionView {
  const o = isObj(raw) ? raw : {};
  return {
    id: str(o['id']),
    session_id: str(o['session_id']),
    started_at: str(o['started_at']),
    session: sessionOf(o['session']),
    reactions: nb(o['reactions']),
    reacted_by_me: o['reacted_by_me'] === true,
    reaction_counts: countsOf(o['reaction_counts']),
    my_reaction: reactionOf(o['my_reaction']),
  };
}

/** Réactions rapides acceptées par le serveur (migration 013). */
export const REACTION_EMOJIS = ['💪', '🔥', '👏'] as const;

function reactionOf(raw: unknown): string | null {
  return typeof raw === 'string' && (REACTION_EMOJIS as readonly string[]).includes(raw)
    ? raw
    : null;
}

/** Décompte lu du serveur, réactions connues seulement ; null si absent (avant 013). */
function countsOf(raw: unknown): Record<string, number> | null {
  if (!isObj(raw)) return null;
  const out: Record<string, number> = {};
  for (const e of REACTION_EMOJIS) {
    const n = nb(raw[e]);
    if (n > 0) out[e] = n;
  }
  return out;
}

function recordOf(raw: unknown): SharedRecord {
  const o = isObj(raw) ? raw : {};
  const out: SharedRecord = {
    ...setOf(o),
    exercise: str(o['exercise'], 'Exercice'),
    date: str(o['date']),
  };
  if (typeof o['e1rmKg'] === 'number') out.e1rmKg = nb(o['e1rmKg']);
  return out;
}

function statsOf(raw: unknown): FriendProfile['stats'] {
  if (!isObj(raw)) return null;
  return {
    streak: nb(raw['streak']),
    sessionsThisMonth: nb(raw['sessionsThisMonth']),
    tonnageThisMonth: nb(raw['tonnageThisMonth']),
    month: str(raw['month']),
    recentRecords: arr(raw['recentRecords']).map(recordOf),
    updatedAt: str(raw['updatedAt']),
    updated_at: str(raw['updated_at']),
  };
}

const SEND_STATUSES: readonly SendRequestStatus[] = [
  'pending',
  'accepted',
  'already_requested',
  'already_friends',
  'self',
  'unknown_code',
];

// ─── Client ──────────────────────────────────────────────────────────────────

export class FriendsRemote {
  /**
   * @param client client Supabase (partagé).
   * @param userId compte attendu (celui de la base locale).
   * @param currentUserId compte de la session ACTIVE (lecture locale) : tout appel est
   *   refusé si elle manque ou appartient à un autre compte.
   */
  constructor(
    private readonly client: FriendsRpcClient,
    readonly userId: string,
    private readonly currentUserId: () => string | null,
  ) {}

  private async call<F extends FriendsRpcName>(
    fn: F,
    args: Functions[F]['Args'],
  ): Promise<unknown> {
    const active = this.currentUserId();
    if (!this.userId || this.userId === 'guest' || active !== this.userId) {
      throw new FriendsError('auth', MESSAGES.auth, 'no_session');
    }
    let result: { data: unknown; error: PgError | null; status: number };
    try {
      result = await this.client.rpc(fn, args);
    } catch {
      throw new FriendsError('offline', MESSAGES.offline);
    }
    if (result.error) throw toFriendsError(result.error, result.status);
    return result.data;
  }

  async ensureProfile(
    handle: string,
    avatarEmoji: string | null = null,
    avatarColor: string | null = null,
  ): Promise<MyProfile> {
    const data = await this.call('ensure_social_profile', {
      p_handle: handle,
      p_avatar_emoji: avatarEmoji,
      p_avatar_color: avatarColor,
    });
    const me = myProfileOf(data);
    if (!me) throw new FriendsError('unknown', MESSAGES.unknown);
    return me;
  }

  async setVisibility(visibility: SocialVisibility): Promise<SocialVisibility> {
    const data = await this.call('set_social_visibility', { p_visibility: visibility });
    return visibilityOf(isObj(data) ? data['visibility'] : null);
  }

  async regenerateInviteCode(): Promise<string> {
    const data = await this.call('regenerate_invite_code', {});
    return str(isObj(data) ? data['invite_code'] : null);
  }

  async deleteProfile(): Promise<boolean> {
    const data = await this.call('delete_social_profile', {});
    return isObj(data) && data['deleted'] === true;
  }

  async sendRequest(code: string): Promise<SendRequestResult> {
    const data = await this.call('send_friend_request', { p_code: code });
    const o = isObj(data) ? data : {};
    const status = SEND_STATUSES.includes(o['status'] as SendRequestStatus)
      ? (o['status'] as SendRequestStatus)
      : 'unknown_code';
    return {
      status,
      profile: typeof o['user_id'] === 'string' ? profileOf(o) : null,
    };
  }

  async respond(fromUserId: string, accept: boolean): Promise<'accepted' | 'declined'> {
    const data = await this.call('respond_friend_request', {
      p_from: fromUserId,
      p_accept: accept,
    });
    return isObj(data) && data['status'] === 'accepted' ? 'accepted' : 'declined';
  }

  async removeFriend(otherUserId: string): Promise<boolean> {
    const data = await this.call('remove_friend', { p_other: otherUserId });
    return isObj(data) && data['removed'] === true;
  }

  async publishStats(payload: SharedStats): Promise<void> {
    await this.call('publish_shared_stats', { p_payload: payload as unknown as Json });
  }

  async publishSession(sessionId: string, payload: SharedSession): Promise<{ kept: boolean }> {
    const data = await this.call('publish_shared_session', {
      p_session_id: sessionId,
      p_payload: payload as unknown as Json,
    });
    return { kept: isObj(data) && data['kept'] === true };
  }

  async unpublishSession(sessionId: string): Promise<boolean> {
    const data = await this.call('unpublish_shared_session', { p_session_id: sessionId });
    return isObj(data) && data['removed'] === true;
  }

  async listFriends(): Promise<FriendsList> {
    const data = await this.call('list_friends', {});
    const o = isObj(data) ? data : {};
    const request = (r: unknown): FriendRequest => ({
      ...profileOf(r),
      requested_at: str(isObj(r) ? r['requested_at'] : null),
    });
    return {
      me: myProfileOf(o['me']),
      friends: arr(o['friends']).map((f) => ({
        ...profileOf(f),
        visibility: visibilityOf(isObj(f) ? f['visibility'] : null),
        since: str(isObj(f) ? f['since'] : null),
      })),
      incoming: arr(o['incoming']).map(request),
      outgoing: arr(o['outgoing']).map(request),
    };
  }

  async friendProfile(userId: string): Promise<FriendProfile> {
    const data = await this.call('friend_profile', { p_user: userId });
    const o = isObj(data) ? data : {};
    return {
      ...profileOf(o),
      visibility: visibilityOf(o['visibility']),
      since: str(o['since']),
      stats: statsOf(o['stats']),
      sessions: arr(o['sessions']).map(sessionViewOf),
    };
  }

  async feed(cursor: FeedCursor | null = null, limit = 20): Promise<FeedPage> {
    const data = await this.call('friends_feed', {
      p_before: cursor?.before ?? null,
      p_before_id: cursor?.before_id ?? null,
      p_limit: limit,
    });
    const o = isObj(data) ? data : {};
    const next = isObj(o['next'])
      ? { before: str(o['next']['before']), before_id: str(o['next']['before_id']) }
      : null;
    return {
      items: arr(o['items']).map((i) => ({ ...profileOf(i), ...sessionViewOf(i) })),
      next: next && next.before && next.before_id ? next : null,
    };
  }

  async react(
    sessionRef: string,
    on: boolean,
  ): Promise<{ reactions: number; reactedByMe: boolean }> {
    const data = await this.call('react', { p_session: sessionRef, p_on: on });
    const o = isObj(data) ? data : {};
    return { reactions: nb(o['reactions']), reactedByMe: o['reacted_by_me'] === true };
  }

  /**
   * Montre, change ou retire (null) ma photo — migration 014. `at` : date du changement ; plus
   * ancien que ce que le serveur connaît, il est sans effet ; null : effacer quoi qu'il en soit.
   * Rend la date de la photo montrée.
   */
  async setPhoto(photo: string | null, at: string | null): Promise<string | null> {
    return photoAtOf(await this.call('set_social_photo', { p_photo: photo, p_at: at }));
  }

  /** Photos de ces comptes (20 au plus) : les miennes et celles de mes amis acceptés. */
  async photos(ids: readonly string[]): Promise<Record<string, string>> {
    const data = await this.call('friend_photos', { p_users: [...ids] });
    const o = isObj(data) ? data : {};
    return Object.fromEntries(ids.flatMap((id) => (str(o[id]) ? [[id, str(o[id])]] : [])));
  }

  /** Pose, change (une par séance) ou retire (null) ma réaction — migration 013. */
  async reactWith(sessionRef: string, emoji: string | null): Promise<ReactionState> {
    const data = await this.call('react_with', { p_session: sessionRef, p_emoji: emoji });
    const o = isObj(data) ? data : {};
    return {
      reactions: nb(o['reactions']),
      reactedByMe: o['reacted_by_me'] === true,
      myReaction: reactionOf(o['my_reaction']),
      counts: countsOf(o['reaction_counts']) ?? {},
    };
  }
}

export interface ReactionState {
  reactions: number;
  reactedByMe: boolean;
  myReaction: string | null;
  counts: Record<string, number>;
}
