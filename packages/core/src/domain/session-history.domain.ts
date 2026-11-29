/**
 * Historique des séances (page Séances) : type de chaque séance (le modèle
 * utilisé), filtres par type avec leur nombre, regroupement par mois ou par
 * modèle. Pur, zéro I/O.
 *
 * Type d'une séance :
 *  - lancée depuis un modèle toujours présent → ce modèle (`t:<id>`), même si
 *    la séance a été renommée ;
 *  - sans modèle (ou modèle supprimé) mais dont le nom, sans « (reprise) » /
 *    « (copie) », est celui d'un modèle existant → ce modèle (anciennes reprises) ;
 *  - « Séance libre (…) » ou sans nom → « Libre » ;
 *  - sinon son nom (séance générée « Push · Force », import, modèle supprimé).
 *
 * Les listes rendues vont de la plus récente à la plus ancienne (`startedAt`).
 */

export interface HistorySessionLike {
  id: string;
  name: string;
  startedAt: string;
  templateId?: string | undefined;
}

export interface HistoryTemplateLike {
  id: string;
  name: string;
}

/** Type de séance : clé stable et libellé affiché. */
export interface SessionType {
  key: string;
  label: string;
}

/** Filtre « Push A · 24 » : nombre de séances et date de la plus récente. */
export interface TemplateFacet extends SessionType {
  count: number;
  lastAt: string;
}

/** Section de l'historique (un mois, ou un type de séance). */
export interface HistoryGroup<S> extends TemplateFacet {
  sessions: S[];
}

/** Filtre « toutes les séances ». */
export const HISTORY_ALL = 'all';
/** Type des séances libres (sans modèle). */
export const HISTORY_FREE = 'libre';
const FREE_LABEL = 'Libre';

const MONTHS_FR = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

const SUFFIX = /\s*\((?:reprise|copie)\)\s*$/i;

function norm(name: string): string {
  return name.replace(SUFFIX, '').trim().toLocaleLowerCase('fr');
}

/** Index des modèles pour `sessionType` (à construire une fois par liste de modèles). */
export interface TemplateIndex {
  byId: Map<string, string>;
  byName: Map<string, string>;
}

export function templateIndex(templates: readonly HistoryTemplateLike[]): TemplateIndex {
  const byId = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const t of templates) {
    byId.set(t.id, t.name);
    const n = norm(t.name);
    if (n && !byName.has(n)) byName.set(n, t.id);
  }
  return { byId, byName };
}

/** Type (modèle) d'une séance, voir l'en-tête du module. */
export function sessionType(session: HistorySessionLike, index: TemplateIndex): SessionType {
  const tid = session.templateId;
  const byId = tid ? index.byId.get(tid) : undefined;
  if (tid && byId !== undefined) return { key: `t:${tid}`, label: byId };
  const base = session.name.replace(SUFFIX, '').trim();
  const n = base.toLocaleLowerCase('fr');
  const named = index.byName.get(n);
  if (named) return { key: `t:${named}`, label: index.byId.get(named) ?? base };
  if (!n || n.startsWith('séance libre')) return { key: HISTORY_FREE, label: FREE_LABEL };
  return { key: `n:${n}`, label: base };
}

/** Copie triée de la plus récente à la plus ancienne. */
export function newestFirst<S extends HistorySessionLike>(sessions: readonly S[]): S[] {
  return [...sessions].sort((a, b) =>
    a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0,
  );
}

/**
 * Sections par type, en ordre de fréquence (puis du plus récent) ; « Libre » en
 * dernier. Séances de chaque section : de la plus récente à la plus ancienne.
 */
export function groupByTemplate<S extends HistorySessionLike>(
  sessions: readonly S[],
  templates: readonly HistoryTemplateLike[],
): HistoryGroup<S>[] {
  const index = templateIndex(templates);
  const groups = new Map<string, HistoryGroup<S>>();
  for (const s of newestFirst(sessions)) {
    const type = sessionType(s, index);
    const g = groups.get(type.key);
    if (g) {
      g.sessions.push(s);
      g.count++;
    } else {
      groups.set(type.key, { ...type, count: 1, lastAt: s.startedAt, sessions: [s] });
    }
  }
  return [...groups.values()].sort(
    (a, b) =>
      Number(a.key === HISTORY_FREE) - Number(b.key === HISTORY_FREE) ||
      b.count - a.count ||
      (a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0),
  );
}

/** Filtres par type présents dans l'historique (même ordre que `groupByTemplate`). */
export function templateFacets(
  sessions: readonly HistorySessionLike[],
  templates: readonly HistoryTemplateLike[],
): TemplateFacet[] {
  return groupByTemplate(sessions, templates).map(({ key, label, count, lastAt }) => ({
    key,
    label,
    count,
    lastAt,
  }));
}

/** Séances d'un type (`HISTORY_ALL` : toutes), dans l'ordre reçu. */
export function filterByTemplate<S extends HistorySessionLike>(
  sessions: readonly S[],
  templates: readonly HistoryTemplateLike[],
  key: string,
): S[] {
  if (key === HISTORY_ALL) return [...sessions];
  const index = templateIndex(templates);
  return sessions.filter((s) => sessionType(s, index).key === key);
}

/** « 2026-11 » (mois local) d'une date ISO ; '' si invalide. */
function monthKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Sections par mois (« Novembre 2026 »), du plus récent au plus ancien. */
export function groupByMonth<S extends HistorySessionLike>(
  sessions: readonly S[],
): HistoryGroup<S>[] {
  const groups: HistoryGroup<S>[] = [];
  for (const s of newestFirst(sessions)) {
    const key = monthKey(s.startedAt);
    const last = groups.at(-1);
    if (last && last.key === key) {
      last.sessions.push(s);
      last.count++;
      continue;
    }
    const [y, m] = key.split('-');
    const label = key ? `${MONTHS_FR[Number(m) - 1]} ${y}` : 'Date inconnue';
    groups.push({ key: key || 'unknown', label, count: 1, lastAt: s.startedAt, sessions: [s] });
  }
  return groups;
}

/**
 * Les `limit` premières séances des sections (rendu progressif) : sections
 * tronquées, nombre et date de chaque section conservés.
 */
export function takeFromGroups<G extends { sessions: readonly unknown[] }>(
  groups: readonly G[],
  limit: number,
): G[] {
  const out: G[] = [];
  let left = Math.max(0, limit);
  for (const g of groups) {
    if (left <= 0) break;
    out.push(g.sessions.length <= left ? g : { ...g, sessions: g.sessions.slice(0, left) });
    left -= g.sessions.length;
  }
  return out;
}

/** Regroupement de la liste : par mois ou par modèle. */
export type HistoryGrouping = 'date' | 'template';

/** Choix mémorisés sur l'appareil (localStorage). */
export interface HistoryPrefs {
  filter: string;
  group: HistoryGrouping;
}

/** Lit les choix mémorisés ; valeurs absentes ou invalides → toutes les séances, par date. */
export function parseHistoryPrefs(raw: string | null | undefined): HistoryPrefs {
  let v: unknown = null;
  try {
    v = JSON.parse(raw ?? 'null');
  } catch {
    v = null;
  }
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<keyof HistoryPrefs, unknown>>;
  return {
    filter: typeof o.filter === 'string' && o.filter ? o.filter.slice(0, 200) : HISTORY_ALL,
    group: o.group === 'template' ? 'template' : 'date',
  };
}
