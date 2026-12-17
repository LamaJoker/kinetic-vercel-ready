/**
 * Cartes facultatives de l'accueil : celles que l'on peut masquer (« Personnaliser
 * l'accueil »). La séance du jour, la forme du jour, le programme, la semaine et les
 * raccourcis restent toujours affichés : c'est le cœur de l'accueil.
 *
 * La préférence est propre à l'appareil (localStorage, comme le mode Simple / Avancé) :
 * une liste d'ids masqués. Ids inconnus ignorés, ordre de HOME_CARDS conservé ; un id
 * ajouté plus tard est donc visible par défaut. « goals » (Objectifs semaine) n'est plus
 * une carte depuis v9.51.0 : réunie à « Cette semaine », un ancien choix est ignoré.
 */

export type HomeCardId = 'friends' | 'recovery' | 'water' | 'muscles' | 'challenge' | 'strength';

export interface HomeCard {
  readonly id: HomeCardId;
  readonly title: string;
  readonly hint: string;
}

/** Dans l'ordre de l'accueil. */
export const HOME_CARDS: readonly HomeCard[] = [
  { id: 'friends', title: 'Fil des amis', hint: 'Les dernières nouvelles de tes amis' },
  { id: 'recovery', title: 'Récupération', hint: 'Ta routine du jour, en un coup d’œil' },
  { id: 'water', title: 'Eau', hint: 'Un geste par verre bu' },
  { id: 'muscles', title: 'Muscles', hint: 'Récupération ou volume sur 7 jours' },
  { id: 'challenge', title: 'Défi en cours', hint: 'Le défi le plus proche' },
  { id: 'strength', title: 'Objectif de force', hint: 'L’objectif le plus proche' },
];

const KNOWN = new Set<string>(HOME_CARDS.map((c) => c.id));

function ordered(ids: Iterable<string>): HomeCardId[] {
  const set = new Set(ids);
  return HOME_CARDS.filter((c) => set.has(c.id)).map((c) => c.id);
}

/** Lit la valeur stockée (JSON d'ids) ; tout ce qui n'est pas lisible = rien de masqué. */
export function parseHiddenHomeCards(raw: string | null | undefined): HomeCardId[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return ordered(value.filter((v): v is string => typeof v === 'string' && KNOWN.has(v)));
  } catch {
    return [];
  }
}

/** Masque la carte si elle est visible, l'affiche sinon. Id inconnu : liste inchangée. */
export function toggleHiddenHomeCard(
  hidden: readonly HomeCardId[],
  id: HomeCardId | string,
): HomeCardId[] {
  if (!KNOWN.has(id)) return ordered(hidden);
  const set = new Set<string>(hidden);
  if (set.has(id)) set.delete(id);
  else set.add(id);
  return ordered(set);
}

/** Valeur de l'attribut `data-home-hide` de <html> (ids séparés par des espaces). */
export function hiddenHomeCardsAttr(hidden: readonly HomeCardId[]): string {
  return ordered(hidden).join(' ');
}

/** « Toutes les cartes affichées » / « 2 cartes masquées ». */
export function hiddenHomeCardsLabel(hidden: readonly HomeCardId[]): string {
  const n = ordered(hidden).length;
  if (n === 0) return 'Toutes les cartes affichées';
  return n === 1 ? '1 carte masquée' : `${n} cartes masquées`;
}
