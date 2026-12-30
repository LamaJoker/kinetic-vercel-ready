import type {
  AdaptationChoix,
  ExerciseTarget,
  ExerciseVerdict,
  ProgramStamp,
  SetKind,
} from '@kinetic/core';

export type IsoDateTime = string;

export type ExerciseId = string;
export type WorkoutTemplateId = string;
export type WorkoutSessionId = string;

export interface Exercise {
  id: ExerciseId;
  name: string;
  muscles: readonly string[];
  equipment: 'barbell' | 'dumbbell' | 'machine' | 'bodyweight' | 'cable' | 'other';
  incrementKg: number;
  /** Créé par l'utilisateur (stocké à part du catalogue). */
  custom?: boolean;
  /** Masqué des listes de choix (exercice perso déjà utilisé, conservé pour l'historique). */
  hidden?: boolean;
  /**
   * Mesure : `time` (gainage, chaise…), `distance` (farmer walk, cardio). Absente :
   * déduite de l'id ou du nom (exerciseMeasure, @kinetic/core), sinon reps × charge.
   */
  measure?: 'reps' | 'time' | 'distance';
  /** Exercice perso : où il charge le plus son muscle, choisi dans sa fiche (exercise-tension). */
  tension?: 'stretch' | 'contraction';
  /** Autres appellations (« DC », « ischios ») : recherche seulement, jamais affichées. */
  aliases?: readonly string[];
}

export interface TemplateExercise {
  exerciseId: ExerciseId;
  sets: number;
  targetReps: number;
  targetRpe: number; // 6-10
  /** RPE réglée à la main ; absent : le 8 d'office, remplacé par l'effort du type d'exercice. */
  rpeChosen?: boolean;
  /**
   * Poids visé (kg ≥ 0, pas de 0,5). Absent (anciens modèles) = pas d'objectif de
   * charge : la saisie est pré-remplie comme avant (dernière fois / coach).
   */
  targetWeightKg?: number;
  /** Superset : même identifiant sur 2 ou 3 exercices consécutifs. Absent = exercice seul. */
  group?: string;
}

export interface WorkoutTemplate {
  id: WorkoutTemplateId;
  name: string;
  /** « Push A » écrit exprès : à garder, alors que l'app dit désormais « Poussée A ». */
  nameChosen?: boolean;
  createdAt: IsoDateTime;
  /** Dernière modification (départage la synchro quand deux appareils modifient le modèle). */
  updatedAt?: IsoDateTime;
  exercises: readonly TemplateExercise[];
}

/**
 * Séance prête à démarrer : un modèle, ou une séance composée pour un jour du programme (son
 * identifiant est alors son nom). Jamais enregistrée telle quelle.
 */
export interface SessionPlan extends WorkoutTemplate {
  exercises: ReadonlyArray<
    TemplateExercise & Pick<ExerciseTarget, 'plan' | 'why'> & { verdict?: ExerciseVerdict }
  >;
  /** Programme publié : marque à garder dans la séance. */
  program?: ProgramStamp;
  /** Semaine de récupération du programme. */
  light?: boolean;
}

export interface SetEntry {
  setIndex: number;
  reps: number;
  weightKg: number;
  rpe: number; // 6-10 (roughly)
  performedAt: IsoDateTime;
  /**
   * Note libre par set (≤ 200 caractères) — utile pour traçabilité technique
   * ("barre déséquilibrée à droite", "talons relevés", "ceinture nécessaire").
   * Champ optionnel pour rester rétrocompatible avec les séances historiques.
   */
  note?: string;
  /**
   * Type de série : absent = travail. Les échauffements (« warmup ») sont exclus
   * du tonnage, des records, de l'e1RM, des statistiques et de la progression.
   * « drop » (dégressive) et « rest-pause » : séries de travail qui ne servent
   * jamais de référence à la montée en charge.
   */
  kind?: SetKind;
  /**
   * Série chronométrée (s) : gainage, chaise, cardio… `reps` vaut alors 0 (aucun
   * tonnage ni e1RM). Absent = série en répétitions.
   */
  durationSec?: number;
  /** Série de distance (m) : farmer walk, traîneau, cardio. `reps` vaut alors 0. */
  distanceM?: number;
}

export interface SessionExerciseEntry {
  exerciseId: ExerciseId;
  sets: readonly SetEntry[];
  /**
   * Superset / circuit : même identifiant sur 2 ou 3 exercices consécutifs
   * (normalizeSupersets, @kinetic/core). Absent = exercice seul.
   */
  group?: string;
  /**
   * Objectifs de l'exercice pour cette séance (feuille « Objectif »), initialisés
   * depuis le modèle au démarrage. Absent (séance libre, anciennes séances) : pas
   * d'objectif, séries prévues d'après la dernière fois.
   */
  target?: ExerciseTarget;
}

export interface WorkoutSession {
  id: WorkoutSessionId;
  name: string;
  templateId?: WorkoutTemplateId;
  startedAt: IsoDateTime;
  endedAt?: IsoDateTime;
  entries: readonly SessionExerciseEntry[];

  // Derived/optional fields (stored for convenience; can be recomputed)
  durationMin?: number;
  avgRpe?: number;
  caloriesKcal?: number;
  /** Séance faite en version allégée (−10 %) : ignorée pour les charges de référence. */
  lightened?: boolean;
  /**
   * Choix « Adapter la séance ? » du coach transversal (v9.36) : 'normal' si la proposition
   * a été déclinée. Absent : pas de proposition (et toutes les séances d'avant). Facultatif,
   * sans règle de synchro propre (la séance entière est fusionnée en keep-both).
   */
  adapted?: AdaptationChoix;
  /**
   * Lancée depuis un programme publié : semaine, séance et base de chaque mouvement. La suite du
   * programme se calcule à partir de ces marques (program-progress.domain).
   */
  program?: ProgramStamp;
}
