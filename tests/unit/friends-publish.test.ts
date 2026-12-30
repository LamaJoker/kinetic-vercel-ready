/**
 * Amis côté app : état local, publication automatique (stats une fois par jour, séances,
 * retrait des séances supprimées, reprise hors-ligne), client, partage du lien.
 * Le serveur est un faux en mémoire (tests/support/fake-friends-server.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS, type ShareableSession } from '@kinetic/core';
import { FriendsRemote } from '@kinetic/adapters-web';
import { FakeFriendsServer } from '../support/fake-friends-server';
import { PhotoAccount, SMALL_JPEG } from '../support/photo-account';

class MemoryStorage {
  map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, String(v));
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

const ME = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';

let ls: MemoryStorage;
let account: string | null = ME;
const sessions: ShareableSession[] = [];
let streak: { count: number; best: number; lastActiveDate: string } | null = null;

const mine = new PhotoAccount();
vi.mock('alpinejs', () => ({ default: { store: () => mine } }));
vi.mock('../../apps/web/src/deps', () => ({
  getDeps: async () => ({
    storage: {
      get: async (k: string) =>
        k === STORAGE_KEYS.STREAK ? streak : k === STORAGE_KEYS.AVATAR ? mine.record : null,
    },
  }),
}));
vi.mock('../../apps/web/src/lib/training/storage', () => ({
  loadSessions: async () => structuredClone(sessions),
  loadExercises: async () => [{ id: 'squat', name: 'Squat' }],
  loadTemplates: async () => [],
}));
const server = new FakeFriendsServer();
vi.mock('@kinetic/adapters-web', async (orig) => {
  const real = await orig<typeof import('@kinetic/adapters-web')>();
  return {
    ...real,
    supabase: {
      rpc: (...a: unknown[]) =>
        (server.client(() => account) as { rpc: (...x: unknown[]) => unknown }).rpc(...a),
    },
    getLocalSessionUser: () => (account ? { id: account } : null),
  };
});

const state = await import('../../apps/web/src/lib/friends/state');
const { publishFriends, refreshVisibility } =
  await import('../../apps/web/src/lib/friends/publish');
const auto = await import('../../apps/web/src/lib/friends/auto-publish');
const { friendsRemote } = await import('../../apps/web/src/lib/friends/client');
const { copyText, publicSiteUrl, shareLink } = await import('../../apps/web/src/lib/share-out');
const actions = await import('../../apps/web/src/lib/friends/actions');

function session(id: string, startedAt: string, kg = 100): ShareableSession {
  return {
    id,
    name: `Séance ${id}`,
    startedAt,
    endedAt: new Date(Date.parse(startedAt) + 3_600_000).toISOString(),
    entries: [{ exerciseId: 'squat', sets: [{ weightKg: kg, reps: 5 }] }],
  };
}

function deps(now = new Date('2026-11-20T12:00:00Z')) {
  return {
    remote: new FriendsRemote(
      server.client(() => account),
      ME,
      () => account,
    ),
    userId: ME,
    readData: async () => ({
      sessions: structuredClone(sessions),
      exercises: [{ id: 'squat', name: 'Squat' }],
      templates: [],
      streak,
    }),
    now: () => now,
    store: ls,
  };
}

beforeEach(() => {
  ls = new MemoryStorage();
  vi.stubGlobal('localStorage', ls);
  account = ME;
  sessions.length = 0;
  streak = null;
  server.profiles.clear();
  server.friendships = [];
  server.sessions = [];
  server.stats.clear();
  server.calls = [];
  server.offline = false;
  server.showsPhotos = false;
  server.photos.clear();
  mine.reset();
  auto._resetFriendsPublishForTesting();
});
afterEach(() => vi.unstubAllGlobals());

describe('état local', () => {
  it('drapeau de démarrage posé seulement si quelque chose est partagé', () => {
    state.writeFriendsState(ME, { ...state.readFriendsState(ME, ls), visibility: 'stats' }, ls);
    expect(state.activeFriendsAccount(ls)).toBe(ME);
    state.writeFriendsState(ME, { ...state.readFriendsState(ME, ls), visibility: 'none' }, ls);
    expect(state.activeFriendsAccount(ls)).toBe('');
    state.writeFriendsState(
      ME,
      { ...state.readFriendsState(ME, ls), pendingUnpublish: ['a', 'a', 'b'] },
      ls,
    );
    expect(state.readFriendsState(ME, ls).pendingUnpublish).toEqual(['a', 'b']);
    expect(state.activeFriendsAccount(ls)).toBe(ME);
    state.clearFriendsState(ME, ls);
    expect(state.activeFriendsAccount(ls)).toBe('');
    expect(state.readFriendsState(ME, ls).visibility).toBe('none');
  });

  it('une photo ou un effacement en attente : drapeau posé aussi, jusqu’à ce que ce soit fait', () => {
    const quiet = state.readFriendsState(ME, ls);
    for (const waiting of [{ photo: { told: null, pending: true } }, { erase: true }]) {
      state.writeFriendsState(ME, { ...quiet, ...waiting }, ls);
      expect(state.activeFriendsAccount(ls)).toBe(ME);
      state.writeFriendsState(ME, quiet, ls);
      expect(state.activeFriendsAccount(ls)).toBe('');
    }
  });

  it('état illisible ou stockage absent : valeurs neutres', () => {
    ls.setItem(STORAGE_KEYS.FRIENDS_STATE(ME), '{oops');
    expect(state.readFriendsState(ME, ls)).toMatchObject({
      visibility: 'none',
      pendingPublish: [],
    });
    expect(state.readFriendsState(ME, null).visibility).toBe('none');
    state.writeFriendsState(ME, state.readFriendsState(ME, ls), null);
    expect(state.activeFriendsAccount(null)).toBe('');
    const throwing = {
      getItem: () => {
        throw new Error('x');
      },
      setItem: () => {
        throw new Error('x');
      },
      removeItem: () => {
        throw new Error('x');
      },
    };
    expect(() =>
      state.writeFriendsState(ME, state.readFriendsState(ME, ls), throwing),
    ).not.toThrow();
    expect(() => state.clearFriendsState(ME, throwing)).not.toThrow();
    expect(state.activeFriendsAccount(throwing)).toBe('');
    expect(state.peekPendingInvite(0, throwing)).toBeNull();
    expect(() => state.rememberPendingInvite('ABCD2345', 0, throwing)).not.toThrow();
    expect(() => state.forgetPendingInvite(throwing)).not.toThrow();
  });

  it('invitation reçue avant connexion : gardée 7 jours, code validé', () => {
    state.rememberPendingInvite('nope', 0, ls);
    expect(state.peekPendingInvite(0, ls)).toBeNull();
    state.rememberPendingInvite('abcd-2345', 1000, ls);
    expect(state.peekPendingInvite(2000, ls)).toBe('ABCD2345');
    expect(state.peekPendingInvite(1000 + state.PENDING_INVITE_TTL_MS, ls)).toBeNull();
    expect(ls.getItem(STORAGE_KEYS.FRIENDS_PENDING_INVITE)).toBeNull();
    state.rememberPendingInvite('ABCD2345', 0, ls);
    state.forgetPendingInvite(ls);
    expect(state.peekPendingInvite(0, ls)).toBeNull();
  });
});

describe('publishFriends', () => {
  it('visibilité « Rien » : aucun appel', async () => {
    server.addProfile(ME, 'Moi', 'none');
    expect(await publishFriends(deps(), { saved: ['a'] })).toBe('skipped');
    expect(server.calls).toEqual([]);
  });

  it('« Mes stats » : stats publiées une fois par jour, séances jamais', async () => {
    server.addProfile(ME, 'Moi', 'stats');
    state.writeFriendsState(ME, { ...state.readFriendsState(ME, ls), visibility: 'stats' }, ls);
    sessions.push(session('a', '2026-11-19T10:00:00Z'));
    expect(await publishFriends(deps(), { saved: ['a'] })).toBe('done');
    expect(server.calls.map((c) => c.fn)).toEqual(['publish_shared_stats']);
    expect(server.stats.get(ME)).toMatchObject({ sessionsThisMonth: 1, tonnageThisMonth: 500 });
    // Même jour, rien de changé : pas de nouvel envoi.
    await publishFriends(deps());
    expect(server.calls).toHaveLength(1);
    // Lendemain : republié.
    await publishFriends(deps(new Date('2026-11-21T12:00:00Z')));
    expect(server.calls).toHaveLength(2);
    // Stats forcées.
    await publishFriends(deps(new Date('2026-11-21T12:00:00Z')), { forceStats: true });
    expect(server.calls).toHaveLength(3);
  });

  it('« Séances » : publie, met à jour, retire ; ignore les séances hors des 30 récentes', async () => {
    server.addProfile(ME, 'Moi', 'sessions');
    state.writeFriendsState(ME, { ...state.readFriendsState(ME, ls), visibility: 'sessions' }, ls);
    for (let i = 0; i < 31; i++) {
      sessions.push(session(`s${i}`, new Date(Date.UTC(2026, 9, 1 + i, 10)).toISOString()));
    }
    await publishFriends(deps(), { saved: ['s30', 's0', 'missing'] });
    expect(server.sessions.map((s) => s.session_id)).toEqual(['s30']);
    expect(JSON.stringify(server.sessions[0]!.payload)).not.toMatch(/note|rpe|weightKg":0/);
    await publishFriends(deps(), { deleted: ['s30'] });
    expect(server.sessions).toEqual([]);
    expect(state.readFriendsState(ME, ls).pendingUnpublish).toEqual([]);
    await publishFriends(deps(), { allSessions: true });
    expect(server.sessions).toHaveLength(30);
  });

  it('hors-ligne : envois notés puis repris', async () => {
    server.addProfile(ME, 'Moi', 'sessions');
    state.writeFriendsState(ME, { ...state.readFriendsState(ME, ls), visibility: 'sessions' }, ls);
    sessions.push(session('a', '2026-11-19T10:00:00Z'));
    server.offline = true;
    expect(await publishFriends(deps(), { saved: ['a'], deleted: ['old'] })).toBe('retry');
    expect(state.readFriendsState(ME, ls)).toMatchObject({
      pendingPublish: ['a'],
      pendingUnpublish: ['old'],
    });
    server.offline = false;
    expect(await publishFriends(deps())).toBe('done');
    expect(server.sessions.map((s) => s.session_id)).toEqual(['a']);
    expect(state.readFriendsState(ME, ls)).toMatchObject({
      pendingPublish: [],
      pendingUnpublish: [],
    });
  });

  it('réglage baissé ailleurs (KF006) : visibilité relue', async () => {
    server.addProfile(ME, 'Moi', 'none');
    state.writeFriendsState(ME, { ...state.readFriendsState(ME, ls), visibility: 'stats' }, ls);
    expect(await publishFriends(deps())).toBe('skipped');
    expect(state.readFriendsState(ME, ls).visibility).toBe('none');
    expect(state.activeFriendsAccount(ls)).toBe('');
  });

  it('profil supprimé (KF005) : état effacé ; sans session : signed-out', async () => {
    state.writeFriendsState(ME, { ...state.readFriendsState(ME, ls), visibility: 'stats' }, ls);
    expect(await publishFriends(deps())).toBe('skipped');
    expect(state.activeFriendsAccount(ls)).toBe('');
    state.writeFriendsState(ME, { ...state.readFriendsState(ME, ls), visibility: 'stats' }, ls);
    account = null;
    expect(await publishFriends(deps())).toBe('signed-out');
  });

  it('résumé refusé (22023) : abandonné sans bloquer la suite', async () => {
    server.addProfile(ME, 'Moi', 'sessions');
    state.writeFriendsState(ME, { ...state.readFriendsState(ME, ls), visibility: 'sessions' }, ls);
    sessions.push(session('a', '2026-11-19T10:00:00Z'));
    const d = deps();
    const publishSession = vi
      .spyOn(d.remote, 'publishSession')
      .mockRejectedValueOnce(
        Object.assign(new (await import('@kinetic/adapters-web')).FriendsError('invalid', 'x')),
      );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await publishFriends(d, { saved: ['a'] })).toBe('done');
    expect(publishSession).toHaveBeenCalled();
    expect(state.readFriendsState(ME, ls).pendingPublish).toEqual([]);
    // Autre erreur définitive (accès refusé) : abandon signalé.
    vi.spyOn(d.remote, 'publishStats').mockRejectedValueOnce(
      new (await import('@kinetic/adapters-web')).FriendsError('forbidden', 'x'),
    );
    expect(await publishFriends(d, { forceStats: true })).toBe('skipped');
    warn.mockRestore();
  });

  it('refreshVisibility : réglage changé sur un autre appareil', async () => {
    server.addProfile(ME, 'Moi', 'sessions');
    expect(await refreshVisibility(deps())).toBe('sessions');
    expect(state.readFriendsState(ME, ls).visibility).toBe('sessions');
    server.profiles.clear();
    expect(await refreshVisibility(deps())).toBe('none');
  });
});

describe('auto-publish', () => {
  it('regroupe les événements et publie pour le compte actif seulement', async () => {
    server.addProfile(ME, 'Moi', 'sessions');
    state.writeFriendsState(ME, { ...state.readFriendsState(ME, ls), visibility: 'sessions' }, ls);
    sessions.push(session('a', '2026-11-19T10:00:00Z'), session('b', '2026-11-18T10:00:00Z'));
    auto.onFriendsEvent({ kind: 'saved', id: 'a' }, 10_000);
    auto.onFriendsEvent({ kind: 'saved', id: 'b' }, 10_000);
    auto.onFriendsEvent({ kind: 'deleted', id: 'zzz' }, 10_000);
    auto.onFriendsEvent({ kind: 'all' }, 10_000);
    await auto.flushFriendsPublish();
    expect(server.sessions.map((s) => s.session_id).sort()).toEqual(['a', 'b']);
    expect(server.stats.has(ME)).toBe(true);
    // Rien en attente : flush sans effet.
    await auto.flushFriendsPublish();
  });

  it("autre compte connecté ou invité : rien n'est envoyé", async () => {
    state.writeFriendsState(ME, { ...state.readFriendsState(ME, ls), visibility: 'stats' }, ls);
    account = BOB;
    auto.onFriendsEvent({ kind: 'startup' }, 10_000);
    await auto.flushFriendsPublish();
    account = null;
    auto.onFriendsEvent({ kind: 'online' }, 10_000);
    await auto.flushFriendsPublish();
    expect(server.calls).toEqual([]);
  });

  it('photo changée hors ligne : envoyée au retour du réseau, avant les séances', async () => {
    server.showsPhotos = true;
    server.addProfile(ME, 'Moi', 'none');
    actions.rememberProfile(ME, (await friendsRemote()!.listFriends()).me, ls);
    await mine.setPhoto({ src: SMALL_JPEG, shared: true });
    server.offline = true;
    const photo = await import('../../apps/web/src/lib/friends/photo');
    await photo.sendPhoto();
    expect(state.activeFriendsAccount(ls)).toBe(ME); // seul drapeau lu par main.ts
    server.offline = false;
    server.calls = [];
    auto.onFriendsEvent({ kind: 'online' }, 10_000);
    await auto.flushFriendsPublish();
    expect(server.photos.get(ME)?.photo).toBe(SMALL_JPEG);
    // Rien d'autre à partager : rien d'autre n'est envoyé, et le drapeau retombe.
    expect(server.calls.map((c) => c.fn)).toEqual(['set_social_photo']);
    expect(state.activeFriendsAccount(ls)).toBe('');
  });

  it('« Supprimer toutes mes données » hors ligne : effacé au démarrage suivant, rien de republié', async () => {
    server.addProfile(ME, 'Moi', 'sessions');
    server.stats.set(ME, { streak: 3 });
    sessions.push(session('a', '2026-11-19T10:00:00Z'));
    const before = { ...state.readFriendsState(ME, ls), visibility: 'sessions' as const };
    state.writeFriendsState(ME, { ...before, erase: true }, ls);
    auto.onFriendsEvent({ kind: 'startup' }, 10_000);
    await auto.flushFriendsPublish();
    expect(server.profiles.get(ME)?.visibility).toBe('none');
    expect([server.stats.size, server.sessions.length]).toEqual([0, 0]);
    expect(server.calls.map((c) => c.fn)).not.toContain('publish_shared_stats');
    expect(state.readFriendsState(ME, ls)).toMatchObject({ visibility: 'none', erase: false });
  });

  it('délai écoulé : publication lancée seule', async () => {
    vi.useFakeTimers();
    try {
      server.addProfile(ME, 'Moi', 'stats');
      state.writeFriendsState(ME, { ...state.readFriendsState(ME, ls), visibility: 'stats' }, ls);
      auto.onFriendsEvent({ kind: 'startup' }, 50);
      await vi.advanceTimersByTimeAsync(60);
    } finally {
      vi.useRealTimers();
    }
    await auto.flushFriendsPublish();
    expect(server.calls.map((c) => c.fn)).toContain('publish_shared_stats');
  });
});

describe('onFriendsDomEvent (relais de main.ts)', () => {
  it('séance enregistrée / supprimée, réseau, démarrage', async () => {
    server.addProfile(ME, 'Moi', 'sessions');
    state.writeFriendsState(ME, { ...state.readFriendsState(ME, ls), visibility: 'sessions' }, ls);
    sessions.push(session('a', '2026-11-19T10:00:00Z'));
    const ev = (type: string, detail?: unknown) => new CustomEvent(type, { detail });
    auto.onFriendsDomEvent(ev(STORAGE_KEYS.EVENT_SESSION_SAVED, { session: { id: 'a' } }));
    await auto.flushFriendsPublish();
    expect(server.sessions.map((s) => s.session_id)).toEqual(['a']);
    auto.onFriendsDomEvent(ev(STORAGE_KEYS.EVENT_SESSION_DELETED, { id: 'a' }));
    await auto.flushFriendsPublish();
    expect(server.sessions).toEqual([]);
    // Import en lot : un seul événement sans séance, les plus récentes sont publiées.
    auto.onFriendsDomEvent(ev(STORAGE_KEYS.EVENT_SESSION_SAVED));
    await auto.flushFriendsPublish();
    expect(server.sessions.map((s) => s.session_id)).toEqual(['a']);
    auto.onFriendsDomEvent(ev(STORAGE_KEYS.EVENT_SESSION_SAVED, { session: { id: 42 } }));
    auto.onFriendsDomEvent(ev(STORAGE_KEYS.EVENT_SESSION_DELETED, {}));
    auto.onFriendsDomEvent(ev('online'));
    auto.onFriendsDomEvent();
    await auto.flushFriendsPublish();
    expect(server.calls.map((c) => c.fn)).toContain('publish_shared_stats');
  });
});

describe('client, liens, partage, actions', () => {
  it('client seulement avec une session de compte', () => {
    expect(friendsRemote(null)).toBeNull();
    expect(
      friendsRemote(
        server.client(() => ME),
        () => null,
      ),
    ).toBeNull();
    expect(
      friendsRemote(
        server.client(() => ME),
        () => 'guest',
      ),
    ).toBeNull();
    expect(
      friendsRemote(
        server.client(() => ME),
        () => ME,
      )?.userId,
    ).toBe(ME);
    expect(friendsRemote()?.userId).toBe(ME);
  });

  it('site public du lien : configuré, sinon origine web publique, sinon aucun', () => {
    expect(publicSiteUrl('https://kinetic.app/', 'https://localhost', true)).toBe(
      'https://kinetic.app',
    );
    expect(publicSiteUrl(undefined, 'https://kinetic.app', false)).toBe('https://kinetic.app');
    expect(publicSiteUrl(undefined, 'https://localhost', true)).toBeNull();
    expect(publicSiteUrl('http://x.test', 'http://localhost:3000', false)).toBeNull();
  });

  it('partage : natif, Web Share, sinon copie ; annulation silencieuse', async () => {
    const t = { title: 't', text: 'x', url: 'https://k.app/amis?invite=ABCD2345' };
    const env = (over: object) => ({
      native: false,
      nativeShare: vi.fn(async () => undefined),
      webShare: null,
      copy: vi.fn(async () => undefined),
      ...over,
    });
    expect(await shareLink(t, env({ native: true }))).toBe('shared');
    expect(await shareLink(t, env({ webShare: async () => undefined }))).toBe('shared');
    expect(
      await shareLink(t, env({ webShare: async () => Promise.reject(new Error('AbortError')) })),
    ).toBe('shared');
    expect(
      await shareLink(t, env({ webShare: async () => Promise.reject(new Error('nope')) })),
    ).toBe('copied');
    expect(await shareLink(t, env({ copy: null }))).toBe('failed');
    expect(
      await copyText('x', env({ copy: async () => Promise.reject(new Error('denied')) })),
    ).toBe('failed');
    // Environnement réel (Node) : pas de partage, pas de presse-papiers.
    expect(['copied', 'failed']).toContain(await copyText('x'));
  });

  it('applyVisibility : enregistre, republie en montant, vide les envois en baissant', async () => {
    server.addProfile(ME, 'Moi', 'none');
    const remote = new FriendsRemote(
      server.client(() => ME),
      ME,
      () => ME,
    );
    const republish = vi.fn();
    expect(await actions.applyVisibility(remote, 'sessions', republish, ls)).toBe('sessions');
    expect(republish).toHaveBeenCalledTimes(1);
    expect(state.activeFriendsAccount(ls)).toBe(ME);
    state.writeFriendsState(ME, { ...state.readFriendsState(ME, ls), pendingPublish: ['x'] }, ls);
    expect(await actions.applyVisibility(remote, 'none', republish, ls)).toBe('none');
    expect(republish).toHaveBeenCalledTimes(1);
    expect(state.readFriendsState(ME, ls).pendingPublish).toEqual([]);
    expect(actions.visibilityTitle('stats')).toBe('Mes stats');
    expect(actions.visibilityTitle('x' as never)).toBe('Rien');
    expect(actions.NEVER_SHARED).toMatch(/poids corporel.*mensurations.*photos.*nutrition.*notes/);
    actions.rememberProfile(ME, null, ls);
    expect(state.activeFriendsAccount(ls)).toBe('');
    actions.rememberProfile(
      ME,
      {
        user_id: ME,
        handle: 'M',
        avatar_emoji: '💪',
        avatar_color: '#000000',
        visibility: 'stats',
        invite_code: 'ABCD2345',
      },
      ls,
    );
    actions.rememberProfile(
      ME,
      {
        user_id: ME,
        handle: 'M',
        avatar_emoji: '💪',
        avatar_color: '#000000',
        visibility: 'stats',
        invite_code: 'ABCD2345',
      },
      ls,
    );
    expect(state.readFriendsState(ME, ls).visibility).toBe('stats');
    actions.republishAll();
  });
});
