/**
 * Effort, reps et repos conseillés selon le TYPE d'exercice, pour la prise de muscle.
 *
 * Un squat à une rep de l'échec fatigue bien plus qu'un curl au même effort : les ouvrages
 * ne donnent pas la même cible partout. Repères repris de Helms, Morgan & Valdez (The Muscle
 * and Strength Pyramid: Training, 3e éd.) : bas du corps libre 4-8 reps à RPE 6-8, presses et
 * développés libres 4-12 à RPE 6-9, tirages et machines du haut 6-15 à RPE 7-10, isolation
 * 8-20 à RPE 8-10. Repos et échec : consensus IUSCA (Schoenfeld et al. 2021), au moins 2 min
 * en polyarticulaire, 60-90 s en isolation, l'échec surtout sur l'isolation et les machines.
 *
 * Pur, zéro I/O.
 */
import type { CoachGoalKey, RepRange } from './load-progression.domain.js';

/**
 *  - `lourd` : squat, soulevé de terre, épaulé (charge libre, bas du corps) ;
 *  - `compose` : développés libres, dips, fentes, presse à cuisses ;
 *  - `guide` : tirages, et presses du haut du corps à la machine ou à la poulie ;
 *  - `isolation` : une seule articulation (curl, élévations, mollets, abdos…).
 */
export type ExerciseKind = 'lourd' | 'compose' | 'guide' | 'isolation';

export interface KindInput {
  id?: string | undefined;
  name?: string | undefined;
  equipment?: string | undefined;
  muscles?: readonly string[] | undefined;
}

const ISOLATION =
  /curl|\bfly\b|_fly|lowfly|highfly|ecart|pec ?deck|butterfly|raise|elevation|\bext\b|triext|legext|extension|hyper_ext|kickback|glute_kick|shrug|hausse|pull-?over|straight arm|strpulldown|crunch|mollet|calf|abduct|adduct|push ?down|skull|barre au front|face ?pull|oiseau|rotation|sit-?up/;
const HEAVY =
  /squat|(^| )sq( |$)|deadlift|souleve|(^| )dl( |$)|\brdl\b|good ?morning|rack ?pull|clean|snatch|epaule jete|arrache/;
const LIGHT_SQUAT =
  /goblet|pistol|jump|bulg|split|single|une jambe|unilat|hack|kettlebell|dumbbell/;
const PRESS = /press|developp|dips?\b|pompe|push-?up/;
const SMALL = new Set([
  'biceps',
  'triceps',
  'brachialis',
  'forearms',
  'grip',
  'calves',
  'core',
  'abs',
  'traps',
  'rear_delts',
  'rotator_cuff',
  'abductors',
  'adductors',
  'neck',
  'lower_back',
  'hip_flexors',
]);
const PULLED = new Set(['back', 'lats', 'upper_back']);
const UPPER = new Set(['chest', 'shoulders', 'front_delts', 'side_delts']);

/** Type d'un exercice (catalogue ou perso), d'après son nom, son matériel et ses muscles. */
export function exerciseKind(ex: KindInput): ExerciseKind {
  const text = `${ex.id ?? ''} ${ex.name ?? ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const eq = ex.equipment ?? '';
  const main = ex.muscles?.[0] ?? '';
  if (ISOLATION.test(text)) return 'isolation';
  const free = eq === 'barbell' || eq === 'other' || eq === '';
  if (free && HEAVY.test(text) && !LIGHT_SQUAT.test(text)) return 'lourd';
  if (SMALL.has(main) && !PRESS.test(text)) return 'isolation';
  if (PULLED.has(main)) return 'guide';
  if ((eq === 'machine' || eq === 'cable') && (UPPER.has(main) || main === 'triceps'))
    return 'guide';
  return 'compose';
}

/** RPE conseillée et fourchette de reps de départ, par type (hypertrophie). */
const GUIDE: Readonly<Record<ExerciseKind, { rpe: number; range: RepRange }>> = {
  lourd: { rpe: 7.5, range: { min: 6, max: 10 } },
  compose: { rpe: 8, range: { min: 8, max: 12 } },
  guide: { rpe: 8.5, range: { min: 8, max: 12 } },
  isolation: { rpe: 9, range: { min: 10, max: 15 } },
};

/** RPE écrite d'office par l'app dans chaque ligne de modèle : pas un choix. */
export const DEFAULT_LINE_RPE = 8;

/**
 * RPE visée. Réglée à la main (`rpeChosen`, ou toute valeur autre que le 8 d'office) : elle
 * est respectée. Sinon, en hypertrophie, celle du type d'exercice.
 */
export function targetRpeFor(
  target: { rpe: number | undefined; rpeChosen?: boolean | undefined } | null | undefined,
  kind: ExerciseKind,
  goal: CoachGoalKey,
  goalRpe: number,
): number {
  const rpe = Number(target?.rpe);
  const set = Number.isFinite(rpe) && rpe > 0;
  if (goal !== 'hypertrophie') return set ? rpe : goalRpe;
  if (set && (target?.rpeChosen === true || rpe !== DEFAULT_LINE_RPE)) return rpe;
  return GUIDE[kind].rpe;
}

/** Fourchette de départ sans consigne de modèle, en hypertrophie. */
export function kindRange(kind: ExerciseKind): RepRange {
  return { ...GUIDE[kind].range };
}

/** Rappel pour qui va toujours à l'échec : où garder de la marge, où ce n'est pas grave. */
export function reserveHint(kind: ExerciseKind): string {
  if (kind === 'isolation') return 'Garde l’échec pour la dernière série.';
  if (kind === 'lourd') return 'Garde 2 reps en réserve à chaque série.';
  return 'Garde 1 à 2 reps en réserve, au moins sur les premières séries.';
}

/**
 * Repos conseillé (s) après une série, selon l'effort et le type d'exercice. Au-delà de
 * 90 s, le gain mesuré est faible (Singer et al. 2024) : l'isolation reste courte.
 */
export function restSecondsFor(rpe: number, kind: ExerciseKind): number {
  if (kind === 'isolation') return rpe >= 9.5 ? 120 : rpe >= 7 ? 90 : 60;
  if (rpe >= 9) return 180;
  return kind === 'lourd' && rpe >= 8 ? 180 : 120;
}
