/**
 * Où un exercice charge le plus son muscle principal :
 *  - en étirement : le plus dur est la partie où le muscle est long (bas d'un développé, d'un
 *    squat, d'une traction ; curl incliné, leg curl assis) ;
 *  - en contraction : le plus dur est la partie où il est raccourci (haut d'une élévation
 *    latérale, d'un leg extension, fin d'un rowing, d'un écarté à la poulie).
 *
 * Repères : l'élévation latérale est la plus dure bras le long du corps à la poulie, bras
 * levé avec un haltère (Larsen et al. 2025) ; le muscle travaille plus long au leg curl assis
 * qu'allongé (Maeo et al. 2021), aux mollets debout qu'assis (Kinoshita et al. 2023), au
 * triceps bras au-dessus de la tête que le long du corps (Maeo et al. 2023). Les études ne
 * désignent pas de gagnant pour tous les muscles : le classement décrit, il ne note pas.
 *
 * Sans classement : maintiens, portés, cardio, mouvements du corps entier. Exercice perso :
 * la tension choisie dans sa fiche, sinon celle que son nom laisse deviner.
 */
import { exerciseMeasure, type ExerciseMeasure } from './exercise-measure.domain.js';
import { exerciseMoves } from './exercise-moves.domain.js';
import { bothSidesId } from './workout-sets.domain.js';

export type Tension = 'stretch' | 'contraction';

/** Gestes (exercise-moves), puis les exercices qui font exception à leur geste. */
const WORDS: Readonly<Record<Tension, string>> = {
  stretch:
    'squat lunge hinge hip_adduction calf bench incline decline overhead vertical_pull pullover triceps_press ' +
    'sissy legcurl_seat nordicham hip_abd_cable db_fly idb_fly cableleraise latraise_cab1 frontraise_c rear_cable ' +
    'inclinecurl preachercurl curl_ez_pre curl_db_pre curl_bayes skull skull_ez skull_db ohtriext tri_oh_cable ' +
    'ghd legraise dragon_flag abwheel side_bend',
  contraction:
    'knee_extension leg_curl back_extension hip_thrust glute_kickback hip_abduction shin chest_fly lateral_raise ' +
    'front_raise rear_delt external_rotation shrug row curl hammer wrist wrist_extension triceps crunch leg_raise side ' +
    'rack_pull floor_press seatedcalf pushpress strpulldown',
};
/** Maintiens rangés avec un geste qui bouge. */
const STILL = /^(wallsit|birddog|l_sit|sideplan)$/;

export const TENSION_LABEL: Readonly<Record<Tension, string>> = {
  stretch: 'En étirement',
  contraction: 'En contraction',
};

export function isTension(value: unknown): value is Tension {
  return value === 'stretch' || value === 'contraction';
}

/** Nom d'un exercice perso, du plus précis au plus large : « curl pupitre » avant « curl ». */
const NAMED: ReadonlyArray<readonly [RegExp, Tension]> = [
  [
    /pupitre|preacher|larry|inclin\w*( \w+)* curl|curl( \w+)* inclin|skull|au front|nuque|au dessus|overhead( \w+)* ext|nordic|(ischio|leg curl)\w*( \w+)* assis|seated leg curl|(elevation|raise|oiseau)\w*( \w+)* (poulie|cable)|cable( \w+)* raise|(ecarte|fly)\w*( \w+)* haltere|(haltere|dumbbell)\w*( \w+)* (ecarte|fly)/,
    'stretch',
  ],
  [
    /(mollet|calf)\w*( \w+)* assis|seated calf|floor press|(developp\w*|press\w*) au sol|rack pull|straight arm|bras tendu/,
    'contraction',
  ],
  [/mollet|calf|calves/, 'stretch'],
  [
    /curl|ecarte|\bfly|pec ?dec|butterfly|papillon|elevation|raise|oiseau|face ?pull|shrug|haussement|\brow|tirage( \w+)* (horizontal|bas(se)?\b)|menton|extension|\bext\b|thrust|pont|kick ?back|abduct|crunch|abdo|releve|corde|push ?down/,
    'contraction',
  ],
  [
    /squat|press|developp|couche|militaire|\bdips?\b|pompe|push ?up|traction|pull ?up|chin ?up|tirage|pull ?down|souleve|deadlift|roumain|\brdl\b|good ?morning|fente|lunge|split|adduct|pull ?over/,
    'stretch',
  ],
];

/** Tension que le nom d'un exercice perso laisse deviner ; null : rien de sûr. */
export function guessTension(name: string): Tension | null {
  const text = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ');
  return NAMED.find(([re]) => re.test(text))?.[1] ?? null;
}

export interface TensionInput {
  id: string;
  name?: string;
  measure?: ExerciseMeasure;
  /** Choisie dans la fiche d'un exercice perso. */
  tension?: Tension;
}

let byWord: Map<string, Tension> | null = null;

/** Tension d'un exercice du catalogue ou perso ; null : non classé. */
export function exerciseTension(ex: TensionInput | null | undefined): Tension | null {
  if (!ex) return null;
  if (isTension(ex.tension)) return ex.tension;
  byWord ??= new Map(
    (['stretch', 'contraction'] as const).flatMap((t) =>
      WORDS[t].split(' ').map((w) => [w, t] as const),
    ),
  );
  const id = bothSidesId(ex.id);
  if (STILL.test(id)) return null;
  const [move] = exerciseMoves(id);
  if (move) return byWord.get(id) ?? byWord.get(move) ?? null;
  return exerciseMeasure(ex) === 'reps' ? guessTension(ex.name ?? '') : null;
}
