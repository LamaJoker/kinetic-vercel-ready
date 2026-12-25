/**
 * Muscles d'un exercice : principal et secondaires — logique pure.
 *
 * Convention de stockage (inchangée, aucune migration) : `muscles[0]` est le muscle
 * principal, les suivants sont secondaires. La carte des muscles, la fatigue et
 * l'onglet Muscles de Progression comptent 1 série pour le principal, ½ pour chaque
 * secondaire.
 *
 * Lot à la demande (avec la carte des muscles, cf. LAZY_CORE_COMPANIONS) : sert au
 * formulaire « Mes exercices » et au classement du choix d'exercice en séance.
 */
import { isKnownMuscleTag } from './muscle-map.domain.js';
import {
  cleanLabel,
  EQUIPMENT_OPTIONS,
  MUSCLE_OPTIONS,
  type CustomExerciseInput,
} from './template-editor.domain.js';

/**
 * Muscles qu'on peut choisir dans le formulaire (1 principal + 5 secondaires). Les
 * données déjà stockées au-delà (ancien formulaire sans limite) ne sont jamais coupées.
 */
export const MAX_EXERCISE_MUSCLES = 6;

const optionRank = (key: string): number => {
  const i = MUSCLE_OPTIONS.findIndex((o) => o.key === key);
  return i < 0 ? MUSCLE_OPTIONS.length : i;
};

/**
 * Liste à stocker : [principal, ...secondaires], sans doublon ni principal parmi les
 * secondaires ; secondaires dans l'ordre de MUSCLE_OPTIONS (les autres clés ensuite,
 * dans leur ordre). Sans principal : liste vide (le principal est obligatoire, et un
 * secondaire ne doit pas devenir principal par défaut).
 */
export function orderMuscles(primary: string | null, secondaries: readonly string[]): string[] {
  if (!primary) return [];
  const rest = [...new Set(secondaries)]
    .filter((m) => m && m !== primary)
    .map((m, i) => ({ m, i, r: optionRank(m) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.m);
  return [primary, ...rest];
}

/** Principal (`muscles[0]`, null si aucun) et secondaires d'une liste stockée. */
export function splitMuscles(muscles: readonly string[]): {
  primary: string | null;
  secondaries: string[];
} {
  const [primary, ...secondaries] = muscles;
  return { primary: primary || null, secondaries: secondaries.filter((m) => m !== primary) };
}

const isMuscleKey = (m: string): boolean =>
  optionRank(m) < MUSCLE_OPTIONS.length || isKnownMuscleTag(m);

/**
 * Normalise la saisie d'un exercice perso : nom, muscles (clés du formulaire ou de la
 * carte — posterior, lats… restent ; « toString » et autres clés inconnues sont
 * retirées ; ordre conservé, sans plafond pour ne rien perdre à la modification ;
 * principal inconnu → liste vide, pour qu'aucun secondaire ne devienne principal),
 * matériel, incrément 0,25-50 kg, mesure, tension choisie.
 */
export function normalizeCustomExercise(input: CustomExerciseInput): CustomExerciseInput {
  const equipment = EQUIPMENT_OPTIONS.some((e) => e.key === input.equipment)
    ? input.equipment
    : 'other';
  const measure = input.measure === 'time' || input.measure === 'distance' ? input.measure : null;
  const inc = Number(input.incrementKg);
  return {
    name: cleanLabel(input.name),
    muscles:
      input.muscles[0] && isMuscleKey(input.muscles[0])
        ? [...new Set(input.muscles)].filter(isMuscleKey)
        : [],
    equipment,
    incrementKg: Number.isFinite(inc) ? Math.min(50, Math.max(0.25, Math.round(inc * 4) / 4)) : 2.5,
    ...(measure ? { measure } : {}),
    ...(input.tension === 'stretch' || input.tension === 'contraction'
      ? { tension: input.tension }
      : {}),
  };
}

// ─── Classement du choix d'exercice (Séances) ──────────────────────────────

export const MUSCLE_CATEGORIES = [
  'Polyarticulaires',
  'Pectoraux',
  'Dos',
  'Épaules',
  'Biceps',
  'Triceps',
  'Jambes',
  'Abdos / Core',
  'Cardio',
  'Autre',
] as const;

export type MuscleCategory = (typeof MUSCLE_CATEGORIES)[number];

/** Grand groupe d'une clé : 1 poussée haut, 2 tirage haut, 3 bas du corps, 4 tronc. */
const MAJOR_GROUP: Readonly<Record<string, number>> = {
  chest: 1,
  shoulders: 1,
  triceps: 1,
  back: 2,
  upper_back: 2,
  traps: 2,
  biceps: 2,
  rear_delts: 2,
  quads: 3,
  hamstrings: 3,
  glutes: 3,
  calves: 3,
  hip_flexors: 3,
  legs: 3,
  adductors: 3,
  abductors: 3,
  core: 4,
  lower_back: 4,
};

const groupOf = (m: string): number =>
  Object.prototype.hasOwnProperty.call(MAJOR_GROUP, m) ? MAJOR_GROUP[m]! : 0;

/** Catégorie d'après l'ensemble des muscles (règle historique). */
function categoryOfSet(ms: ReadonlySet<string>): MuscleCategory {
  const groups = new Set([...ms].map(groupOf).filter(Boolean));
  if (groups.size >= 2 || ms.has('full_body') || ms.has('posterior')) return 'Polyarticulaires';
  if (ms.has('chest')) return 'Pectoraux';
  if (ms.has('upper_back') || ms.has('back') || ms.has('traps') || ms.has('rear_delts'))
    return 'Dos';
  if (ms.has('shoulders') || ms.has('rotator_cuff')) return 'Épaules';
  if (ms.has('biceps') || ms.has('brachialis') || ms.has('forearms') || ms.has('grip'))
    return 'Biceps';
  if (ms.has('triceps')) return 'Triceps';
  if (groups.has(3)) return 'Jambes';
  if (groups.has(4)) return 'Abdos / Core';
  if (ms.has('conditioning')) return 'Cardio';
  return 'Autre';
}

/**
 * Rubrique du choix d'exercice en séance.
 * - Catalogue : règle historique (tous les muscles ensemble), inchangée — la règle du
 *   principal aurait déplacé 11 exercices du catalogue (Close Grip Bench, Good Morning…).
 * - Exercice perso : rubrique du muscle PRINCIPAL ; « Polyarticulaires » s'il est
 *   « Corps entier », ou si au moins 2 secondaires sont d'un autre grand groupe. Un
 *   principal sans grand groupe (Cardio, Avant-bras) garde sa rubrique.
 */
export function muscleCategory(muscles: readonly string[], custom = false): MuscleCategory {
  if (!custom) return categoryOfSet(new Set(muscles));
  const { primary, secondaries } = splitMuscles(muscles);
  if (!primary) return 'Autre';
  const g = groupOf(primary);
  const others = g ? secondaries.filter((m) => groupOf(m) && groupOf(m) !== g).length : 0;
  return others >= 2 ? 'Polyarticulaires' : categoryOfSet(new Set([primary]));
}
