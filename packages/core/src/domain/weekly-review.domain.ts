/**
 * Weekly Review Domain — bilan de la semaine d'entraînement.
 *
 * Agrège les sets d'une semaine ISO (tonnage, séances, jours, exercices, PR) et
 * compare à la même période de la semaine précédente (lundi → même jour, même
 * heure) : une semaine entamée n'est jamais comparée à une semaine complète. Sert un écran « ta semaine » motivant, sans
 * dépendre du push : c'est de l'agrégation pure réutilisant analytics.domain.
 *
 * Pur — aucune dépendance externe, aucun I/O.
 */

import { sidesOf } from './workout-sets.domain.js';
import {
  type AnalyticsSet,
  type PersonalRecord,
  toIsoWeek,
  isoLocalDay,
  detectPRs,
} from './analytics.domain.js';

export interface WeeklyReview {
  /** Semaine ISO du bilan ("YYYY-Www"). */
  isoWeek: string;
  tonnageKg: number;
  totalSets: number;
  totalReps: number;
  /** Séances distinctes (par sessionId). */
  sessions: number;
  /** Jours d'entraînement distincts (date calendaire). */
  trainingDays: number;
  /** Exercices distincts travaillés. */
  exercises: number;
  /**
   * Records personnels (e1RM) battus cette semaine : le dernier de chaque exercice déjà fait
   * avant elle. Une première fois n'est pas un record battu (même règle que le bilan du mois).
   */
  prs: PersonalRecord[];
  prCount: number;
  /** Tonnage de la même période de la semaine précédente (0 si aucune donnée). */
  prevTonnageKg: number;
  /** Variation de tonnage vs même période de la semaine précédente, en %. null si rien à comparer. */
  tonnageDeltaPct: number | null;
  /**
   * Tendance lisible : première semaine de données, en hausse, en baisse, stable.
   * 'up' avec tonnageDeltaPct null : rien à la même période la semaine dernière, mais déjà
   * du volume cette semaine (en avance).
   */
  trend: 'first' | 'up' | 'down' | 'flat';
}

const DAY_MS = 24 * 60 * 60 * 1_000;
/** Seuil de variation considéré comme « stable » (bruit hebdomadaire). */
const FLAT_THRESHOLD_PCT = 2;

function uniqueCount<T>(items: readonly AnalyticsSet[], pick: (s: AnalyticsSet) => T): number {
  const set = new Set<T>();
  for (const s of items) set.add(pick(s));
  return set.size;
}

function tonnage(sets: readonly AnalyticsSet[]): number {
  return sets.reduce((sum, s) => sum + s.reps * s.weightKg * sidesOf(s.exerciseId), 0);
}

/**
 * buildWeeklyReview — construit le bilan de la semaine contenant `referenceIso`
 * (par défaut : maintenant), comparé à la même période de la semaine précédente :
 * séances de la semaine précédente réalisées au plus tard 7 jours avant `referenceIso`.
 */
export function buildWeeklyReview(
  sets: readonly AnalyticsSet[],
  referenceIso: string = new Date().toISOString(),
): WeeklyReview {
  const thisWeek = toIsoWeek(referenceIso);
  const prevCutoff = Date.parse(referenceIso) - 7 * DAY_MS;
  const prevWeek = toIsoWeek(new Date(prevCutoff).toISOString());

  const weekSets = sets.filter((s) => toIsoWeek(s.performedAt) === thisWeek);
  const prevWeekSets = sets.filter((s) => toIsoWeek(s.performedAt) === prevWeek);
  const prevTonnageKg = Math.round(
    tonnage(prevWeekSets.filter((s) => Date.parse(s.performedAt) <= prevCutoff)),
  );

  const tonnageKg = Math.round(tonnage(weekSets));

  const known = new Set(
    sets
      .filter((s) => s.weightKg > 0 && s.reps > 0 && toIsoWeek(s.performedAt) < thisWeek)
      .map((s) => s.exerciseId),
  );
  const beaten = new Map<string, PersonalRecord>();
  for (const pr of detectPRs(sets))
    if (known.has(pr.exerciseId) && toIsoWeek(pr.achievedAt) === thisWeek)
      beaten.set(pr.exerciseId, pr);
  const prs = [...beaten.values()];

  let tonnageDeltaPct: number | null = null;
  let trend: WeeklyReview['trend'];
  if (prevTonnageKg > 0) {
    tonnageDeltaPct = Math.round(((tonnageKg - prevTonnageKg) / prevTonnageKg) * 100);
    if (tonnageDeltaPct > FLAT_THRESHOLD_PCT) trend = 'up';
    else if (tonnageDeltaPct < -FLAT_THRESHOLD_PCT) trend = 'down';
    else trend = 'flat';
  } else if (prevWeekSets.length > 0) {
    // Rien à la même période la semaine dernière, mais des séances plus tard dans la semaine.
    trend = tonnageKg > 0 ? 'up' : 'flat';
  } else {
    // Pas de tonnage la semaine précédente → première semaine de données (ou reprise).
    trend = tonnageKg > 0 ? 'first' : 'flat';
  }

  return {
    isoWeek: thisWeek,
    tonnageKg,
    totalSets: weekSets.length,
    totalReps: weekSets.reduce((sum, s) => sum + s.reps, 0),
    sessions: uniqueCount(weekSets, (s) => s.sessionId),
    trainingDays: uniqueCount(weekSets, (s) => isoLocalDay(s.performedAt)),
    exercises: uniqueCount(weekSets, (s) => s.exerciseId),
    prs,
    prCount: prs.length,
    prevTonnageKg,
    tonnageDeltaPct,
    trend,
  };
}
