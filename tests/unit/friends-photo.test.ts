/**
 * Photo de profil et amis (lib/friends/photo.ts, migration 014) : rien n'est montré sans l'avoir
 * demandé ; l'appareil décide et le serveur suit, même après un passage hors ligne ; « Supprimer
 * toutes mes données » efface ce que voient les amis ; une photo reçue n'est affichée que si
 * c'est un petit JPEG. Vrai store du compte, faux serveur en mémoire.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';
import type { FriendsRemote, SocialProfile } from '../../apps/web/src/lib/friends/client';
import { FakeFriendsServer } from '../support/fake-friends-server';

const ME = '11111111-1111-1111-1111-111111111111';
const BOB = '22222222-2222-2222-2222-222222222222';
const ZOE = '33333333-3333-3333-3333-333333333333';
const AVATAR = STORAGE_KEYS.AVATAR;

const server = new FakeFriendsServer();
let account: string | null = ME;
/** Serveur qui refuse tout, avec ce code (essais d'erreurs). */
let refuse = '';
vi.mock('@kinetic/adapters-web', async (orig) => ({
  ...(await orig<object>()),
  supabase: {
    rpc: (fn: string, args: Record<string, unknown>) =>
      refuse
        ? Promise.resolve({ data: null, error: { code: refuse, message: 'x' }, status: 400 })
        : (
            server.client(() => account) as unknown as {
              rpc(f: string, a: Record<string, unknown>): Promise<unknown>;
            }
          ).rpc(fn, args),
  },
  getLocalSessionUser: () => (account ? { id: account } : null),
}));

const kv = new Map<string, unknown>();
const storage = {
  get: vi.fn(async (key: string) => kv.get(key) ?? null),
  set: vi.fn(async (key: string, value: unknown) => void kv.set(key, value)),
};
vi.mock('../../apps/web/src/deps', () => ({ getDeps: async () => ({ storage }) }));
const said = vi.fn();
vi.mock('../../apps/web/src/lib/notify', () => ({ notify: (...a: unknown[]) => said(...a) }));
const store: { auth?: ReturnType<typeof import('../../apps/web/src/stores/auth').authStore> } = {};
vi.mock('alpinejs', () => ({ default: { store: () => store.auth } }));

const { authStore } = await import('../../apps/web/src/stores/auth');
const photo = await import('../../apps/web/src/lib/friends/photo');
const state = await import('../../apps/web/src/lib/friends/state');
const { rememberProfile } = await import('../../apps/web/src/lib/friends/actions');
const { friendsRemote } = await import('../../apps/web/src/lib/friends/client');

/** JPEG réduit à son début, avec ses dimensions (`sof` : 0xc0 simple, 0xc2 progressif). */
function jpeg(width: number, height: number, sof = 0xc0, before: number[] = []): string {
  const size = [height >> 8, height & 255, width >> 8, width & 255];
  const bytes = [0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, ...before, 0xff, sof, 0, 17, 8, ...size, 3];
  return `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`;
}
const MINE = jpeg(256, 256);
const OTHER = jpeg(256, 255);

const toggle = (checked: boolean) => {
  const box = { checked };
  return photo.togglePhoto({ target: box } as unknown as Event).then(() => box.checked);
};
const sent = () => server.calls.filter((c) => c.fn === 'set_social_photo').length;
const local = () => state.readFriendsState(ME).photo;
/** Page Amis ou Profil ouverte : mon profil lu, puis la photo mise d'accord. */
async function visit(): Promise<void> {
  const remote = friendsRemote()!;
  const { me } = await remote.listFriends();
  rememberProfile(ME, me);
  if (me) await photo.alignPhoto(remote, me);
}

