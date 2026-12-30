/**
 * tests/e2e/support/fake-supabase.ts — faux Supabase pour les E2E « amis connectés ».
 *
 * Le build `dist-e2e-friends` (pnpm build:e2e:friends, apps/web/.env.e2e-friends) vise
 * l'adresse FACTICE https://kinetic-e2e.supabase.co : chaque requête vers elle est
 * interceptée par Playwright et servie ici, en mémoire. Les règles des RPC amis reprennent
 * celles de la migration 012 (docs/architecture/friends.md § 4) : un non-ami ne lit rien,
 * baisser la visibilité efface ce qui n'est plus partagé, retirer un ami efface les 💪.
 * Migrations 013 (réactions) et 014 (photos) : à la demande du parcours.
 *
 * L'app elle-même est servie depuis le disque (même interception), avec l'en-tête CSP
 * de production (vercel.json) : une expression Alpine refusée par le build CSP ou un
 * script en ligne apparaîtrait comme une erreur dans la console.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import type { Page, Route } from '@playwright/test';

export const SUPABASE_ORIGIN = 'https://kinetic-e2e.supabase.co';
/** Origine où l'app connectée est servie (interceptée : aucun serveur n'écoute). */
export const APP_ORIGIN = 'http://localhost:3100';
export const DIST_DIR = resolve(__dirname, '../../../apps/web/dist-e2e-friends');

export type Visibility = 'none' | 'stats' | 'sessions';

export interface FakeProfile {
  user_id: string;
  handle: string;
  avatar_emoji: string;
  avatar_color: string;
  visibility: Visibility;
  invite_code: string;
}

export interface FakeSession {
  id: string;
  user_id: string;
  session_id: string;
  started_at: string;
  payload: Record<string, unknown>;
}

interface Friendship {
  a: string;
  b: string;
  status: 'pending' | 'accepted';
  requested_by: string;
  created_at: string;
  accepted_at: string | null;
}

export const ME = '11111111-1111-4111-8111-111111111111';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** CSP de production (vercel.json), sans `upgrade-insecure-requests` (app servie en http). */
function productionCsp(): string {
  const vercel = JSON.parse(readFileSync(resolve(__dirname, '../../../vercel.json'), 'utf8')) as {
    headers?: { headers?: { key: string; value: string }[] }[];
  };
  for (const block of vercel.headers ?? []) {
    for (const h of block.headers ?? []) {
      if (h.key.toLowerCase() === 'content-security-policy') {
        return h.value
          .split(';')
          .map((d) => d.trim())
          .filter((d) => d && d !== 'upgrade-insecure-requests')
          .join('; ');
      }
    }
  }
  throw new Error('CSP introuvable dans vercel.json');
}

function b64url(o: unknown): string {
  return Buffer.from(JSON.stringify(o)).toString('base64url');
}

export function fakeSession(userId = ME, email = 'alice@example.test') {
  const exp = Math.floor(Date.now() / 1000) + 30 * 86_400;
  const user = {
    id: userId,
    aud: 'authenticated',
    role: 'authenticated',
    email,
    app_metadata: { provider: 'email' },
    user_metadata: { full_name: 'Alice Martin' },
    created_at: '2026-01-01T00:00:00Z',
  };
  return {
    access_token: `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ sub: userId, exp, role: 'authenticated' })}.e2e`,
    refresh_token: 'e2e-refresh',
    token_type: 'bearer',
    expires_in: 30 * 86_400,
    expires_at: exp,
    user,
  };
}

const iso = (d: Date): string => d.toISOString();
const pair = (x: string, y: string): [string, string] => (x < y ? [x, y] : [y, x]);
let uuidSeq = 0;
const nextUuid = (): string => `aaaaaaaa-0000-4000-8000-${String(++uuidSeq).padStart(12, '0')}`;

interface StoredRow {
  value: unknown;
  deleted: boolean;
  updated_at: string;
}

