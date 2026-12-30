/**
 * Amis : publication des RÉSUMÉS (docs/architecture/friends.md § 7).
 *
 * Seules les fonctions pures de @kinetic/core (buildSharedStats, buildSharedSession)
 * décident du contenu publié. Ici : quand publier, quoi retirer, et la reprise après
 * une coupure réseau (les envois restent notés dans l'état local, sans bloquer l'app).
 *
 * - visibilité `none` : rien n'est envoyé ;
 * - `stats` : les stats, au plus une fois par jour sauf si elles changent ;
 * - `sessions` : en plus, les séances enregistrées / modifiées (parmi les 30 plus
 *   récentes) et le retrait des séances supprimées.
 */
import {
  buildSharedSession,
  buildSharedStats,
  latestShareable,
  sharedStatsFingerprint,
  type NamedItem,
  type ShareableSession,
  type SocialVisibility,
  type StreakState,
} from '@kinetic/core';
import { FriendsError, type FriendsRemote } from '@kinetic/adapters-web';
import {
  clearFriendsState,
  readFriendsState,
  writeFriendsState,
  type FriendsLocalState,
  type KeyValue,
} from './state';

export interface FriendsData {
  sessions: ShareableSession[];
  exercises: NamedItem[];
  templates: NamedItem[];
  streak: StreakState | null;
}

export interface PublisherDeps {
  remote: Pick<
    FriendsRemote,
    'publishStats' | 'publishSession' | 'unpublishSession' | 'listFriends'
  >;
  userId: string;
  readData(): Promise<FriendsData>;
  now(): Date;
  store?: KeyValue | null;
}

export interface PublishRequest {
  /** Séances enregistrées ou modifiées. */
  saved?: readonly string[];
  /** Séances supprimées sur l'appareil. */
  deleted?: readonly string[];
  /** Republier les stats même inchangées le même jour. */
  forceStats?: boolean;
  /** Republier les 30 séances les plus récentes (passage à « séances »). */
  allSessions?: boolean;
}

export type PublishOutcome = 'done' | 'skipped' | 'retry' | 'signed-out';

const pad = (n: number): string => String(n).padStart(2, '0');
const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const kindOf = (err: unknown): string => (err instanceof FriendsError ? err.kind : 'unknown');

/** Erreurs passagères : on réessaiera plus tard. */
const isTransient = (err: unknown): boolean => ['offline', 'rate', 'unknown'].includes(kindOf(err));

/** Relit la visibilité sur le serveur et l'enregistre (aucun profil → none, état effacé). */
export async function refreshVisibility(deps: PublisherDeps): Promise<SocialVisibility> {
  const list = await deps.remote.listFriends();
  if (!list.me) {
    clearFriendsState(deps.userId, deps.store);
    return 'none';
  }
  const state = readFriendsState(deps.userId, deps.store);
  if (state.visibility !== list.me.visibility) {
    // Réglage changé ailleurs : la prochaine publication des stats repart de zéro.
    writeFriendsState(
      deps.userId,
      { ...state, visibility: list.me.visibility, statsFp: null, statsDay: null },
      deps.store,
    );
  }
  return list.me.visibility;
}

/**
 * Publie ce qui doit l'être. Ne lève jamais : renvoie `retry` si le réseau manque (les
 * envois restent notés), `signed-out` sans session.
 */
export async function publishFriends(
  deps: PublisherDeps,
  req: PublishRequest = {},
): Promise<PublishOutcome> {
  let state = readFriendsState(deps.userId, deps.store);
  if (state.visibility === 'sessions') {
    state.pendingPublish.push(...(req.saved ?? []));
    state.pendingUnpublish.push(...(req.deleted ?? []));
    const removed = new Set(req.deleted ?? []);
    state.pendingPublish = state.pendingPublish.filter((id) => !removed.has(id));
  }
  const save = (next: FriendsLocalState): void => {
    // Ma photo a pu changer pendant un envoi : sa part de l'état n'est pas d'ici.
    state = { ...next, photo: readFriendsState(deps.userId, deps.store).photo };
    writeFriendsState(deps.userId, state, deps.store);
  };
  save(state);
  if (state.visibility === 'none') return 'skipped';

  try {
    for (const id of [...state.pendingUnpublish]) {
      await deps.remote.unpublishSession(id);
      save({ ...state, pendingUnpublish: state.pendingUnpublish.filter((x) => x !== id) });
    }

    const data = await deps.readData();
    const now = deps.now();
    if (state.visibility === 'sessions') {
      const latest = latestShareable(data.sessions);
      const recent = new Set(latest.map((s) => s.id));
      const targets = req.allSessions
        ? [...latest.map((s) => s.id), ...state.pendingPublish]
        : [...state.pendingPublish];
      for (const id of [...new Set(targets)]) {
        const session = data.sessions.find((s) => s.id === id);
        const payload =
          session && recent.has(id)
            ? buildSharedSession(session, data.exercises, data.templates, now)
            : null;
        try {
          if (payload) await deps.remote.publishSession(id, payload);
        } catch (err) {
          if (kindOf(err) !== 'invalid') throw err;
          console.warn('[amis] résumé de séance refusé par le serveur');
        }
        save({ ...state, pendingPublish: state.pendingPublish.filter((x) => x !== id) });
      }
    }

    const stats = buildSharedStats({
      sessions: data.sessions,
      now,
      streak: data.streak,
      exercises: data.exercises,
    });
    const fp = sharedStatsFingerprint(stats);
    const day = dayKey(now);
    if (req.forceStats || fp !== state.statsFp || day !== state.statsDay) {
      await deps.remote.publishStats(stats);
      save({ ...state, statsFp: fp, statsDay: day });
    }
    return 'done';
  } catch (err) {
    const kind = kindOf(err);
    if (kind === 'auth') return 'signed-out';
    if (kind === 'no_profile') {
      clearFriendsState(deps.userId, deps.store);
      return 'skipped';
    }
    if (kind === 'visibility') {
      // Réglage baissé sur un autre appareil : on relit, sans réessayer en boucle.
      await refreshVisibility(deps).catch(() => undefined);
      return 'skipped';
    }
    if (isTransient(err)) return 'retry';
    console.warn('[amis] publication abandonnée :', kind);
    return 'skipped';
  }
}
