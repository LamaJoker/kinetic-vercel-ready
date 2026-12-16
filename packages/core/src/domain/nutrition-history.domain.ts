/**
 * Nutrition — historique des journaux et croisement avec le poids corporel.
 *
 * - `dayIntake` : totaux d'un journal quotidien (kcal, P/G/L), tel que stocké sous
 *   `kinetic:nutrition:log:AAAA-MM-JJ` (aucune réécriture : lecture seule).
 * - `nutritionRange` / `summarizeIntakes` : période 7 j / 30 j / 90 j / tout, moyennes
 *   calculées sur les SEULS jours renseignés (un jour sans aliment n'est pas un jour à 0 kcal).
 * - `kcalBuckets` : calories par jour ou par semaine (moyenne des jours renseignés),
 *   pour le graphique commun avec le poids.
 * - `weightTrend` : tendance lissée du poids (moyenne mobile exponentielle pondérée
 *   par l'écart en jours entre deux pesées, façon « Hacker's Diet »).
 * - `estimateMaintenance` : maintenance « adaptative » = apport moyen − variation de
 *   poids × 7 700 kcal/kg, seulement si les données suffisent ; sinon la liste
 *   précise de ce qui manque.
 *
 * Pur — aucune I/O. Dates : jours locaux « AAAA-MM-JJ ».
 */

import {
  sanitizePortion,
  sumMacros,
  type FoodPortion,
  type Macros,
} from './nutrition-library.domain.js';
import { weightSlopePerDay, type WeightPoint } from './body-trend.domain.js';

// Tendance du poids : partagée avec la page Poids (body-trend), même API qu'avant ici.
export {
  weightSlopePerDay,
  weightTrend,
  type TrendPoint,
  type WeightPoint,
} from './body-trend.domain.js';

/** Énergie d'un kilo de poids corporel (approximation standard des TDEE adaptatifs). */
export const KCAL_PER_KG = 7700;

/** Seuils de l'estimation de maintenance. */
export const MAINTENANCE_RULES = {
  /** Jours entre le premier et le dernier jour renseigné (inclus). */
  minDays: 14,
  /** Part de jours renseignés dans cette fenêtre. */
  minCoverage: 0.7,
  /**
   * Pesées dans la fenêtre : du premier jour renseigné au lendemain du dernier (la pesée
   * du matin reflète les apports de la veille).
   */
  minWeighIns: 2,
  /** Jours entre la première et la dernière de ces pesées. */
  minWeighSpanDays: 10,
} as const;

export type NutritionPeriod = 7 | 30 | 90 | 'all';

export const NUTRITION_PERIODS: ReadonlyArray<{ value: NutritionPeriod; label: string }> = [
  { value: 7, label: '7 j' },
  { value: 30, label: '30 j' },
  { value: 90, label: '90 j' },
  { value: 'all', label: 'Tout' },
];

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

