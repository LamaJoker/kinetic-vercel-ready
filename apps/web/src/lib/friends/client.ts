/**
 * Amis : client du compte connecté sur cet appareil, ou null (invité, déconnecté,
 * Supabase non configuré). Aucun appel n'est fait sans session : FriendsRemote revérifie
 * la session active avant chaque RPC.
 */
import {
  FriendsRemote,
  getLocalSessionUser,
  supabase,
  type FriendsRpcClient,
} from '@kinetic/adapters-web';

// Les pages n'importent pas les adaptateurs (eslint) : erreurs et types repris ici.
export { FriendsError, friendsErrorMessage } from '@kinetic/adapters-web';
export type {
  FeedCursor,
  FeedItem,
  FriendEntry,
  FriendProfile,
  FriendRequest,
  FriendsRemote,
  MyProfile,
  SendRequestStatus,
  SharedSessionView,
  SocialProfile,
} from '@kinetic/adapters-web';

/** Compte de la session enregistrée sur l'appareil (lecture locale, sans réseau). */
export function sessionAccountId(): string | null {
  return getLocalSessionUser()?.id ?? null;
}

/** Client des amis pour le compte de la session, ou null. */
export function friendsRemote(
  client: FriendsRpcClient | null = supabase,
  accountId: () => string | null = sessionAccountId,
): FriendsRemote | null {
  const id = accountId();
  if (!client || !id || id === 'guest') return null;
  return new FriendsRemote(client, id, accountId);
}