let ls: Map<string, string>;
beforeEach(() => {
  ls = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => ls.get(k) ?? null,
    setItem: (k: string, v: string) => void ls.set(k, v),
    removeItem: (k: string) => void ls.delete(k),
  });
  account = ME;
  refuse = '';
  kv.clear();
  vi.clearAllMocks();
  store.auth = authStore();
  photo._resetPhotosForTesting();
  Object.assign(server, { friendships: [], sessions: [], calls: [], offline: false });
  for (const map of [server.profiles, server.stats, server.photos]) map.clear();
  server.showsPhotos = true;
  server.addProfile(ME, 'Léa', 'none');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('ma photo dans le compte de l’appareil', () => {
  it('changer la photo garde le choix de la montrer, et l’inverse ; l’écran suit', async () => {
    await store.auth!.setPhoto({ src: MINE });
    expect(kv.get(AVATAR)).toEqual({ src: MINE, shared: false, at: expect.any(String) });
    expect([store.auth!.photo, store.auth!.photoShared]).toEqual([MINE, false]);
    await store.auth!.setPhoto({ shared: true });
    expect(kv.get(AVATAR)).toMatchObject({ src: MINE, shared: true });
    await store.auth!.setPhoto({ src: OTHER });
    expect(kv.get(AVATAR)).toMatchObject({ src: OTHER, shared: true });
    expect([store.auth!.photo, store.auth!.photoShared]).toEqual([OTHER, true]);
  });

  it('un changement est toujours daté après le précédent, même si l’horloge a reculé', async () => {
    kv.set(AVATAR, { src: MINE, shared: true, at: '2031-05-04T10:00:00.000Z' });
    await store.auth!.setPhoto({ src: '' });
    expect(kv.get(AVATAR)).toMatchObject({ src: '', at: '2031-05-04T10:00:00.001Z' });
    kv.set(AVATAR, { src: MINE, shared: true, at: 'illisible' });
    await store.auth!.setPhoto({ shared: false });
    expect(Date.parse((kv.get(AVATAR) as { at: string }).at)).toBeGreaterThan(Date.now() - 5000);
  });
});

describe('la montrer à mes amis', () => {
  it('possible seulement avec un profil d’ami, sur un serveur qui garde les photos', async () => {
    expect(photo.canShowPhoto()).toBe(false); // rien n'est encore connu
    server.showsPhotos = false;
    await visit();
    expect(photo.canShowPhoto()).toBe(false);
    server.showsPhotos = true;
    await visit();
    expect(photo.canShowPhoto()).toBe(true);
    account = null;
    expect(photo.canShowPhoto()).toBe(false);
    account = ME;
    server.profiles.clear();
    await visit();
    expect(photo.canShowPhoto()).toBe(false);
  });

  it('rien n’est envoyé tant que ce n’est pas demandé', async () => {
    await visit();
    await store.auth!.setPhoto({ src: MINE });
    expect(await photo.sendPhoto()).toBe('');
    await visit();
    expect(sent()).toBe(0);
    expect(state.activeFriendsAccount()).toBe(''); // rien à faire au démarrage non plus
  });

  it('montrée, changée, cachée, retirée : le serveur suit à chaque fois', async () => {
    await visit();
    await store.auth!.setPhoto({ src: MINE });
    expect(await toggle(true)).toBe(true);
    expect(said).toHaveBeenLastCalledWith('success', 'Tes amis voient ta photo.');
    expect(server.photos.get(ME)?.photo).toBe(MINE);
    expect(Date.parse(server.photos.get(ME)!.at)).toBeGreaterThan(Date.now() - 5000);
    await store.auth!.setPhoto({ src: OTHER });
    expect(await photo.sendPhoto()).toBe('');
    expect(server.photos.get(ME)?.photo).toBe(OTHER);
    await visit(); // déjà d'accord : pas d'envoi de plus
    expect(sent()).toBe(2);
    await toggle(false);
    expect(said).toHaveBeenLastCalledWith('success', 'Tes amis ne voient pas ta photo.');
    expect(server.photos.get(ME)?.photo).toBeNull();
    await toggle(true);
    await store.auth!.setPhoto({ src: '', shared: false });
    await photo.sendPhoto();
    expect(server.photos.get(ME)?.photo).toBeNull();
    expect(local()).toMatchObject({ at: null, pending: false });
  });

  it('cochée puis décochée aussitôt : le dernier choix gagne', async () => {
    await visit();
    await store.auth!.setPhoto({ src: MINE });
    await Promise.all([toggle(true), toggle(false)]);
    await photo.sendPhoto();
    expect(server.photos.get(ME)?.photo ?? null).toBeNull();
  });

  it('hors ligne : c’est noté et dit, puis fait à la prochaine occasion', async () => {
    await visit();
    await store.auth!.setPhoto({ src: MINE });
    server.offline = true;
    await toggle(true);
    expect(said).toHaveBeenLastCalledWith(
      'info',
      'Tes amis verront le changement dès que tu auras du réseau.',
    );
    expect(local().pending).toBe(true);
    // Le drapeau lu au démarrage et au retour du réseau (main.ts), même sans rien d'autre partagé.
    expect(state.activeFriendsAccount()).toBe(ME);
    server.offline = false;
    expect(await photo.sendPhoto()).toBe('');
    expect(server.photos.get(ME)?.photo).toBe(MINE);
    expect(local().pending).toBe(false);
    expect(state.activeFriendsAccount()).toBe('');
  });

  it('choix non enregistré (stockage plein) : la case revient, rien ne part', async () => {
    await visit();
    await store.auth!.setPhoto({ src: MINE });
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    storage.set.mockRejectedValueOnce(new Error('QuotaExceededError'));
    expect(await toggle(true)).toBe(false);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
    expect(sent()).toBe(0);
  });

  it('refus du serveur : dit ; retenté plus tard seulement si cela peut changer', async () => {
    await visit();
    await store.auth!.setPhoto({ src: MINE });
    const attempts = { '22023': false, PGRST202: false, KF008: true, XX999: true };
    for (const [code, again] of Object.entries(attempts)) {
      refuse = code;
      await toggle(true);
      expect(said, code).toHaveBeenLastCalledWith('info', expect.stringMatching(/\S/));
      expect(local().pending, code).toBe(again);
    }
    refuse = 'KF005'; // profil d'ami supprimé depuis un autre appareil
    await toggle(true);
    expect(photo.canShowPhoto()).toBe(false);
  });

  it('deux appareils : le plus récent gagne, sans se répondre sans fin', async () => {
    await visit();
    await store.auth!.setPhoto({ src: MINE, shared: true });
    await photo.sendPhoto();
    // Un autre appareil du compte la retire ; celui-ci n'a pas encore reçu la synchro.
    server.photos.set(ME, { photo: null, at: new Date(Date.now() + 5).toISOString() });
    await visit();
    await visit();
    expect(sent()).toBe(1);
    expect(server.photos.get(ME)?.photo).toBeNull();
    expect(local().at).toBeNull();
  });

  it('nouveau profil d’ami : jamais montrée d’office, même si elle l’était avant', async () => {
    await visit();
    await store.auth!.setPhoto({ src: MINE, shared: true });
    await photo.sendPhoto();
    await photo.forgetPhotoConsent();
    expect(kv.get(AVATAR)).toMatchObject({ src: MINE, shared: false });
    const writes = storage.set.mock.calls.length;
    await photo.forgetPhotoConsent(); // déjà privée : rien à écrire
    expect(storage.set.mock.calls.length).toBe(writes);
  });
});

