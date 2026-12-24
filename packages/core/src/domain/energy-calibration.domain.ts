/**
 * Energy Calibration — détection d'une stagnation du poids (perte ou prise) et nouvel
 * objectif calorique calculé sur les données réelles (Nutrition).
 *
 * Sur les 28 derniers jours complets : apport moyen des jours notés et pente des pesées
 * donnent la maintenance réelle (estimateMaintenance, 7 700 kcal/kg). Si le poids ne suit
 * pas l'objectif :
 *  - perte de poids : moins de 0,1 kg perdu par semaine ;
 *  - prise de poids : moins de 0,1 kg pris par semaine ;
 * deux cas :
 *  - les apports notés s'écartent de l'objectif dans le mauvais sens (au-dessus pour une
 *    perte, en dessous pour une prise) : le problème est l'objectif non tenu, pas son
 *    calcul → « tiens d'abord ton objectif » ;
 *  - sinon : l'objectif est recalculé à partir de la maintenance mesurée, avec le même
 *    écart que le plan (−20 % plafonné à −700 kcal, ou +5 kcal/kg plafonné à +350) et ses
 *    planchers, et proposé s'il diffère d'au moins 100 kcal. Un pas est limité à 500 kcal.
 *
 * Après un ajustement accepté, on attend 3 semaines avant de reproposer ; une
 * proposition écartée revient au bout de 7 jours.
 *
 * Pur — aucune dépendance externe, aucun I/O.
 */
import { bmrKcal, buildNutritionPlan, type UserMeasurements } from './nutrition.domain.js';
import {
  daySpan,
  estimateMaintenance,
  formatKcal,
  roundTo50,
  shiftDay,
  type DayIntake,
  type NutritionRange,
} from './nutrition-history.domain.js';
import type { WeightPoint } from './body-trend.domain.js';

export const STALL_RULES = {
  /** Fenêtre analysée : les 28 derniers jours complets. */
  windowDays: 28,
  /** Au moins 3 semaines entre le premier et le dernier jour noté de la fenêtre. */
  minLoggedSpanDays: 21,
  /** Pesées : au moins 4, couvrant au moins 14 jours. */
  minWeighIns: 4,
  minWeighSpanDays: 14,
  /** Variation hebdomadaire en dessous de laquelle le poids « ne suit pas » (kg). */
  minKgPerWeek: 0.1,
  /** Apports à plus de 150 kcal du mauvais côté de l'objectif : objectif non tenu. */
  adherenceKcal: 150,
  /** Écart minimal entre l'objectif actuel et le nouveau pour le proposer. */
  minChangeKcal: 100,
  /** Écart objectif / maintenance sous lequel la perte sera lente (plancher atteint). */
  smallDeficitKcal: 200,
  /** Changement maximal en une fois, par rapport à ce qui est mangé. */
  maxStepKcal: 500,
  /** Pas de nouvelle proposition dans les 21 jours suivant un ajustement. */
  afterCalibrationDays: 21,
  /** « Plus tard » : la carte revient au bout de 7 jours. */
  snoozeDays: 7,
} as const;

export type StallGoal = 'lose_fat' | 'gain_muscle';

export type StallAdvice =
  | { kind: 'none' }
  | {
      kind: 'adherence';
      goal: StallGoal;
      weeks: number;
      avgKcal: number;
      targetKcal: number;
      kgPerWeek: number;
      title: string;
      text: string;
    }
  | {
      kind: 'adjust';
      goal: StallGoal;
      weeks: number;
      avgKcal: number;
      kgPerWeek: number;
      maintenanceKcal: number;
      currentTargetKcal: number;
      newTargetKcal: number;
      title: string;
      text: string;
    };

export interface StallInput {
  measures: UserMeasurements | null;
  intakes: readonly DayIntake[];
  weights: readonly WeightPoint[];
  /** Objectif calorique actuel (plan affiché). */
  targetKcal: number | null | undefined;
  /** Jour local « AAAA-MM-JJ » (journée en cours, exclue). */
  today: string;
  calibratedAt?: string | null;
  dismissedAt?: string | null;
}

const NONE: StallAdvice = { kind: 'none' };

function kgText(n: number): string {
  return Math.abs(n).toFixed(1).replace('.', ',');
}

function changeText(kgPerWeek: number): string {
  if (Math.abs(kgPerWeek) < 0.05) return 'ton poids est resté stable';
  return `tu as ${kgPerWeek > 0 ? 'pris' : 'perdu'} ${kgText(kgPerWeek)} kg par semaine`;
}

