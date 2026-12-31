/**
 * Pages Amis (/amis), profil d'un ami (/ami) et section « Amis et partage » du Profil :
 * états (compte requis, premier réglage, prêt, hors-ligne, inaccessible), invitations,
 * réactions, retrait — sur un faux serveur en mémoire. Gabarits : chaque méthode appelée
 * existe dans le composant, rien n'est injecté en HTML.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STORAGE_KEYS } from '@kinetic/core';
import { FriendsRemote } from '@kinetic/adapters-web';
import { FakeFriendsServer } from '../support/fake-friends-server';
import { PhotoAccount, SMALL_JPEG } from '../support/photo-account';
import { pageHtml } from '../helpers/page-html';

vi.mock('../../apps/web/src/lib/haptics', () => ({
  hapticTap: vi.fn(),
  hapticSuccess: vi.fn(),
  hapticWarning: vi.fn(),
}));
const notify = vi.fn();
vi.mock('../../apps/web/src/lib/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }));
vi.mock('../../apps/web/src/router', () => ({ navigate: vi.fn() }));
/** Photo de profil de l'appareil (store « auth »), et client des amis hors des pages. */
const mine = new PhotoAccount();
vi.mock('alpinejs', () => ({ default: { store: () => mine } }));
vi.mock('../../apps/web/src/deps', () => ({
  getDeps: async () => ({ storage: { get: async () => mine.record } }),
}));
vi.mock('../../apps/web/src/lib/friends/client', async (orig) => ({
  ...(await orig<object>()),
  sessionAccountId: () => as,
  friendsRemote: () => remoteFor(as),
}));