/**
 * Table `user_storage` en mémoire, avec les règles des RPC de la migration 010 :
 * `sync_push` écrit si la version de base (`base`) est à jour, sinon répond `conflict`
 * avec la valeur du serveur ; `sync_pull_v2` rend les lignes modifiées après le curseur
 * (`updated_at`, `key`), suppressions comprises. Partagée par plusieurs pages, elle joue
 * le cloud commun à deux appareils du même compte.
 */
export class FakeSyncStore {
  rows = new Map<string, StoredRow>();
  private last = 0;

  /** Horodatage serveur strictement croissant (comme clock_timestamp()). */
  private stamp(): string {
    this.last = Math.max(Date.now(), this.last + 1);
    return new Date(this.last).toISOString();
  }

  push(items: { key: string; value?: unknown; deleted?: boolean | null; base?: string | null }[]) {
    const seen = new Set<string>();
    return items.map((item) => {
      const key = item.key;
      if (typeof key !== 'string' || !/^[a-zA-Z0-9:_-]{1,200}$/.test(key)) {
        return { key, status: 'rejected', reason: 'invalid_key', updated_at: null };
      }
      if (seen.has(key)) {
        return { key, status: 'rejected', reason: 'duplicate_key', updated_at: null };
      }
      seen.add(key);
      const deleted = item.deleted === true;
      if (!deleted && !('value' in item)) {
        return { key, status: 'rejected', reason: 'missing_value', updated_at: null };
      }
      const value = deleted ? null : item.value;
      const cur = this.rows.get(key);
      const base = item.base ? Date.parse(item.base) : null;
      if (cur && (base === null || Date.parse(cur.updated_at) > base)) {
        const same =
          cur.deleted === deleted &&
          (deleted || JSON.stringify(cur.value) === JSON.stringify(value));
        if (same) return { key, status: 'ok', updated_at: cur.updated_at, deleted: cur.deleted };
        return {
          key,
          status: 'conflict',
          updated_at: cur.updated_at,
          server_deleted: cur.deleted,
          ...(cur.deleted ? {} : { server_value: cur.value }),
        };
      }
      const row = { value, deleted, updated_at: this.stamp() };
      this.rows.set(key, row);
      return { key, status: 'ok', updated_at: row.updated_at, deleted };
    });
  }

  pull(since: string | null, afterKey: string, limit: number) {
    const s = since ? Date.parse(since) : -Infinity;
    const after = afterKey ?? '';
    const sorted = [...this.rows.entries()]
      .filter(([key, r]) => {
        const t = Date.parse(r.updated_at);
        return t > s || (t === s && key > after);
      })
      .sort(([ka, a], [kb, b]) => a.updated_at.localeCompare(b.updated_at) || ka.localeCompare(kb));
    const max = Math.min(Math.max(limit || 500, 1), 1000);
    const page = sorted.slice(0, max);
    return {
      changes: page.map(([key, r]) => ({
        key,
        value: r.value,
        deleted: r.deleted,
        updated_at: r.updated_at,
      })),
      has_more: sorted.length > max,
      resync_required: false,
      horizon: null,
      server_time: new Date().toISOString(),
    };
  }

  deleteAll() {
    let n = 0;
    let at: string | null = null;
    for (const [key, r] of this.rows) {
      if (r.deleted) continue;
      at = this.stamp();
      this.rows.set(key, { value: null, deleted: true, updated_at: at });
      n++;
    }
    return { deleted_count: n, updated_at: at };
  }

  /** Valeur courante d'une clé (non supprimée), pour les vérifications des tests. */
  value(key: string): unknown {
    const r = this.rows.get(key);
    return r && !r.deleted ? r.value : undefined;
  }
}

