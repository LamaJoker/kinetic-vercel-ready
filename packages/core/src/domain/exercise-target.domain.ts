/**
 * Objectifs d'un exercice pendant la séance (séries, reps, poids et RPE visés).
 *
 * Ils vivent dans la séance (`entry.target`), initialisés depuis le modèle au
 * démarrage, modifiables à tout moment (feuille « Objectif »), et peuvent être
 * reportés dans le modèle d'origine (« Garder pour les prochaines fois »).
 * Les séries prévues sont un nombre : le baisser ne supprime jamais une série faite.
 * Pur, zéro I/O.
 */
import type { LoadPlan } from './load-progression.domain.js';
import {
  clampTemplateLine,
  parseTargetWeight,
  type TemplateLine,
} from './template-editor.domain.js';

/** Série écrite par un programme publié : chacune a sa charge et ses répétitions. */
export interface PlannedSet {
  /** 0 : 1RM inconnu, la charge reste à trouver. */
  weightKg: number;
  reps: number;
  rpe: number;
  /** « + » : le plus de répétitions possible, `reps` au moins. */
  max?: true;
  /** 1RM inconnu : part de la base, pour caler chaque série sur celle d'avant. */
  share?: number;
}

export interface ExerciseTarget {
  sets: number;
  reps: number;
  rpe: number;
  /** RPE réglée à la main (voir `targetRpeFor`). */
  rpeChosen?: boolean;
  /**
   * Poids visé (kg) : point de départ de la montée en charge (planNextLoad), ignoré dès
   * que l'historique est plus lourd. Absent : pas d'objectif de charge.
   */
  weightKg?: number;
  /** Programme publié : une entrée par série. Un objectif enregistré à la main le remplace. */
  plan?: readonly PlannedSet[];
  /** D'où viennent ses charges : « Réussi à 80 kg : +2,5 kg. » */
  why?: string;
}

/** Saisie brute de la feuille « Objectif » (champs numériques, éventuellement vides). */
export interface TargetInput {
  sets: unknown;
  reps: unknown;
  rpe: unknown;
  rpeChosen?: boolean | undefined;
  weightKg?: unknown;
}

/** Objectif d'une ligne de modèle, ou d'une séance de programme (`plan`). */
export function targetFromLine(
  line: TemplateLine & Pick<ExerciseTarget, 'plan' | 'why'>,
): ExerciseTarget {
  const l = clampTemplateLine(line);
  return {
    sets: l.sets,
    reps: l.targetReps,
    rpe: l.targetRpe,
    ...(l.rpeChosen ? { rpeChosen: true } : {}),
    ...(l.targetWeightKg !== undefined ? { weightKg: l.targetWeightKg } : {}),
    ...(line.plan?.length ? { plan: line.plan, ...(line.why ? { why: line.why } : {}) } : {}),
  };
}

/**
 * Objectif saisi, borné comme une ligne de modèle (séries 1-10, reps 1-50, RPE 5-10
 * par demi-point, poids ≥ 0 par pas de 0,5 ou absent). Jamais moins de séries que
 * les `doneSets` séries de travail déjà faites.
 */
export function normalizeTarget(input: TargetInput, doneSets = 0): ExerciseTarget {
  const weightKg = parseTargetWeight(input.weightKg);
  const t = targetFromLine({
    exerciseId: '',
    sets: Number(input.sets),
    targetReps: Number(input.reps),
    targetRpe: Number(input.rpe),
    ...(input.rpeChosen ? { rpeChosen: true } : {}),
    ...(weightKg !== undefined ? { targetWeightKg: weightKg } : {}),
  });
  return { ...t, sets: Math.max(t.sets, Math.floor(Number(doneSets)) || 0) };
}

/** Séries prévues qui restent à faire. */
export function remainingSets(target: ExerciseTarget, doneSets: number): number {
  return Math.max(0, target.sets - doneSets);
}

/**
 * Modèle avec l'objectif reporté sur la ligne de l'exercice (ajoutée en fin de
 * modèle si l'exercice a été ajouté pendant la séance). Le reste du modèle
 * (ordre, supersets, autres champs) est conservé ; `updatedAt` départage les
 * modifications concurrentes à la synchro.
 */
export function applyTargetToTemplate<T extends { exercises: readonly TemplateLine[] }>(
  template: T,
  exerciseId: string,
  target: ExerciseTarget,
  now: string,
): T {
  const merge = (base: TemplateLine): TemplateLine =>
    clampTemplateLine({
      exerciseId: base.exerciseId,
      ...(base.group ? { group: base.group } : {}),
      sets: target.sets,
      targetReps: target.reps,
      targetRpe: target.rpe,
      ...(target.rpeChosen ? { rpeChosen: true } : {}),
      ...(target.weightKg !== undefined ? { targetWeightKg: target.weightKg } : {}),
    });
  const found = template.exercises.some((l) => l.exerciseId === exerciseId);
  const exercises = found
    ? template.exercises.map((l) => (l.exerciseId === exerciseId ? merge(l) : l))
    : [...template.exercises, merge({ exerciseId, sets: 0, targetReps: 0, targetRpe: 0 })];
  return { ...template, exercises, updatedAt: now };
}

