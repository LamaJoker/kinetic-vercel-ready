/**
 * Séance d'un programme publié : chaque série a sa charge et ses répétitions, écrites d'avance.
 */
import { describe, expect, it } from 'vitest';
import { adaptPlan } from '../../packages/core/src/domain/coach.domain.js';
import {
  keptLoad,
  normalizeTarget,
  plannedLoad,
  planSummary,
  targetFromLine,
  type ExerciseTarget,
  type PlannedSet,
} from '../../packages/core/src/domain/exercise-target.domain.js';
import { replaceExercise } from '../../packages/core/src/domain/exercise-substitution.domain.js';

/** 5/3/1, première semaine : trois séries qui montent, puis 5 × 10. */
const PLAN: PlannedSet[] = [
  { weightKg: 65, reps: 5, rpe: 6 },
  { weightKg: 75, reps: 5, rpe: 7 },
  { weightKg: 85, reps: 5, rpe: 9, max: true },
  ...Array.from({ length: 5 }, () => ({ weightKg: 50, reps: 10, rpe: 6 })),
];
const line = {
  exerciseId: 'sq',
  sets: PLAN.length,
  targetReps: 5,
  targetRpe: 8,
  plan: PLAN,
  why: 'Calculé d’après ton 1RM (110 kg).',
};
const target = targetFromLine(line);
const done = (...kg: number[]) => kg.map((weightKg) => ({ weightKg }));
/** Le même programme sans 1RM : seule la part de la base est connue. */
const UNKNOWN = PLAN.map((p) => ({ ...p, weightKg: 0, share: p.weightKg / 100 }));

describe('objectif d’une séance de programme', () => {
  it('garde les séries écrites et leur explication ; un modèle ordinaire n’en a pas', () => {
    expect(target).toEqual({ sets: 8, reps: 5, rpe: 8, plan: PLAN, why: line.why });
    expect(targetFromLine({ ...line, plan: [] })).toEqual({ sets: 8, reps: 5, rpe: 8 });
  });

  it('objectif enregistré à la main : il remplace les séries du programme', () => {
    const own = normalizeTarget({ ...target, sets: 3, weightKg: 80 });
    expect(own).toEqual({ sets: 3, reps: 5, rpe: 8, weightKg: 80 });
  });
});