/** Serveur amis en mémoire (l'app parle toujours en tant que `ME`). */
export class FakeFriendsBackend {
  /** Cloud de synchronisation partagé (null : accusés de réception seulement, rien gardé). */
  sync: FakeSyncStore | null = null;
  profiles = new Map<string, FakeProfile>();
  friendships: Friendship[] = [];
  stats = new Map<string, Record<string, unknown>>();
  sessions: FakeSession[] = [];
  reactions = new Map<string, Set<string>>();
  /** Migration 013 appliquée (react_with, reaction_counts) ; sinon 💪 seul. */
  quickReactions = false;
  /** Ma réaction par séance (013) ; celles des autres comptent comme 💪. */
  myEmoji = new Map<string, string>();
  /** Migration 014 appliquée (photo_at, set_social_photo, friend_photos). */
  showsPhotos = false;
  photos = new Map<string, { photo: string | null; at: string }>();
  /** Appels RPC reçus (nom + arguments), dans l'ordre. */
  calls: { fn: string; args: Record<string, unknown> }[] = [];
  /** Réseau coupé : toute requête Supabase échoue comme hors ligne. */
  offline = false;
  /** Connexion par e-mail : adresses des liens / codes demandés, code accepté. */
  otpRequests: string[] = [];
  emailCode = '123456';

  addUser(p: Omit<FakeProfile, 'visibility'> & { visibility?: Visibility }): FakeProfile {
    const full: FakeProfile = { visibility: 'none', ...p };
    this.profiles.set(p.user_id, full);
    return full;
  }

  befriend(other: string, at = new Date(Date.now() - 20 * 86_400_000)): void {
    const [a, b] = pair(ME, other);
    this.friendships.push({
      a,
      b,
      status: 'accepted',
      requested_by: other,
      created_at: iso(at),
      accepted_at: iso(at),
    });
  }

  requestFrom(other: string, to = ME): void {
    const [a, b] = pair(to, other);
    this.friendships.push({
      a,
      b,
      status: 'pending',
      requested_by: other,
      created_at: iso(new Date(Date.now() - 3_600_000)),
      accepted_at: null,
    });
  }

  /** Change la visibilité d'un utilisateur avec les effacements de la migration 012. */
  setVisibility(userId: string, v: Visibility): void {
    const p = this.profiles.get(userId);
    if (!p) return;
    p.visibility = v;
    if (v !== 'sessions') {
      for (const s of this.sessions.filter((x) => x.user_id === userId))
        this.reactions.delete(s.id);
      this.sessions = this.sessions.filter((x) => x.user_id !== userId);
    }
    if (v === 'none') this.stats.delete(userId);
  }

  publishSession(userId: string, sessionId: string, payload: Record<string, unknown>): string {
    const existing = this.sessions.find((s) => s.user_id === userId && s.session_id === sessionId);
    const started_at = String(payload['startedAt']);
    if (existing) {
      existing.payload = payload;
      existing.started_at = started_at;
      return existing.id;
    }
    const id = nextUuid();
    this.sessions.push({ id, user_id: userId, session_id: sessionId, started_at, payload });
    return id;
  }

  friendship(x: string, y: string): Friendship | undefined {
    const [a, b] = pair(x, y);
    return this.friendships.find((f) => f.a === a && f.b === b);
  }

  areFriends(x: string, y: string): boolean {
    return this.friendship(x, y)?.status === 'accepted';
  }

  private removeFriendship(x: string, y: string): boolean {
    const f = this.friendship(x, y);
    if (!f) return false;
    this.friendships = this.friendships.filter((g) => g !== f);
    for (const s of this.sessions) {
      if (s.user_id === x) this.reactions.get(s.id)?.delete(y);
      if (s.user_id === y) this.reactions.get(s.id)?.delete(x);
    }
    return true;
  }

  private publicProfile(id: string) {
    const p = this.profiles.get(id)!;
    return {
      user_id: p.user_id,
      handle: p.handle,
      avatar_emoji: p.avatar_emoji,
      avatar_color: p.avatar_color,
      ...this.photoAt(id),
    };
  }

