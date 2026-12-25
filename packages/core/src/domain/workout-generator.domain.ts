/**
 * Séance prête à l'emploi : un geste différent par place (développé, tirage, charnière…),
 * les plus gros mouvements d'abord, 5 à 6 exercices.
 *
 * À chaque place, l'exercice que l'utilisateur fait le plus souvent pour ce geste (ses
 * charges sont connues), sinon un choix simple et courant. Un exercice technique (arraché,
 * muscle-up…) n'est donc jamais proposé à qui ne le fait pas.
 *
 * Séries et reps : prise de muscle selon le type d'exercice (effort-guide) ; force, peu de
 * reps sur les deux premiers mouvements ; endurance, séries longues.
 *
 * Pur, sans I/O.
 */
import { exerciseKind, kindRange } from './effort-guide.domain.js';
import { exerciseMeasure, type ExerciseMeasure } from './exercise-measure.domain.js';
import { exerciseMoves } from './exercise-moves.domain.js';
import { bothSidesId } from './workout-sets.domain.js';

export type WorkoutGoal = 'force' | 'hypertrophie' | 'endurance';

export type WorkoutFocus =
  | 'push' // Pecs, épaules, triceps
  | 'pull' // Dos, biceps
  | 'legs' // Jambes complètes
  | 'upper' // Haut du corps complet
  | 'lower' // Bas du corps, plus guidé que « legs »
  | 'full'
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'arms';

export interface GeneratorExercise {
  id: string;
  name: string;
  muscles: readonly string[];
  equipment: string;
  measure?: ExerciseMeasure;
  hidden?: boolean;
}

export interface GeneratedExercise {
  exerciseId: string;
  sets: number;
  targetReps: number;
  targetRpe: number;
}

export interface GenerateWorkoutInput {
  goal: WorkoutGoal;
  focus: WorkoutFocus;
  exercises: readonly GeneratorExercise[];
  /** Nombre de séances où chaque exercice a été fait. */
  uses?: ReadonlyMap<string, number>;
  /** 1 (séance B) : l'autre exercice de chaque geste ; 2 (séance C) : une place sur deux. */
  variant?: number;
}

export interface GeneratedWorkout {
  name: string;
  goal: WorkoutGoal;
  focus: WorkoutFocus;
  exercises: readonly GeneratedExercise[];
}

/** Une place : geste, muscles principaux acceptés pour un exercice perso, choix par défaut. */
const PLACES = {
  bench: { muscles: ['chest'], usual: ['bp', 'dbbp'] },
  incline: { muscles: ['chest'], usual: ['dbibp', 'ibp'] },
  overhead: { muscles: ['shoulders'], usual: ['db_ohp', 'ohp'] },
  lateral_raise: { muscles: ['shoulders'], usual: ['latraise'] },
  front_raise: { muscles: ['shoulders'], usual: ['frontraise', 'frontraise_c'] },
  decline: { muscles: ['chest'], usual: ['dbp_mach', 'dip'] },
  chest_fly: { muscles: ['chest'], usual: ['fly', 'pecdeck'] },
  triceps: { muscles: ['triceps'], usual: ['tri_rope', 'triext'] },
  triceps_press: { muscles: ['triceps'], usual: ['cgbp', 'dip_bench'] },
  vertical_pull: { muscles: ['back', 'lats'], usual: ['lat', 'pullup'] },
  row: { muscles: ['back', 'upper_back'], usual: ['cableRow', 'row'] },
  rear_delt: { muscles: ['rear_delts'], usual: ['facepull', 'rearraise'] },
  pullover: { muscles: ['back', 'lats'], usual: ['strpulldown', 'pullover'] },
  shrug: { muscles: ['traps'], usual: ['shrug', 'shrug_bb'] },
  curl: { muscles: ['biceps'], usual: ['curl', 'curl_ez'] },
  hammer: { muscles: ['brachialis', 'biceps'], usual: ['hammercurl', 'curl_rope'] },
  squat: { muscles: ['quads'], usual: ['sq', 'legpress'] },
  press: { muscles: ['quads'], usual: ['legpress', 'gobsquat'] },
  lunge: { muscles: ['quads', 'glutes'], usual: ['bss', 'lunges'] },
  hinge: { muscles: ['hamstrings', 'posterior'], usual: ['rdl', 'db_rdl'] },
  hip_thrust: { muscles: ['glutes'], usual: ['hipthrust', 'glute_bridge'] },
  knee_extension: { muscles: ['quads'], usual: ['legext'] },
  leg_curl: { muscles: ['hamstrings'], usual: ['legcurl', 'legcurl_seat'] },
  calf: { muscles: ['calves'], usual: ['calfraise', 'calf_db'] },
} as const;
type Place = keyof typeof PLACES;