function isoFromDayNumber(n: number): string {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** Jour valide « AAAA-MM-JJ » (date réelle). */
export function isIsoDay(value: unknown): value is string {
  return (
    typeof value === 'string' && DAY_RE.test(value) && isoFromDayNumber(dayNumber(value)) === value
  );
}

/** Nombre de jours de `from` à `to` (0 le même jour, négatif si `to` est avant). */
export function daySpan(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/** Jour décalé de `days` jours. */
export function shiftDay(iso: string, days: number): string {
  return isoFromDayNumber(dayNumber(iso) + days);
}

/**
 * Dates des journaux présents parmi des clés de stockage (`prefix` = clé d'un journal
 * sans sa date), triées de la plus ancienne à la plus récente. Avec `until` (aujourd'hui),
 * les jours suivants — repas prévus à l'avance — sont écartés : ils ne comptent pas
 * tant qu'ils ne sont pas arrivés.
 */
export function nutritionLogDates(
  keys: readonly string[],
  prefix: string,
  until?: string,
): string[] {
  const dates = new Set<string>();
  for (const k of keys) {
    if (!k.startsWith(prefix)) continue;
    const date = k.slice(prefix.length);
    if (isIsoDay(date) && (until === undefined || date <= until)) dates.add(date);
  }
  return [...dates].sort();
}

/** Un aliment du journal, lu tel quel (repas, nom, quantité, kcal). */
export interface IntakeItem {
  name: string;
  grams: number;
  kcal: number;
}

export interface IntakeMeal {
  mealName: string;
  kcal: number;
  proteinG: number;
  items: IntakeItem[];
}

/**
 * Totaux d'un jour. `logged` : au moins un aliment à plus de 0 kcal, et jour non marqué
 * « impossible à noter » (`unloggable`, voir `withUnloggable`).
 */
export interface DayIntake extends Macros {
  date: string;
  logged: boolean;
  meals: IntakeMeal[];
  /** Marqué « impossible à noter » (repas à l'extérieur…) : hors moyennes. */
  unloggable?: boolean;
}

/** Totaux d'un journal stocké (forme MealLog[], données invalides ignorées). */
export function dayIntake(date: string, raw: unknown): DayIntake {
  const meals: IntakeMeal[] = [];
  const all: FoodPortion[] = [];
  for (const m of Array.isArray(raw) ? raw : []) {
    if (!m || typeof m !== 'object') continue;
    const meal = m as { mealName?: unknown; items?: unknown };
    const items = (Array.isArray(meal.items) ? meal.items : [])
      .map(sanitizePortion)
      .filter((p): p is FoodPortion => p !== null);
    if (items.length === 0) continue;
    all.push(...items);
    const mealName = typeof meal.mealName === 'string' && meal.mealName ? meal.mealName : 'Repas';
    const t = sumMacros(items);
    const view: IntakeMeal = {
      mealName,
      kcal: t.kcal,
      proteinG: t.proteinG,
      items: items.map((p) => ({
        name: p.food.name,
        grams: Math.round(p.grams),
        kcal: sumMacros([p]).kcal,
      })),
    };
    // Deux entrées du même repas (synchro) : réunies.
    const same = meals.find((x) => x.mealName === mealName);
    if (same) {
      same.items.push(...view.items);
      same.kcal += view.kcal;
      same.proteinG = Math.round((same.proteinG + view.proteinG) * 10) / 10;
    } else meals.push(view);
  }
  const total = sumMacros(all);
  return { date, ...total, logged: total.kcal > 0, meals };
}

// ─── Jours « impossibles à noter » ───────────────────────────────────────────
//
// Stockés sous `kinetic:nutrition:unloggable` : `{ "AAAA-MM-JJ": { off, at } }`. `off`
// faux = marque retirée (gardée pour la synchro : la plus récente, `at`, gagne). Un jour
// marqué garde ses aliments, mais n'entre plus dans les moyennes, l'estimation de la
// maintenance ni le coach : seule une partie de ce qui a été mangé y est notée.

export interface UnloggableMark {
  off: boolean;
  /** ISO 8601 de la dernière décision. */
  at: string;
}

export type UnloggableDays = Record<string, UnloggableMark>;

/** Marques valides (jours AAAA-MM-JJ, `off` booléen, `at` texte). */
export function sanitizeUnloggableDays(raw: unknown): UnloggableDays {
  const out: UnloggableDays = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [day, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!isIsoDay(day) || !v || typeof v !== 'object') continue;
    const m = v as { off?: unknown; at?: unknown };
    if (typeof m.off !== 'boolean' || typeof m.at !== 'string') continue;
    out[day] = { off: m.off, at: m.at };
  }
  return out;
}

/** Jours actuellement marqués « impossible à noter ». */
export function unloggableDates(raw: unknown): Set<string> {
  const marks = sanitizeUnloggableDays(raw);
  return new Set(Object.keys(marks).filter((d) => marks[d]!.off));
}

/** Marque (ou démarque) un jour ; renvoie une nouvelle table. */
export function markUnloggable(
  raw: unknown,
  day: string,
  off: boolean,
  at: string,
): UnloggableDays {
  const marks = sanitizeUnloggableDays(raw);
  if (!isIsoDay(day)) return marks;
  return { ...marks, [day]: { off, at } };
}

/** Jours marqués : `logged` faux, `unloggable` vrai (aliments gardés pour l'affichage). */
export function withUnloggable(
  intakes: readonly DayIntake[],
  dates: ReadonlySet<string>,
): DayIntake[] {
  if (dates.size === 0) return [...intakes];
  return intakes.map((d) => (dates.has(d.date) ? { ...d, logged: false, unloggable: true } : d));
}

/** Nombre de jours marqués dans une période. */
export function unloggableInRange(dates: ReadonlySet<string>, range: NutritionRange): number {
  let n = 0;
  for (const d of dates) if (d >= range.from && d <= range.to) n++;
  return n;
}

export interface NutritionRange {
  from: string;
  to: string;
  /** Jours de la période (inclus). */
  days: number;
}

/**
 * Période des moyennes : les `period` derniers jours COMPLETS, donc jusqu'à hier inclus —
 * la journée en cours, pas finie, fausserait moyennes, barres et écarts à l'objectif
 * (elle est montrée à part, « en cours »). « Tout » commence au premier journal ; si ce
 * premier journal est aujourd'hui, la période est vide (`days` 0, `from` après `to`).
 */
export function nutritionRange(
  period: NutritionPeriod,
  today: string,
  firstLogDate: string | null,
): NutritionRange {
  const to = shiftDay(today, -1);
  let from: string;
  if (period === 'all') {
    from = firstLogDate && firstLogDate < today ? firstLogDate : today;
  } else {
    from = shiftDay(today, -period);
  }
  return { from, to, days: Math.max(0, daySpan(from, to) + 1) };
}

/** Écart d'une valeur à son objectif : ±10 % = dans la cible. */
export type TargetStatus = 'under' | 'ok' | 'over' | 'none';

export function targetStatus(
  value: number,
  target: number | null | undefined,
  tolerance = 0.1,
): TargetStatus {
  if (!target || !(target > 0) || !Number.isFinite(value)) return 'none';
  if (value < target * (1 - tolerance)) return 'under';
  if (value > target * (1 + tolerance)) return 'over';
  return 'ok';
}

export interface IntakeSummary extends NutritionRange {
  /** Jours renseignés de la période, du plus récent au plus ancien. */
  logged: DayIntake[];
  loggedDays: number;
  /** Moyennes sur les jours renseignés (null s'il n'y en a aucun). */
  average: Macros | null;
}

/** Jours renseignés d'une période et leurs moyennes. */
export function summarizeIntakes(
  intakes: readonly DayIntake[],
  range: NutritionRange,
): IntakeSummary {
  const logged = intakes
    .filter((d) => d.logged && d.date >= range.from && d.date <= range.to)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const n = logged.length;
  const avg = (k: keyof Macros) => logged.reduce((s, d) => s + d[k], 0) / n;
  return {
    ...range,
    logged,
    loggedDays: n,
    average: n
      ? {
          kcal: Math.round(avg('kcal')),
          proteinG: Math.round(avg('proteinG')),
          carbsG: Math.round(avg('carbsG')),
          fatG: Math.round(avg('fatG')),
        }
      : null,
  };
}

export interface KcalBucket {
  /** Premier et dernier jour du groupe (inclus). */
  from: string;
  to: string;
  /** Moyenne des jours renseignés du groupe, null s'il n'y en a aucun. */
  kcal: number | null;
  loggedDays: number;
}

/**
 * Calories par jour (`size` 1) ou par groupe de 7 jours (`size` 7, le dernier groupe
 * finit le dernier jour de la période), dans l'ordre chronologique.
 */
export function kcalBuckets(
  intakes: readonly DayIntake[],
  range: NutritionRange,
  size: 1 | 7,
): KcalBucket[] {
  const byDate = new Map(intakes.filter((d) => d.logged).map((d) => [d.date, d.kcal]));
  const out: KcalBucket[] = [];
  for (let end = range.to; end >= range.from; end = shiftDay(end, -size)) {
    const start = shiftDay(end, -(size - 1)) < range.from ? range.from : shiftDay(end, -(size - 1));
    let sum = 0;
    let n = 0;
    for (let d = start; d <= end; d = shiftDay(d, 1)) {
      const k = byDate.get(d);
      if (k !== undefined) {
        sum += k;
        n++;
      }
    }
    out.push({ from: start, to: end, kcal: n ? Math.round(sum / n) : null, loggedDays: n });
  }
  return out.reverse();
}

/** Pesées valides (une par jour, la dernière lue l'emporte), triées par date. */
export function weightPoints(raw: unknown): WeightPoint[] {
  const byDate = new Map<string, number>();
  for (const e of Array.isArray(raw) ? raw : []) {
    if (!e || typeof e !== 'object') continue;
    const { date, weight } = e as { date?: unknown; weight?: unknown };
    const day = typeof date === 'string' ? date.slice(0, 10) : '';
    if (!isIsoDay(day) || typeof weight !== 'number' || !Number.isFinite(weight) || weight <= 0)
      continue;
    byDate.set(day, weight);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, weight]) => ({ date, weight }));
}

