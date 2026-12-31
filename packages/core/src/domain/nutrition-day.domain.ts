/**
 * Nutrition — jour affiché par la page Nutrition : noter après coup (hier, la semaine
 * dernière) ou préparer ses repas à l'avance (jours à venir).
 *
 * - `nutritionDayBounds` : jours accessibles, d'environ un an en arrière à 14 jours en avant ;
 * - `nutritionDayFrom` : jour demandé (lien `/nutrition?date=…`, sélecteur) ramené dans ces
 *   bornes, aujourd'hui s'il n'est pas valide ;
 * - `nutritionDayLabel` / `nutritionDayBanner` : « Hier », « Demain », « lun. 30 nov. » et
 *   le bandeau qui rappelle quel journal on modifie.
 *
 * Un jour à venir est « prévu » : il n'entre dans aucune moyenne ni dans l'historique tant
 * qu'il n'est pas arrivé (voir `nutritionLogDates(…, until)` et `nutritionRange`).
 *
 * Pur — aucune I/O. Dates : jours LOCAUX « AAAA-MM-JJ », la date du jour est passée par
 * l'appelant (jamais calculée en UTC ici).
 */
import { frDate } from './fr-format.domain.js';
import { daySpan, isIsoDay, shiftDay } from './nutrition-history.domain.js';

/** Jours accessibles dans le passé (environ un an). */
export const NUTRITION_PAST_DAYS = 365;
/** Jours accessibles dans le futur (repas prévus). */
export const NUTRITION_FUTURE_DAYS = 14;

export interface NutritionDayBounds {
  min: string;
  max: string;
}

/** Premier et dernier jour accessibles depuis `today`. */
export function nutritionDayBounds(today: string): NutritionDayBounds {
  return {
    min: shiftDay(today, -NUTRITION_PAST_DAYS),
    max: shiftDay(today, NUTRITION_FUTURE_DAYS),
  };
}

/** Le jour est dans les bornes (et valide). */
export function isNutritionDayInRange(day: unknown, today: string): day is string {
  if (!isIsoDay(day)) return false;
  const b = nutritionDayBounds(today);
  return day >= b.min && day <= b.max;
}

/**
 * Jour demandé (lien, sélecteur de date) ramené dans les bornes : aujourd'hui s'il est
 * absent ou invalide, sinon la borne la plus proche s'il la dépasse.
 */
export function nutritionDayFrom(raw: unknown, today: string): string {
  if (!isIsoDay(raw)) return today;
  const b = nutritionDayBounds(today);
  return raw < b.min ? b.min : raw > b.max ? b.max : raw;
}

/** Jour voisin (`step` −1 ou +1) dans les bornes, `null` s'il n'y en a plus. */
export function nutritionDayStep(day: string, step: number, today: string): string | null {
  const next = shiftDay(isIsoDay(day) ? day : today, step);
  return isNutritionDayInRange(next, today) ? next : null;
}

/** Jour à venir : ses repas sont prévus, ils ne comptent pas encore. */
export function isPlannedDay(day: string, today: string): boolean {
  return day > today;
}

/** « lun. 30 nov. » (avec l'année si ce n'est pas celle de `today`). */
export function nutritionShortDate(day: string, today: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return frDate(new Date(y, m - 1, d), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' as const } : {}),
  });
}

/** « Aujourd'hui », « Hier », « Demain », sinon « lun. 30 nov. ». */
export function nutritionDayLabel(day: string, today: string): string {
  if (!isIsoDay(day)) return '';
  const diff = daySpan(today, day);
  if (diff === 0) return "Aujourd'hui";
  if (diff === -1) return 'Hier';
  if (diff === 1) return 'Demain';
  return nutritionShortDate(day, today);
}

/** « d'hier », « de demain », « du lun. 30 nov. » */
function ofDay(day: string, today: string): string {
  const diff = daySpan(today, day);
  if (diff === -1) return "d'hier";
  if (diff === 1) return 'de demain';
  return `du ${nutritionShortDate(day, today)}`;
}

export interface NutritionDayBanner {
  /** « Tu modifies le journal d'hier » ; vide pour aujourd'hui. */
  title: string;
  /** Précision sous le titre (objectifs, repas prévus). */
  note: string;
}

/**
 * Bandeau du jour affiché quand ce n'est pas aujourd'hui. Les objectifs ne sont pas
 * historisés : un jour passé est comparé au plan ACTUEL, et on le dit.
 */
export function nutritionDayBanner(day: string, today: string): NutritionDayBanner {
  if (!isIsoDay(day) || day === today) return { title: '', note: '' };
  if (isPlannedDay(day, today))
    return {
      title: `Repas prévus ${ofDay(day, today)}`,
      note: "Ils n'entreront dans ton historique et tes moyennes qu'une fois la journée passée.",
    };
  return {
    title: `Tu modifies le journal ${ofDay(day, today)}`,
    note: 'Objectifs affichés : ceux de ton plan actuel.',
  };
}
