/**
 * Séance prête à l'emploi : pour chaque muscle, un exercice à forte tension en étirement et un
 * à forte tension en contraction (exercise-tension). L'étirement d'abord : c'est en général le
 * plus gros mouvement (développé, tirage, squat) ; la contraction termine le muscle.
 *
 * À chaque place, l'exercice que l'utilisateur fait le plus souvent pour ce geste (ses
 * charges sont connues), sinon un choix simple et courant. Un exercice technique (arraché,
 * muscle-up…) n'est donc jamais proposé à qui ne le fait pas.
 *
 * Séries et reps : prise de muscle selon le type d'exercice (effort-guide) ; force, peu de
 * reps sur les deux premiers gros mouvements ; endurance, séries longues. Au-delà de six
 * exercices, l'isolation passe à deux séries : la séance reste faisable en une heure environ.
 *
 * Pur, sans I/O.
 */
import { exerciseKind, kindRange, type ExerciseKind } from './effort-guide.domain.js';
import { exerciseMeasure, type ExerciseMeasure } from './exercise-measure.domain.js';
import { exerciseMoves } from './exercise-moves.domain.js';
import { exerciseTension, type Tension } from './exercise-tension.domain.js';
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
  /** Choisie pour un exercice perso ; celle du catalogue est connue (exercise-tension). */
  tension?: Tension;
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
  /** 1 (séance B) : les autres exercices de chaque muscle ; 2 (séance C) : un muscle sur deux. */
  variant?: number;
}

export interface GeneratedWorkout {
  name: string;
  goal: WorkoutGoal;
  focus: WorkoutFocus;
  exercises: readonly GeneratedExercise[];
}

/** Gestes acceptés, puis choix par défaut (séance A, séance B). */
type Side = readonly [moves: string, a: string, b?: string];
interface Pair extends Readonly<Partial<Record<Tension, Side>>> {
  /** Muscle principal des exercices de la paire. */
  tags: readonly string[];
}

const BACK = ['back', 'lats', 'upper_back'];
const PAIRS = {
  chest: {
    tags: ['chest'],
    stretch: ['bench incline decline', 'bp', 'dbibp'],
    contraction: ['chest_fly', 'fly', 'pecdeck'],
  },
  back: {
    tags: BACK,
    stretch: ['vertical_pull', 'lat', 'pullup'],
    contraction: ['row', 'cableRow', 'row'],
  },
  shoulders: {
    tags: ['shoulders'],
    stretch: ['overhead', 'db_ohp', 'ohp'],
    contraction: ['lateral_raise', 'latraise'],
  },
  rear_delts: {
    tags: ['rear_delts'],
    stretch: ['rear_delt', 'rear_cable'],
    contraction: ['rear_delt', 'facepull', 'rearraise'],
  },
  biceps: {
    tags: ['biceps', 'brachialis'],
    stretch: ['curl', 'inclinecurl', 'preachercurl'],
    contraction: ['curl hammer', 'curl', 'hammercurl'],
  },
  triceps: {
    tags: ['triceps'],
    stretch: ['triceps triceps_press', 'ohtriext', 'tri_oh_cable'],
    contraction: ['triceps', 'tri_rope', 'triext'],
  },
  quads: {
    tags: ['quads'],
    stretch: ['squat lunge', 'sq', 'legpress'],
    contraction: ['knee_extension', 'legext'],
  },
  hamstrings: {
    tags: ['hamstrings', 'posterior'],
    stretch: ['hinge', 'rdl', 'db_rdl'],
    contraction: ['leg_curl', 'legcurl'],
  },
  glutes: {
    tags: ['glutes'],
    stretch: ['lunge', 'bss', 'stepup'],
    contraction: ['hip_thrust glute_kickback', 'hipthrust'],
  },
  calves: {
    tags: ['calves'],
    stretch: ['calf', 'calfraise', 'calf_press'],
    contraction: ['calf', 'seatedcalf'],
  },
} satisfies Record<string, Pair>;