/** Arrondi à 50 kcal près. */
export function roundTo50(kcal: number): number {
  return Math.round(kcal / 50) * 50;
}

export interface MaintenanceFacts {
  /** Fenêtre : du premier au dernier jour renseigné de la période. */
  from: string | null;
  to: string | null;
  days: number;
  loggedDays: number;
  weighIns: number;
  weighSpanDays: number;
}

export type MaintenanceEstimate =
  | (MaintenanceFacts & {
      ok: true;
      weeks: number;
      avgKcal: number;
      /**
       * Variation du poids, kg par semaine (signée) : pente de la droite des moindres
       * carrés des pesées de la fenêtre (tendance linéaire, moins sensible qu'un écart
       * entre deux tendances lissées au retard de la moyenne mobile).
       */
      kgPerWeek: number;
      /** Arrondie à 50 kcal. */
      maintenanceKcal: number;
      /** Hors de 1 200–5 000 kcal : journées probablement incomplètes. */
      plausible: boolean;
    })
  | (MaintenanceFacts & {
      ok: false;
      /** Ce qui manque, une phrase par condition non remplie. */
      missing: string[];
    });

function pctText(r: number): string {
  return `${Math.round(r * 100)} %`;
}

/**
 * Maintenance estimée sur la période : apport moyen des jours renseignés moins la
 * variation de poids (pente des moindres carrés des pesées × 7 700 kcal/kg). Fenêtre
 * des apports : du premier au dernier jour renseigné de la période, sans la journée en
 * cours (`today`) ; fenêtre des pesées : la même, prolongée au lendemain du dernier jour.
 */
