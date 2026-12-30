/**
 * Amis : photos de profil (docs/architecture/friends.md § 5 bis).
 *
 * La mienne n'est montrée que si je l'ai demandé (« Montrer à mes amis »). L'appareil décide et le
 * serveur suit : ce qui n'a pas pu partir est noté et repris au retour du réseau. Celles des amis
 * sont lues par lots et gardées en mémoire seulement.
 */
import Alpine from 'alpinejs';
import { STORAGE_KEYS } from '@kinetic/core';
import { getDeps } from '../../deps';
import type { authStore } from '../../stores/auth';
import { asAvatarPhoto, isAvatarImage } from '../avatar';
import { notify } from '../notify';
import { notifyWriteFailed } from '../write-errors';
import { FriendsError, friendsErrorMessage, friendsRemote, sessionAccountId } from './client';
import type { FriendsRemote, MyProfile, SocialProfile } from './client';
import {
  clearFriendsState,
  readFriendsState,
  writeFriendsState,
  type FriendsPhotoState,
} from './state';

const account = () => Alpine.store('auth') as ReturnType<typeof authStore>;
const note = (userId: string, photo: FriendsPhotoState): void =>
  writeFriendsState(userId, { ...readFriendsState(userId), photo });

// ─── La mienne ───────────────────────────────────────────────────────────────

/** Un envoi à la fois : la réponse du dernier changement est toujours la dernière notée. */
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const mine = turn.then(run);
  turn = mine.catch(() => undefined);
  return mine;
}

/** Lit ma photo sur l'appareil : la page Amis peut être la première ouverte (lien, page rechargée). */
export const readMyPhoto = (): Promise<void> =>
  account()
    .loadProfile()
    .catch(() => undefined);

/** J'ai un profil d'ami, et le serveur garde les photos (migration 014). */
export function canShowPhoto(): boolean {
  const id = sessionAccountId();
  return !!id && readFriendsState(id).photo.at !== undefined;
}

async function align(
  remote: Pick<FriendsRemote, 'userId' | 'setPhoto'>,
  me: Pick<MyProfile, 'photo_at'>,
): Promise<void> {
  if (me.photo_at === undefined) return;
  const { storage } = await getDeps();
  const mine = asAvatarPhoto(await storage.get<unknown>(STORAGE_KEYS.AVATAR));
  if (!mine) return;
  const { told } = readFriendsState(remote.userId).photo;
  const src = mine.shared && mine.src ? mine.src : null;
  const same = src ? Date.parse(me.photo_at ?? '') === Date.parse(mine.at) : me.photo_at === null;
  // Déjà dit et pourtant différent : un autre appareil a changé la photo depuis.
  if (!same && told !== mine.at) {
    note(remote.userId, { at: me.photo_at, told, pending: true });
    me.photo_at = await remote.setPhoto(src, mine.at);
    if (src && me.photo_at) known.set(remote.userId, { at: me.photo_at, src });
  }
  note(remote.userId, { at: me.photo_at, told: mine.at, pending: false });
}

/** Met la photo que voient mes amis d'accord avec mon choix, d'après mon profil lu à l'instant. */
export function alignPhoto(...args: Parameters<typeof align>): Promise<void> {
  return inTurn(() => align(...args)).catch(() => undefined);
}

/**
 * Dit au serveur que ma photo, ou mon choix de la montrer, vient de changer. Rend '' si c'est fait,
 * sinon ce qu'il faut dire ; hors ligne, repris au retour du réseau (auto-publish.ts).
 */
export function sendPhoto(): Promise<string> {
  return inTurn(async () => {
    const remote = friendsRemote();
    const { at } = remote ? readFriendsState(remote.userId).photo : {};
    if (!remote || at === undefined) return '';
    try {
      await align(remote, { photo_at: at });
      return '';
    } catch (err) {
      const kind = err instanceof FriendsError ? err.kind : 'unknown';
      if (kind === 'no_profile') clearFriendsState(remote.userId);
      // Refusée pour de bon : inutile de la renvoyer à chaque ouverture.
      if (kind === 'invalid' || kind === 'unavailable')
        note(remote.userId, { ...readFriendsState(remote.userId).photo, pending: false });
      return kind === 'offline'
        ? 'Tes amis verront le changement dès que tu auras du réseau.'
        : friendsErrorMessage(err);
    }
  });
}