/** Deuxième paire des séances d'un seul muscle : un autre angle. */
const MORE = {
  upper_chest: {
    tags: ['chest'],
    stretch: ['incline bench decline', 'dbibp', 'ibp'],
    contraction: ['chest_fly', 'lowfly', 'highfly'],
  },
  lats: {
    tags: BACK,
    stretch: ['pullover vertical_pull', 'pullover', 'pullover_mach'],
    contraction: ['pullover row', 'strpulldown'],
  },
  // Côté de l'épaule en étirement ; sa contraction vient de la première paire.
  side_delts: { tags: ['shoulders'], stretch: ['lateral_raise', 'cableleraise'] },
  triceps_press: {
    tags: ['triceps'],
    stretch: ['triceps_press', 'cgbp', 'dip_bench'],
    contraction: ['triceps', 'tri_rope', 'triext'],
  },
  arms: {
    tags: [],
    stretch: ['triceps', 'ohtriext', 'skull_ez'],
    contraction: ['hammer', 'hammercurl', 'curl_rope'],
  },
} satisfies Record<string, Pair>;

const ALL = { ...PAIRS, ...MORE };
type Muscle = keyof typeof ALL;

const LEGS: readonly Muscle[] = ['quads', 'hamstrings', 'glutes', 'calves'];
const PLAN: Readonly<Record<WorkoutFocus, readonly Muscle[]>> = {
  push: ['chest', 'shoulders', 'triceps'],
  pull: ['back', 'rear_delts', 'biceps'],
  legs: LEGS,
  upper: ['chest', 'back', 'shoulders', 'biceps', 'triceps'],
  lower: LEGS,
  full: ['quads', 'hamstrings', 'chest', 'back'],
  chest: ['chest', 'upper_chest'],
  back: ['back', 'lats'],
  shoulders: ['shoulders', 'side_delts', 'rear_delts'],
  arms: ['triceps_press', 'biceps', 'arms'],
};
/** Corps entier, séance B : fessiers et épaules à la place des ischios et des pectoraux. */
const FULL_B: readonly Muscle[] = ['quads', 'glutes', 'shoulders', 'back'];