class MemoryStorage {
  map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

const { friendsPage } = await import('../../apps/web/src/pages/friends.page');
const { friendPage, friendIdFromSearch } = await import('../../apps/web/src/pages/friend.page');
const { friendsSharing } = await import('../../apps/web/src/components/friends-sharing');
const { _resetPhotosForTesting } = await import('../../apps/web/src/lib/friends/photo');

const ME = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';
const ZOE = '33333333-3333-3333-3333-333333333333';
const NOW = new Date('2026-11-20T12:00:00Z');

let server: FakeFriendsServer;
let ls: MemoryStorage;
let as: string | null;

const remoteFor = (uid: string | null) =>
  uid
    ? new FriendsRemote(
        server.client(() => as),
        uid,
        () => as,
      )
    : null;

function pageDeps(over: Record<string, unknown> = {}) {
  return {
    remote: () => remoteFor(as),
    now: () => NOW,
    search: () => '',
    clearSearch: vi.fn(),
    siteUrl: () => 'https://kinetic.app',
    share: vi.fn(async () => 'shared' as const),
    copy: vi.fn(async () => 'copied' as const),
    republish: vi.fn(),
    online: () => true,
    mySessions: async () => [],
    ...over,
  };
}

function publishBob(id = 's1', startedAt = '2026-11-19T10:00:00.000Z') {
  server.sessions.push({
    id: `ref-${id}`,
    user_id: BOB,
    session_id: id,
    started_at: startedAt,
    payload: {
      name: 'Jambes',
      templateName: 'Bas du corps',
      startedAt,
      durationMin: 65,
      setCount: 14,
      tonnageKg: 5200,
      topExercises: [{ name: 'Squat', sets: 5, best: { weightKg: 120, reps: 5 } }],
    },
  });
}

beforeEach(() => {
  server = new FakeFriendsServer();
  ls = new MemoryStorage();
  vi.stubGlobal('localStorage', ls);
  as = ME;
  mine.reset();
  _resetPhotosForTesting();
  notify.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('/amis', () => {
  it('invité : écran « compte requis », aucun appel ; invitation gardée pour plus tard', async () => {
    as = null;
    const deps = pageDeps({ search: () => '?invite=abcd-2345' });
    const page = friendsPage(deps);
    await page.init();
    expect(page.status).toBe('guest');
    expect(page.showExample).toBe(true);
    expect(page.hadInvite).toBe(true);
    expect(deps.clearSearch).toHaveBeenCalled();
    expect(server.calls).toEqual([]);
    expect(ls.getItem(STORAGE_KEYS.FRIENDS_PENDING_INVITE)).toContain('ABCD2345');
  });

  it('premier passage : pseudo, avatar, confidentialité « Rien » par défaut', async () => {
    const page = friendsPage(pageDeps());
    await page.init();
    expect(page.status).toBe('setup');
    // Le premier réglage d'abord : l'exemple attend.
    expect(page.showExample).toBe(false);
    expect(page.visibilityInput).toBe('none');
    page.handleInput = 'L';
    expect(page.handleHint).toMatch(/Au moins/);
    await page.createProfile();
    expect(page.setupError).toMatch(/Au moins/);
    expect(server.calls).toHaveLength(1); // seulement list_friends
    page.handleInput = '  Léa  ';
    page.pickEmoji('🔥');
    page.pickColor('#ec4899');
    await page.createProfile();
    expect(page.status).toBe('ready');
    // Pas encore d'ami : un exemple, et pas « Rien pour l'instant » en plus.
    expect(page.showExample).toBe(true);
    expect(page.feedEmpty).toBe(false);
    expect(server.profiles.get(ME)).toMatchObject({
      handle: 'Léa',
      avatar_emoji: '🔥',
      avatar_color: '#ec4899',
      visibility: 'none',
    });
    expect(page.sharesNothing).toBe(true);
    expect(page.visibilityLabel).toBe('Rien');
    expect(ls.getItem(STORAGE_KEYS.FRIENDS_ACTIVE)).toBeNull();
  });

  it('premier passage avec partage : visibilité posée et republication', async () => {
    const deps = pageDeps();
    const page = friendsPage(deps);
    await page.init();
    page.handleInput = 'Léa';
    page.pickVisibility('sessions');
    await page.createProfile();
    expect(server.profiles.get(ME)?.visibility).toBe('sessions');
    expect(deps.republish).toHaveBeenCalled();
    expect(ls.getItem(STORAGE_KEYS.FRIENDS_ACTIVE)).toBe(ME);
  });

  it('prêt : amis, demandes, fil avec 💪, invitation et QR', async () => {
    server.addProfile(ME, 'Léa', 'stats', 'MYCD2345');
    server.addProfile(BOB, 'Bob', 'sessions');
    server.addProfile(ZOE, 'Zoé', 'none', 'ZXEC2345');
    server.befriend(ME, BOB);
    server.befriend(ZOE, ME, 'pending', ZOE);
    publishBob();
    const deps = pageDeps();
    const page = friendsPage(deps);
    await page.init();
    await page.loadFeed(true);
    expect(page.status).toBe('ready');
    expect(page.friends.map((f) => f.handle)).toEqual(['Bob']);
    expect(page.showExample).toBe(false);
    expect(page.friendVisibility(page.friends[0]!)).toBe('Partage ses stats et ses séances');
    expect(page.incoming.map((r) => r.handle)).toEqual(['Zoé']);
    expect(page.feed).toHaveLength(1);
    const item = page.feed[0]!;
    expect(page.sessionLine(item)).toBe('1 h 05 · 14 séries · 5,2 t');
    const single = { ...item, session: { ...item.session, setCount: 1 } };
    expect(page.sessionLine(single)).toBe('1 h 05 · 1 série · 5,2 t');
    expect(page.templateLine(item)).toBe('Bas du corps');
    expect(page.exerciseLine(page.topExercises(item)[0]!)).toBe('5 séries · 120 kg × 5');
    expect(page.dayLabel(item.started_at)).toBe('hier');
    expect(page.avatarStyle(item)).toBe('background-color: #6366f1');
    expect(page.friendHref(BOB)).toBe(`/ami?id=${BOB}`);

    // Serveur sans migration 013 : le 💪 seul, comme avant.
    expect(page.reactionButtons(item).map((b) => b.emoji)).toEqual(['💪']);
    await page.react(item, '💪');
    expect(item).toMatchObject({ reactions: 1, reacted_by_me: true });
    expect(page.reactionButtons(item)[0]).toMatchObject({
      label: 'Retirer mon 💪, 1 reçu',
      pressed: 'true',
      count: 1,
    });
    await page.react(item, '💪');
    expect(item).toMatchObject({ reactions: 0, reacted_by_me: false });

    // Invitation
    page.openInvite();
    expect(page.myCodeLabel).toBe('MYCD-2345');
    expect(page.webLink).toBe('https://kinetic.app/amis?invite=MYCD2345');
    expect(page.appLink).toBe('com.lamajoker.kinetic://amis?invite=MYCD2345');
    expect(page.qrSvg()).toMatch(/^<svg viewBox="0 0 \d+ \d+"/);
    await page.shareInvite();
    expect(deps.share).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://kinetic.app/amis?invite=MYCD2345' }),
    );
    await page.copyCode();
    expect(deps.copy).toHaveBeenCalledWith('MYCD2345');
    page.closeInvite();

    // Accepter la demande de Zoé
    await page.accept(page.incoming[0]!);
    expect(page.friends.map((f) => f.handle)).toEqual(['Bob', 'Zoé']);
    expect(page.friendVisibility(page.friends[1]!)).toBe('Ne partage rien pour l’instant');
  });

  it('envoi d’un code : statuts affichés, demande annulable, refus', async () => {
    server.addProfile(ME, 'Léa', 'none', 'MYCD2345');
    server.addProfile(BOB, 'Bob', 'none', 'BXBC2345');
    server.addProfile(ZOE, 'Zoé', 'none', 'ZXEC2345');
    server.befriend(ZOE, ME, 'pending', ZOE);
    const page = friendsPage(pageDeps());
    await page.init();
    page.codeInput = 'abc';
    expect(page.codeValid).toBe(false);
    await page.sendCode();
    expect(page.sendMessage).toMatch(/8 caractères/);
    page.codeInput = 'mycd-2345';
    await page.sendCode();
    expect(page.sendMessage).toBe("C'est ton propre code.");
    page.codeInput = 'XXXX2345';
    await page.sendCode();
    expect(page.sendMessage).toMatch(/Code inconnu/);
    page.codeInput = 'bxbc 2345';
    await page.sendCode();
    expect(page.sendMessage).toBe('Demande envoyée ✓ (Bob)');
    expect(page.codeInput).toBe('');
    expect(page.outgoing.map((r) => r.handle)).toEqual(['Bob']);
    await page.cancel(page.outgoing[0]!);
    expect(page.outgoing).toEqual([]);
    await page.decline(page.incoming[0]!);
    expect(page.incoming).toEqual([]);
    expect(page.isBusy(ZOE)).toBe(false);
  });

  it('invitation reçue par lien : proposée après connexion, envoyée sur confirmation', async () => {
    server.addProfile(ME, 'Léa', 'none');
    server.addProfile(BOB, 'Bob', 'none', 'BXBC2345');
    const page = friendsPage(pageDeps({ search: () => '?invite=BXBC2345' }));
    await page.init();
    expect(page.pendingCodeLabel).toBe('BXBC-2345');
    await page.acceptPending();
    expect(page.pendingCode).toBeNull();
    expect(page.outgoing.map((r) => r.handle)).toEqual(['Bob']);
    expect(ls.getItem(STORAGE_KEYS.FRIENDS_PENDING_INVITE)).toBeNull();
    // Refus d'une invitation (plus tard)
    const later = friendsPage(pageDeps({ search: () => '?code=BXBC2345' }));
    await later.init();
    later.dismissPending();
    expect(later.pendingCode).toBeNull();
    await later.acceptPending();
  });

  it('confidentialité modifiable depuis la page', async () => {
    server.addProfile(ME, 'Léa', 'none');
    const deps = pageDeps();
    const page = friendsPage(deps);
    await page.init();
    page.openPrivacy();
    expect(page.showPrivacy).toBe(true);
    await page.setVisibility('stats');
    expect(page.isVisibility('stats')).toBe(true);
    expect(server.profiles.get(ME)?.visibility).toBe('stats');
    expect(deps.republish).toHaveBeenCalled();
    await page.setVisibility('stats'); // inchangé : aucun appel
    page.closePrivacy();
    expect(notify).toHaveBeenCalledWith('success', 'Partage : Mes stats');
  });

  it('hors-ligne au chargement : erreur claire et réessai', async () => {
    server.offline = true;
    const page = friendsPage(pageDeps());
    await page.init();
    expect(page.status).toBe('error');
    expect(page.offline).toBe(true);
    expect(page.errorText).toMatch(/Hors ligne/);
    server.offline = false;
    await page.retry();
    expect(page.status).toBe('setup');
  });

  it('réaction refusée : retour à l’état précédent', async () => {
    server.addProfile(ME, 'Léa', 'none');
    server.addProfile(BOB, 'Bob', 'sessions');
    server.befriend(ME, BOB);
    publishBob();
    const page = friendsPage(pageDeps());
    await page.init();
    await page.loadFeed(true);
    const item = page.feed[0]!;
    server.friendships = []; // ami retiré entre-temps
    await page.react(item, '💪');
    expect(item).toMatchObject({ reactions: 0, reacted_by_me: false });
    expect(notify).toHaveBeenCalledWith('error', "Ce profil n'est pas accessible.");
    server.offline = true;
    await page.loadMore(); // pas de page suivante : rien
    await page.loadFeed(true);
    expect(page.feedError).toMatch(/Hors ligne/);
  });

  it('session perdue en cours de route : écran « compte requis »', async () => {
    server.addProfile(ME, 'Léa', 'none');
    const page = friendsPage(pageDeps());
    await page.init();
    as = BOB; // autre compte sur le client partagé
    await page.load();
    expect(page.status).toBe('guest');
  });
});

describe('/ami', () => {
  const deps = (search: string, go = vi.fn()) => ({
    remote: () => remoteFor(as),
    now: () => NOW,
    search: () => search,
    go,
  });

  it('identifiant : uuid seulement', () => {
    expect(friendIdFromSearch(`?id=${BOB.toUpperCase()}`)).toBe(BOB);
    expect(friendIdFromSearch('?id=../x')).toBeNull();
    expect(friendIdFromSearch('')).toBeNull();
  });

  it('ami qui partage tout : stats, records, séances, 💪, retrait', async () => {
    server.addProfile(ME, 'Léa', 'none');
    server.addProfile(BOB, 'Bob', 'sessions');
    server.befriend(ME, BOB);
    server.stats.set(BOB, {
      streak: 6,
      sessionsThisMonth: 9,
      tonnageThisMonth: 41_500,
      month: '2026-11',
      recentRecords: [{ exercise: 'Squat', date: '2026-11-18', weightKg: 125, reps: 3 }],
      updatedAt: NOW.toISOString(),
    });
    publishBob();
    const go = vi.fn();
    const page = friendPage(deps(`?id=${BOB}`, go));
    await page.init();
    expect(page.status).toBe('ready');
    expect(page.handle).toBe('Bob');
    expect(page.sinceLabel).toMatch(/^Amis depuis le 1er novembre 2026$/);
    expect([page.streakLabel, page.monthSessions, page.monthTonnage]).toEqual(['6', '9', '41,5 t']);
    expect(page.monthCaption).toBe('ce mois-ci');
    expect(page.recordLine(page.records[0]!)).toBe('125 kg × 3');
    expect(page.recordDay(page.records[0]!)).toBe('il y a 2 j');
    expect(page.recordDay({ exercise: 'x', date: 'nope' })).toBe('');
    expect(page.sharesSessions).toBe(true);
    const v = page.sessions[0]!;
    expect(page.sessionLine(v)).toBe('1 h 05 · 14 séries · 5,2 t');
    const single = { ...v, session: { ...v.session, setCount: 1 } };
    expect(page.sessionLine(single)).toBe('1 h 05 · 1 série · 5,2 t');
    expect(page.templateLine(v)).toBe('Bas du corps');
    expect(page.exerciseLine(page.topExercises(v)[0]!)).toBe('5 séries · 120 kg × 5');
    expect(page.dayLabel(v.started_at)).toBe('hier');
    await page.react(v, '💪');
    expect(page.reactionButtons(v)[0]!.label).toBe('Retirer mon 💪, 1 reçu');
    expect(page.avatarStyle).toBe('background-color: #6366f1');
    page.askRemove();
    expect(page.showRemove).toBe(true);
    page.cancelRemove();
    page.askRemove();
    await page.confirmRemove();
    expect(go).toHaveBeenCalledWith('/amis');
    expect(server.friendships).toEqual([]);
  });

  it('ami qui ne partage rien, stats d’un autre mois', async () => {
    server.addProfile(ME, 'Léa', 'none');
    server.addProfile(BOB, 'Bob', 'none');
    server.befriend(ME, BOB);
    const page = friendPage(deps(`?id=${BOB}`));
    await page.init();
    expect(page.sharesNothing).toBe(true);
    expect(page.hasStats).toBe(false);
    expect(page.records).toEqual([]);
    expect(page.sessions).toEqual([]);
    expect(page.monthTonnage).toBe('0 kg');
    server.profiles.get(BOB)!.visibility = 'stats';
    server.stats.set(BOB, {
      streak: 0,
      sessionsThisMonth: 2,
      tonnageThisMonth: 900,
      month: '2026-10',
      recentRecords: [],
      updatedAt: 'x',
    });
    await page.load();
    expect(page.monthCaption).toBe('en octobre');
  });

  it('non-ami, inconnu, invité, hors-ligne', async () => {
    server.addProfile(ME, 'Léa', 'none');
    server.addProfile(BOB, 'Bob', 'sessions');
    const p1 = friendPage(deps(`?id=${BOB}`));
    await p1.init();
    expect(p1.status).toBe('forbidden');
    const p2 = friendPage(deps('?id=nope'));
    await p2.init();
    expect(p2.status).toBe('forbidden');
    as = null;
    const p3 = friendPage(deps(`?id=${BOB}`));
    await p3.init();
    expect(p3.status).toBe('guest');
    as = ME;
    server.offline = true;
    const p4 = friendPage(deps(`?id=${BOB}`));
    await p4.init();
    expect(p4.status).toBe('error');
    expect(p4.errorText).toMatch(/Hors ligne/);
    await p4.confirmRemove();
    expect(notify).toHaveBeenCalledWith('error', expect.stringMatching(/Hors ligne/));
  });
});

describe('Profil › Amis et partage', () => {
  it('invité : rien n’est appelé', async () => {
    const c = friendsSharing({ remote: () => null, republish: vi.fn() });
    await c.init();
    expect(c.status).toBe('guest');
  });

  it('sans profil d’ami, puis avec : réglage, nouveau code, quitter', async () => {
    const republish = vi.fn();
    const c = friendsSharing({ remote: () => remoteFor(ME), republish });
    await c.init();
    expect(c.status).toBe('none');
    server.addProfile(ME, 'Léa', 'none', 'MYCD2345');
    await c.init();
    expect(c.status).toBe('ready');
    expect(c.summary).toBe('Léa · je partage : Rien');
    expect(c.codeLabel).toBe('MYCD-2345');
    await c.setVisibility('sessions');
    expect(c.isVisibility('sessions')).toBe(true);
    expect(republish).toHaveBeenCalled();
    c.askRegen();
    c.cancelRegen();
    c.askRegen();
    await c.regenerate();
    expect(c.codeLabel).toBe('NEWC-6789');
    expect(c.confirmRegen).toBe(false);
    c.askLeave();
    c.cancelLeave();
    c.askLeave();
    await c.leave();
    expect(c.status).toBe('none');
    expect(server.profiles.has(ME)).toBe(false);
    expect(ls.getItem(STORAGE_KEYS.FRIENDS_ACTIVE)).toBeNull();
  });

  it('hors-ligne : réglage connu de l’appareil ; erreurs signalées', async () => {
    server.addProfile(ME, 'Léa', 'stats');
    const c = friendsSharing({ remote: () => remoteFor(ME), republish: vi.fn() });
    await c.init();
    server.offline = true;
    await c.init();
    expect(c.status).toBe('offline');
    expect(c.localLabel).toBe('Mes stats');
    c.me = {
      user_id: ME,
      handle: 'Léa',
      avatar_emoji: '💪',
      avatar_color: '#000000',
      visibility: 'stats',
      invite_code: 'ABCD2345',
    };
    await c.setVisibility('none');
    await c.regenerate();
    await c.leave();
    expect(notify).toHaveBeenCalledTimes(3);
    as = null;
    await c.init();
    expect(c.status).toBe('guest');
  });
});

describe('double init() d’Alpine (x-data + x-init)', () => {
  // Alpine appelle init() de lui-même ET via x-init="init()" : les deux appels arrivent
  // dans le même tour, un seul chargement doit partir (pas de RPC en double).
  const count = (fn: string) => server.calls.filter((c) => c.fn === fn).length;

  it('/amis : une seule liste et un seul fil', async () => {
    server.addProfile(ME, 'Léa', 'none');
    const page = friendsPage(pageDeps());
    await Promise.all([page.init(), page.init()]);
    await page.loadFeed(true);
    expect(page.status).toBe('ready');
    expect(count('list_friends')).toBe(1);
  });

  it('/ami : un seul profil demandé', async () => {
    server.addProfile(ME, 'Léa', 'none');
    server.addProfile(BOB, 'Bob', 'none');
    server.befriend(ME, BOB);
    const page = friendPage({
      remote: () => remoteFor(as),
      now: () => NOW,
      search: () => `?id=${BOB}`,
      go: vi.fn(),
    });
    await Promise.all([page.init(), page.init()]);
    expect(page.status).toBe('ready');
    expect(count('friend_profile')).toBe(1);
  });

  it('Profil : une seule liste ; un rechargement ultérieur reste possible', async () => {
    server.addProfile(ME, 'Léa', 'none');
    const c = friendsSharing({ remote: () => remoteFor(ME), republish: vi.fn() });
    await Promise.all([c.init(), c.init()]);
    expect(count('list_friends')).toBe(1);
    await c.init();
    expect(count('list_friends')).toBe(2);
  });
});

describe('gabarits', () => {
  const WEB = resolve(__dirname, '../../apps/web/src');
  const cases: Array<[string, Record<string, unknown>]> = [
    ['pages/friends.html', friendsPage(pageDeps()) as unknown as Record<string, unknown>],
    [
      'pages/friend.html',
      friendPage({
        remote: () => null,
        now: () => NOW,
        search: () => '',
        go: vi.fn(),
      }) as unknown as Record<string, unknown>,
    ],
  ];

  it.each(cases)('%s : chaque méthode appelée existe, aucun x-html', (file, component) => {
    const html = readFileSync(resolve(WEB, file), 'utf8');
    expect(html).not.toMatch(/x-html/);
    const called = new Set(
      [...html.matchAll(/(?:@[\w.:-]+|x-[\w:-]+|:[\w-]+)="!?([a-zA-Z_]\w*)\(/g)].map((m) => m[1]!),
    );
    for (const name of called) expect(typeof component[name], `${file} : ${name}`).toBe('function');
  });

  it('profil : section « Amis et partage » câblée au composant', () => {
    const html = readFileSync(resolve(WEB, 'pages/profile.html'), 'utf8');
    const section = html.slice(
      html.indexOf('x-data="friendsSharing"'),
      html.indexOf('<!-- Profil partagé -->'), // section suivante (vue « Moi »)
    );
    const c = friendsSharing({ remote: () => null, republish: vi.fn() }) as unknown as Record<
      string,
      unknown
    >;
    const called = new Set([...section.matchAll(/="!?([a-zA-Z_]\w*)\(/g)].map((m) => m[1]!));
    expect(called.size).toBeGreaterThan(3);
    for (const name of called) expect(typeof c[name], name).toBe('function');
  });
});

describe('lot « lib-friends »', () => {
  it("aucun module des amis n'importe statiquement le routeur (il quitterait le démarrage)", async () => {
    const { FRIENDS_MODULES } = await import('../../apps/web/vite.config');
    const { readdirSync, statSync } = await import('node:fs');
    const ROOT = resolve(__dirname, '../..');
    const files: string[] = [];
    for (const m of FRIENDS_MODULES) {
      const p = resolve(ROOT, m);
      if (m.endsWith('/')) {
        for (const f of readdirSync(p))
          if (statSync(resolve(p, f)).isFile()) files.push(resolve(p, f));
      } else files.push(`${p}.ts`);
    }
    expect(files.length).toBeGreaterThan(8);
    for (const f of files) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/^import[^;]*from '(\.\.\/)+router'/m);
    }
  });
});

describe('/amis : défi de la semaine', () => {
  // NOW = vendredi 20 novembre 2026 : semaine du lundi 16.
  it('classement : moi et les amis qui partagent leurs séances, médailles, libellés', async () => {
    server.addProfile(ME, 'Léa', 'sessions');
    server.addProfile(BOB, 'Bob', 'sessions');
    server.befriend(ME, BOB);
    publishBob('s1', '2026-11-19T10:00:00.000Z');
    publishBob('s2', '2026-11-17T10:00:00.000Z');
    publishBob('s0', '2026-11-12T10:00:00.000Z'); // semaine d'avant
    const page = friendsPage(
      pageDeps({
        mySessions: async () => [{ startedAt: '2026-11-18T09:00:00.000Z', tonnageKg: 800 }],
      }),
    );
    await page.init();
    await vi.waitFor(() => expect(page.weekShown).toBe(true));
    await vi.waitFor(() => expect(page.weekMine).toHaveLength(1));
    expect(page.weekRows.map((r) => [r.rank, r.name, r.label])).toEqual([
      ['🥇', 'Bob', '2 séances · 10,4 t'],
      ['🥈', 'Léa (toi)', '1 séance · 800 kg'],
    ]);
    expect(page.weekRows[1]!.aria).toBe('2e : Léa (toi), 1 séance · 800 kg');
    // Un nom mal écrit dans la page laisserait un vide, sans erreur (l'emoji, de la 10.16 à la 10.18).
    const html = pageHtml('friends.html')
      .split('x-for="r in weekRows"')[1]!
      .split('</template>')[0]!;
    const names = [...html.matchAll(/="r\.(\w+)"/g)].map((m) => m[1]!);
    expect(names).toContain('face');
    for (const name of names) expect(page.weekRows[0], name).toHaveProperty(name);
    expect(page.weekSubtitle).toBe('Le plus de séances depuis lundi · encore 3 jours');
  });

  it('aucun ami ne partage ses séances : pas de défi ; mes séances illisibles : défi sans erreur', async () => {
    server.addProfile(ME, 'Léa', 'none');
    server.addProfile(BOB, 'Bob', 'stats');
    server.befriend(ME, BOB);
    const page = friendsPage(
      pageDeps({
        mySessions: async () => {
          throw new Error('stockage');
        },
      }),
    );
    await page.init();
    await page.loadWeek();
    expect(page.weekMine).toEqual([]);
    expect(page.weekShown).toBe(false);
  });

  it('fil chargé page par page jusqu’à lundi (4 pages au plus)', async () => {
    const page = friendsPage(pageDeps());
    const row = (day: number) => ({ user_id: BOB, started_at: `2026-11-${day}T10:00:00.000Z` });
    const feed = vi.fn(async () => ({ items: [row(17)], next: { before: 'x', before_id: 'y' } }));
    page._remote = { feed } as unknown as typeof page._remote;
    page.feed = [row(19)] as typeof page.feed;
    page.feedNext = { before: 'a', before_id: 'b' } as typeof page.feedNext;
    await page._fillWeek();
    expect(feed).toHaveBeenCalledTimes(3); // jamais avant lundi : 1 + 3 pages au plus

    feed.mockClear();
    feed.mockResolvedValueOnce({ items: [row(15)], next: { before: 'x', before_id: 'y' } });
    page.feed = [row(19)] as typeof page.feed;
    await page._fillWeek();
    expect(feed).toHaveBeenCalledTimes(1); // dimanche 15 atteint : semaine couverte
  });
});

describe('photos de profil (migration 014)', () => {
  const at = '2026-11-19T10:00:00.000Z';
  const box = (checked: boolean) => ({ target: { checked } }) as unknown as Event;
  beforeEach(async () => {
    server.showsPhotos = true;
    server.addProfile(ME, 'Léa', 'none');
    server.addProfile(BOB, 'Bob', 'sessions');
    server.addProfile(ZOE, 'Zoé', 'none');
    server.befriend(ME, BOB);
    server.befriend(ZOE, ME, 'pending', ZOE);
    for (const id of [BOB, ZOE]) server.photos.set(id, { photo: SMALL_JPEG, at });
    publishBob();
    await mine.setPhoto({ src: SMALL_JPEG });
  });

  it('/amis : celle d’un ami à la place de son emoji, jamais celle d’une demande reçue', async () => {
    const page = friendsPage(pageDeps());
    expect(page.face(null)).toBe('');
    await page.init();
    expect(page.face(page.friends[0]!)).toBe('💪'); // le temps de la lire
    await vi.waitFor(() => expect(page.face(page.friends[0]!)).toBe(SMALL_JPEG));
    await page.loadFeed(true);
    expect(page.face(page.feed[0]!)).toBe(SMALL_JPEG);
    expect(page.incoming[0]!.photo_at).toBeNull();
    expect(page.face(page.incoming[0]!)).toBe('💪');
    // La mienne n'est pas montrée : je me vois comme mes amis me voient.
    expect(page.face(page.me)).toBe('💪');
    await vi.waitFor(() => expect(page.weekRows.map((r) => r.face)).toContain(SMALL_JPEG));
  });

  it('/amis › Réglage : montrée à la demande, puis cachée', async () => {
    const page = friendsPage(pageDeps());
    await page.init();
    expect(page.canShowPhoto).toBe(true);
    await page.sharePhoto(box(true));
    expect(server.photos.get(ME)?.photo).toBe(SMALL_JPEG);
    expect(page.face(page.me)).toBe(SMALL_JPEG);
    expect(notify).toHaveBeenLastCalledWith('success', 'Tes amis voient ta photo.');
    await page.sharePhoto(box(false));
    expect(server.photos.get(ME)?.photo).toBeNull();
    expect(page.face(page.me)).toBe('💪');
  });

  it('/amis ouverte la première (lien, page rechargée) : ma photo est lue, son réglage proposé', async () => {
    Object.assign(mine, { photo: '', photoShared: false });
    await friendsPage(pageDeps()).init();
    expect(mine.photo).toBe(SMALL_JPEG);
  });

  it('serveur sans la migration 014 : ni photo ni réglage, le reste marche', async () => {
    server.showsPhotos = false;
    const page = friendsPage(pageDeps());
    await page.init();
    await page.loadPhotos();
    expect([page.status, page.canShowPhoto]).toEqual(['ready', false]);
    expect(page.face(page.friends[0]!)).toBe('💪');
    expect(server.calls.filter((c) => /photo/.test(c.fn))).toEqual([]);
  });

  it('/ami : sa photo, sinon son emoji', async () => {
    const page = friendPage({
      remote: () => remoteFor(as),
      now: () => NOW,
      search: () => `?id=${BOB}`,
      go: vi.fn(),
    });
    expect(page.face).toBe('');
    await page.init();
    await vi.waitFor(() => expect(page.face).toBe(SMALL_JPEG));
    server.photos.set(BOB, { photo: null, at: NOW.toISOString() });
    await page.load();
    await vi.waitFor(() => expect(page.face).toBe('💪'));
  });

  it('nouveau profil d’ami : la photo, montrée avec le précédent, redevient privée', async () => {
    await mine.setPhoto({ shared: true });
    server.profiles.delete(ME);
    const page = friendsPage(pageDeps());
    await page.init();
    page.handleInput = 'Léa';
    await page.createProfile();
    expect(page.status).toBe('ready');
    expect(mine.photoShared).toBe(false);
    await page.loadPhotos();
    expect(server.photos.get(ME)?.photo ?? null).toBeNull();
  });

  it('Profil : même réglage ; quitter les amis le remet à « non »', async () => {
    const c = friendsSharing({ remote: () => remoteFor(ME), republish: vi.fn() });
    expect(c.canShowPhoto).toBe(false);
    await c.init();
    expect(c.canShowPhoto).toBe(true);
    await c.sharePhoto(box(true));
    expect(server.photos.get(ME)?.photo).toBe(SMALL_JPEG);
    await c.leave();
    expect([mine.photoShared, mine.photo]).toEqual([false, SMALL_JPEG]);
    expect(server.photos.has(ME)).toBe(false);
  });
});

describe('/amis : réactions rapides (migration 013)', () => {
  it('💪 🔥 👏 : une par séance, changée puis retirée ; fiche d’un ami aussi', async () => {
    server.quickReactions = true;
    server.addProfile(ME, 'Léa', 'none');
    server.addProfile(BOB, 'Bob', 'sessions');
    server.befriend(ME, BOB);
    publishBob();
    const page = friendsPage(pageDeps());
    await page.init();
    await page.loadFeed(true);
    const item = page.feed[0]!;
    const view = () =>
      page
        .reactionButtons(item)
        .map((b) => `${b.emoji}${b.count}${b.pressed === 'true' ? '*' : ''}`);
    expect(view()).toEqual(['💪0', '🔥0', '👏0']);
    expect(page.reactionButtons(item)[1]!.label).toBe('Envoyer un 🔥, 0 reçu');

    await page.react(item, '🔥');
    expect(view()).toEqual(['💪0', '🔥1*', '👏0']);
    expect(page.reactionButtons(item)[1]!.label).toBe('Retirer mon 🔥, 1 reçu');
    expect(server.emojis.get(item.id)?.get(ME)).toBe('🔥');

    await page.react(item, '👏'); // change : une seule réaction par personne
    expect(view()).toEqual(['💪0', '🔥0', '👏1*']);
    expect(item.reactions).toBe(1);

    await page.react(item, '👏'); // retire
    expect(view()).toEqual(['💪0', '🔥0', '👏0']);
    expect(item).toMatchObject({ reactions: 0, reacted_by_me: false, my_reaction: null });
  });

  it('refus du serveur : tout revient comme avant, message', async () => {
    server.quickReactions = true;
    server.addProfile(ME, 'Léa', 'none');
    server.addProfile(BOB, 'Bob', 'sessions');
    server.befriend(ME, BOB);
    publishBob();
    const page = friendsPage(pageDeps());
    await page.init();
    await page.loadFeed(true);
    const item = page.feed[0]!;
    await page.react(item, '💪');
    server.friendships = [];
    await page.react(item, '🔥');
    expect(item).toMatchObject({
      my_reaction: '💪',
      reaction_counts: { '💪': 1 },
      reactions: 1,
      reacted_by_me: true,
    });
    expect(notify).toHaveBeenCalledWith('error', "Ce profil n'est pas accessible.");
  });
});