  /** Photo d'un compte telle que je la vois : la mienne, ou celle d'un ami accepté. */
  private shownPhoto(id: string): { photo: string; at: string } | null {
    const p = id === ME || this.areFriends(ME, id) ? this.photos.get(id) : undefined;
    return p?.photo ? { photo: p.photo, at: p.at } : null;
  }

  private photoAt(id: string): { photo_at?: string | null } {
    return this.showsPhotos ? { photo_at: this.shownPhoto(id)?.at ?? null } : {};
  }

  private view(s: FakeSession) {
    const r = this.reactions.get(s.id) ?? new Set<string>();
    return {
      id: s.id,
      session_id: s.session_id,
      started_at: s.started_at,
      session: s.payload,
      reactions: r.size,
      reacted_by_me: r.has(ME),
      ...(this.quickReactions ? this.quickView(s.id) : {}),
    };
  }

  private quickView(id: string) {
    const r = this.reactions.get(id) ?? new Set<string>();
    const mine = r.has(ME) ? (this.myEmoji.get(id) ?? '💪') : null;
    const counts: Record<string, number> = {};
    const others = r.size - (mine ? 1 : 0);
    if (others > 0) counts['💪'] = others;
    if (mine) counts[mine] = (counts[mine] ?? 0) + 1;
    return { reaction_counts: counts, my_reaction: mine };
  }

  private visibleSessions(owner: string): FakeSession[] {
    if (this.profiles.get(owner)?.visibility !== 'sessions') return [];
    return this.sessions
      .filter((s) => s.user_id === owner)
      .sort((x, y) => (x.started_at < y.started_at ? 1 : x.started_at > y.started_at ? -1 : 0));
  }