const FOCUS_LABEL: Readonly<Record<WorkoutFocus, string>> = {
  push: 'Poussée',
  pull: 'Tirage',
  legs: 'Jambes',
  upper: 'Haut du corps',
  lower: 'Bas du corps',
  full: 'Tout le corps',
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

type Sized = Omit<GeneratedExercise, 'exerciseId'>;

/** Séries et reps ; `heavy` : fait partie des deux premiers gros mouvements. */
function scheme(kind: ExerciseKind, goal: WorkoutGoal, heavy: boolean, total: number): Sized {
  if (goal === 'force' && heavy) return { sets: 5, targetReps: 5, targetRpe: 8 };
  const sets = kind === 'isolation' && total > 6 ? 2 : 3;
  if (goal === 'endurance') return { sets, targetReps: kind === 'lourd' ? 12 : 15, targetRpe: 7 };
  const { min, max } = kindRange(kind);
  return { sets, targetReps: Math.round((min + max) / 2), targetRpe: 8 };
}

const SIDES: readonly Tension[] = ['stretch', 'contraction'];

interface Pool {
  exercises: readonly GeneratorExercise[];
  uses?: ReadonlyMap<string, number> | undefined;
}

/** Ni durée ni cardio (swing kettlebell) : la séance se compte en séries et en reps. */
const usable = (list: readonly GeneratorExercise[]) =>
  list.filter(
    (e) => !e.hidden && exerciseMeasure(e) === 'reps' && !e.muscles.includes('conditioning'),
  );

/** Exercice d'une place, hors de ceux déjà pris : celui de l'utilisateur, sinon un choix courant. */
function choose(
  pair: Pair,
  tension: Tension,
  { exercises, uses }: Pool,
  taken: readonly GeneratorExercise[],
  turn = 0,
): GeneratorExercise | undefined {
  const [moves, ...usual] = pair[tension] ?? [];
  if (!moves) return undefined;
  const free = exercises.filter((e) => !taken.some((t) => bothSidesId(t.id) === bothSidesId(e.id)));
  const fits = free.filter((e) => {
    if (exerciseTension(e) !== tension) return false;
    const [move] = exerciseMoves(e.id);
    // Exercice perso : pas de geste connu, son muscle principal décide.
    return move ? moves.split(' ').includes(move) : pair.tags.includes(e.muscles[0] ?? '');
  });
  const known = fits
    .filter((e) => (uses?.get(e.id) ?? 0) > 0)
    .sort((a, b) => uses!.get(b.id)! - uses!.get(a.id)!);
  const common = usual.flatMap((id) => free.find((e) => e.id === id) ?? []);
  return known[turn] ?? known[0] ?? common[turn] ?? common[0] ?? fits[0];
}

/**
 * Le muscle a déjà un exercice de cette tension. Un squat ou un soulevé roumain comptent pour
 * les fessiers, chargés en bas du mouvement ; ailleurs, seul le muscle principal compte (un
 * développé couché n'étire pas les triceps comme une extension au-dessus de la tête).
 */
function covered(pair: Pair, tension: Tension, list: readonly GeneratorExercise[]): boolean {
  const glutes = pair === PAIRS.glutes;
  return list.some(
    (e) =>
      exerciseTension(e) === tension &&
      (glutes
        ? e.muscles.includes('glutes') || e.muscles.includes('posterior')
        : pair.tags.includes(e.muscles[0] ?? '')),
  );
}

export function generateWorkout(input: GenerateWorkoutInput): GeneratedWorkout {
  const { goal, focus, uses, variant = 0 } = input;
  const pool = { exercises: usable(input.exercises), uses };
  const picked: GeneratorExercise[] = [];
  const plan = focus === 'full' && variant === 1 ? FULL_B : PLAN[focus];

  for (const [i, muscle] of plan.entries()) {
    const pair: Pair = ALL[muscle];
    // « Bas du corps » : les muscles de « Jambes », avec les choix plus guidés.
    const turn = focus === 'lower' ? 1 : variant === 2 ? i % 2 : variant;
    for (const tension of SIDES) {
      if (muscle === 'glutes' && covered(pair, tension, picked)) continue;
      const pick = choose(pair, tension, pool, picked, turn);
      if (pick) picked.push(pick);
    }
  }

  let big = 0;
  return {
    name: `${FOCUS_LABEL[focus]} · ${GOAL_LABEL[goal]}`,
    goal,
    focus,
    exercises: picked.map((ex) => {
      const kind = exerciseKind(ex);
      const heavy = kind !== 'isolation' && big++ < 2;
      return { exerciseId: ex.id, ...scheme(kind, goal, heavy, picked.length) };
    }),
  };
}

export interface TensionGap {
  /** Muscle principal (clé du catalogue) à qui il manque un exercice. */
  muscle: string;
  tension: Tension;
  /** Exercice proposé, avec ses séries et ses reps. */
  line: GeneratedExercise;
  /** Dernier exercice de ce muscle dans la séance : la proposition se place après lui. */
  after: string;
}

/**
 * Muscles d'une séance à qui il manque un exercice en étirement, ou en contraction. Un exercice
 * perso sans tension choisie est peut-être celui qui manque : rien n'est dit de son muscle.
 */
export function tensionGaps(
  lines: ReadonlyArray<{ exerciseId: string }>,
  goal: WorkoutGoal,
  { exercises, uses }: Pool,
): TensionGap[] {
  const own = lines.flatMap((l) => exercises.find((e) => e.id === l.exerciseId) ?? []);
  const pool = { exercises: usable(exercises), uses };
  const taken = [...own];
  const gaps: TensionGap[] = [];
  for (const pair of Object.values<Pair>(PAIRS)) {
    const mine = own.filter((e) => pair.tags.includes(e.muscles[0] ?? ''));
    if (!mine.length || mine.some((e) => !exerciseTension(e))) continue;
    for (const tension of SIDES) {
      const pick = covered(pair, tension, own) ? undefined : choose(pair, tension, pool, taken);
      if (!pick) continue;
      taken.push(pick);
      const size = scheme(exerciseKind(pick), goal, false, own.length + gaps.length + 1);
      gaps.push({
        muscle: pair.tags[0]!,
        tension,
        line: { exerciseId: pick.id, ...size },
        after: mine[mine.length - 1]!.id,
      });
    }
  }
  return gaps;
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
