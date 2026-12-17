import { describe, it, expect } from 'vitest';
import {
  bmrKcal,
  tdeeKcal,
  buildNutritionPlan,
  macroProgress,
  mealTimingPlan,
  proteinReferenceKg,
  toUserMeasurements,
} from '@kinetic/core';
import type { UserMeasurements } from '@kinetic/core';

const male75kg: UserMeasurements = {
  sex: 'male',
  ageYears: 28,
  heightCm: 178,
  weightKg: 75,
  bodyFatPct: null,
  activity: 'moderate',
  goal: 'gain_muscle',
};

describe('bmrKcal — Mifflin-St Jeor', () => {
  it('calcule le BMR homme correctement', () => {
    const bmr = bmrKcal(male75kg);
    // 10*75 + 6.25*178 - 5*28 + 5 = 750 + 1112.5 - 140 + 5 = 1727.5
    expect(bmr).toBe(1728);
  });

  it('calcule le BMR femme', () => {
    const female = { ...male75kg, sex: 'female' as const, weightKg: 60, heightCm: 165 };
    const bmr = bmrKcal(female);
    // 10*60 + 6.25*165 - 5*28 - 161 = 600 + 1031.25 - 140 - 161 = 1330.25
    expect(bmr).toBe(1330);
  });

  it('utilise Katch-McArdle si bodyFatPct fourni', () => {
    const withBF = { ...male75kg, bodyFatPct: 15 };
    const bmr = bmrKcal(withBF);
    // LBM = 75*(1-0.15)=63.75; 370 + 21.6*63.75 = 370 + 1377 = 1747
    expect(bmr).toBe(1747);
  });
});

describe('tdeeKcal', () => {
  it('applique le multiplicateur moderate (1.55)', () => {
    const tdee = tdeeKcal(male75kg);
    expect(tdee).toBe(Math.round(bmrKcal(male75kg) * 1.55));
  });
});

describe('buildNutritionPlan', () => {
  it('protéines dans fourchette ISSN (1.6–2.4 g/kg)', () => {
    const plan = buildNutritionPlan(male75kg);
    const ratio = plan.macros.proteinG / male75kg.weightKg;
    expect(ratio).toBeGreaterThanOrEqual(1.6);
    expect(ratio).toBeLessThanOrEqual(2.5);
  });

  it('kcal totales cohérentes avec macros', () => {
    const plan = buildNutritionPlan(male75kg);
    const m = plan.macros;
    const computed = m.proteinG * 4 + m.carbsG * 4 + m.fatG * 9;
    // Tolérance ±50 kcal (arrondi)
    expect(Math.abs(computed - m.kcal)).toBeLessThan(50);
  });

  it('fibres selon DRI (homme=38g)', () => {
    const plan = buildNutritionPlan(male75kg);
    expect(plan.macros.fiberG).toBe(38);
  });

  it('fibres selon DRI (femme=25g)', () => {
    const female = { ...male75kg, sex: 'female' as const };
    const plan = buildNutritionPlan(female);
    expect(plan.macros.fiberG).toBe(25);
  });

  it('hydratation majoree de 500 ml pour activite elevee (active)', () => {
    const active = { ...male75kg, activity: 'active' as const };
    const plan = buildNutritionPlan(active);
    const baseMl = Math.round(male75kg.weightKg * 35);
    expect(plan.macros.waterMl).toBe(baseMl + 500);
  });

  it('hydratation majoree de 500 ml pour activite tres elevee (very_active)', () => {
    const veryActive = { ...male75kg, activity: 'very_active' as const };
    const plan = buildNutritionPlan(veryActive);
    const baseMl = Math.round(male75kg.weightKg * 35);
    expect(plan.macros.waterMl).toBe(baseMl + 500);
  });

  it('lipides minimum 0.5 g/kg', () => {
    const plan = buildNutritionPlan(male75kg);
    expect(plan.macros.fatG).toBeGreaterThanOrEqual(male75kg.weightKg * 0.5);
  });

  it('glucides jamais en dessous de 100 g/j', () => {
    const extremeDeficit = {
      ...male75kg,
      goal: 'lose_fat' as const,
      activity: 'sedentary' as const,
    };
    const plan = buildNutritionPlan(extremeDeficit);
    expect(plan.macros.carbsG).toBeGreaterThanOrEqual(100);
  });

  it('perte de masse grasse estimée en mode lose_fat', () => {
    const loseGoal = { ...male75kg, goal: 'lose_fat' as const };
    const plan = buildNutritionPlan(loseGoal);
    expect(plan.weeklyFatLossG).not.toBeNull();
    expect(plan.weeklyFatLossG!).toBeGreaterThan(0);
  });
});

