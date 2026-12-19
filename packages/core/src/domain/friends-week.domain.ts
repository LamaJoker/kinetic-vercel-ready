/**
 * Défi de la semaine entre amis : classement au nombre de séances (lundi → dimanche),
 * départagé par le tonnage. Calculé sur l'appareil à partir du fil (séances que les amis
 * choisissent de partager, `friends_feed`) et de mes propres séances : aucune donnée
 * nouvelle n'est envoyée au serveur. Module pur.
 */

export interface WeekPerson {
  user_id: string;
  handle: string;
  avatar_emoji: string;
  avatar_color: string;
}

export interface WeekFriend extends WeekPerson {
  /** Seuls les amis qui partagent leurs séances (« sessions ») sont classés. */
  visibility: string;
}

export interface WeekFeedItem {
  user_id: string;
  started_at: string;
  session: { tonnageKg?: number | undefined };
}

export interface WeekMySession {
  startedAt: string;
  tonnageKg: number;
}

export interface WeekBoardInput {
  now: Date;
  me: WeekPerson | null;
  mySessions: readonly WeekMySession[];
  friends: readonly WeekFriend[];
  feed: readonly WeekFeedItem[];
}

export interface WeekBoardRow extends WeekPerson {
  sessions: number;
  tonnageKg: number;
  /** Rang partagé en cas d'égalité parfaite (séances et tonnage). */
  rank: number;
  me: boolean;
}

export interface WeekBoard {
  rows: WeekBoardRow[];
  /** Amis non classés : ils ne partagent pas leurs séances. */
  hidden: number;
  /** Jours restants, aujourd'hui compris (7 le lundi, 1 le dimanche). */
  daysLeft: number;
}

/** Lundi 0 h (heure locale) de la semaine de `now`. */
export function weekStart(now: Date): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

function inWeek(iso: string, from: number, to: number): boolean {
  const t = Date.parse(iso);
  return Number.isFinite(t) && t >= from && t < to;
}

function tonnageOf(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Le fil chargé couvre-t-il toute la semaine ? Oui s'il n'y a plus rien à charger ou si la
 * plus ancienne séance chargée date d'avant lundi (le fil est trié du plus récent au plus
 * ancien).
 */
export function feedCoversWeek(
  feed: readonly WeekFeedItem[],
  hasMore: boolean,
  now: Date,
): boolean {
  if (!hasMore) return true;
  const last = feed[feed.length - 1];
  if (!last) return false;
  const t = Date.parse(last.started_at);
  return Number.isFinite(t) && t < weekStart(now).getTime();
}

/** Classement de la semaine : moi et mes amis qui partagent leurs séances. */
export function weekBoard(input: WeekBoardInput): WeekBoard {
  const start = weekStart(input.now);
  const from = start.getTime();
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  const to = end.getTime();

  const ranked = input.friends.filter(
    (f) => f.visibility === 'sessions' && f.user_id !== input.me?.user_id,
  );
  const totals = new Map<string, { sessions: number; tonnageKg: number }>(
    ranked.map((f) => [f.user_id, { sessions: 0, tonnageKg: 0 }]),
  );
  for (const item of input.feed) {
    const t = totals.get(item.user_id);
    if (!t || !inWeek(item.started_at, from, to)) continue;
    t.sessions += 1;
    t.tonnageKg += tonnageOf(item.session?.tonnageKg);
  }

  const rows: Omit<WeekBoardRow, 'rank'>[] = ranked.map((f) => ({
    user_id: f.user_id,
    handle: f.handle,
    avatar_emoji: f.avatar_emoji,
    avatar_color: f.avatar_color,
    ...totals.get(f.user_id)!,
    me: false,
  }));
  if (input.me) {
    const mine = input.mySessions.filter((s) => inWeek(s.startedAt, from, to));
    rows.push({
      ...input.me,
      sessions: mine.length,
      tonnageKg: mine.reduce((n, s) => n + tonnageOf(s.tonnageKg), 0),
      me: true,
    });
  }

  rows.sort(
    (a, b) =>
      b.sessions - a.sessions ||
      b.tonnageKg - a.tonnageKg ||
      Number(b.me) - Number(a.me) ||
      a.handle.localeCompare(b.handle, 'fr'),
  );
  let rank = 0;
  const out = rows.map((r, i) => {
    const prev = rows[i - 1];
    if (!prev || prev.sessions !== r.sessions || prev.tonnageKg !== r.tonnageKg) rank = i + 1;
    return { ...r, rank };
  });

  const today = new Date(input.now.getFullYear(), input.now.getMonth(), input.now.getDate());
  const daysLeft = 7 - Math.round((today.getTime() - from) / 86_400_000);
  return {
    rows: out,
    hidden: input.friends.length - ranked.length,
    daysLeft: Math.min(7, Math.max(1, daysLeft)),
  };
}