export function estimateMaintenance(input: {
  intakes: readonly DayIntake[];
  weights: readonly WeightPoint[];
  range: NutritionRange;
  /** Journée en cours (pas finie) : ses apports ne comptent pas. */
  today?: string;
  /** Période choisie : avec « Tout », aucune autre période n'aiderait. */
  period?: NutritionPeriod;
}): MaintenanceEstimate {
  const R = MAINTENANCE_RULES;
  const today = input.today;
  const logged = input.intakes
    .filter(
      (d) =>
        d.logged &&
        d.date >= input.range.from &&
        d.date <= input.range.to &&
        (today === undefined || d.date < today),
    )
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const from = logged[0]?.date ?? null;
  const to = logged.at(-1)?.date ?? null;
  const days = from && to ? daySpan(from, to) + 1 : 0;
  const weighEnd = to ? shiftDay(to, 1) : null;
  const weighs =
    from && weighEnd ? input.weights.filter((w) => w.date >= from && w.date <= weighEnd) : [];
  const weighSpanDays = weighs.length >= 2 ? daySpan(weighs[0]!.date, weighs.at(-1)!.date) : 0;
  const facts: MaintenanceFacts = {
    from,
    to,
    days,
    loggedDays: logged.length,
    weighIns: weighs.length,
    weighSpanDays,
  };

  const missing: string[] = [];
  if (input.range.days < R.minDays && input.period !== 'all') {
    missing.push(
      `La période de ${input.range.days} jours est trop courte : choisis 30 j, 90 j ou Tout (${R.minDays} jours minimum).`,
    );
  } else if (days < R.minDays) {
    missing.push(
      `Il faut au moins ${R.minDays} jours entre le premier et le dernier jour renseigné (actuellement ${days}).`,
    );
  }
  const coverage = days > 0 ? logged.length / days : 0;
  if (days > 0 && coverage < R.minCoverage) {
    missing.push(
      `Il faut au moins ${pctText(R.minCoverage)} de jours renseignés (actuellement ${pctText(coverage)} : ${logged.length} sur ${days}).`,
    );
  }
  if (weighs.length < R.minWeighIns) {
    missing.push(
      `Il faut au moins ${R.minWeighIns} pesées entre le premier jour renseigné et le lendemain du dernier (actuellement ${weighs.length}).`,
    );
  } else if (weighSpanDays < R.minWeighSpanDays) {
    missing.push(
      `Entre le premier jour renseigné et le lendemain du dernier, tes pesées doivent couvrir au moins ${R.minWeighSpanDays} jours (actuellement ${weighSpanDays}).`,
    );
  }
  const slope = weightSlopePerDay(weighs);
  if (missing.length > 0 || slope === null || days === 0) {
    if (missing.length === 0) missing.push('Pas assez de données.');
    return { ...facts, ok: false, missing };
  }

  const avgKcal = logged.reduce((s, d) => s + d.kcal, 0) / logged.length;
  const maintenance = avgKcal - slope * KCAL_PER_KG;
  return {
    ...facts,
    ok: true,
    weeks: Math.max(2, Math.round(days / 7)),
    avgKcal: Math.round(avgKcal),
    kgPerWeek: Math.round(slope * 7 * 100) / 100,
    maintenanceKcal: roundTo50(maintenance),
    plausible: maintenance >= 1200 && maintenance <= 5000,
  };
}