describe('« Supprimer toutes mes données »', () => {
  const shareAll = async () => {
    server.profiles.get(ME)!.visibility = 'sessions';
    server.addProfile(BOB, 'Bob');
    server.befriend(ME, BOB);
    server.stats.set(ME, { streak: 3 });
    server.sessions.push({ id: 'r', user_id: ME, session_id: 's', started_at: '', payload: {} });
    await visit();
    await store.auth!.setPhoto({ src: MINE, shared: true });
    await photo.sendPhoto();
    expect(server.photos.get(ME)?.photo).toBe(MINE);
  };
  const shown = () => [server.stats.size, server.sessions.length, server.photos.size];

  it('stats, séances et photo quittent le serveur ; pseudo et amis restent', async () => {
    await shareAll();
    await photo.eraseShared();
    expect(shown()).toEqual([0, 0, 0]);
    expect(server.profiles.get(ME)).toMatchObject({ handle: 'Léa', visibility: 'none' });
    expect(server.friendships).toHaveLength(1);
    expect(state.activeFriendsAccount()).toBe('');
    // La photo encore sur l'appareil n'est pas renvoyée à la visite suivante.
    await visit();
    expect(server.photos.get(ME)?.photo ?? null).toBeNull();
  });

  it('hors ligne : noté, et fait à la prochaine occasion', async () => {
    await shareAll();
    server.offline = true;
    await photo.eraseShared();
    expect(shown()).toEqual([1, 1, 1]);
    expect(state.readFriendsState(ME).erase).toBe(true);
    expect(state.activeFriendsAccount()).toBe(ME);
    server.offline = false;
    await photo.eraseShared();
    expect(shown()).toEqual([0, 0, 0]);
    expect(state.readFriendsState(ME).erase).toBe(false);
  });

  it('serveur sans photos, sans profil d’ami, sans compte : jamais bloquant', async () => {
    server.showsPhotos = false;
    server.stats.set(ME, { streak: 3 });
    await photo.eraseShared();
    expect(server.stats.size).toBe(0);
    expect(state.activeFriendsAccount()).toBe('');
    server.profiles.clear();
    await photo.eraseShared();
    expect(state.activeFriendsAccount()).toBe('');
    account = null;
    server.calls = [];
    await photo.eraseShared();
    expect(server.calls).toEqual([]);
  });
});