describe('charge de la série à faire', () => {
  it('suit le programme série par série, puis répète la dernière', () => {
    const seen = [0, 1, 2, 3, 7, 12].map((n) => {
      const p = plannedLoad(target, done(...Array.from({ length: n }, () => 60)))!;
      return `${p.weightKg}×${p.reps}${p.max ? '+' : ''}`;
    });
    expect(seen).toEqual(['65×5', '75×5', '85×5+', '50×10', '50×10', '50×10']);
    expect(plannedLoad(target, [])).toMatchObject({ action: 'planned', rpe: 6, reason: line.why });
    expect(plannedLoad({ sets: 3, reps: 5, rpe: 8 }, [])).toBeNull();
    expect(plannedLoad(undefined, [])).toBeNull();
  });

  it('« + » : dit de faire le plus de répétitions possible, les autres séries non', () => {
    expect(plannedLoad(target, done(65, 75))!.reserve).toBe(
      'Série au maximum : le plus de répétitions propres possible, 5 au moins.',
    );
    expect(plannedLoad(target, done(65))).not.toHaveProperty('reserve');
  });

  it('1RM inconnu : première charge au choix, puis chaque série se cale sur celle d’avant', () => {
    const unknown = { ...target, plan: UNKNOWN };
    expect(plannedLoad(unknown, [])).toMatchObject({ action: 'first', weightKg: 0, reps: 5 });
    const loads = [done(60), done(60, 70), done(60, 70, 80)].map(
      (sets) => plannedLoad(unknown, sets)!.weightKg,
    );
    // 60 / 0,65 × 0,75 = 69,2 ; 70 / 0,75 × 0,85 = 79,3 ; 80 / 0,85 × 0,5 = 47,1.
    expect(loads).toEqual([70, 80, 47.5]);
    expect(plannedLoad(unknown, done(0))).toMatchObject({ action: 'first', weightKg: 0 });
  });

  it('charge max disponible : jamais dépassée, et c’est dit', () => {
    expect(plannedLoad(target, done(65, 75), 80)).toMatchObject({
      weightKg: 80,
      details: ['Le programme demande 85 kg.'],
    });
    expect(plannedLoad(target, [], 80)).toMatchObject({ weightKg: 65, details: [] });
  });

  it('même série plusieurs fois : la charge qu’on vient de mettre est gardée', () => {
    expect(keptLoad(PLAN, [])).toBeNull();
    expect(keptLoad(PLAN, done(60))).toBeNull(); // la suivante est plus lourde : 75 kg
    expect(keptLoad(PLAN, done(65, 75, 85))).toBeNull(); // la suivante est plus légère : 50 kg
    expect(keptLoad(PLAN, done(65, 75, 85, 45))).toBe(45);
    expect(keptLoad(PLAN, done(65, 75, 85, 50, 50, 50, 50, 47.5))).toBe(47.5); // série en plus
    // Charges inconnues : pareil, seulement quand la série demande la même part.
    expect(keptLoad(UNKNOWN, done(40))).toBeNull();
    expect(keptLoad(UNKNOWN, done(60, 70, 80, 45))).toBe(45);
    expect(keptLoad(UNKNOWN, done(60, 70, 80, 0))).toBeNull();
  });

  it('séance adaptée : plus légère, et plus de série au maximum', () => {
    const top = plannedLoad(target, done(65, 75))!;
    const light = adaptPlan(top, 'alleger_10', { incrementKg: 2.5 });
    expect(light).toMatchObject({
      weightKg: 75,
      reserve: 'Séance adaptée : arrête-toi à 5 reps, pas de série au maximum.',
    });
    expect(light).not.toHaveProperty('max');
    // Même charge, moins de séries : la charge du programme reste.
    expect(adaptPlan(top, 'moins_de_series').weightKg).toBe(85);
    expect(adaptPlan(plannedLoad(target, [])!, 'garder')).not.toHaveProperty('reserve');
  });
});

describe('résumé des séries', () => {
  it('groupe les séries identiques, marque la série au maximum', () => {
    expect(planSummary(PLAN)).toBe('65×5\u00a0· 75×5\u00a0· 85×5+\u00a0· 50×10\u00a0(5\u00a0fois)');
    expect(planSummary([{ weightKg: 62.5, reps: 1, rpe: 9, max: true }])).toBe('62,5×1+');
  });

  it('charges inconnues : seulement les répétitions', () => {
    expect(planSummary(UNKNOWN)).toBe(
      '5\u00a0(2\u00a0fois)\u00a0· 5+\u00a0· 10\u00a0(5\u00a0fois) répétitions',
    );
  });
});

describe('exercice remplacé pendant une séance de programme', () => {
  const entry = (sets: number) => ({
    exerciseId: 'sq',
    sets: Array.from({ length: sets }, () => ({})),
    target: target as ExerciseTarget,
  });

  it('les charges valaient pour l’autre exercice : elles ne suivent pas', () => {
    expect(replaceExercise([entry(0)], 'sq', 'lp')).toEqual([
      { exerciseId: 'lp', sets: [], target: { sets: 8, reps: 5, rpe: 8 } },
    ]);
  });

  it('séries déjà faites : elles gardent leurs charges écrites, le nouveau prend le reste', () => {
    const [kept, next] = replaceExercise([entry(3)], 'sq', 'lp');
    expect(kept!.target).toMatchObject({ sets: 3, plan: PLAN.slice(0, 3), why: line.why });
    expect(next!.target).toEqual({ sets: 5, reps: 5, rpe: 8 });
  });
});
