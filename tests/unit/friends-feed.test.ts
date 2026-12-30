/**
 * Fil des amis (v9.37.0) : séances ET records récents des amis, mêlés et triés par date,
 * sans doublon (lib/friends/feed.ts) ; page Amis (entries) ; carte « Fil des amis » de
 * l'accueil, masquée sans compte, hors ligne, sans ami ou en cas d'erreur.
 * Aucun nouvel appel serveur : friends_feed et friend_profile existent déjà.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FriendsRemote } from '@kinetic/adapters-web';
import type { SharedRecord } from '@kinetic/core';
import { FakeFriendsServer } from '../support/fake-friends-server';
import { PhotoAccount, SMALL_JPEG } from '../support/photo-account';

vi.mock('../../apps/web/src/lib/haptics', () => ({
  hapticTap: vi.fn(),
  hapticSuccess: vi.fn(),
  hapticWarning: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/notify', () => ({ notify: vi.fn() }));
vi.mock('../../apps/web/src/router', () => ({ navigate: vi.fn() }));
/** Photo de profil de l'appareil (store « auth ») : la page Amis la lit en s'ouvrant. */
const mine = new PhotoAccount();
vi.mock('alpinejs', () => ({ default: { store: () => mine } }));

const feed = await import('../../apps/web/src/lib/friends/feed');
const { friendsFeedCard, _resetFeedCardCacheForTesting } =
  await import('../../apps/web/src/lib/friends/feed-card');
const { _resetPhotosForTesting } = await import('../../apps/web/src/lib/friends/photo');
const { friendsPage } = await import('../../apps/web/src/pages/friends.page');
const { mergeFeed, recordItems, loadFriendRecords, recordText, feedCardLine, feedCardLines } = feed;
type FeedItem = Parameters<typeof mergeFeed>[0][number];

const ME = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';
const ZOE = '33333333-3333-3333-3333-333333333333';
const NOW = new Date('2026-11-20T15:00:00');

const bob = { user_id: BOB, handle: 'Bob', avatar_emoji: '🦊', avatar_color: '#f97316' };
const zoe = { user_id: ZOE, handle: 'Zoé', avatar_emoji: '🦁', avatar_color: '#3b82f6' };

function session(id: string, startedAt: string, who = bob, name = 'Push A'): FeedItem {
  return {
    ...who,
    id,
    session_id: `local-${id}`,
    started_at: startedAt,
    session: { name, templateName: null, startedAt, durationMin: 62, topExercises: [] },
    reactions: 0,
    reacted_by_me: false,
    reaction_counts: null,
    my_reaction: null,
  };
}

const squat: SharedRecord = { exercise: 'Squat', date: '2026-11-20', weightKg: 120, reps: 5 };
const bench: SharedRecord = {
  exercise: 'Développé couché',
  date: '2026-11-18',
  weightKg: 90,
  reps: 6,
};

