/**
 * Faux serveur des amis (RPC des migrations 012 à 014) en mémoire, pour tester l'app sans
 * Postgres : mêmes formes de réponses et mêmes codes d'erreur que friends.md § 4, pour
 * les cas utilisés par les tests (les règles fines sont testées par tests/sql/98_friends.sql).
 */
import type { FriendsRpcClient } from '@kinetic/adapters-web';

type Vis = 'none' | 'stats' | 'sessions';
interface Profile {
  user_id: string;
  handle: string;
  avatar_emoji: string;
  avatar_color: string;
  visibility: Vis;
  invite_code: string;
}
interface Friendship {
  a: string;
  b: string;
  status: 'pending' | 'accepted';
  requested_by: string;
  at: string;
}
interface SharedRow {
  id: string;
  user_id: string;
  session_id: string;
  started_at: string;
  payload: Record<string, unknown>;
}

type Reply = {
  data: unknown;
  error: { code: string; message: string; details?: string } | null;
  status: number;
};

const ok = (data: unknown): Reply => ({ data, error: null, status: 200 });
const fail = (code: string, status = 400, details?: string): Reply => ({
  data: null,
  error: { code, message: `erreur ${code}`, ...(details ? { details } : {}) },
  status,
});

export class FakeFriendsServer {
  profiles = new Map<string, Profile>();
  friendships: Friendship[] = [];
  stats = new Map<string, Record<string, unknown>>();
  sessions: SharedRow[] = [];
  reactions = new Map<string, Set<string>>();
  /** Migration 013 appliquée : réactions 💪 🔥 👏 (react_with, reaction_counts). */
  quickReactions = false;
  /** Réaction de chacun par séance (013) : séance → (utilisateur → emoji). */
  emojis = new Map<string, Map<string, string>>();
  /** Migration 014 appliquée : photos de profil (photo_at, set_social_photo, friend_photos). */
  showsPhotos = false;
  /** Photo que chacun montre à ses amis (null : retirée) et date du changement (014). */
  photos = new Map<string, { photo: string | null; at: string }>();
  calls: Array<{ user: string | null; fn: string; args: Record<string, unknown> }> = [];
  /** Coupe le réseau : chaque appel échoue comme un fetch hors ligne. */
  offline = false;
  private seq = 0;
  private clock = 0;

  /** Client Supabase factice agissant au nom de `user()`. */
  client(user: () => string | null): FriendsRpcClient {
    return {
      rpc: async (fn: string, args: Record<string, unknown> = {}) => {
        this.calls.push({ user: user(), fn, args });
        if (this.offline) throw new TypeError('Failed to fetch');
        return this.handle(user(), fn, args);
      },
    } as unknown as FriendsRpcClient;
  }

  addProfile(
    user_id: string,
    handle: string,
    visibility: Vis = 'none',
    invite_code?: string,
  ): Profile {
    const p: Profile = {
      user_id,
      handle,
      avatar_emoji: '💪',
      avatar_color: '#6366f1',
      visibility,
      invite_code:
        invite_code ??
        `ABCD${String(++this.seq).padStart(4, '2')}`.replace(/0/g, 'Z').replace(/1/g, 'Y'),
    };
    this.profiles.set(user_id, p);
    return p;
  }

  befriend(a: string, b: string, status: 'pending' | 'accepted' = 'accepted', by = a): void {
    this.friendships.push({ a, b, status, requested_by: by, at: '2026-11-01T10:00:00Z' });
  }

  private pair(x: string, y: string): Friendship | undefined {
    return this.friendships.find((f) => (f.a === x && f.b === y) || (f.a === y && f.b === x));
  }

  private pub(p: Profile, viewer: string): Record<string, unknown> {
    return {
      user_id: p.user_id,
      handle: p.handle,
      avatar_emoji: p.avatar_emoji,
      avatar_color: p.avatar_color,
      ...this.photoAt(p.user_id, viewer),
    };
  }

  /** Photo de ce compte visible par `viewer` : la sienne, ou celle d'un ami accepté. */
  private shownPhoto(owner: string, viewer: string): { photo: string; at: string } | null {
    const p = this.photos.get(owner);
    const allowed = owner === viewer || this.pair(owner, viewer)?.status === 'accepted';
    return allowed && p?.photo ? { photo: p.photo, at: p.at } : null;
  }

  private photoAt(owner: string, viewer: string): Record<string, unknown> {
    if (!this.showsPhotos) return {};
    return { photo_at: this.shownPhoto(owner, viewer)?.at ?? null };
  }

  private setPhoto(uid: string, photo: string | null, at: string | null): Reply {
    const jpeg = /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/;
    if (photo !== null && (!at || photo.length > 60_000 || !jpeg.test(photo))) return fail('22023');
    if (!at) this.photos.delete(uid);
    else {
      // Horloge du serveur : jamais deux fois la même heure (now() de Postgres, à la microseconde).
      this.clock = Math.max(Date.now(), this.clock + 1);
      const when = new Date(Math.min(Date.parse(at), this.clock)).toISOString();
      if (when > (this.photos.get(uid)?.at ?? '')) this.photos.set(uid, { photo, at: when });
    }
    return ok(this.photoAt(uid, uid));
  }