/** « 2 450 » (espace fine insécable comme séparateur de milliers). */
export function formatKcal(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function kgText(n: number): string {
  return Math.abs(n).toFixed(2).replace('.', ',');
}

/** Phrase de l'estimation (`ok` uniquement). */
export function maintenanceSentence(e: Extract<MaintenanceEstimate, { ok: true }>): string {
  const change =
    Math.abs(e.kgPerWeek) < 0.05
      ? 'ton poids est resté stable'
      : `tu as ${e.kgPerWeek > 0 ? 'pris' : 'perdu'} ${kgText(e.kgPerWeek)} kg/sem`;
  return `Sur ${e.weeks} semaines, à ${formatKcal(e.avgKcal)} kcal/j en moyenne, ${change} : ta maintenance est d'environ ${formatKcal(e.maintenanceKcal)} kcal.`;
}

/**
 * Comparaison avec l'objectif actuel, en une phrase (vide sans objectif). L'écart est
 * arrondi à 50 kcal comme la maintenance : une estimation ne se lit pas au kcal près.
 */
export function maintenanceTargetSentence(
  maintenanceKcal: number,
  targetKcal: number | null | undefined,
): string {
  if (!targetKcal || !(targetKcal > 0)) return '';
  const diff = roundTo50(targetKcal - maintenanceKcal);
  const t = formatKcal(targetKcal);
  if (Math.abs(diff) < 100)
    return `Ton objectif actuel (${t} kcal) est proche de cette maintenance.`;
  return `Ton objectif actuel (${t} kcal) est d'environ ${formatKcal(Math.abs(diff))} kcal ${diff > 0 ? 'au-dessus' : 'en dessous'} de cette maintenance.`;
}
