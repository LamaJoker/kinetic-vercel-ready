/**
 * Objectifs d'un exercice pendant la séance (séries, reps, poids et RPE visés).
 *
 * Ils vivent dans la séance (`entry.target`), initialisés depuis le modèle au
 * démarrage, modifiables à tout moment (feuille « Objectif »), et peuvent être
 * reportés dans le modèle d'origine (« Garder pour les prochaines fois »).
 * Les séries prévues sont un nombre : le baisser ne supprime jamais une série faite.
 * Pur, zéro I/O.
 */
import {
  clampTemplateLine,
  parseTargetWeight,
  type TemplateLine,
} from './template-editor.domain.js';

export interface ExerciseTarget {
  sets: number;
  reps: number;
  rpe: number;
  /** Poids visé (kg). Absent : pas d'objectif de charge (pré-remplissage habituel). */
  weightKg?: number;
}

/** Saisie brute de la feuille « Objectif » (champs numériques, éventuellement vides). */
export interface TargetInput {
  sets: unknown;
  reps: unknown;
  rpe: unknown;
  weightKg?: unknown;
}

/** Objectif d'une ligne de modèle. */
export function targetFromLine(line: TemplateLine): ExerciseTarget {
  const l = clampTemplateLine(line);
  return {
    sets: l.sets,
    reps: l.targetReps,
    rpe: l.targetRpe,
    ...(l.targetWeightKg !== undefined ? { weightKg: l.targetWeightKg } : {}),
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
      ...(target.weightKg !== undefined ? { targetWeightKg: target.weightKg } : {}),
    });
  const found = template.exercises.some((l) => l.exerciseId === exerciseId);
  const exercises = found
    ? template.exercises.map((l) => (l.exerciseId === exerciseId ? merge(l) : l))
    : [...template.exercises, merge({ exerciseId, sets: 0, targetReps: 0, targetRpe: 0 })];
  return { ...template, exercises, updatedAt: now };
}

const dec = (v: number): string => String(v).replace('.', ',');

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

/**
 * Pré-remplissage de la prochaine série de travail : le poids visé (et les reps
 * visées) s'il existe, sinon `fallback` (dernière fois / coach), sinon rien.
 */
export function targetPrefill<F extends { weightKg: number; reps: number }>(
  target: ExerciseTarget | null | undefined,
  fallback: F | null,
): { weightKg: number; reps: number } | null {
  if (target && target.weightKg !== undefined)
    return { weightKg: target.weightKg, reps: target.reps };
  return fallback ? { weightKg: fallback.weightKg, reps: fallback.reps } : null;
}
