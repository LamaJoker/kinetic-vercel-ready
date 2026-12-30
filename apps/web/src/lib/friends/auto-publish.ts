/**
 * Amis : publication automatique, chargée à la demande par main.ts SEULEMENT si le partage
 * est actif sur l'appareil (drapeau FRIENDS_ACTIVE, lib/friends/state.ts).
 *
 * Événements : séance enregistrée / modifiée / supprimée, démarrage, retour du réseau (ce qui
 * n'avait pas pu partir, photo de profil comprise).
 * Les demandes rapprochées (import de séances en lot) sont regroupées ; une seule
 * publication tourne à la fois ; hors-ligne, un nouvel essai est fait au retour du
 * réseau ou au prochain démarrage. Jamais en invité ni pour un autre compte.
 */
import { STORAGE_KEYS, type StreakState } from '@kinetic/core';
import { getDeps } from '../../deps';
import { loadExercises, loadSessions, loadTemplates } from '../training/storage';
import { friendsRemote, sessionAccountId } from './client';
import { eraseShared, sendPhoto } from './photo';
import { publishFriends, type FriendsData, type PublishRequest } from './publish';
import { activeFriendsAccount, readFriendsState } from './state';

export type FriendsEvent =
  | { kind: 'saved'; id: string }
  | { kind: 'deleted'; id: string }
  | { kind: 'startup' }
  | { kind: 'online' }
  | { kind: 'all' };

const GROUP_MS = 1500;

let queued: PublishRequest | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<unknown> = Promise.resolve();

async function readData(): Promise<FriendsData> {
  const { storage } = await getDeps();
  const [sessions, exercises, templates, streak] = await Promise.all([
    loadSessions(storage),
    loadExercises(storage),
    loadTemplates(storage),
    storage.get<StreakState>(STORAGE_KEYS.STREAK).catch(() => null),
  ]);
  return { sessions, exercises, templates, streak: streak ?? null };
}

/** Lance la publication en attente (une à la fois). */
export function flushFriendsPublish(): Promise<unknown> {
  if (timer) clearTimeout(timer);
  timer = null;
  const req = queued;
  queued = null;
  if (!req) return running;
  running = running.then(async () => {
    const userId = sessionAccountId();
    const remote = friendsRemote();
    // Partage actif pour un autre compte (changement de compte) : rien.
    if (!remote || !userId || activeFriendsAccount() !== userId) return 'skipped';
    const { erase, photo } = readFriendsState(userId);
    if (erase) return eraseShared();
    if (photo.pending) await sendPhoto();
    return publishFriends({ remote, userId, readData, now: () => new Date() }, req);
  });
  running = running.catch(() => undefined);
  return running;
}

/** Note un événement ; la publication part après un court délai (regroupement). */
export function onFriendsEvent(event: FriendsEvent, delayMs = GROUP_MS): void {
  const req: PublishRequest = queued ?? {};
  if (event.kind === 'saved') req.saved = [...(req.saved ?? []), event.id];
  if (event.kind === 'deleted') req.deleted = [...(req.deleted ?? []), event.id];
  if (event.kind === 'all') {
    req.allSessions = true;
    req.forceStats = true;
  }
  queued = req;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void flushFriendsPublish(), delayMs);
}

/** Tests uniquement. */
export function _resetFriendsPublishForTesting(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  queued = null;
  running = Promise.resolve();
}

/**
 * Événement DOM relayé par main.ts (le décodage vit ici, hors du lot de démarrage) :
 * séance enregistrée / supprimée, réseau revenu ; sans événement : démarrage.
 */
export function onFriendsDomEvent(e?: Event): void {
  const detail = (e as CustomEvent<{ session?: { id?: unknown }; id?: unknown }> | undefined)
    ?.detail;
  const id = detail?.session?.id ?? detail?.id;
  if (!e) onFriendsEvent({ kind: 'startup' });
  else if (e.type === STORAGE_KEYS.EVENT_SESSION_SAVED) {
    if (typeof id === 'string') onFriendsEvent({ kind: 'saved', id });
    // Import en lot (aucune séance jointe) : les plus récentes.
    else if (!detail) onFriendsEvent({ kind: 'all' });
  } else if (e.type === STORAGE_KEYS.EVENT_SESSION_DELETED) {
    if (typeof id === 'string') onFriendsEvent({ kind: 'deleted', id });
  } else onFriendsEvent({ kind: 'online' });
}