  private view(row: SharedRow, viewer: string): Record<string, unknown> {
    const r = this.reactions.get(row.id) ?? new Set<string>();
    return {
      id: row.id,
      session_id: row.session_id,
      started_at: row.started_at,
      session: row.payload,
      reactions: r.size,
      reacted_by_me: r.has(viewer),
      ...(this.quickReactions ? this.quickView(row.id, viewer) : {}),
    };
  }

  private quickView(id: string, viewer: string): Record<string, unknown> {
    const mine = this.emojis.get(id) ?? new Map<string, string>();
    const counts: Record<string, number> = {};
    for (const e of mine.values()) counts[e] = (counts[e] ?? 0) + 1;
    return { reaction_counts: counts, my_reaction: mine.get(viewer) ?? null };
  }

  private setReaction(id: string, uid: string, emoji: string | null): void {
    const set = this.reactions.get(id) ?? new Set<string>();
    const mine = this.emojis.get(id) ?? new Map<string, string>();
    if (emoji) {
      set.add(uid);
      mine.set(uid, emoji);
    } else {
      set.delete(uid);
      mine.delete(uid);
    }
    this.reactions.set(id, set);
    this.emojis.set(id, mine);
  }

  private visibleSession(id: string, viewer: string): SharedRow | null {
    const row = this.sessions.find((s) => s.id === id);
    if (!row || row.user_id === viewer) return null;
    const f = this.pair(row.user_id, viewer);
    const owner = this.profiles.get(row.user_id);
    return f?.status === 'accepted' && owner?.visibility === 'sessions' ? row : null;
  }

