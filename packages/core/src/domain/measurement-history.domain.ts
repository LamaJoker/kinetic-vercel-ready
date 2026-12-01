/**
 * Mensurations — historique détaillé (page Mensurations).
 *
 * - `measurementTimeline` : chaque date de mesure, de la plus récente à la plus
 *   ancienne, avec TOUTES ses valeurs et, pour chacune, l'écart avec la mesure
 *   précédente de la même zone (une zone absente d'une date n'interrompt pas la
 *   comparaison : on remonte à la dernière date où elle a été mesurée).
 * - `metricHistory` : toutes les valeurs datées d'une seule zone, de la plus
 *   récente à la plus ancienne, avec l'écart avec la précédente et depuis la première.
 * - `sameDayByDate` : la pesée (poids, masse grasse saisie) du même jour.
 * - `historyWindow` : les N plus récentes puis « Tout afficher (reste) ».
 *
 * Ne lit que des champs numériques valides (> 0, finis) : les données existantes
 * restent valides telles quelles, rien n'est réécrit. Pur — aucune dépendance, aucun I/O.
 */

/** Entrée de mensurations telle que stockée (zones optionnelles, en cm). */
export interface MeasurementRecord {
  id: string;
  /** Jour local AAAA-MM-JJ (ou ISO complet : seuls les 10 premiers caractères comptent). */
  date: string;
  note?: string | null;
}

/** Une valeur d'une date, avec l'écart avec la mesure précédente de la même zone. */
export interface MeasurementValue<K extends string = string> {
  key: K;
  value: number;
  /** Écart (cm) avec la mesure précédente de cette zone ; `null` si c'est la première. */
  delta: number | null;
  /** Jour (AAAA-MM-JJ) de cette mesure précédente ; `null` si c'est la première. */
  prevDate: string | null;
}

/** Une date de l'historique, dépliable : toutes ses valeurs dans l'ordre demandé. */
export interface MeasurementDay<K extends string = string, E = MeasurementRecord> {
  id: string;
  date: string;
  note: string;
  values: Array<MeasurementValue<K>>;
  /** L'entrée stockée (Modifier / Supprimer). */
  entry: E;
}

/** Une valeur datée d'une zone (historique d'une mesure). */
export interface MetricHistoryRow {
  id: string;
  date: string;
  value: number;
  /** Écart avec la valeur précédente ; `null` pour la toute première. */
  delta: number | null;
  /** Écart depuis la première valeur ; `null` pour la toute première. */
  sinceFirst: number | null;
}

/** Pesée du même jour (page Poids), si présente. */
export interface SameDayWeight {
  weight: number | null;
  bodyFatPct: number | null;
}

/** Écart arrondi au dixième (évite 0.30000000000000004). */
function round1(v: number): number {
  const r = Math.round(v * 10) / 10;
  return r === 0 ? 0 : r;
}

function numberAt(entry: object, key: string): number | null {
  const v = (entry as Record<string, unknown>)[key];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

function dayOf(date: string): string {
  return typeof date === 'string' ? date.slice(0, 10) : '';
}

/** Copie triée par date croissante (stable : l'ordre d'origine départage un même jour). */
function chronological<E extends MeasurementRecord>(entries: readonly E[]): E[] {
  return entries
    .map((e, i) => ({ e, i }))
    .sort((a, b) => dayOf(a.e.date).localeCompare(dayOf(b.e.date)) || a.i - b.i)
    .map((x) => x.e);
}

/**
 * Historique par date, de la plus récente à la plus ancienne. `keys` fixe l'ordre
 * d'affichage des zones (celles absentes d'une date sont omises).
 */
export function measurementTimeline<K extends string, E extends MeasurementRecord>(
  entries: readonly E[],
  keys: readonly K[],
): Array<MeasurementDay<K, E>> {
  const last = new Map<K, { value: number; date: string }>();
  const days: Array<MeasurementDay<K, E>> = [];
  for (const e of chronological(entries)) {
    const date = dayOf(e.date);
    const values: Array<MeasurementValue<K>> = [];
    for (const key of keys) {
      const value = numberAt(e, key);
      if (value === null) continue;
      const prev = last.get(key);
      values.push({
        key,
        value,
        delta: prev ? round1(value - prev.value) : null,
        prevDate: prev ? prev.date : null,
      });
      last.set(key, { value, date });
    }
    const note = typeof e.note === 'string' ? e.note.trim() : '';
    days.push({ id: e.id, date, note, values, entry: e });
  }
  return days.reverse();
}

/** Toutes les valeurs d'une zone, de la plus récente à la plus ancienne. */
export function metricHistory(
  entries: readonly MeasurementRecord[],
  key: string,
): MetricHistoryRow[] {
  const rows: MetricHistoryRow[] = [];
  let first: number | null = null;
  let prev: number | null = null;
  for (const e of chronological(entries)) {
    const value = numberAt(e, key);
    if (value === null) continue;
    rows.push({
      id: e.id,
      date: dayOf(e.date),
      value,
      delta: prev === null ? null : round1(value - prev),
      sinceFirst: first === null ? null : round1(value - first),
    });
    if (first === null) first = value;
    prev = value;
  }
  return rows.reverse();
}

/**
 * Pesées indexées par jour : poids et masse grasse saisie. La dernière pesée valide
 * du jour l'emporte entière (jamais le poids de l'une avec la masse grasse d'une
 * autre). Les valeurs invalides sont ignorées ; une pesée sans aucune valeur aussi.
 */
export function sameDayByDate(
  weights: ReadonlyArray<{ date: string; weight?: unknown; bodyFatPct?: unknown }>,
): Record<string, SameDayWeight> {
  const out: Record<string, SameDayWeight> = {};
  for (const w of weights) {
    if (!w || typeof w.date !== 'string') continue;
    const weight = numberAt(w, 'weight');
    const bodyFatPct = numberAt(w, 'bodyFatPct');
    if (weight === null && bodyFatPct === null) continue;
    out[dayOf(w.date)] = { weight, bodyFatPct };
  }
  return out;
}

/** Les `limit` premiers éléments (ou tous), et combien restent masqués. */
export function historyWindow<T>(
  items: readonly T[],
  limit: number,
  showAll: boolean,
): { items: T[]; hidden: number } {
  if (showAll || items.length <= limit) return { items: items.slice(), hidden: 0 };
  return { items: items.slice(0, Math.max(0, limit)), hidden: items.length - Math.max(0, limit) };
}