describe('mergeFeed : fusion séances + records', () => {
  it('trie du plus récent au plus ancien, séances et records mêlés', () => {
    const sessions = [
      session('a', '2026-11-19T08:00:00.000Z'),
      session('b', '2026-11-17T08:00:00.000Z'),
    ];
    const records = [...recordItems(bob, [bench]), ...recordItems(zoe, [squat])];
    const out = mergeFeed(sessions, records);
    expect(out.map((e) => ('rec' in e ? `R:${e.rec.exercise}` : `S:${e.id}`))).toEqual([
      'R:Squat',
      'S:a',
      'R:Développé couché',
      'S:b',
    ]);
  });

  it('dédoublonne séances (même id) et records (même ami, exercice, date, série)', () => {
    const s = session('a', '2026-11-19T08:00:00.000Z');
    const out = mergeFeed(
      [s, { ...s }],
      [...recordItems(bob, [squat, { ...squat }]), ...recordItems(bob, [squat])],
    );
    expect(out).toHaveLength(2);
    // Même record chez deux amis différents : deux entrées.
    expect(
      mergeFeed([], [...recordItems(bob, [squat]), ...recordItems(zoe, [squat])]),
    ).toHaveLength(2);
    // Même exercice et date, série différente : deux records distincts.
    expect(
      mergeFeed([], recordItems(bob, [squat, { ...squat, weightKg: 125, reps: 3 }])),
    ).toHaveLength(2);
  });

  it('même jour : la séance avant le record ; ordre stable', () => {
    const s = session('a', '2026-11-20T12:00:00');
    const out = mergeFeed([s], recordItems(bob, [squat]));
    expect('session' in out[0]!).toBe(true);
    expect('rec' in out[1]!).toBe(true);
    expect(mergeFeed([s], recordItems(bob, [squat]))).toEqual(out);
  });

  it('d’autres séances à charger : les records plus anciens que la dernière séance attendent', () => {
    const sessions = [session('a', '2026-11-19T08:00:00.000Z')];
    const records = recordItems(bob, [squat, bench]);
    expect(mergeFeed(sessions, records, true).filter((e) => 'rec' in e)).toHaveLength(1);
    expect(mergeFeed(sessions, records, false).filter((e) => 'rec' in e)).toHaveLength(2);
    // Aucune séance chargée : rien à comparer, tous les records sont montrés.
    expect(mergeFeed([], records, true)).toHaveLength(2);
  });

  it('garde les objets séance d’origine (réactions 💪 modifiées sur place)', () => {
    const s = session('a', '2026-11-19T08:00:00.000Z');
    expect(mergeFeed([s], [])[0]).toBe(s);
  });

  it('records sans date lisible ignorés ; textes « record au … »', () => {
    expect(
      recordItems(bob, [
        { ...squat, date: '' },
        { ...squat, date: 'hier' },
      ]),
    ).toEqual([]);
    const [r] = recordItems(bob, [squat]);
    expect(r).toMatchObject({ handle: 'Bob', at: '2026-11-20T12:00:00', rec: squat });
    // La série reste entière sur sa ligne : espaces insécables.
    expect(recordText(squat)).toBe('record au squat 120\u00a0kg\u00a0×\u00a05');
    expect(recordText(bench)).toBe('record au développé couché 90\u00a0kg\u00a0×\u00a06');
    expect(recordText({ exercise: 'Planche', date: '2026-11-20', durationSec: 95 })).toMatch(
      /^record au planche /,
    );
  });
});

describe('loadFriendRecords', () => {
  it('lit seulement les amis qui partagent leurs stats ; un échec est ignoré', async () => {
    const friendProfile = vi.fn(async (id: string) => {
      if (id === ZOE) throw new Error('réseau');
      return { ...bob, stats: { recentRecords: [squat] } };
    });
    const friends = [
      { ...bob, visibility: 'stats' as const, since: '' },
      { ...zoe, visibility: 'sessions' as const, since: '' },
      {
        user_id: 'x',
        handle: 'X',
        avatar_emoji: '💪',
        avatar_color: '#000000',
        visibility: 'none' as const,
        since: '',
      },
    ];
    const out = await loadFriendRecords(
      { friendProfile } as unknown as Parameters<typeof loadFriendRecords>[0],
      friends,
    );
    expect(friendProfile.mock.calls.map((c) => c[0])).toEqual([BOB, ZOE]);
    expect(out.map((r) => r.rec.exercise)).toEqual(['Squat']);
  });

  it('au plus RECORD_FRIENDS_MAX appels', async () => {
    const friendProfile = vi.fn(async () => ({ ...bob, stats: null }));
    const many = Array.from({ length: 30 }, (_, i) => ({
      ...bob,
      user_id: `u${i}`,
      visibility: 'stats' as const,
      since: '',
    }));
    await loadFriendRecords(
      { friendProfile } as unknown as Parameters<typeof loadFriendRecords>[0],
      many,
    );
    expect(friendProfile).toHaveBeenCalledTimes(feed.RECORD_FRIENDS_MAX);
  });
});