describe('photos des amis', () => {
  const person = (user_id: string, photo_at?: string | null): SocialProfile => ({
    user_id,
    handle: 'Ami',
    avatar_emoji: '🦊',
    avatar_color: '#6366f1',
    ...(photo_at === undefined ? {} : { photo_at }),
  });
  const reader = (photos: FriendsRemote['photos'], userId = ME) => ({
    userId,
    photos: vi.fn(photos),
  });

  it('lues une fois, relues si elles changent, oubliées avec le compte', async () => {
    const remote = reader(async (ids) => Object.fromEntries(ids.map((id) => [id, MINE])));
    const people = [person(BOB, 't1'), person(ZOE, null), person('x')];
    expect(await photo.friendPhotos(remote, people)).toEqual({ [BOB]: MINE });
    expect(remote.photos).toHaveBeenLastCalledWith([BOB]); // jamais ceux qui n'en montrent pas
    expect(await photo.friendPhotos(remote, people)).toEqual({ [BOB]: MINE });
    expect(remote.photos).toHaveBeenCalledTimes(1);
    remote.photos.mockResolvedValueOnce({ [BOB]: OTHER });
    expect(await photo.friendPhotos(remote, [person(BOB, 't2')])).toEqual({ [BOB]: OTHER });
    expect(await photo.friendPhotos(remote, [person(BOB, null)])).toEqual({}); // retirée
    const other = reader(async () => ({}), ZOE);
    expect(await photo.friendPhotos(other, [person(BOB, 't2')])).toEqual({});
    expect(other.photos).toHaveBeenCalledTimes(1);
  });

  it('par lots de 20, 60 au plus ; sans photo à lire, aucun appel', async () => {
    const remote = reader(async (ids) => Object.fromEntries(ids.map((id) => [id, MINE])));
    const people = Array.from({ length: 75 }, (_, i) => person(`ami-${i}`, 't'));
    expect(Object.keys(await photo.friendPhotos(remote, people))).toHaveLength(60);
    expect(remote.photos.mock.calls.map(([ids]) => ids.length)).toEqual([20, 20, 20]);
    remote.photos.mockClear();
    expect(await photo.friendPhotos(remote, [person(BOB), person(ZOE, null)])).toEqual({});
    expect(remote.photos).not.toHaveBeenCalled();
  });

  it('hors ligne : les emojis restent, et la photo vient à la prochaine lecture', async () => {
    const remote = reader(async () => ({ [BOB]: MINE }));
    remote.photos.mockRejectedValueOnce(new Error('offline'));
    expect(await photo.friendPhotos(remote, [person(BOB, 't1')])).toEqual({});
    expect(await photo.friendPhotos(remote, [person(BOB, 't1')])).toEqual({ [BOB]: MINE });
  });

  it('une image anormale n’est jamais affichée, ni redemandée', async () => {
    for (const bad of [
      'https://exemple.fr/moi.jpg',
      'data:image/svg+xml;base64,PHN2Zz4=',
      jpeg(30_000, 30_000), // quelques octets, près d'un milliard de points à l'écran
      jpeg(256, 1025),
      undefined,
    ]) {
      photo._resetPhotosForTesting();
      const remote = reader(async () => (bad ? { [BOB]: bad } : {}));
      expect(await photo.friendPhotos(remote, [person(BOB, 't1')]), bad).toEqual({});
      await photo.friendPhotos(remote, [person(BOB, 't1')]);
      expect(remote.photos, bad).toHaveBeenCalledTimes(1);
    }
  });

  it('taille lue dans l’en-tête du JPEG, sans décoder l’image', () => {
    expect(photo.jpegSide(jpeg(256, 256))).toBe(256);
    expect(photo.jpegSide(jpeg(640, 480, 0xc2))).toBe(640);
    // Tables et commentaire avant la taille : passés d'après leur longueur.
    expect(photo.jpegSide(jpeg(10, 300, 0xc0, [0xff, 0xdb, 0, 3, 9, 0xff, 0xfe, 0, 2]))).toBe(300);
    for (const unreadable of [
      'data:image/jpeg;base64,/9j/4AAQ', // coupé
      jpeg(256, 256, 0xc0, [0xff, 0xff, 0, 2]), // remplissage inconnu avant la taille
      jpeg(0, 0),
      'data:image/jpeg;base64,***',
      '',
    ])
      expect(photo.jpegSide(unreadable), unreadable).toBe(Infinity);
  });
});
