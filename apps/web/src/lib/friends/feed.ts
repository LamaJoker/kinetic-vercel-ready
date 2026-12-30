/**
 * Fil des amis : séances partagées (friends_feed) ET records récents (SharedStats.recentRecords,
 * lus par friend_profile), mêlés, triés du plus récent au plus ancien, sans doublon.
 * Aucun appel serveur nouveau : les deux RPC existent déjà (migration 012). Tout texte venant
 * d'un ami (pseudo, exercice, séance) est affiché en x-text par les pages.
 */
import {
  formatSessionMinutes,
  formatSharedRecord,
  friendDayLabel,
  safeAvatarColor,
  type SharedRecord,
} from '@kinetic/core';
import type { FeedItem, FriendEntry, FriendsRemote, SocialProfile } from './client';
import { friendPhotos } from './photo';

/** Record d'un ami dans le fil (`rec` le distingue d'une séance, qui a `session`). */
export interface FeedRecordItem extends SocialProfile {
  id: string;
  /** Date du record à midi (heure locale), comme la fiche d'un ami. */
  at: string;
  rec: SharedRecord;
}

export type FeedEntry = FeedItem | FeedRecordItem;

/** Au plus ce nombre d'amis lus pour leurs records (un appel friend_profile chacun). */
export const RECORD_FRIENDS_MAX = 12;

const isDay = (d: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(d);

export function isRecordEntry(e: FeedEntry): e is FeedRecordItem {
  return 'rec' in e;
}

/** Instant d'une entrée (ms), 0 si la date est illisible (en fin de fil). */
export function entryTime(e: FeedEntry): number {
  const t = Date.parse(isRecordEntry(e) ? e.at : e.started_at);
  return Number.isFinite(t) ? t : 0;
}

/** Records d'un ami prêts pour le fil ; un record sans date lisible est ignoré. */
export function recordItems(
  friend: SocialProfile,
  records: readonly SharedRecord[],
): FeedRecordItem[] {
  return records
    .filter((r) => isDay(r.date))
    .map((r) => ({
      user_id: friend.user_id,
      handle: friend.handle,
      avatar_emoji: friend.avatar_emoji,
      avatar_color: friend.avatar_color,
      id: [
        'r',
        friend.user_id,
        r.exercise,
        r.date,
        r.weightKg ?? '',
        r.reps ?? '',
        r.durationSec ?? '',
        r.distanceM ?? '',
      ].join('|'),
      at: `${r.date}T12:00:00`,
      rec: r,
    }));
}

/**
 * Séances et records mêlés, du plus récent au plus ancien ; une même séance ou un même
 * record n'apparaît qu'une fois. `hasMore` : d'autres séances restent à charger — les
 * records plus anciens que la dernière séance chargée attendent « Voir plus » (sinon ils
 * passeraient devant des séances pas encore lues).
 */
export function mergeFeed(
  sessions: readonly FeedItem[],
  records: readonly FeedRecordItem[],
  hasMore = false,
): FeedEntry[] {
  const seen = new Set<string>();
  const out: FeedEntry[] = [];
  for (const e of [...sessions, ...records]) {
    const key = (isRecordEntry(e) ? '' : 's|') + e.id;
    if (!e.id || seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  const times = sessions.map(entryTime).filter((t) => t > 0);
  const cutoff = hasMore && times.length > 0 ? Math.min(...times) : -Infinity;
  return out
    .filter((e) => !isRecordEntry(e) || entryTime(e) >= cutoff)
    .sort(
      (a, b) =>
        entryTime(b) - entryTime(a) ||
        Number(isRecordEntry(a)) - Number(isRecordEntry(b)) ||
        a.id.localeCompare(b.id),
    );
}

/**
 * Records récents des amis qui partagent leurs stats (« Mes stats » ou plus), lus en
 * parallèle ; un ami illisible (retiré entre-temps, réseau) est simplement ignoré.
 */
export async function loadFriendRecords(
  remote: Pick<FriendsRemote, 'friendProfile'>,
  friends: readonly FriendEntry[],
): Promise<FeedRecordItem[]> {
  const sharing = friends.filter((f) => f.visibility !== 'none').slice(0, RECORD_FRIENDS_MAX);
  const results = await Promise.allSettled(
    sharing.map(async (f) => {
      const p = await remote.friendProfile(f.user_id);
      return recordItems(p, p.stats?.recentRecords ?? []);
    }),
  );
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

/** « record au squat 120 kg × 5 » (exercice en minuscule initiale, série jamais coupée en deux). */
export function recordText(r: SharedRecord): string {
  const name = r.exercise ? r.exercise.charAt(0).toLowerCase() + r.exercise.slice(1) : 'exercice';
  const set = formatSharedRecord(r).replace(/ /g, '\u00a0');
  return set ? `record au ${name} ${set}` : `record au ${name}`;
}

// ─── Carte « Fil des amis » de l'accueil ─────────────────────────────────────

export interface FeedCardLine {
  key: string;
  href: string;
  /** Photo de l'ami s'il la montre, sinon son emoji (x-emoji). */
  face: string;
  avatarStyle: string;
  /** Emoji de l'événement, devant le titre : record ou séance. */
  badge: string;
  title: string;
  sub: string;
}

/** Une ligne compacte : « 🏆 Paul : record au squat 120 kg × 5 » / « 💪 Bob : Push A ». */
export function feedCardLine(e: FeedEntry, now: Date, photo = ''): FeedCardLine {
  const base = {
    key: e.id,
    href: `/ami?id=${encodeURIComponent(e.user_id)}`,
    face: photo || e.avatar_emoji,
    avatarStyle: `background-color: ${safeAvatarColor(e.avatar_color)}`,
  };
  if (isRecordEntry(e)) {
    return {
      ...base,
      badge: '🏆',
      title: `${e.handle} : ${recordText(e.rec)}`,
      sub: friendDayLabel(e.at, now),
    };
  }
  const when = friendDayLabel(e.started_at, now);
  const dur = e.session.durationMin ? formatSessionMinutes(e.session.durationMin) : '';
  return {
    ...base,
    key: `s|${e.id}`,
    badge: '💪',
    title: `${e.handle} : ${e.session.name}`,
    sub: dur ? `${when} · ${dur}` : when,
  };
}

/** Ce que la carte de l'accueil sait de la situation (aucune erreur n'y est affichée). */
export interface FeedCardInput {
  /** Client du compte connecté, null sans compte (invité, déconnecté). */
  remote: Pick<
    FriendsRemote,
    'listFriends' | 'feed' | 'friendProfile' | 'photos' | 'userId'
  > | null;
  online: boolean;
  now: Date;
}

/**
 * Les 3 dernières lignes du fil, ou [] (carte masquée) : pas de compte, hors ligne, pas de
 * profil social, aucun ami, fil vide, ou n'importe quelle erreur.
 */
export async function feedCardLines(input: FeedCardInput, max = 3): Promise<FeedCardLine[]> {
  const { remote } = input;
  if (!remote || !input.online) return [];
  try {
    const list = await remote.listFriends();
    if (!list.me || list.friends.length === 0) return [];
    const [page, records] = await Promise.all([
      remote.feed(null, max),
      loadFriendRecords(remote, list.friends),
    ]);
    // Les `max` séances les plus récentes suffisent : toute séance non lue est plus ancienne.
    const shown = mergeFeed(page.items, records).slice(0, max);
    const people = list.friends.filter((f) => shown.some((e) => e.user_id === f.user_id));
    const photos = await friendPhotos(remote, people);
    return shown.map((e) => feedCardLine(e, input.now, photos[e.user_id]));
  } catch {
    return [];
  }
}