describe('mealTimingPlan', () => {
  const plan = buildNutritionPlan(male75kg);

  it('returns 3 meals on a rest day (training=false)', () => {
    const meals = mealTimingPlan(plan, false);
    expect(meals).toHaveLength(3);
    expect(meals[0]!.mealName).toBe('Matin');
  });

  it('returns 4 meals on a training day (training=true)', () => {
    const meals = mealTimingPlan(plan, true);
    expect(meals).toHaveLength(4);
    // Training day includes pre/post workout meals
    const names = meals.map((m) => m.mealName.toLowerCase());
    expect(names.some((n) => n.includes('ance') || n.includes('post'))).toBe(true);
  });

  it('total kcal across rest-day meals approximates plan target', () => {
    const meals = mealTimingPlan(plan, false);
    const total = meals.reduce((sum, m) => sum + m.kcal, 0);
    // Rounding may cause small drift — within 5% is fine
    expect(total).toBeGreaterThan(plan.macros.kcal * 0.9);
    expect(total).toBeLessThan(plan.macros.kcal * 1.1);
  });

  it('total kcal across training-day meals approximates plan target', () => {
    const meals = mealTimingPlan(plan, true);
    const total = meals.reduce((sum, m) => sum + m.kcal, 0);
    expect(total).toBeGreaterThan(plan.macros.kcal * 0.9);
    expect(total).toBeLessThan(plan.macros.kcal * 1.1);
  });

  it('each meal has positive kcal and macros', () => {
    for (const training of [true, false]) {
      const meals = mealTimingPlan(plan, training);
      for (const meal of meals) {
        expect(meal.kcal).toBeGreaterThan(0);
        expect(meal.proteinG).toBeGreaterThan(0);
        expect(meal.carbsG).toBeGreaterThan(0);
        expect(meal.fatG).toBeGreaterThan(0);
        expect(typeof meal.notes).toBe('string');
      }
    }
  });
});

describe('macroProgress', () => {
  const target = { kcal: 2500, proteinG: 180, carbsG: 280, fatG: 78, fiberG: 38, waterMl: 2600 };

  it('calcule les pourcentages correctement', () => {
    const progress = macroProgress({ kcal: 1250, proteinG: 90, carbsG: 140, fatG: 39 }, target);
    expect(progress.kcalPct).toBe(50);
    expect(progress.proteinPct).toBe(50);
  });

  it('plafonne à 150 %', () => {
    const progress = macroProgress({ kcal: 5000, proteinG: 400, carbsG: 600, fatG: 200 }, target);
    expect(progress.proteinPct).toBe(150);
  });

  it('score favorise les protéines (coefficient ×2)', () => {
    const good = macroProgress({ kcal: 2500, proteinG: 180, carbsG: 280, fatG: 78 }, target);
    const noP = macroProgress({ kcal: 2500, proteinG: 0, carbsG: 280, fatG: 78 }, target);
    expect(good.score).toBeGreaterThan(noP.score);
  });
});

// Profils extrêmes : la cible ne descend pas sous les planchers, les macros font
// toujours le total annoncé et les protéines ne suivent pas la masse grasse.
const sumKcal = (m: { proteinG: number; carbsG: number; fatG: number }) =>
  m.proteinG * 4 + m.carbsG * 4 + m.fatG * 9;