describe('carte « Fil des amis » de l’accueil', () => {
  const listFriends = (friends: unknown[], me: unknown = { ...bob, user_id: ME }) =>
    vi.fn(async () => ({ me, friends, incoming: [], outgoing: [] }));
  const friendBob = { ...bob, visibility: 'sessions', since: '' };
  const remoteWith = (over: Record<string, unknown> = {}) =>
    ({
      userId: ME,
      listFriends: listFriends([friendBob]),
      feed: vi.fn(async () => ({
        items: [
          session('a', '2026-11-19T08:00:00.000Z'),
          session('b', '2026-11-18T08:00:00.000Z', bob, 'Jambes'),
          session('c', '2026-11-10T08:00:00.000Z', bob, 'Dos'),
        ],
        next: null,
      })),
      friendProfile: vi.fn(async () => ({ ...bob, stats: { recentRecords: [squat] } })),
      ...over,
    }) as never;

  it('3 derniers éléments, record compris, lignes lisibles', async () => {
    const remote = remoteWith();
    const lines = await feedCardLines({ remote, online: true, now: NOW });
    expect(lines.map((l) => [l.badge, l.title])).toEqual([
      ['🏆', 'Bob : record au squat 120\u00a0kg\u00a0×\u00a05'],
      ['💪', 'Bob : Push A'],
      ['💪', 'Bob : Jambes'],
    ]);
    expect(lines[0]).toMatchObject({ sub: "aujourd'hui", href: `/ami?id=${BOB}`, face: '🦊' });
    expect(lines[1]!.sub).toBe('hier · 1 h 02');
    expect(lines[0]!.avatarStyle).toBe('background-color: #f97316');
    expect((remote as { feed: ReturnType<typeof vi.fn> }).feed).toHaveBeenCalledWith(null, 3);
  });

  it('photo de l’ami s’il la montre ; illisible ou hors ligne, son emoji', async () => {
    _resetPhotosForTesting();
    const photos = vi.fn(async (): Promise<Record<string, string>> => ({ [BOB]: SMALL_JPEG }));
    const shows = { ...friendBob, photo_at: '2026-11-19T08:00:00.000Z' };
    const other = { ...friendBob, ...zoe, photo_at: '2026-11-19T08:00:00.000Z' };
    const remote = () => remoteWith({ photos, listFriends: listFriends([shows, other]) });
    photos.mockRejectedValueOnce(new Error('offline'));
    const faces = async () =>
      (await feedCardLines({ remote: remote(), online: true, now: NOW })).map((l) => l.face);
    expect(await faces()).toEqual(['🦊', '🦊', '🦊']);
    expect(await faces()).toEqual([SMALL_JPEG, SMALL_JPEG, SMALL_JPEG]);
    // Seulement ceux qui sont dans la carte.
    expect(photos).toHaveBeenCalledWith([BOB]);
  });

  it.each([
    ['pas de compte', { remote: null, online: true }],
    ['hors ligne', { remote: 'ok', online: false }],
    ['pas de profil social', { remote: { listFriends: listFriends([friendBob], null) } }],
    ['aucun ami', { remote: { listFriends: listFriends([]) } }],
    ['erreur réseau', { remote: { listFriends: vi.fn(async () => Promise.reject(new Error())) } }],
    [
      'fil vide',
      {
        remote: {
          feed: vi.fn(async () => ({ items: [], next: null })),
          friendProfile: vi.fn(async () => ({ ...bob, stats: null })),
        },
      },
    ],
  ])('masquée (aucune ligne, aucune erreur) : %s', async (_label, c) => {
    const cfg = c as { remote?: unknown; online?: boolean };
    const remote =
      cfg.remote === null
        ? null
        : remoteWith(
            cfg.remote && cfg.remote !== 'ok' ? (cfg.remote as Record<string, unknown>) : {},
          );
    const lines = await feedCardLines({ remote, online: cfg.online ?? true, now: NOW });
    expect(lines).toEqual([]);
  });

  it('feedCardLine : texte d’un ami tel quel (affiché en x-text)', () => {
    const evil = session('z', '2026-11-20T08:00:00', { ...bob, handle: '<img src=x>' }, '<b>');
    expect(feedCardLine(evil, NOW).title).toBe('<img src=x> : <b>');
  });

  describe('composant (lecture gardée 60 s)', () => {
    beforeEach(() => _resetFeedCardCacheForTesting());
    afterEach(() => vi.useRealTimers());

    it('une seule lecture en revenant sur l’accueil ; relue après 60 s', async () => {
      vi.useFakeTimers({ now: NOW });
      const remote = remoteWith();
      const input = () => ({ remote, online: true, now: NOW });
      const a = friendsFeedCard(input);
      await a.init();
      expect(a.lines).toHaveLength(3);
      const b = friendsFeedCard(input);
      await b.init();
      expect(b.lines).toHaveLength(3);
      const calls = (remote as { listFriends: ReturnType<typeof vi.fn> }).listFriends;
      expect(calls).toHaveBeenCalledTimes(1);
      vi.setSystemTime(NOW.getTime() + 61_000);
      await friendsFeedCard(input).init();
      expect(calls).toHaveBeenCalledTimes(2);
    });

    it('rien à montrer : la carte reste vide et réessaie au prochain passage', async () => {
      const off = friendsFeedCard(() => ({ remote: null, online: true, now: NOW }));
      await off.init();
      expect(off.lines).toEqual([]);
      const remote = remoteWith();
      const on = friendsFeedCard(() => ({ remote, online: true, now: NOW }));
      await on.init();
      expect(on.lines).toHaveLength(3);
    });
  });
});

