/**
 * Recherche dans une liste de noms (exercices, aliments) — logique pure, partagée.
 *
 * Tolère ce qui arrive en tapant au téléphone : casse, accents, pluriel, mots dans le
 * désordre, petits mots (« de », « à la »), et une faute de frappe si rien ne correspond
 * exactement (« haltere » / « altères », « avocta »).
 */

/** Texte comparable : minuscules, sans accents, œ/æ dépliés, ponctuation en espaces. */
export function foldText(s: string): string {
  return s
    .toLocaleLowerCase('fr-FR')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim();
}

/** Textes d'un catalogue déjà repliés : la même liste est relue à chaque lettre tapée. */
const folded = new Map<string, string>();
function foldOnce(s: string): string {
  let f = folded.get(s);
  if (f === undefined) folded.set(s, (f = foldText(s)));
  return f;
}

const SMALL_WORDS = new Set(
  'a au aux avec d de des du en et l la le les ou par pour sans sur un une'.split(' '),
);

/** Mots utiles de la recherche ; pluriel retiré (« haltères » trouve « haltère »). */
function searchTerms(q: string): string[] {
  const all = q.split(' ');
  const useful = all.filter((w) => !SMALL_WORDS.has(w));
  return (useful.length > 0 ? useful : all).map((w) => (w.length > 3 ? w.replace(/[sx]$/, '') : w));
}

/** Vrai si `a` devient un début de `b` avec au plus `max` fautes (lettre en trop, oubliée, changée, inversée). */
function closeTo(a: string, b: string, max: number): boolean {
  if (a[0] !== b[0] && a[0] !== b[1] && a[1] !== b[0]) return false;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let d = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d = Math.min(d, before[j - 2]! + 1);
      row.push(d);
    }
    before = prev;
    prev = row;
  }
  // Le mot peut être en cours de frappe : on compare aussi aux débuts de `b`.
  return prev.slice(Math.max(1, a.length - max)).some((d) => d <= max);
}

export interface SearchEntry {
  name: string;
  /** Autres façons de le nommer, jamais affichées. */
  extra?: readonly string[];
}

/** 0 : début du nom ; puis mot du nom, morceau du nom, autre nom ; null : pas trouvé. */
function rankOf(q: string, terms: readonly string[], entry: SearchEntry, fuzzy: boolean) {
  const name = foldOnce(entry.name);
  const extra = foldOnce((entry.extra ?? []).join(' '));
  let rank = 0;
  for (const t of terms) {
    const start = ` ${t}`;
    if (` ${name}`.includes(start)) continue;
    // Un nombre commence un mot : « 5% » n'est pas dans « 15% ».
    const part = /^\d/.test(t) ? start : t;
    if (name.includes(part)) rank += 1;
    else if (` ${extra}`.includes(part)) rank += 2;
    else if (
      fuzzy &&
      t.length > 3 &&
      `${name} ${extra}`.split(' ').some((w) => w.length > 3 && closeTo(t, w, t.length > 7 ? 2 : 1))
    )
      rank += 4;
    else return null;
  }
  // « pommes » est la pomme, avant les pommes de terre.
  if (name.replace(/s$/, '') === q.replace(/s$/, '')) return -1;
  return name.startsWith(q) ? 0 : rank + 1;
}

/**
 * Éléments qui contiennent TOUS les mots cherchés, les plus proches du nom d'abord, l'ordre
 * de la liste départageant les ex æquo. Les fautes de frappe ne comptent que si rien ne
 * correspond exactement.
 */
export function searchByText<T>(
  list: readonly T[],
  query: string,
  entryOf: (item: T) => SearchEntry,
  typos = true,
): T[] {
  const q = foldText(query);
  if (!q) return [...list];
  const terms = searchTerms(q);
  const run = (fuzzy: boolean): T[] => {
    const found: Array<{ item: T; rank: number }> = [];
    for (const item of list) {
      const rank = rankOf(q, terms, entryOf(item), fuzzy);
      if (rank !== null) found.push({ item, rank });
    }
    return found.sort((a, b) => a.rank - b.rank).map((f) => f.item);
  };
  const exact = run(false);
  // Pas de faute possible dans un mot de moins de quatre lettres.
  return exact.length > 0 || !typos || !terms.some((t) => t.length > 3) ? exact : run(true);
}
