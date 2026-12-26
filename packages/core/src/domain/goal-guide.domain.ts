/**
 * Objectif principal (choisi à l'inscription, modifiable dans le Profil) : ce qu'il change
 * à l'entraînement et à l'assiette, en repères simples et sourcés.
 *
 * Les ids sont ceux du profil (`UserProfile.goal`) et du plan nutritionnel
 * (nutrition.domain : calories et protéines dépendent déjà de l'objectif).
 *
 * Repères (fourchettes larges, pas des règles) :
 * - Volume : la prise de muscle croît avec le nombre de séries « dures » par muscle et par
 *   semaine, avec des rendements décroissants (Schoenfeld, Ogborn & Krieger 2017 ;
 *   Pelland et al. 2024). ~10 à 20 séries est une plage efficace pour la plupart ; moins
 *   (≈ 6 à 10) suffit à entretenir, y compris en déficit (Bickel 2011 ; Spiering 2021).
 * - Charges : le muscle se développe sur une large plage de répétitions si les séries
 *   sont menées près de l'échec ; la force progresse mieux avec des charges lourdes
 *   (Schoenfeld, Grgic, Van Every & Plotkin 2021).
 * - Effort : 0 à 3 répétitions en réserve (RIR) pour l'hypertrophie (Refalo 2023).
 * - Protéines : ~1,6 g/kg suffit à la plupart (Morton 2018), plus en déficit
 *   (Helms 2014) ; voir nutrition.domain pour les cibles calculées.
 */
import type { SplitType } from './program.domain.js';

export type TrainingGoalId = 'lose_fat' | 'gain_muscle' | 'recomp' | 'performance';

export interface GoalGuide {
  readonly id: TrainingGoalId;
  /** Libellé court (« Prise de muscle »). */
  readonly label: string;
  /** Une phrase : ce que l'app privilégie pour cet objectif. */
  readonly summary: string;
  /** Répétitions par série conseillées (exercices principaux). */
  readonly reps: readonly [number, number];
  /** Répétitions en réserve (RIR) : jusqu'où pousser les séries. */
  readonly rir: readonly [number, number];
  /** Séries dures par muscle et par semaine : plage visée. */
  readonly weeklySets: readonly [number, number];
  /** Calories, en clair (le chiffre est calculé dans l'onglet Nutrition). */
  readonly calories: string;
  /** Protéines par kg de poids (repère, la cible calculée est dans Nutrition). */
  readonly proteinGPerKg: readonly [number, number];
  /** Découpages (page Programme) les mieux adaptés, du plus conseillé au moins. */
  readonly splits: readonly SplitType[];
  /**
   * Programmes publiés (page Programmes) conseillés : un pour débuter, un pour continuer. À
   * chaque niveau, celui qui fait la plus grande part de ses répétitions dans la fourchette
   * `reps` (recalculé par un test : un programme ajouté ou corrigé oblige à revoir le choix).
   */
  readonly programs: readonly string[];
}

export const GOAL_GUIDES: Readonly<Record<TrainingGoalId, GoalGuide>> = {
  lose_fat: {
    id: 'lose_fat',
    label: 'Perte de gras',
    summary:
      'Garder des charges lourdes pour conserver le muscle, un volume modéré et un déficit raisonnable.',
    reps: [5, 12],
    rir: [1, 3],
    weeklySets: [8, 14],
    calories: 'Déficit modéré : −0,5 à −1 % du poids par semaine.',
    proteinGPerKg: [1.8, 2.4],
    splits: ['full_body', 'upper_lower', 'ppl'],
    programs: ['starting-strength', 'madcow-5x5'],
  },
  gain_muscle: {
    id: 'gain_muscle',
    label: 'Prise de muscle',
    summary:
      'Du volume avant tout : assez de séries dures par muscle chaque semaine, menées près de l’échec.',
    reps: [6, 15],
    rir: [0, 3],
    weeklySets: [10, 20],
    calories: 'Léger surplus : prise lente (≈ 0,25 kg par semaine débutant, moins ensuite).',
    proteinGPerKg: [1.6, 2.2],
    splits: ['ppl', 'upper_lower', 'bro_split', 'full_body'],
    programs: ['gzclp', '531-bbb'],
  },
  recomp: {
    id: 'recomp',
    label: 'Recomposition',
    summary:
      'Perdre un peu de gras en gagnant du muscle : progression régulière des charges, protéines hautes.',
    reps: [6, 12],
    rir: [1, 3],
    weeklySets: [10, 16],
    calories: 'Autour de la maintenance, ou un très léger déficit.',
    proteinGPerKg: [1.8, 2.2],
    splits: ['upper_lower', 'full_body', 'ppl'],
    programs: ['gzclp', '531-bbb'],
  },
  performance: {
    id: 'performance',
    label: 'Force et performance',
    summary:
      'Des charges lourdes sur les mouvements principaux (3 à 6 répétitions), des accessoires plus légers.',
    reps: [3, 6],
    rir: [1, 3],
    weeklySets: [8, 15],
    calories: 'Maintenance : l’énergie sert la performance.',
    proteinGPerKg: [1.6, 2.0],
    splits: ['upper_lower', 'full_body'],
    programs: ['starting-strength', 'madcow-5x5'],
  },
};

export const TRAINING_GOAL_IDS = Object.keys(GOAL_GUIDES) as TrainingGoalId[];

export function isTrainingGoal(v: unknown): v is TrainingGoalId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(GOAL_GUIDES, v);
}

/** Guide de l'objectif ; objectif inconnu ou absent : null (aucun conseil inventé). */
export function goalGuide(goal: unknown): GoalGuide | null {
  return isTrainingGoal(goal) ? GOAL_GUIDES[goal] : null;
}

/** « 8 à 12 », « 0 à 3 » : fourchette en toutes lettres. */
function range([lo, hi]: readonly [number, number], decimals = 0): string {
  const f = (n: number) => n.toFixed(decimals).replace('.', ',');
  return `${f(lo)} à ${f(hi)}`;
}

/** Lignes « ce que ça change » affichées sous l'objectif (Profil, choix de l'objectif). */
export function goalGuideLines(guide: GoalGuide): string[] {
  return [
    `Séries : ${range(guide.reps)} répétitions, ${range(guide.rir)} en réserve`,
    `Volume : ${range(guide.weeklySets)} séries dures par muscle et par semaine`,
    `Protéines : ${range(guide.proteinGPerKg, 1)} g par kg de poids`,
    guide.calories,
  ];
}

/** Rang d'un découpage pour l'objectif (0 = le plus conseillé) ; -1 s'il n'est pas conseillé. */
export function splitRankForGoal(split: SplitType, goal: unknown): number {
  const guide = goalGuide(goal);
  return guide ? guide.splits.indexOf(split) : -1;
}

/** Programme publié conseillé pour l'objectif ? */
export function programFitsGoal(programId: string, goal: unknown): boolean {
  return goalGuide(goal)?.programs.includes(programId) ?? false;
}