/** Interrupteur « Montrer à mes amis » (feuille de la photo, Amis › Réglage, Profil). */
export async function togglePhoto(e: Event): Promise<void> {
  const box = e.target as HTMLInputElement;
  try {
    await account().setPhoto({ shared: box.checked });
  } catch (err) {
    box.checked = account().photoShared;
    notifyWriteFailed('ton choix', err);
    return;
  }
  const problem = await sendPhoto();
  const shown = readFriendsState(sessionAccountId() ?? '').photo.at;
  if (problem) notify('info', problem);
  else notify('success', shown ? 'Tes amis voient ta photo.' : 'Tes amis ne voient pas ta photo.');
}

/** Accord oublié : un nouveau profil d'ami ne reprend jamais celui d'avant. */
export async function forgetPhotoConsent(): Promise<void> {
  await account().loadProfile();
  if (account().photoShared) await account().setPhoto({ shared: false });
}

/**
 * « Supprimer toutes mes données » : ce que mes amis voient part aussi (stats, séances, photo) ;
 * le pseudo et la liste d'amis restent, comme le compte. Pas pu (hors ligne) : c'est noté, et
 * repris au retour du réseau. Ne lève jamais.
 */
export function eraseShared(): Promise<void> {
  return inTurn(async () => {
    const remote = friendsRemote();
    if (!remote) return;
    await forgetPhotoConsent().catch(() => undefined);
    writeFriendsState(remote.userId, { ...readFriendsState(remote.userId), erase: true });
    try {
      await remote.setVisibility('none');
      await remote.setPhoto(null, null);
    } catch (err) {
      const kind = err instanceof FriendsError ? err.kind : '';
      // Pas de profil d'ami, ou serveur sans photos : rien de plus à effacer.
      if (kind !== 'no_profile' && kind !== 'unavailable') return;
    }
    clearFriendsState(remote.userId);
  });
}

// ─── Celles des amis ─────────────────────────────────────────────────────────

/** Photos déjà lues, tant que l'app reste ouverte : compte → photo ('' : refusée) et sa date. */
const known = new Map<string, { at: string; src: string }>();
let reader = '';
/** Comptes par appel (limite du serveur), et photos lues au plus d'un coup. */
const PER_CALL = 20;
const PHOTOS_MAX = 60;
/** L'app envoie des images de 256 points : une bien plus grande bloquerait le téléphone. */
const SIDE_MAX = 1024;

/** Plus grand côté d'un JPEG, lu dans son en-tête ; Infinity : illisible. */
export function jpegSide(src: string): number {
  let bytes = '';
  try {
    bytes = atob(src.slice(src.indexOf(',') + 1));
  } catch {
    /* pas du base64 */
  }
  const at = (i: number): number => bytes.charCodeAt(i) * 256 + bytes.charCodeAt(i + 1);
  for (let i = 2; i < bytes.length; i += 2 + at(i + 2)) {
    const marker = at(i);
    if (marker >= 0xffc0 && marker <= 0xffc2) return Math.max(at(i + 5), at(i + 7)) || Infinity;
    // Avant la taille, seulement des segments ordinaires : APPn, tables, commentaire.
    const usual = marker >= 0xffe0 && marker <= 0xffef;
    if (!usual && ![0xffc4, 0xffdb, 0xffdd, 0xfffe].includes(marker)) break;
  }
  return Infinity;
}

const safePhoto = (src: unknown): string =>
  isAvatarImage(src) && jpegSide(src) <= SIDE_MAX ? src : '';

/** Photos à montrer, par compte ; un compte absent garde son emoji. Ne lève jamais. */
export async function friendPhotos(
  remote: Pick<FriendsRemote, 'userId' | 'photos'>,
  people: readonly SocialProfile[],
): Promise<Record<string, string>> {
  if (reader !== remote.userId) known.clear();
  reader = remote.userId;
  const dates = new Map(people.flatMap((p) => (p.photo_at ? [[p.user_id, p.photo_at]] : [])));
  const missing = [...dates].filter(([id, at]) => known.get(id)?.at !== at).slice(0, PHOTOS_MAX);
  try {
    for (let i = 0; i < missing.length; i += PER_CALL) {
      const part = missing.slice(i, i + PER_CALL);
      const got = await remote.photos(part.map(([id]) => id));
      for (const [id, at] of part) known.set(id, { at, src: safePhoto(got[id]) });
    }
  } catch {
    /* hors ligne : les emojis restent */
  }
  return Object.fromEntries(
    [...dates].flatMap(([id, at]) => {
      const photo = known.get(id);
      return photo?.at === at && photo.src ? [[id, photo.src]] : [];
    }),
  );
}

/** Tests uniquement. */
export function _resetPhotosForTesting(): void {
  known.clear();
  reader = '';
}