  /** RPC amis : `null` si la fonction n'est pas une RPC amis. */
  rpc(fn: string, args: Record<string, unknown>): { status: number; body: unknown } | null {
    const me = this.profiles.get(ME) ?? null;
    const err = (code: string, message: string, status = 400) => ({
      status,
      body: { code, message, details: null, hint: null },
    });
    const forbidden = () => err('42501', 'not allowed', 403);
    const needMe = () => err('KF005', 'no social profile');
    switch (fn) {
      case 'list_friends': {
        const mine = this.friendships.filter((f) => f.a === ME || f.b === ME);
        const other = (f: Friendship) => (f.a === ME ? f.b : f.a);
        return {
          status: 200,
          body: {
            me: me ? { ...me, ...this.photoAt(ME) } : null,
            friends: mine
              .filter((f) => f.status === 'accepted')
              .map((f) => ({
                ...this.publicProfile(other(f)),
                visibility: this.profiles.get(other(f))!.visibility,
                since: f.accepted_at,
              })),
            incoming: mine
              .filter((f) => f.status === 'pending' && f.requested_by !== ME)
              .map((f) => ({ ...this.publicProfile(other(f)), requested_at: f.created_at })),
            outgoing: mine
              .filter((f) => f.status === 'pending' && f.requested_by === ME)
              .map((f) => ({ ...this.publicProfile(other(f)), requested_at: f.created_at })),
          },
        };
      }
      case 'ensure_social_profile': {
        const handle = String(args['p_handle'] ?? '').trim();
        if (handle.length < 2 || handle.length > 24) return err('22023', 'invalid handle');
        const p = this.addUser({
          user_id: ME,
          handle,
          avatar_emoji: String(args['p_avatar_emoji'] ?? '💪'),
          avatar_color: String(args['p_avatar_color'] ?? '#6366f1'),
          invite_code: me?.invite_code ?? 'K7M2P9QX',
          visibility: me?.visibility ?? 'none',
        });
        return { status: 200, body: { ...p, ...this.photoAt(ME) } };
      }
      case 'set_social_photo': {
        if (!this.showsPhotos) return null;
        if (!me) return needMe();
        const [photo, at] = [args['p_photo'] as string | null, args['p_at'] as string | null];
        if (
          photo &&
          (!at || photo.length > 60_000 || !/^data:image\/jpeg;base64,\/9j\//.test(photo))
        )
          return err('22023', 'photo');
        if (!at) this.photos.delete(ME);
        else {
          const when = iso(new Date(Math.min(Date.parse(at), Date.now())));
          if (when > (this.photos.get(ME)?.at ?? '')) this.photos.set(ME, { photo, at: when });
        }
        return { status: 200, body: this.photoAt(ME) };
      }
      case 'friend_photos': {
        if (!this.showsPhotos) return null;
        const ids = args['p_users'] as string[];
        if (ids.length < 1 || ids.length > 20) return err('22023', 'users');
        const shown = ids.flatMap((id) => {
          const p = this.shownPhoto(id);
          return p ? [[id, p.photo]] : [];
        });
        return { status: 200, body: Object.fromEntries(shown) };
      }
      case 'set_social_visibility': {
        if (!me) return needMe();
        const v = args['p_visibility'];
        if (v !== 'none' && v !== 'stats' && v !== 'sessions') return err('22023', 'visibility');
        this.setVisibility(ME, v);
        return { status: 200, body: { visibility: v } };
      }
      case 'regenerate_invite_code': {
        if (!me) return needMe();
        me.invite_code = 'N3W4C0DE'.replace(/0/g, 'Q');
        return { status: 200, body: { invite_code: me.invite_code } };
      }
      case 'delete_social_profile': {
        if (!me) return { status: 200, body: { deleted: false } };
        for (const f of [...this.friendships])
          if (f.a === ME || f.b === ME) this.removeFriendship(f.a, f.b);
        this.setVisibility(ME, 'none');
        this.photos.delete(ME);
        this.profiles.delete(ME);
        return { status: 200, body: { deleted: true } };
      }
      case 'send_friend_request': {
        if (!me) return needMe();
        const code = String(args['p_code'] ?? '')
          .toUpperCase()
          .replace(/[\s-]/g, '');
        const target = [...this.profiles.values()].find((p) => p.invite_code === code);
        if (!target) return { status: 200, body: { status: 'unknown_code' } };
        const prof = this.publicProfile(target.user_id);
        if (target.user_id === ME) return { status: 200, body: { status: 'self', ...prof } };
        const f = this.friendship(ME, target.user_id);
        if (f?.status === 'accepted')
          return { status: 200, body: { status: 'already_friends', ...prof } };
        if (f && f.requested_by === ME)
          return { status: 200, body: { status: 'already_requested', ...prof } };
        if (f) {
          f.status = 'accepted';
          f.accepted_at = iso(new Date());
          return { status: 200, body: { status: 'accepted', ...prof } };
        }
        this.requestFrom(ME, target.user_id);
        return { status: 200, body: { status: 'pending', ...prof } };
      }
      case 'respond_friend_request': {
        if (!me) return needMe();
        const from = String(args['p_from']);
        const f = this.friendship(ME, from);
        if (!f || f.status !== 'pending' || f.requested_by === ME)
          return err('KF009', 'no such request');
        if (args['p_accept'] === true) {
          f.status = 'accepted';
          f.accepted_at = iso(new Date());
          return { status: 200, body: { status: 'accepted', user_id: from } };
        }
        this.removeFriendship(ME, from);
        return { status: 200, body: { status: 'declined', user_id: from } };
      }
      case 'remove_friend':
        return {
          status: 200,
          body: { removed: this.removeFriendship(ME, String(args['p_other'])) },
        };
      case 'publish_shared_stats': {
        if (!me) return needMe();
        if (me.visibility === 'none') return err('KF006', 'visibility');
        this.stats.set(ME, args['p_payload'] as Record<string, unknown>);
        return { status: 200, body: { updated_at: iso(new Date()) } };
      }
      case 'publish_shared_session': {
        if (!me) return needMe();
        if (me.visibility !== 'sessions') return err('KF006', 'visibility');
        const id = this.publishSession(
          ME,
          String(args['p_session_id']),
          args['p_payload'] as Record<string, unknown>,
        );
        return { status: 200, body: { id, kept: true } };
      }
      case 'unpublish_shared_session': {
        const before = this.sessions.length;
        this.sessions = this.sessions.filter(
          (s) => !(s.user_id === ME && s.session_id === args['p_session_id']),
        );
        return { status: 200, body: { removed: this.sessions.length < before } };
      }
      case 'friend_profile': {
        const id = String(args['p_user']);
        const p = this.profiles.get(id);
        if (!p || !this.areFriends(ME, id)) return forbidden();
        const st = p.visibility === 'none' ? null : (this.stats.get(id) ?? null);
        return {
          status: 200,
          body: {
            ...this.publicProfile(id),
            visibility: p.visibility,
            since: this.friendship(ME, id)!.accepted_at,
            stats: st ? { ...st, updated_at: iso(new Date()) } : null,
            sessions: this.visibleSessions(id)
              .slice(0, 10)
              .map((s) => this.view(s)),
          },
        };
      }
      case 'friends_feed': {
        const limit = Number(args['p_limit'] ?? 20);
        const before = (args['p_before'] as string | null) ?? null;
        const beforeId = (args['p_before_id'] as string | null) ?? null;
        const friendIds = [...this.profiles.keys()].filter((id) => this.areFriends(ME, id));
        const all = friendIds
          .flatMap((id) => this.visibleSessions(id))
          .sort((x, y) =>
            x.started_at === y.started_at
              ? y.id.localeCompare(x.id)
              : y.started_at.localeCompare(x.started_at),
          )
          .filter(
            (s) =>
              !before ||
              s.started_at < before ||
              (s.started_at === before && beforeId !== null && s.id < beforeId),
          );
        const page = all.slice(0, limit);
        const last = page[page.length - 1];
        return {
          status: 200,
          body: {
            items: page.map((s) => ({ ...this.publicProfile(s.user_id), ...this.view(s) })),
            next:
              all.length > limit && last ? { before: last.started_at, before_id: last.id } : null,
          },
        };
      }
      case 'react': {
        const s = this.sessions.find((x) => x.id === args['p_session']);
        if (!s || s.user_id === ME || !this.areFriends(ME, s.user_id)) return forbidden();
        if (this.profiles.get(s.user_id)?.visibility !== 'sessions') return forbidden();
        const set = this.reactions.get(s.id) ?? new Set<string>();
        if (args['p_on'] === true) set.add(ME);
        else set.delete(ME);
        this.reactions.set(s.id, set);
        return { status: 200, body: { reactions: set.size, reacted_by_me: set.has(ME) } };
      }
      case 'react_with': {
        if (!this.quickReactions) return null;
        const s = this.sessions.find((x) => x.id === args['p_session']);
        if (!s || s.user_id === ME || !this.areFriends(ME, s.user_id)) return forbidden();
        if (this.profiles.get(s.user_id)?.visibility !== 'sessions') return forbidden();
        const emoji = args['p_emoji'];
        const set = this.reactions.get(s.id) ?? new Set<string>();
        if (typeof emoji === 'string') {
          set.add(ME);
          this.myEmoji.set(s.id, emoji);
        } else {
          set.delete(ME);
          this.myEmoji.delete(s.id);
        }
        this.reactions.set(s.id, set);
        return {
          status: 200,
          body: { reactions: set.size, reacted_by_me: set.has(ME), ...this.quickView(s.id) },
        };
      }
      default:
        return null;
    }
  }

  /** Branche le faux Supabase et le service de l'app sur la page. */
  async attach(page: Page): Promise<void> {
    const csp = productionCsp();
    await page.route(`${APP_ORIGIN}/**`, (route) => serveApp(route, csp));
    await page.route(`${SUPABASE_ORIGIN}/**`, (route) => this.handle(route));
  }

  private async handle(route: Route): Promise<void> {
    if (this.offline) return route.abort('internetdisconnected');
    const req = route.request();
    const url = new URL(req.url());
    const json = (status: number, body: unknown) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: body === undefined ? '' : JSON.stringify(body),
      });
    if (req.method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
        },
      });
    }
    if (url.pathname === '/auth/v1/user') return json(200, fakeSession().user);
    if (url.pathname === '/auth/v1/token') return json(200, fakeSession());
    if (url.pathname === '/auth/v1/otp') {
      const body = (req.postDataJSON() ?? {}) as { email?: string };
      this.otpRequests.push(String(body.email ?? ''));
      return json(200, {});
    }
    if (url.pathname === '/auth/v1/verify') {
      const body = (req.postDataJSON() ?? {}) as { email?: string; token?: string };
      if (body.token !== this.emailCode)
        return json(403, {
          code: 403,
          error_code: 'otp_expired',
          msg: 'Token has expired or is invalid',
        });
      return json(200, fakeSession(ME, String(body.email ?? 'alice@example.test')));
    }
    if (url.pathname === '/auth/v1/logout') return json(204, undefined);
    const rpc = /^\/rest\/v1\/rpc\/([a-z_0-9]+)$/.exec(url.pathname);
    if (rpc) {
      const fn = rpc[1]!;
      let args: Record<string, unknown> = {};
      try {
        args = (req.postDataJSON() as Record<string, unknown> | null) ?? {};
      } catch {
        args = {};
      }
      this.calls.push({ fn, args });
      const friends = this.rpc(fn, args);
      if (friends) return json(friends.status, friends.body);
      if (this.sync) {
        if (fn === 'sync_push') {
          const items = Array.isArray(args['p_items']) ? (args['p_items'] as never[]) : [];
          return json(200, this.sync.push(items));
        }
        if (fn === 'sync_pull_v2') {
          return json(
            200,
            this.sync.pull(
              (args['p_since'] as string | null) ?? null,
              String(args['p_after_key'] ?? ''),
              Number(args['p_limit'] ?? 500),
            ),
          );
        }
        if (fn === 'sync_delete_all') return json(200, this.sync.deleteAll());
      }
      if (fn === 'sync_pull_v2')
        return json(200, { changes: [], has_more: false, resync_required: false });
      if (fn === 'sync_push') {
        const items = Array.isArray(args['p_items'])
          ? (args['p_items'] as { key: string; deleted?: boolean }[])
          : [];
        return json(
          200,
          items.map((i) => ({
            key: i.key,
            status: 'ok',
            updated_at: iso(new Date()),
            deleted: !!i.deleted,
          })),
        );
      }
      if (fn === 'sync_delete_all') return json(200, { deleted_count: 0, updated_at: null });
      if (fn === 'upsert_daily_log') return json(200, null);
      return json(404, { code: 'PGRST202', message: `function ${fn} not found` });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      return req.method() === 'GET' ? json(200, []) : json(201, []);
    }
    return json(404, { message: 'not found' });
  }
}

function serveApp(route: Route, csp: string): Promise<void> {
  const url = new URL(route.request().url());
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
  let file = join(DIST_DIR, rel);
  if (!file.startsWith(DIST_DIR) || !existsSync(file) || statSync(file).isDirectory()) {
    // Route SPA (/amis, /ami…) : index.html, comme la réécriture de Vercel.
    file = join(DIST_DIR, 'index.html');
  }
  const type = MIME[extname(file)] ?? 'application/octet-stream';
  const headers: Record<string, string> = { 'content-type': type };
  if (type.startsWith('text/html')) headers['content-security-policy'] = csp;
  return route.fulfill({ status: 200, headers, body: readFileSync(file) });
}