describe('page Amis : fil séances + records', () => {
  let server: FakeFriendsServer;
  let as: string | null;
  const store = new Map<string, string>();

  beforeEach(() => {
    server = new FakeFriendsServer();
    as = ME;
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const deps = () => ({
    remote: () =>
      as
        ? new FriendsRemote(
            server.client(() => as),
            as,
            () => as,
          )
        : null,
    now: () => NOW,
    search: () => '',
    clearSearch: vi.fn(),
    siteUrl: () => null,
    share: vi.fn(async () => 'shared' as const),
    copy: vi.fn(async () => 'copied' as const),
    republish: vi.fn(),
    online: () => true,
    mySessions: async () => [],
  });

  it('records des amis (stats partagées) mêlés aux séances, triés ; ami « Rien » non lu', async () => {
    server.addProfile(ME, 'Léa', 'none');
    server.addProfile(BOB, 'Bob', 'sessions');
    server.addProfile(ZOE, 'Zoé', 'none');
    server.befriend(ME, BOB);
    server.befriend(ME, ZOE);
    server.stats.set(BOB, {
      streak: 2,
      sessionsThisMonth: 3,
      tonnageThisMonth: 1000,
      month: '2026-11',
      recentRecords: [squat, bench],
      updatedAt: '2026-11-20T10:00:00Z',
    });
    server.sessions.push({
      id: 'ref-s1',
      user_id: BOB,
      session_id: 's1',
      started_at: '2026-11-19T10:00:00.000Z',
      payload: {
        name: 'Jambes',
        templateName: null,
        startedAt: '2026-11-19T10:00:00.000Z',
        durationMin: 50,
        topExercises: [],
      },
    });
    const page = friendsPage(deps());
    await page.init();
    await page.loadFeed(true);
    await page.loadRecords();
    const calls = server.calls.filter((c) => c.fn === 'friend_profile');
    // Zoé ne partage rien : jamais lue (init() et l'appel ci-dessus lisent Bob).
    expect(new Set(calls.map((c) => c.args['p_user']))).toEqual(new Set([BOB]));
    const kinds = page.entries.map((e) => ('rec' in e ? `R:${e.rec.exercise}` : `S:${e.id}`));
    expect(kinds).toEqual(['R:Squat', 'S:ref-s1', 'R:Développé couché']);
    const rec = page.entries[0]!;
    expect('rec' in rec && page.recordLine(rec)).toBe(
      'Bob : record au squat 120\u00a0kg\u00a0×\u00a05',
    );
    expect('rec' in rec && page.dayLabel(rec.at)).toBe("aujourd'hui");
    expect(page.feedEmpty).toBe(false);
    // Records relus à chaque rechargement (pas de doublon).
    await page.load();
    await page.loadRecords();
    expect(page.entries).toHaveLength(3);
  });

  it('gabarit : séances et records dans le même fil, textes des amis en x-text', () => {
    const html = readFileSync(resolve(__dirname, '../../apps/web/src/pages/friends.html'), 'utf8');
    expect(html).toContain('x-for="item in entries" :key="item.id"');
    expect(html).toContain('<template x-if="item.rec">');
    expect(html).toContain('<template x-if="item.session">');
    expect(html).toMatch(/x-text="recordLine\(item\)"/);
    expect(html).not.toMatch(/x-html/);
  });
});