/** Stagnation du poids face à l'objectif, et quoi faire. */
export function stallAdvice(input: StallInput): StallAdvice {
  const R = STALL_RULES;
  const goal = input.measures?.goal;
  if (goal !== 'lose_fat' && goal !== 'gain_muscle') return NONE;
  const target = Number(input.targetKcal);
  if (!(target > 0)) return NONE;
  const { today } = input;
  if (input.calibratedAt && daySpan(input.calibratedAt, today) < R.afterCalibrationDays)
    return NONE;
  if (input.dismissedAt && daySpan(input.dismissedAt, today) < R.snoozeDays) return NONE;

  const range: NutritionRange = {
    from: shiftDay(today, -R.windowDays),
    to: shiftDay(today, -1),
    days: R.windowDays,
  };
  const e = estimateMaintenance({ intakes: input.intakes, weights: input.weights, range, today });
  if (!e.ok || !e.plausible) return NONE;
  if (e.days < R.minLoggedSpanDays) return NONE;
  if (e.weighIns < R.minWeighIns || e.weighSpanDays < R.minWeighSpanDays) return NONE;

  const lose = goal === 'lose_fat';
  const progressing = lose ? e.kgPerWeek <= -R.minKgPerWeek : e.kgPerWeek >= R.minKgPerWeek;
  if (progressing) return NONE;

  const base = {
    goal,
    weeks: e.weeks,
    avgKcal: e.avgKcal,
    kgPerWeek: e.kgPerWeek,
    title: lose ? 'Ton poids ne baisse pas' : 'Ton poids ne monte pas',
  } as const;
  const sur = `Sur ${e.weeks} semaines, ${changeText(e.kgPerWeek)}`;
  const offTarget = lose
    ? e.avgKcal > target + R.adherenceKcal
    : e.avgKcal < target - R.adherenceKcal;
  const measures = input.measures!;
  const rest = bmrKcal(measures);
  // Moins que la dépense au repos : c'est le journal qui est incomplet, pas l'objectif trop haut.
  const partial = lose && e.maintenanceKcal < roundTo50(rest);
  if (offTarget || partial) {
    return {
      kind: 'adherence',
      ...base,
      targetKcal: Math.round(target),
      text: `${sur}, à ${formatKcal(e.avgKcal)} kcal par jour en moyenne : c’est ${
        partial
          ? `moins que ce que ton corps dépense au repos (${formatKcal(rest)} kcal), il manque donc des aliments dans ton journal. Note tout (huile, sauces, boissons, grignotage) avant de changer ton objectif.`
          : `${lose ? 'au-dessus' : 'en dessous'} de ton objectif de ${formatKcal(target)} kcal. Essaie d’abord de t’y tenir 2 à 3 semaines avant de le changer.`
      }`,
    };
  }

  const raw = buildNutritionPlan(measures, { maintenanceKcal: e.maintenanceKcal }).targetKcal;
  // Un pas à la fois depuis ce qui est vraiment mangé, dans le bon sens seulement.
  const step = lose
    ? Math.max(raw, Math.min(target, e.avgKcal) - R.maxStepKcal)
    : Math.min(raw, Math.max(target, e.avgKcal) + R.maxStepKcal);
  const next = roundTo50(step);
  const change = next - target;
  if (lose ? change > -R.minChangeKcal : change < R.minChangeKcal) return NONE;
  // Plancher (métabolisme de base) : l'écart avec la maintenance reste petit.
  const smallDeficit = lose && e.maintenanceKcal - next < R.smallDeficitKcal;
  const shown = roundTo50(Math.abs(change));
  return {
    kind: 'adjust',
    ...base,
    maintenanceKcal: e.maintenanceKcal,
    currentTargetKcal: Math.round(target),
    newTargetKcal: next,
    text:
      `${sur}, à ${formatKcal(e.avgKcal)} kcal par jour en moyenne : ta maintenance réelle est d’environ ${formatKcal(e.maintenanceKcal)} kcal. Pour ${lose ? 'perdre' : 'prendre'} du poids, vise ${formatKcal(next)} kcal par jour (${change > 0 ? '+' : '−'}${formatKcal(shown)} kcal).` +
      (smallDeficit
        ? ' L’objectif ne descend pas sous ton métabolisme de base : bouge plus (pas, cardio léger) pour creuser l’écart, et vérifie que tu notes tout (huile, sauces, boissons).'
        : ''),
  };
}
