/**
 * Amis : textes de confidentialité et actions partagées par la page Amis et le Profil.
 */
import type { SocialVisibility } from '@kinetic/core';
import type { FriendsRemote, MyProfile } from '@kinetic/adapters-web';
import { readFriendsState, writeFriendsState, clearFriendsState, type KeyValue } from './state';

export interface VisibilityOption {
  value: SocialVisibility;
  title: string;
  desc: string;
}

/** Les trois niveaux, du plus discret au plus ouvert (« Rien » par défaut). */
export const VISIBILITY_OPTIONS: readonly VisibilityOption[] = [
  {
    value: 'none',
    title: 'Rien',
    desc: 'Tes amis voient seulement ton pseudo et ton avatar.',
  },
  {
    value: 'stats',
    title: 'Mes stats',
    desc: 'Série de jours, nombre de séances et tonnage du mois, 5 records récents.',
  },
  {
    value: 'sessions',
    title: 'Mes stats et mes séances',
    desc: 'En plus : tes 30 dernières séances (nom, date, durée, exercices principaux, meilleure série). Tes amis peuvent y réagir.',
  },
];

/** Ce qui ne quitte jamais l'appareil, quel que soit le réglage. */
export const NEVER_SHARED =
  'Jamais partagé : poids corporel, mensurations, photos de progrès, nutrition, notes de séries, ressenti et calories.';

export function visibilityTitle(v: SocialVisibility): string {
  return VISIBILITY_OPTIONS.find((o) => o.value === v)?.title ?? 'Rien';
}

/** Mémorise le profil lu sur le serveur (visibilité, photo) ; aucun profil → état effacé. */
export function rememberProfile(
  userId: string,
  me: MyProfile | null,
  store?: KeyValue | null,
): void {
  if (!me) {
    clearFriendsState(userId, store);
    return;
  }
  const state = readFriendsState(userId, store);
  const { told, pending } = state.photo;
  state.photo = { told, pending, ...(me.photo_at === undefined ? {} : { at: me.photo_at }) };
  if (state.visibility !== me.visibility)
    Object.assign(state, { visibility: me.visibility, statsFp: null, statsDay: null });
  writeFriendsState(userId, state, store);
}

/**
 * Change la visibilité. Le serveur efface ce qui n'est plus partagé ; en montant, tout
 * est republié (stats, et les 30 dernières séances pour « séances »).
 */
export async function applyVisibility(
  remote: Pick<FriendsRemote, 'setVisibility' | 'userId'>,
  next: SocialVisibility,
  republish: () => void,
  store?: KeyValue | null,
): Promise<SocialVisibility> {
  const visibility = await remote.setVisibility(next);
  const state = readFriendsState(remote.userId, store);
  writeFriendsState(
    remote.userId,
    {
      ...state,
      visibility,
      statsFp: null,
      statsDay: null,
      erase: false,
      pendingPublish: visibility === 'sessions' ? state.pendingPublish : [],
      pendingUnpublish: visibility === 'sessions' ? state.pendingUnpublish : [],
    },
    store,
  );
  if (visibility !== 'none') republish();
  return visibility;
}

/** Republie tout (chargé à la demande). */
export function republishAll(): void {
  void import('./auto-publish')
    .then((m) => m.onFriendsEvent({ kind: 'all' }, 300))
    .catch(() => undefined);
}
