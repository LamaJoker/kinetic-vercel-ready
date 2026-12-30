/**
 * FriendsRemote (adapter-web) : RPC de la migration 012 appelées avec les bons
 * paramètres, réponses relues défensivement, erreurs traduites en français, et AUCUN
 * appel sans session du compte attendu.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  FriendsError,
  FriendsRemote,
  friendsErrorMessage,
  toFriendsError,
  type FriendsRpcClient,
} from '@kinetic/adapters-web';
import { buildSharedSession } from '@kinetic/core';

const ME = '11111111-1111-1111-1111-111111111111';
const OTHER = '22222222-2222-2222-2222-222222222222';

type Reply = {
  data: unknown;
  error: { code?: string; message?: string; details?: string } | null;
  status: number;
};

function fakeClient(reply: Reply | ((fn: string, args: unknown) => Reply)) {
  const rpc = vi.fn(async (fn: string, args: unknown) =>
    typeof reply === 'function' ? reply(fn, args) : reply,
  );
  return { rpc, client: { rpc } as unknown as FriendsRpcClient };
}

function remote(reply: Reply | ((fn: string, args: unknown) => Reply), active: string | null = ME) {
  const f = fakeClient(reply);
  return { ...f, remote: new FriendsRemote(f.client, ME, () => active) };
}

const ok = (data: unknown): Reply => ({ data, error: null, status: 200 });

describe('FriendsRemote : session', () => {
  it('refuse sans session, avec une autre session ou en invité, sans appel réseau', async () => {
    for (const [userId, active] of [
      [ME, null],
      [ME, OTHER],
      ['guest', 'guest'],
      ['', ''],
    ] as const) {
      const f = fakeClient(ok({}));
      const r = new FriendsRemote(f.client, userId, () => active);
      await expect(r.listFriends()).rejects.toMatchObject({ kind: 'auth' });
      expect(f.rpc).not.toHaveBeenCalled();
    }
  });

  it('réseau coupé (exception de fetch) → hors ligne', async () => {
    const rpc = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const r = new FriendsRemote({ rpc } as unknown as FriendsRpcClient, ME, () => ME);
    await expect(r.listFriends()).rejects.toMatchObject({ kind: 'offline' });
  });
});

describe('FriendsRemote : appels', () => {
  it('profil, visibilité, code, suppression', async () => {
    const me = {
      user_id: ME,
      handle: 'Léa',
      avatar_emoji: '🔥',
      avatar_color: '#ABCDEF',
      visibility: 'stats',
      invite_code: 'ABCD2345',
    };
    const { remote: r, rpc } = remote((fn) => {
      if (fn === 'ensure_social_profile') return ok(me);
      if (fn === 'set_social_visibility') return ok({ visibility: 'sessions' });
      if (fn === 'regenerate_invite_code') return ok({ invite_code: 'WXYZ6789' });
      if (fn === 'delete_social_profile') return ok({ deleted: true });
      return ok(null);
    });
    expect(await r.ensureProfile('Léa', '🔥')).toEqual({ ...me, avatar_color: '#abcdef' });
    expect(rpc).toHaveBeenCalledWith('ensure_social_profile', {
      p_handle: 'Léa',
      p_avatar_emoji: '🔥',
      p_avatar_color: null,
    });
    expect(await r.setVisibility('sessions')).toBe('sessions');
    expect(rpc).toHaveBeenLastCalledWith('set_social_visibility', { p_visibility: 'sessions' });
    expect(await r.regenerateInviteCode()).toBe('WXYZ6789');
    expect(await r.deleteProfile()).toBe(true);
  });

  it('profil illisible → erreur', async () => {
    const { remote: r } = remote(ok({ nope: 1 }));
    await expect(r.ensureProfile('Léa')).rejects.toBeInstanceOf(FriendsError);
  });

  it('demandes : envoi, réponse, retrait', async () => {
    const { remote: r, rpc } = remote((fn) => {
      if (fn === 'send_friend_request')
        return ok({
          status: 'pending',
          user_id: OTHER,
          handle: 'Max',
          avatar_emoji: '🦊',
          avatar_color: '#000000',
        });
      if (fn === 'respond_friend_request') return ok({ status: 'accepted', user_id: OTHER });
      if (fn === 'remove_friend') return ok({ removed: true });
      return ok(null);
    });
    expect(await r.sendRequest('ABCD-2345')).toEqual({
      status: 'pending',
      profile: { user_id: OTHER, handle: 'Max', avatar_emoji: '🦊', avatar_color: '#000000' },
    });
    expect(rpc).toHaveBeenLastCalledWith('send_friend_request', { p_code: 'ABCD-2345' });
    expect(await r.respond(OTHER, true)).toBe('accepted');
    expect(rpc).toHaveBeenLastCalledWith('respond_friend_request', {
      p_from: OTHER,
      p_accept: true,
    });
    expect(await r.removeFriend(OTHER)).toBe(true);
    expect(rpc).toHaveBeenLastCalledWith('remove_friend', { p_other: OTHER });
  });

  it('code inconnu ou statut inattendu → unknown_code sans profil', async () => {
    expect(await remote(ok({ status: 'unknown_code' })).remote.sendRequest('X')).toEqual({
      status: 'unknown_code',
      profile: null,
    });
    expect((await remote(ok({ status: 'weird' })).remote.sendRequest('X')).status).toBe(
      'unknown_code',
    );
    expect(await remote(ok(null)).remote.respond(OTHER, false)).toBe('declined');
  });

  it('publication : charges passées telles quelles', async () => {
    const { remote: r, rpc } = remote((fn) => {
      if (fn === 'publish_shared_session') return ok({ id: 'x', kept: true });
      if (fn === 'unpublish_shared_session') return ok({ removed: false });
      return ok({ updated_at: 'now' });
    });
    const payload = buildSharedSession(
      { id: 's1', name: 'Push', startedAt: '2026-11-10T10:00:00Z', entries: [] },
      [],
      [],
      new Date('2026-11-11T00:00:00Z'),
    )!;
    expect(await r.publishSession('s1', payload)).toEqual({ kept: true });
    expect(rpc).toHaveBeenLastCalledWith('publish_shared_session', {
      p_session_id: 's1',
      p_payload: payload,
    });
    expect(await r.unpublishSession('s1')).toBe(false);
    const stats = {
      streak: 1,
      sessionsThisMonth: 2,
      tonnageThisMonth: 3,
      month: '2026-11',
      recentRecords: [],
      updatedAt: 'x',
    };
    await r.publishStats(stats);
    expect(rpc).toHaveBeenLastCalledWith('publish_shared_stats', { p_payload: stats });
  });

  it('liste d’amis relue défensivement', async () => {
    const { remote: r } = remote(
      ok({
        me: {
          user_id: ME,
          handle: 'Léa',
          avatar_emoji: '',
          avatar_color: 'red',
          visibility: 'x',
          invite_code: 'ABCD2345',
        },
        friends: [
          {
            user_id: OTHER,
            handle: 'Max',
            avatar_emoji: '🦊',
            avatar_color: '#112233',
            visibility: 'stats',
            since: '2026-11-01',
          },
        ],
        incoming: [{ user_id: 'u3', handle: 'Zoé', requested_at: '2026-11-02' }],
        outgoing: 'nope',
      }),
    );
    const list = await r.listFriends();
    expect(list.me).toEqual({
      user_id: ME,
      handle: 'Léa',
      avatar_emoji: '💪',
      avatar_color: '#6366f1',
      visibility: 'none',
      invite_code: 'ABCD2345',
    });
    expect(list.friends[0]).toMatchObject({
      handle: 'Max',
      visibility: 'stats',
      since: '2026-11-01',
    });
    expect(list.incoming[0]).toMatchObject({
      handle: 'Zoé',
      requested_at: '2026-11-02',
      avatar_emoji: '💪',
    });
    expect(list.outgoing).toEqual([]);
    expect((await remote(ok(null)).remote.listFriends()).me).toBeNull();
  });

  it('profil d’un ami, fil et réaction', async () => {
    const view = {
      id: 'ref-1',
      session_id: 's1',
      started_at: '2026-11-10T10:00:00Z',
      session: {
        name: 'Push',
        templateName: 'Haut',
        startedAt: '2026-11-10T10:00:00Z',
        durationMin: 50,
        setCount: 12,
        tonnageKg: 4000,
        topExercises: [
          { name: 'Squat', sets: 3, best: { weightKg: 100, reps: 5, evil: 'x' } },
          'bad',
        ],
      },
      reactions: 2,
      reacted_by_me: true,
    };
    const { remote: r, rpc } = remote((fn) => {
      if (fn === 'friend_profile')
        return ok({
          user_id: OTHER,
          handle: 'Max',
          visibility: 'sessions',
          since: 'd',
          stats: {
            streak: 3,
            sessionsThisMonth: 4,
            tonnageThisMonth: 5,
            month: '2026-11',
            recentRecords: [
              { exercise: 'Squat', date: '2026-11-01', weightKg: 100, reps: 5, e1rmKg: 116.7 },
            ],
            updatedAt: 'u',
            updated_at: 'v',
          },
          sessions: [view],
        });
      if (fn === 'friends_feed')
        return ok({
          items: [{ user_id: OTHER, handle: 'Max', ...view }],
          next: { before: 'b', before_id: 'i' },
        });
      return ok({ reactions: 3, reacted_by_me: true });
    });
    const p = await r.friendProfile(OTHER);
    expect(p.stats?.recentRecords[0]).toEqual({
      exercise: 'Squat',
      date: '2026-11-01',
      weightKg: 100,
      reps: 5,
      e1rmKg: 116.7,
    });
    expect(p.sessions[0]!.session.topExercises).toEqual([
      { name: 'Squat', sets: 3, best: { weightKg: 100, reps: 5 } },
      { name: 'Exercice', sets: 0, best: null },
    ]);
    expect(p.sessions[0]!.session.setCount).toBe(12);
    const page = await r.feed({ before: 'a', before_id: 'z' }, 10);
    expect(rpc).toHaveBeenLastCalledWith('friends_feed', {
      p_before: 'a',
      p_before_id: 'z',
      p_limit: 10,
    });
    expect(page.next).toEqual({ before: 'b', before_id: 'i' });
    expect(page.items[0]).toMatchObject({
      handle: 'Max',
      id: 'ref-1',
      reactions: 2,
      reacted_by_me: true,
    });
    expect(await r.react('ref-1', true)).toEqual({ reactions: 3, reactedByMe: true });
    expect(rpc).toHaveBeenLastCalledWith('react', { p_session: 'ref-1', p_on: true });
  });

  it('profil sans stats, fil vide sans curseur', async () => {
    const { remote: r, rpc } = remote((fn) =>
      fn === 'friend_profile'
        ? ok({ user_id: OTHER, stats: null, sessions: null })
        : ok({ items: [], next: { before: '' } }),
    );
    expect((await r.friendProfile(OTHER)).stats).toBeNull();
    const page = await r.feed();
    expect(rpc).toHaveBeenLastCalledWith('friends_feed', {
      p_before: null,
      p_before_id: null,
      p_limit: 20,
    });
    expect(page).toEqual({ items: [], next: null });
    expect((await remote(ok(null)).remote.feed()).next).toBeNull();
    expect(await remote(ok(null)).remote.react('x', false)).toEqual({
      reactions: 0,
      reactedByMe: false,
    });
  });

  it('photo de profil (014) : montrée, retirée, celles des amis', async () => {
    const jpeg = 'data:image/jpeg;base64,/9j/4AAQ';
    const at = '2026-12-30T08:00:00.000Z';
    const shown = remote(ok({ photo_at: at }));
    expect(await shown.remote.setPhoto(jpeg, at)).toBe(at);
    expect(shown.rpc).toHaveBeenCalledWith('set_social_photo', { p_photo: jpeg, p_at: at });
    for (const reply of [{ photo_at: null }, {}, null])
      expect(await remote(ok(reply)).remote.setPhoto(null, null)).toBeNull();
    const some = remote(ok({ [OTHER]: jpeg, autre: jpeg, [ME]: 12 }));
    // Seulement les comptes demandés, et seulement du texte.
    expect(await some.remote.photos([OTHER, ME])).toEqual({ [OTHER]: jpeg });
    expect(some.rpc).toHaveBeenCalledWith('friend_photos', { p_users: [OTHER, ME] });
    expect(await remote(ok(null)).remote.photos([OTHER])).toEqual({});
  });

  it('photo_at : date, null sans photo ; absente, le serveur n’a pas la migration 014', async () => {
    const list = (extra: object) =>
      remote(
        ok({ me: { user_id: ME, handle: 'Léa', ...extra }, friends: [] }),
      ).remote.listFriends();
    expect((await list({ photo_at: '2026-12-30T08:00:00Z' })).me!.photo_at).toBe(
      '2026-12-30T08:00:00Z',
    );
    expect((await list({ photo_at: null })).me!.photo_at).toBeNull();
    expect((await list({ photo_at: 12 })).me!.photo_at).toBeNull();
    expect('photo_at' in (await list({})).me!).toBe(false);
  });

  it('erreur serveur → FriendsError', async () => {
    const { remote: r } = remote({
      data: null,
      error: { code: '42501', message: 'x' },
      status: 403,
    });
    await expect(r.friendProfile(OTHER)).rejects.toMatchObject({
      kind: 'forbidden',
      message: "Ce profil n'est pas accessible.",
    });
  });
});

describe('toFriendsError', () => {
  it.each([
    [{ code: '22023' }, 400, 'invalid'],
    [{ code: 'KF005' }, 400, 'no_profile'],
    [{ code: 'KF006' }, 400, 'visibility'],
    [{ code: 'KF007' }, 400, 'limit'],
    [{ code: 'KF009' }, 400, 'gone'],
    [{ code: 'PGRST202' }, 404, 'unavailable'],
    [{ code: 'PGRST301', message: 'JWT expired' }, 401, 'auth'],
    [{ message: 'invalid JWT' }, 400, 'auth'],
    [{ code: '42501' }, 401, 'auth'],
    [{ code: '42501' }, 403, 'forbidden'],
    [{ message: 'TypeError: Failed to fetch' }, 0, 'offline'],
    [{ code: 'XX000' }, 503, 'offline'],
    [{}, 400, 'unknown'],
  ] as const)('%j (%i) → %s', (error, status, kind) => {
    expect(toFriendsError(error, status).kind).toBe(kind);
  });

  it('rate limit : délai lu dans details, sinon message générique', () => {
    const e = toFriendsError({ code: 'KF008', details: 'retry_after_seconds=125' }, 400);
    expect(e).toMatchObject({
      kind: 'rate',
      retryAfterSec: 125,
      message: 'Trop de tentatives, réessaie dans 3 min.',
    });
    expect(toFriendsError({ code: 'KF008' }, 400).message).toBe(
      'Trop de tentatives, réessaie plus tard.',
    );
  });

  it('le message affiché ne reprend jamais le détail du serveur', () => {
    const e = toFriendsError(
      { code: '22023', message: 'payload: secret détail', details: 'x' },
      400,
    );
    expect(e.message).toBe('Données invalides.');
    expect(friendsErrorMessage(e)).toBe('Données invalides.');
    expect(friendsErrorMessage(new Error('boom'))).toBe('Une erreur est survenue. Réessaie.');
  });
});