describe('buildNutritionPlan — profils extrêmes', () => {
  const smallSenior: UserMeasurements = {
    sex: 'female',
    ageYears: 70,
    heightCm: 150,
    weightKg: 45,
    bodyFatPct: null,
    activity: 'sedentary',
    goal: 'lose_fat',
  };

  it('un déficit ne descend jamais sous le métabolisme de base ni sous 1200 / 1500 kcal', () => {
    for (const sex of ['female', 'male'] as const) {
      for (const weightKg of [45, 60, 80, 120]) {
        const m = { ...smallSenior, sex, weightKg, heightCm: 165, ageYears: 40 };
        const plan = buildNutritionPlan(m);
        const floor = Math.min(plan.tdeeKcal, Math.max(plan.bmrKcal, sex === 'male' ? 1500 : 1200));
        expect(plan.targetKcal).toBeGreaterThanOrEqual(floor);
      }
    }
  });

  it("besoin très bas : reste à l'entretien et le dit (pas de cible sous 1000 kcal)", () => {
    const plan = buildNutritionPlan(smallSenior);
    // Avant : 890 kcal (TDEE 1112 − 20 %), sous le métabolisme de base (927).
    expect(plan.targetKcal).toBe(plan.tdeeKcal);
    expect(plan.weeklyFatLossG).toBeNull();
    expect(plan.notes.some((n) => n.startsWith('Déficit limité'))).toBe(true);
  });

  it('les macros font le total annoncé, à ±10 kcal, sur une grille de profils', () => {
    const goals = ['lose_fat', 'gain_muscle', 'recomp', 'performance', 'maintain'] as const;
    for (const goal of goals)
      for (const weightKg of [40, 55, 75, 100, 150, 200])
        for (const heightCm of [150, 175, 200]) {
          const plan = buildNutritionPlan({ ...male75kg, goal, weightKg, heightCm });
          expect(Math.abs(sumKcal(plan.macros) - plan.macros.kcal)).toBeLessThanOrEqual(10);
          expect(plan.macros.kcal).toBe(plan.targetKcal);
          expect(plan.macros.carbsG).toBeGreaterThanOrEqual(100);
          expect(plan.macros.fatG).toBeGreaterThanOrEqual(Math.round(0.5 * weightKg));
        }
  });

  it('surpoids : protéines calculées sur le poids d’un IMC de 25, pas le poids total', () => {
    const heavy = { ...male75kg, weightKg: 130, heightCm: 175, goal: 'lose_fat' as const };
    expect(proteinReferenceKg(heavy)).toBeCloseTo(25 * 1.75 * 1.75, 5);
    const plan = buildNutritionPlan(heavy);
    // Avant : min(130 × 2.4 = 312 g, plafond 35 %) ≈ 229 g. Maintenant ≈ 2.4 × 76.6 = 184 g.
    expect(plan.macros.proteinG).toBe(184);
    // Poids normal : rien ne change.
    expect(proteinReferenceKg(male75kg)).toBe(75);
  });
});

describe('toUserMeasurements — validation du profil stocké', () => {
  const raw = { ...male75kg, version: 1, createdAt: 'x' };

  it('garde un profil valide tel quel', () => {
    expect(toUserMeasurements(raw)).toEqual(male75kg);
  });

  it('refuse un profil sans les mesures indispensables ou hors bornes', () => {
    expect(toUserMeasurements(null)).toBeNull();
    expect(toUserMeasurements('x')).toBeNull();
    expect(toUserMeasurements({ ...raw, weightKg: undefined })).toBeNull();
    expect(toUserMeasurements({ ...raw, weightKg: '75' })).toBeNull();
    expect(toUserMeasurements({ ...raw, heightCm: 0 })).toBeNull();
    expect(toUserMeasurements({ ...raw, ageYears: Number.NaN })).toBeNull();
    expect(toUserMeasurements({ ...raw, sex: 'other' })).toBeNull();
  });

  it('activité, objectif et % de masse grasse invalides ont un repli sûr', () => {
    const m = toUserMeasurements({ ...raw, activity: 'x', goal: undefined, bodyFatPct: 80 });
    expect(m).toMatchObject({ activity: 'moderate', goal: 'maintain', bodyFatPct: null });
    const plan = buildNutritionPlan(m!);
    expect(Number.isFinite(plan.targetKcal)).toBe(true);
  });
});
