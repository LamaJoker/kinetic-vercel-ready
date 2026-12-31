/**
 * Objectif d'eau du jour : réglé par la personne, sinon calculé depuis son poids (35 ml/kg,
 * arrondi à 250 ml, entre 1,5 et 4 L ; 2 L sans poids connu).
 *
 * À part du reste de l'hydratation (wellness.domain, chargé à la demande) : la tâche de la
 * routine nomme cet objectif dès l'ouverture de l'app.
 */
import { frNumber } from './fr-format.domain.js';

export const DEFAULT_WATER_GOAL_ML = 2000;

export interface WaterPrefs {
  /** Objectif choisi (ml) ; absent ou null : calculé depuis le poids. */
  goalMl?: number | null;
  /** Taille d'un verre (ml). */
  glassMl?: number;
}

/** Objectif conseillé : 35 ml/kg, arrondi à 250 ml, entre 1,5 et 4 L (2 L sans poids). */
export function waterGoalFromWeight(weightKg: number | null | undefined): number {
  const w = Number(weightKg);
  if (!Number.isFinite(w) || w < 30 || w > 300) return DEFAULT_WATER_GOAL_ML;
  return Math.max(1500, Math.min(4000, Math.round((w * 35) / 250) * 250));
}

export function waterGoal(prefs: WaterPrefs | null | undefined, weightKg?: number | null): number {
  const g = Number(prefs?.goalMl);
  if (Number.isFinite(g) && g >= 500 && g <= 6000) return Math.round(g);
  return waterGoalFromWeight(weightKg);
}

/** « 1,25 L » ; « 750 ml ». */
export function formatWater(ml: number): string {
  if (ml < 1000) return `${Math.round(ml)} ml`;
  return `${frNumber(Math.round(ml / 10) / 100)} L`;
}

/** Tâche de la routine : « Boire 2,75 L d'eau », avec l'objectif de la personne. */
export function waterTaskTitle(goalMl: number): string {
  return `Boire ${formatWater(goalMl).replace(' ', '\u00a0')} d'eau`;
}