  handle(uid: string | null, fn: string, args: Record<string, unknown>): Reply {
    if (!uid) return fail('42501', 401);
    const me = this.profiles.get(uid);
    switch (fn) {
      case 'ensure_social_profile': {
        const handle = String(args['p_handle'] ?? '').trim();
        if (handle.length < 2 || handle.length > 24) return fail('22023');
        const p = me ?? this.addProfile(uid, handle);
        p.handle = handle;
        if (typeof args['p_avatar_emoji'] === 'string') p.avatar_emoji = args['p_avatar_emoji'];
        if (typeof args['p_avatar_color'] === 'string') p.avatar_color = args['p_avatar_color'];
        return ok({ ...p, ...this.photoAt(uid, uid) });
      }
      case 'list_friends': {
        if (!me) return ok({ me: null, friends: [], incoming: [], outgoing: [] });
        const mine = this.friendships.filter((f) => f.a === uid || f.b === uid);
        const other = (f: Friendship): Profile => this.profiles.get(f.a === uid ? f.b : f.a)!;
        return ok({
          me: { ...me, ...this.photoAt(uid, uid) },
          friends: mine
            .filter((f) => f.status === 'accepted')
            .map((f) => ({
              ...this.pub(other(f), uid),
              visibility: other(f).visibility,
              since: f.at,
            })),
          incoming: mine
            .filter((f) => f.status === 'pending' && f.requested_by !== uid)
            .map((f) => ({ ...this.pub(other(f), uid), requested_at: f.at })),
          outgoing: mine
            .filter((f) => f.status === 'pending' && f.requested_by === uid)
            .map((f) => ({ ...this.pub(other(f), uid), requested_at: f.at })),
        });
      }
    }
    if (!me) return fail('KF005');
    switch (fn) {
      case 'set_social_visibility': {
        const v = args['p_visibility'] as Vis;
        if (!['none', 'stats', 'sessions'].includes(v)) return fail('22023');
        me.visibility = v;
        if (v !== 'sessions') this.sessions = this.sessions.filter((s) => s.user_id !== uid);
        if (v === 'none') this.stats.delete(uid);
        return ok({ visibility: v });
      }
      case 'regenerate_invite_code':
        me.invite_code = 'NEWC6789';
        return ok({ invite_code: me.invite_code });
      case 'delete_social_profile':
        this.profiles.delete(uid);
        this.friendships = this.friendships.filter((f) => f.a !== uid && f.b !== uid);
        this.sessions = this.sessions.filter((s) => s.user_id !== uid);
        this.stats.delete(uid);
        this.photos.delete(uid);
        return ok({ deleted: true });
      case 'send_friend_request': {
        const code = String(args['p_code'] ?? '')
          .replace(/[\s-]/g, '')
          .toUpperCase();
        const target = [...this.profiles.values()].find((p) => p.invite_code === code);
        if (!target) return ok({ status: 'unknown_code' });
        if (target.user_id === uid) return ok({ status: 'self', ...this.pub(target, uid) });
        const f = this.pair(uid, target.user_id);
        if (f?.status === 'accepted')
          return ok({ status: 'already_friends', ...this.pub(target, uid) });
        if (f && f.requested_by === uid)
          return ok({ status: 'already_requested', ...this.pub(target, uid) });
        if (f) {
          f.status = 'accepted';
          return ok({ status: 'accepted', ...this.pub(target, uid) });
        }
        this.befriend(uid, target.user_id, 'pending', uid);
        return ok({ status: 'pending', ...this.pub(target, uid) });
      }
      case 'respond_friend_request': {
        const from = String(args['p_from']);
        const f = this.pair(uid, from);
        if (!f || f.status !== 'pending' || f.requested_by === uid) return fail('KF009');
        if (args['p_accept'] === true) f.status = 'accepted';
        else this.friendships = this.friendships.filter((x) => x !== f);
        return ok({ status: args['p_accept'] === true ? 'accepted' : 'declined', user_id: from });
      }
      case 'remove_friend': {
        const f = this.pair(uid, String(args['p_other']));
        this.friendships = this.friendships.filter((x) => x !== f);
        return ok({ removed: Boolean(f) });
      }
      case 'publish_shared_stats':
        if (me.visibility === 'none') return fail('KF006');
        this.stats.set(uid, args['p_payload'] as Record<string, unknown>);
        return ok({ updated_at: '2026-11-20T12:00:00Z' });
      case 'publish_shared_session': {
        if (me.visibility !== 'sessions') return fail('KF006');
        const payload = args['p_payload'] as Record<string, unknown>;
        const sid = String(args['p_session_id']);
        let row = this.sessions.find((s) => s.user_id === uid && s.session_id === sid);
        if (!row) {
          row = { id: `ref-${++this.seq}`, user_id: uid, session_id: sid, started_at: '', payload };
          this.sessions.push(row);
        }
        row.payload = payload;
        row.started_at = String(payload['startedAt']);
        return ok({ id: row.id, kept: true });
      }
      case 'unpublish_shared_session': {
        const before = this.sessions.length;
        this.sessions = this.sessions.filter(
          (s) => !(s.user_id === uid && s.session_id === args['p_session_id']),
        );
        return ok({ removed: this.sessions.length < before });
      }
      case 'friend_profile': {
        const other = String(args['p_user']);
        const p = this.profiles.get(other);
        const f = this.pair(uid, other);
        if (!p || f?.status !== 'accepted') return fail('42501', 403);
        const stats = p.visibility !== 'none' ? this.stats.get(other) : undefined;
        return ok({
          ...this.pub(p, uid),
          visibility: p.visibility,
          since: f.at,
          stats: stats ? { ...stats, updated_at: '2026-11-20T12:00:00Z' } : null,
          sessions:
            p.visibility === 'sessions'
              ? this.sessions
                  .filter((s) => s.user_id === other)
                  .sort((a, b) => b.started_at.localeCompare(a.started_at))
                  .slice(0, 10)
                  .map((s) => this.view(s, uid))
              : [],
        });
      }
      case 'friends_feed': {
        const items = this.sessions
          .filter((s) => this.visibleSession(s.id, uid))
          .sort((a, b) => b.started_at.localeCompare(a.started_at))
          .map((s) => ({ ...this.pub(this.profiles.get(s.user_id)!, uid), ...this.view(s, uid) }));
        return ok({ items, next: null });
      }
      case 'react': {
        const row = this.visibleSession(String(args['p_session']), uid);
        if (!row) return fail('42501', 403);
        const had = this.emojis.get(row.id)?.get(uid);
        if (args['p_on'] === true) this.setReaction(row.id, uid, had ?? '💪');
        else this.setReaction(row.id, uid, null);
        const set = this.reactions.get(row.id)!;
        return ok({ reactions: set.size, reacted_by_me: set.has(uid) });
      }
      case 'react_with': {
        if (!this.quickReactions) return fail('PGRST202', 404);
        const emoji = args['p_emoji'] as string | null;
        if (emoji !== null && !['💪', '🔥', '👏'].includes(emoji)) return fail('22023');
        const row = this.visibleSession(String(args['p_session']), uid);
        if (!row) return fail('42501', 403);
        this.setReaction(row.id, uid, emoji);
        const set = this.reactions.get(row.id)!;
        return ok({
          reactions: set.size,
          reacted_by_me: set.has(uid),
          ...this.quickView(row.id, uid),
        });
      }
      case 'set_social_photo':
        if (!this.showsPhotos) return fail('PGRST202', 404);
        return this.setPhoto(uid, args['p_photo'] as string | null, args['p_at'] as string | null);
      case 'friend_photos': {
        if (!this.showsPhotos) return fail('PGRST202', 404);
        const ids = args['p_users'] as string[];
        if (ids.length < 1 || ids.length > 20) return fail('22023');
        return ok(
          Object.fromEntries(
            ids.flatMap((id) => {
              const shown = this.shownPhoto(id, uid);
              return shown ? [[id, shown.photo]] : [];
            }),
          ),
        );
      }
      default:
        return fail('PGRST202', 404);
    }
  }
}
