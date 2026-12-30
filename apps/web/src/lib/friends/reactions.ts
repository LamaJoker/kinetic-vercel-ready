/**
 * Réactions sur la séance d'un ami (pages Amis et Ami).
 *
 * Serveur à jour (migration 013, `reaction_counts` présent) : 💪 🔥 👏, une réaction par
 * personne et par séance — toucher la sienne la retire, toucher une autre la remplace.
 * Serveur pas encore à jour : le 💪 seul, comme avant (react). Mise à jour optimiste,
 * annulée si le serveur refuse (l'erreur est relancée pour le message).
 */
import { plural } from '../plural';
import type { FriendsRemote, SharedSessionView } from './client';

export const REACTIONS = ['💪', '🔥', '👏'] as const;

export interface ReactionButton {
  emoji: string;
  count: number;
  pressed: 'true' | 'false';
  label: string;
  cls: string;
}

function button(emoji: string, count: number, on: boolean): ReactionButton {
  return {
    emoji,
    count,
    pressed: on ? 'true' : 'false',
    // Le nombre aussi : ce nom remplace tout le contenu du bouton pour un lecteur d'écran.
    label: `${on ? 'Retirer mon' : 'Envoyer un'} ${emoji}, ${plural(count, 'reçu')}`,
    cls: on ? 'k-pill-accent' : 'k-pill',
  };
}

/** Boutons à afficher sous une séance. */
export function reactionButtons(v: SharedSessionView): ReactionButton[] {
  const counts = v.reaction_counts;
  if (!counts) return [button('💪', v.reactions, v.reacted_by_me)];
  return REACTIONS.map((e) => button(e, counts[e] ?? 0, v.my_reaction === e));
}

type Snapshot = Pick<
  SharedSessionView,
  'reactions' | 'reacted_by_me' | 'reaction_counts' | 'my_reaction'
>;

function snapshot(v: SharedSessionView): Snapshot {
  return {
    reactions: v.reactions,
    reacted_by_me: v.reacted_by_me,
    reaction_counts: v.reaction_counts ? { ...v.reaction_counts } : null,
    my_reaction: v.my_reaction,
  };
}

/** Réagit avec `emoji` sur `v` (optimiste) ; relance l'erreur du serveur après annulation. */
export async function react(
  remote: FriendsRemote,
  v: SharedSessionView,
  emoji: string,
): Promise<void> {
  const before = snapshot(v);
  try {
    if (!v.reaction_counts) {
      const on = !v.reacted_by_me;
      v.reacted_by_me = on;
      v.reactions = Math.max(0, v.reactions + (on ? 1 : -1));
      const r = await remote.react(v.id, on);
      v.reactions = r.reactions;
      v.reacted_by_me = r.reactedByMe;
      return;
    }
    const next = v.my_reaction === emoji ? null : emoji;
    const counts = { ...v.reaction_counts };
    if (v.my_reaction) counts[v.my_reaction] = Math.max(0, (counts[v.my_reaction] ?? 0) - 1);
    if (next) counts[next] = (counts[next] ?? 0) + 1;
    v.reaction_counts = counts;
    v.my_reaction = next;
    v.reacted_by_me = next !== null;
    v.reactions = Math.max(0, before.reactions + (next ? 1 : 0) - (before.my_reaction ? 1 : 0));
    const r = await remote.reactWith(v.id, next);
    v.reaction_counts = r.counts;
    v.my_reaction = r.myReaction;
    v.reacted_by_me = r.reactedByMe;
    v.reactions = r.reactions;
  } catch (err) {
    Object.assign(v, before);
    throw err;
  }
}
