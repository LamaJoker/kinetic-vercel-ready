/**
 * Choisir un exercice (séance, séance passée, modèle) — logique pure.
 * Recherche par nom, muscle, matériel, tension ou autre appellation ; filtre par muscle ;
 * exercices déjà faits d'abord ; création rapide de ce qui manque.
 */
import { TENSION_LABEL, exerciseTension, type TensionInput } from './exercise-tension.domain.js';
import { foldText, searchByText } from './text-search.domain.js';
import {
  EQUIPMENT_OPTIONS,
  muscleOptionLabel,
  type ExerciseEquipment,
} from './template-editor.domain.js';

export interface PickableExercise extends TensionInput {
  name: string;
  muscles: readonly string[];
  equipment?: string;
  hidden?: boolean;
  aliases?: readonly string[];
}

/** Filtres du choix : le muscle principal décide, chaque exercice est dans un filtre au moins. */
export const PICK_GROUPS: ReadonlyArray<{ key: string; label: string; muscles: string[] }> = [
  { key: 'chest', label: 'Pectoraux', muscles: ['chest'] },
  {
    key: 'back',
    label: 'Dos',
    muscles: ['back', 'upper_back', 'lats', 'traps', 'lower_back', 'posterior'],
  },
  { key: 'shoulders', label: 'Épaules', muscles: ['shoulders', 'rear_delts', 'rotator_cuff'] },
  { key: 'biceps', label: 'Biceps', muscles: ['biceps', 'brachialis', 'forearms', 'grip'] },
  { key: 'triceps', label: 'Triceps', muscles: ['triceps'] },
  {
    key: 'legs',
    label: 'Jambes',
    muscles: [
      'quads',
      'hamstrings',
      'glutes',
      'calves',
      'adductors',
      'abductors',
      'legs',
      'hip_flexors',
      'posterior',
    ],
  },
  { key: 'core', label: 'Abdos', muscles: ['core'] },
  { key: 'cardio', label: 'Cardio', muscles: ['conditioning', 'full_body'] },
];

/** « Barre » ; rien pour « Autre », qui n'apprend rien. */
export function equipmentLabel(key: string | undefined): string {
  return key === 'other' ? '' : (EQUIPMENT_OPTIONS.find((o) => o.key === key)?.label ?? '');
}

function tensionLabel(ex: PickableExercise): string {
  const tension = exerciseTension(ex);
  return tension ? TENSION_LABEL[tension] : '';
}

/** « Dos · Poulie · En étirement » : sous le nom, dans la liste. */
export function exerciseMeta(ex: PickableExercise): string {
  return [
    ex.muscles[0] ? muscleOptionLabel(ex.muscles[0]) : '',
    equipmentLabel(ex.equipment),
    tensionLabel(ex),
  ]
    .filter(Boolean)
    .join(' · ');
}

export interface PickOptions {
  /** Clé de PICK_GROUPS, vide = tous les muscles. */
  group?: string;
  /** Déjà dans la séance ou le modèle : non proposés. */
  exclude?: readonly string[];
  /** Déjà faits, du plus récent au plus ancien : proposés d'abord. */
  recent?: readonly string[];
}

export function pickExercises<T extends PickableExercise>(
  list: readonly T[],
  query: string,
  { group = '', exclude = [], recent = [] }: PickOptions = {},
): T[] {
  const skip = new Set(exclude);
  const muscles = PICK_GROUPS.find((g) => g.key === group)?.muscles;
  const place = new Map(recent.map((id, i) => [id, i]));
  const order = (e: T): number => place.get(e.id) ?? recent.length;
  const pool = list
    .filter((e) => !e.hidden && !skip.has(e.id) && (!muscles || muscles.includes(e.muscles[0]!)))
    .sort((a, b) => order(a) - order(b));
  return searchByText(pool, query, (e) => ({
    name: e.name,
    extra: [
      ...(e.aliases ?? []),
      ...e.muscles.map(muscleOptionLabel),
      equipmentLabel(e.equipment),
      tensionLabel(e),
    ],
  }));
}

/** Exercices déjà faits, sans doublon, de la séance la plus récente à la plus ancienne. */
export function recentExerciseIds(
  sessions: ReadonlyArray<{ startedAt: string; entries: ReadonlyArray<{ exerciseId: string }> }>,
): string[] {
  const ids = new Set<string>();
  for (const s of [...sessions].sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)))
    for (const e of s.entries) ids.add(e.exerciseId);
  return [...ids];
}

// ─── Création rapide : muscle et matériel devinés d'après le nom tapé ────────

const MUSCLE_HINTS: ReadonlyArray<[RegExp, string]> = [
  [/mollet|calf/, 'calves'],
  [/ischio|leg curl|jambes tendues|roumain/, 'hamstrings'],
  [/fess|hip thrust|bassin|abduct/, 'glutes'],
  [/adduct/, 'adductors'],
  [/triceps|barre au front|dips/, 'triceps'],
  [/avant bras|poignet/, 'forearms'],
  [/biceps|curl/, 'biceps'],
  [/arriere d epaule|oiseau|face pull/, 'rear_delts'],
  [/trapeze|shrug/, 'traps'],
  [/epaule|militaire|laterale|frontale/, 'shoulders'],
  [/pec|pompe|couche|ecarte|incline|butterfly/, 'chest'],
  [/lombaire/, 'lower_back'],
  [/dos|tirage|rowing|traction|souleve/, 'back'],
  [/quad|squat|fente|presse|leg ext/, 'quads'],
  [/abdo|crunch|gainage|planche|oblique/, 'core'],
  [/cardio|course|velo|rameur|marche|natation|corde a sauter/, 'conditioning'],
];

const EQUIPMENT_HINTS: ReadonlyArray<[RegExp, ExerciseEquipment]> = [
  [/poulie|cable|corde haute|vis a vis/, 'cable'],
  [/machine|smith|guide|presse|convergent/, 'machine'],
  [/haltere/, 'dumbbell'],
  [/barre|ez\b/, 'barbell'],
  [/pompe|traction|gainage|planche|poids du corps/, 'bodyweight'],
];

function guess<K extends string>(text: string, hints: ReadonlyArray<[RegExp, K]>): K | '' {
  return hints.find(([re]) => re.test(text))?.[1] ?? '';
}

/** Proposition modifiable : muscle vide si le nom ne dit rien, matériel « autre » par défaut. */
export function guessExercise(name: string): { muscle: string; equipment: ExerciseEquipment } {
  const text = foldText(name);
  return {
    muscle: guess(text, MUSCLE_HINTS),
    equipment: guess(text, EQUIPMENT_HINTS) || 'other',
  };
}

/** Palier de charge usuel : haltères 2 kg, le reste 2,5 kg. */
export function usualIncrement(equipment: ExerciseEquipment): number {
  return equipment === 'dumbbell' ? 2 : 2.5;
}