/** Places qui reprennent le geste d'une autre. */
const SAME_MOVE: Partial<Record<Place, string>> = { press: 'squat' };

const PLAN: Readonly<Record<WorkoutFocus, readonly Place[]>> = {
  push: ['bench', 'overhead', 'incline', 'lateral_raise', 'triceps'],
  pull: ['vertical_pull', 'row', 'rear_delt', 'curl', 'hammer'],
  legs: ['squat', 'hinge', 'lunge', 'leg_curl', 'calf'],
  upper: ['bench', 'row', 'overhead', 'vertical_pull', 'curl', 'triceps'],
  lower: ['press', 'hip_thrust', 'knee_extension', 'leg_curl', 'calf'],
  full: ['squat', 'bench', 'row', 'hinge', 'overhead'],
  chest: ['bench', 'incline', 'decline', 'chest_fly'],
  back: ['vertical_pull', 'row', 'pullover', 'shrug'],
  shoulders: ['overhead', 'lateral_raise', 'rear_delt', 'front_raise'],
  arms: ['curl', 'triceps', 'hammer', 'triceps_press'],
};

const FOCUS_LABEL: Readonly<Record<WorkoutFocus, string>> = {
  push: 'Push',
  pull: 'Pull',
  legs: 'Jambes',
  upper: 'Haut du corps',
  lower: 'Bas du corps',
  full: 'Full body',
  chest: 'Pectoraux',
  back: 'Dos',
  shoulders: 'Épaules',
  arms: 'Bras',
};
const GOAL_LABEL: Readonly<Record<WorkoutGoal, string>> = {
  force: 'Force',
  hypertrophie: 'Hypertrophie',
  endurance: 'Endurance',
};

function scheme(
  ex: GeneratorExercise,
  goal: WorkoutGoal,
  position: number,
): Omit<GeneratedExercise, 'exerciseId'> {
  const kind = exerciseKind(ex);
  if (goal === 'endurance')
    return { sets: 3, targetReps: kind === 'lourd' ? 12 : 15, targetRpe: 7 };
  if (goal === 'force' && position < 2 && kind !== 'isolation')
    return { sets: 5, targetReps: 5, targetRpe: 8 };
  const { min, max } = kindRange(kind);
  return { sets: 3, targetReps: Math.round((min + max) / 2), targetRpe: 8 };
}

export function generateWorkout(input: GenerateWorkoutInput): GeneratedWorkout {
  const { goal, focus, uses, variant = 0 } = input;
  // Ni durée ni cardio (swing kettlebell) : la séance se compte en séries et en reps.
  const pool = input.exercises.filter(
    (e) => !e.hidden && exerciseMeasure(e) === 'reps' && !e.muscles.includes('conditioning'),
  );
  const picked: GeneratorExercise[] = [];

  for (const [i, place] of PLAN[focus].entries()) {
    const turn = variant === 2 ? i % 2 : variant;
    const { muscles, usual } = PLACES[place];
    const move = SAME_MOVE[place] ?? place;
    const free = pool.filter((e) => !picked.some((p) => bothSidesId(p.id) === bothSidesId(e.id)));
    const fits = free.filter((e) => {
      const moves = exerciseMoves(e.id);
      // Exercice perso : pas de geste connu, son muscle principal décide.
      return moves.length
        ? moves[0] === move
        : (muscles as readonly string[]).includes(e.muscles[0] ?? '');
    });
    const known = fits
      .filter((e) => (uses?.get(e.id) ?? 0) > 0)
      .sort((a, b) => uses!.get(b.id)! - uses!.get(a.id)!);
    const common = usual.flatMap((id) => free.find((e) => e.id === id) ?? []);
    const pick = known[turn] ?? known[0] ?? common[turn] ?? common[0] ?? fits[0];
    if (pick) picked.push(pick);
  }

  return {
    name: `${FOCUS_LABEL[focus]} · ${GOAL_LABEL[goal]}`,
    goal,
    focus,
    exercises: picked.map((ex, i) => ({ exerciseId: ex.id, ...scheme(ex, goal, i) })),
  };
}

/** Nombre de séances où chaque exercice a été fait (`uses`). */
export function exerciseUses(
  sessions: ReadonlyArray<{ entries: ReadonlyArray<{ exerciseId: string }> }>,
): Map<string, number> {
  const uses = new Map<string, number>();
  for (const { entries } of sessions)
    for (const { exerciseId: id } of entries) uses.set(id, (uses.get(id) ?? 0) + 1);
  return uses;
}