const dec = (v: number): string => String(v).replace('.', ',');

/** Série du programme à faire après `done` séries de travail ; au-delà du plan, la dernière. */
const plannedAt = (plan: readonly PlannedSet[], done: number): PlannedSet =>
  plan[Math.min(done, plan.length - 1)]!;

type DoneSets = ReadonlyArray<{ weightKg: number }>;

/** 1RM inconnu : 60 kg faits à 65 % donnent 70 kg à 75 % ; rien de fait, rien à proposer. */
function loadFromLast(plan: readonly PlannedSet[], done: DoneSets): number {
  const { share = 0 } = plannedAt(plan, done.length);
  const { share: before = 0 } = plannedAt(plan, Math.max(0, done.length - 1));
  const last = done.at(-1)?.weightKg ?? 0;
  return before > 0 ? Math.round(((last / before) * share) / 2.5) * 2.5 : 0;
}

/**
 * Série à faire après celles du jour (`done`), dans la forme des propositions du coach : le
 * programme décide, rien n'est recalculé. Null : cet exercice ne vient pas d'un programme.
 */
export function plannedLoad(
  target: ExerciseTarget | undefined,
  done: DoneSets,
  maxKg = 0,
): LoadPlan | null {
  if (!target?.plan?.length) return null;
  const { weightKg: written, reps, rpe, max } = plannedAt(target.plan, done.length);
  const asked = written || loadFromLast(target.plan, done);
  const weightKg = maxKg > 0 ? Math.min(asked, maxKg) : asked;
  const reserve = max
    ? `Série au maximum : le plus de répétitions propres possible, ${reps} au moins.`
    : !written && !done.length
      ? '1RM inconnu : commence léger, chaque série se cale sur celle d’avant.'
      : '';
  return {
    weightKg,
    reps,
    rpe,
    action: written ? 'planned' : 'first',
    reason: target.why ?? '',
    details: weightKg < asked ? [`Le programme demande ${dec(asked)} kg.`] : [],
    referenceLabel: '',
    referenceWeightKg: null,
    minReps: Math.max(1, reps - 1),
    maxReps: reps,
    ...(max && { max }),
    ...(reserve && { reserve }),
  };
}

/**
 * Même charge écrite que la série d'avant : celle qu'on vient de mettre est gardée, rien à
 * retaper. Null : première série, ou autre charge.
 */
export function keptLoad(plan: readonly PlannedSet[], done: DoneSets): number | null {
  const prev = done.at(-1)?.weightKg ?? 0;
  if (!(prev > 0)) return null;
  const before = plannedAt(plan, done.length - 1);
  const next = plannedAt(plan, done.length);
  return before.weightKg === next.weightKg && before.share === next.share ? prev : null;
}

/** « 65×5 · 75×5 · 85×5+ · 50×10 (5 fois) » ; charges inconnues : « 5 · 5 · 5+ répétitions ». */
export function planSummary(plan: readonly PlannedSet[]): string {
  const known = plan.some((p) => p.weightKg > 0);
  const runs: Array<{ text: string; n: number }> = [];
  for (const p of plan) {
    const text = `${known ? `${dec(p.weightKg)}×` : ''}${p.reps}${p.max ? '+' : ''}`;
    const last = runs.at(-1);
    if (last?.text === text) last.n++;
    else runs.push({ text, n: 1 });
  }
  const list = runs
    .map(({ text, n }) => (n > 1 ? `${text}\u00a0(${n}\u00a0fois)` : text))
    .join('\u00a0· '); // jamais un point médian en début de ligne
  return known ? list : `${list} répétitions`;
}

/** « Objectif 4 × 8 · 80 kg · RPE 8 » (chronométré : « Objectif 3 séries · RPE 8 »). */
export function targetSummary(target: ExerciseTarget | null | undefined, timed = false): string {
  if (!target) return '';
  const parts = [
    timed ? `${target.sets} série${target.sets > 1 ? 's' : ''}` : `${target.sets} × ${target.reps}`,
  ];
  if (target.weightKg !== undefined) parts.push(`${dec(target.weightKg)} kg`);
  parts.push(`RPE ${dec(target.rpe)}`);
  return `Objectif ${parts.join(' · ')}`;
}
