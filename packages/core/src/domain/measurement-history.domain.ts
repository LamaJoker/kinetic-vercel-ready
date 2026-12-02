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
 * - `measurementDue` : dernière mesure, jours écoulés, rappel dû (toutes les 2 ou 4 semaines).
 * - `compareMeasurements` / `defaultMeasurementPair` : comparer deux dates, zone par zone.
 * - `stepMeasurement` : boutons − / + de la saisie (0,5 cm, depuis la dernière valeur).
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

// ── Rappel et comparaison ────────────────────────────────────

/** Jours entiers entre deux jours « AAAA-MM-JJ » (b − a), sans effet d'heure d'été. */
function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

function isDay(day: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(`${day}T00:00:00Z`));
}

/** Jours distincts des mesures (≤ aujourd'hui si `todayIso` est donné), du plus ancien au plus récent. */
function measuredDays(entries: readonly MeasurementRecord[], todayIso?: string): string[] {
  const days = new Set<string>();
  for (const e of entries) {
    const day = e ? dayOf(e.date) : '';
    if (isDay(day) && (!todayIso || day <= todayIso)) days.add(day);
  }
  return [...days].sort();
}

/** Où en est le rappel de mesure : dernière date, jours écoulés, mesure attendue ou non. */
export interface MeasurementDue {
  /** Dernier jour mesuré (≤ aujourd'hui) ; `null` si jamais mesuré. */
  lastDate: string | null;
  /** Jours depuis cette mesure ; `null` si jamais mesuré. */
  daysSince: number | null;
  /** Vrai s'il est temps de se mesurer (jamais mesuré, ou intervalle atteint). */
  due: boolean;
}

/**
 * Rappel de mesure : `due` dès que `intervalDays` jours se sont écoulés depuis la
 * dernière mesure (14 j : dû le 14e jour, pas le 13e). Jamais mesuré : dû.
 * Les dates futures sont ignorées.
 */
export function measurementDue(
  entries: readonly MeasurementRecord[],
  todayIso: string,
  intervalDays: number,
): MeasurementDue {
  const today = dayOf(todayIso);
  const lastDate = measuredDays(entries, today).at(-1) ?? null;
  if (lastDate === null) return { lastDate: null, daysSince: null, due: true };
  const daysSince = dayDiff(lastDate, today);
  return { lastDate, daysSince, due: daysSince >= Math.max(1, intervalDays) };
}

/** Une zone comparée entre deux dates (cm). */
export interface MeasurementComparison<K extends string = string> {
  key: K;
  from: number;
  to: number;
  /** `to − from`, arrondi au dixième. */
  delta: number;
}

/** Valeurs d'un jour (plusieurs entrées le même jour : la dernière valeur valide l'emporte). */
function valuesOn<K extends string>(
  entries: readonly MeasurementRecord[],
  day: string,
  keys: readonly K[],
): Map<K, number> {
  const out = new Map<K, number>();
  for (const e of chronological(entries)) {
    if (dayOf(e.date) !== day) continue;
    for (const key of keys) {
      const v = numberAt(e, key);
      if (v !== null) out.set(key, v);
    }
  }
  return out;
}

/**
 * Compare deux dates de mesure, zone par zone (ordre de `keys`). Les zones absentes
 * de l'une des deux dates sont ignorées. Toujours de la plus ancienne à la plus
 * récente : deux dates données à l'envers sont remises dans l'ordre.
 */
export function compareMeasurements<K extends string>(
  entries: readonly MeasurementRecord[],
  fromDate: string,
  toDate: string,
  keys: readonly K[],
): Array<MeasurementComparison<K>> {
  let a = dayOf(fromDate);
  let b = dayOf(toDate);
  if (a > b) [a, b] = [b, a];
  const before = valuesOn(entries, a, keys);
  const after = valuesOn(entries, b, keys);
  const rows: Array<MeasurementComparison<K>> = [];
  for (const key of keys) {
    const from = before.get(key);
    const to = after.get(key);
    if (from === undefined || to === undefined) continue;
    rows.push({ key, from: round1(from), to: round1(to), delta: round1(to - from) });
  }
  return rows;
}

/**
 * Paire de dates comparées par défaut : la dernière mesure, et celle la plus proche
 * de `daysAgo` jours avant aujourd'hui (à égalité, la plus ancienne ; à défaut, la
 * première). `null` avec moins de 2 dates mesurées.
 */
export function defaultMeasurementPair(
  entries: readonly MeasurementRecord[],
  todayIso: string,
  daysAgo = 30,
): { fromDate: string; toDate: string } | null {
  const today = dayOf(todayIso);
  const days = measuredDays(entries, today);
  if (days.length < 2) return null;
  const toDate = days.at(-1)!;
  let fromDate = days[0]!;
  let best = Number.POSITIVE_INFINITY;
  for (const day of days.slice(0, -1)) {
    const gap = Math.abs(dayDiff(day, today) - daysAgo);
    if (gap < best) {
      best = gap;
      fromDate = day;
    }
  }
  return { fromDate, toDate };
}

/** Pas des boutons − / + de la saisie des mensurations (cm). */
export const MEASUREMENT_STEP_CM = 0.5;

/**
 * Lecture d'un champ de saisie (nombre, « 84,6 », « 84.6 », vide…) : la valeur en cm si
 * elle est lisible et > 0, sinon `null`.
 */
export function readMeasurementInput(current: unknown): number | null {
  let cur = Number.NaN;
  if (typeof current === 'number') cur = current;
  else if (typeof current === 'string') {
    const text = current.trim().replace(/\s/g, '').replace(',', '.');
    if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(text)) cur = Number(text);
  }
  return Number.isFinite(cur) && cur > 0 ? cur : null;
}

/**
 * Valeur d'un tour après un appui sur − / + (`dir` = ±1) : 0,5 cm de plus ou de moins,
 * arrondi au dixième. Le champ peut contenir un nombre, une chaîne vide ou une saisie
 * à la française (« 84,6 ») ; vide ou illisible → on part de la dernière valeur de la
 * zone (`lastCm`), sinon de 0. Résultat ≤ 0 → `null` (champ vidé).
 */
export function stepMeasurement(
  current: unknown,
  dir: number,
  lastCm: number | null,
): number | null {
  const base = readMeasurementInput(current) ?? lastCm ?? 0;
  const next = round1(base + dir * MEASUREMENT_STEP_CM);
  return next > 0 ? next : null;
}
