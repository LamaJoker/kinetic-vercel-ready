/**
 * Point de la semaine (Nutrition) : résumé des 7 derniers jours et une seule correction,
 * dans l'ordre poids du profil → vitesse → stagnation → apports → protéines → pesée.
 */
import { describe, expect, it } from 'vitest';
import {
  buildNutritionPlan,
  currentWeight,
  nutritionWeek,
  refineSuggestions,
  shiftDay,
  type DayIntake,
  type UserMeasurements,
  type WeekInput,
} from '@kinetic/core';

const TODAY = '2026-12-19';
const men = (goal: UserMeasurements['goal'], weightKg = 78): UserMeasurements => ({
  sex: 'male',
  ageYears: 28,
  heightCm: 180,
  weightKg,
  bodyFatPct: null,
  activity: 'moderate',
  goal,
});
const eat = (kcal: number, n = 28, proteinG = 140): DayIntake[] =>
  Array.from({ length: n }, (_, i) => ({
    date: shiftDay(TODAY, -(i + 1)),
    kcal,
    proteinG,
    carbsG: 300,
    fatG: 80,
    logged: true,
    items: 4,
    meals: [],
  })) as unknown as DayIntake[];
/** Pesées tous les 2 jours, finissant à `end` kg, à `perWeek` kg par semaine. */
const weigh = (end: number, perWeek: number, span = 27) => {
  const out = [];
  for (let d = -span; d <= 0; d += 2)
    out.push({ date: shiftDay(TODAY, d), weight: end + (d / 7) * perWeek });
  return out;
};
const input = (o: Partial<WeekInput> & { measures: UserMeasurements }): WeekInput => ({
  intakes: eat(3000),
  weights: [],
  targetKcal: buildNutritionPlan(o.measures).targetKcal,
  today: TODAY,
  ...o,
});
const kind = (i: WeekInput) => nutritionWeek(i)?.advice?.kind ?? null;

describe('poids du profil dépassé', () => {
  const m = men('lose_fat', 92);
  const w = [
    { date: shiftDay(TODAY, -31), weight: 74.3 },
    { date: shiftDay(TODAY, -21), weight: 72.4 },
  ];
  it('propose l’objectif du poids actuel, avec les deux poids et la date', () => {
    const a = nutritionWeek(input({ measures: m, weights: w, intakes: eat(1600) }))!.advice!;
    expect(a).toMatchObject({
      kind: 'weight',
      weightKg: 72.4,
      newTargetKcal: buildNutritionPlan({ ...m, weightKg: 72.4 }).targetKcal,
    });
    expect(a.text).toMatch(/calculé pour 92 kg, mais tu pèses 72,4 kg \(.*28 nov/);
  });
  it('rien si le poids a été saisi après la pesée, si elle est trop vieille, ou l’écart faible', () => {
    expect(kind(input({ measures: m, weights: w, weightSince: shiftDay(TODAY, -5) }))).not.toBe(
      'weight',
    );
    const old = [{ date: shiftDay(TODAY, -120), weight: 72.4 }];
    expect(kind(input({ measures: m, weights: old }))).not.toBe('weight');
    expect(kind(input({ measures: men('gain_muscle', 77), weights: weigh(78.3, 0.3) }))).toBeNull();
  });
  it('une seule pesée aberrante ne change pas l’objectif', () => {
    const typo = [...weigh(78, 0.3).slice(0, -1), { date: TODAY, weight: 87 }];
    expect(currentWeight(typo, TODAY)!.kg).toBeCloseTo(78, 0);
    expect(kind(input({ measures: men('gain_muscle'), weights: typo }))).not.toBe('weight');
  });
});

describe('vitesse du poids', () => {
  const gain = men('gain_muscle');
  it('prise trop rapide : objectif baissé de 250 kcal au plus sous ce qui est mangé', () => {
    const i = input({ measures: gain, weights: weigh(78, 0.7), intakes: eat(2900) });
    const a = nutritionWeek(i)!.advice!;
    if (a.kind !== 'fast') throw new Error(a.kind);
    expect(a.text).toMatch(/0,7 kg par semaine, soit 0,9 % .* 0,25 à 0,5 %/);
    expect(a.newTargetKcal).toBeGreaterThanOrEqual(2900 - 275);
    expect(a.newTargetKcal).toBeLessThan(2900);
    // Le bouton annonce exactement ce que le plan donnera ensuite.
    expect(buildNutritionPlan(gain, { maintenanceKcal: a.maintenanceKcal }).targetKcal).toBe(
      a.newTargetKcal,
    );
  });
  it('16 jours de pesées : trop court pour conclure', () => {
    const r = nutritionWeek(input({ measures: gain, weights: weigh(78, 0.7, 16) }))!;
    expect(r.advice).toBeNull();
    expect(r.calm).toMatch(/monte vite, mais c’est trop tôt/);
    expect(r.rows[2]).toMatchObject({ value: '+0,7 kg/sem.' });
    expect(r.rows[2]!.note).toMatch(/repère : \+0,2 à 0,4 kg, à confirmer$/);
  });
  it('bon rythme : rien à changer, même si le journal est loin sous l’objectif', () => {
    expect(kind(input({ measures: gain, weights: weigh(78, 0.3), intakes: eat(2300) }))).toBeNull();
  });
  it('au-dessus de l’objectif en prise : d’abord y revenir, sans nouveau chiffre', () => {
    const i = input({ measures: gain, weights: weigh(78, 0.8), intakes: eat(3600) });
    expect(nutritionWeek(i)!.advice).toMatchObject({ kind: 'fast-adherence' });
    expect(nutritionWeek(i)!.advice!.text).toMatch(/redescends d’abord/);
  });
  it('perte trop rapide en suivant l’objectif : il remonte', () => {
    const m = men('lose_fat');
    const target = buildNutritionPlan(m).targetKcal;
    const a = nutritionWeek(
      input({ measures: m, weights: weigh(78, -1.2), intakes: eat(target, 28, 170) }),
    )!.advice!;
    if (a.kind !== 'fast') throw new Error(a.kind);
    expect(a.newTargetKcal).toBeGreaterThanOrEqual(target + 100);
    expect(a.newTargetKcal).toBeLessThanOrEqual(target + 300);
  });
  it('objectif déjà ajusté il y a moins de 3 semaines : on attend', () => {
    const i = input({ measures: gain, weights: weigh(78, 0.7), intakes: eat(2900) });
    expect(kind({ ...i, calibratedAt: shiftDay(TODAY, -10) })).toBeNull();
    expect(kind({ ...i, calibratedAt: shiftDay(TODAY, -22) })).toBe('fast');
  });
});

describe('apports, protéines, pesées', () => {
  const m = men('lose_fat', 72.4);
  it('apports très bas : jours incomplets mis à part, dépense au repos rappelée', () => {
    const days = eat(1480, 19, 146);
    days[3] = { ...days[3]!, kcal: 500 };
    const a = nutritionWeek(input({ measures: m, intakes: days }))!.advice!;
    expect(a.kind).toBe('low');
    expect(a.text).toMatch(/1.500 kcal par jour sur 2 semaines, sans compter 1 jour incomplet/);
    expect(a.text).toMatch(/dépense au repos/);
    expect(a.text).toMatch(/tout est noté/);
  });
  it('protéines jugées sur la semaine : un jour bas ne compte pas, une moyenne basse oui', () => {
    const target = buildNutritionPlan(m).targetKcal;
    const ok = eat(target, 14, 140);
    ok[0] = { ...ok[0]!, proteinG: 60 };
    const w = weigh(72.4, -0.5);
    expect(kind(input({ measures: m, intakes: ok, weights: w }))).toBeNull();
    const a = nutritionWeek(input({ measures: m, intakes: eat(target, 14, 90), weights: w }))!;
    expect(a.advice).toMatchObject({ kind: 'protein' });
    expect(a.advice!.text).toMatch(/1,2 g par kg .* environ 30 g/);
  });
  it('tout va bien mais aucune pesée récente : pèse-toi', () => {
    const target = buildNutritionPlan(m).targetKcal;
    const r = nutritionWeek(input({ measures: m, intakes: eat(target) }))!;
    expect(r.advice).toMatchObject({ kind: 'weigh' });
    expect(r.rows[2]).toMatchObject({ value: 'À peser', weigh: true });
  });
});

describe('affichage', () => {
  it('moins de 4 jours notés : pas de résumé ; écarté : rien pendant 7 jours', () => {
    const m = men('gain_muscle');
    expect(nutritionWeek(input({ measures: m, intakes: eat(3000, 3) }))).toBeNull();
    const i = input({ measures: m, weights: weigh(78, 0.3) });
    expect(nutritionWeek({ ...i, dismissedAt: shiftDay(TODAY, -6) })).toBeNull();
    expect(nutritionWeek({ ...i, dismissedAt: shiftDay(TODAY, -7) })?.rows).toHaveLength(3);
  });
  it('stagnation avec changement plafonné : le plan donne le chiffre annoncé', () => {
    const m = men('gain_muscle');
    const read = (kgPerWeek: number) => {
      const a = nutritionWeek(
        input({ measures: m, weights: weigh(78, kgPerWeek), targetKcal: 2300, intakes: eat(3100) }),
      )!.advice!;
      if (a.kind !== 'adjust') throw new Error(a.kind);
      const got = buildNutritionPlan(m, { maintenanceKcal: a.maintenanceKcal }).targetKcal;
      expect(Math.abs(got - a.newTargetKcal)).toBeLessThanOrEqual(10);
      return a.newTargetKcal;
    };
    // Maigrit en mangeant 3 100 kcal : 500 kcal de plus que ce qu'il mange, pas davantage.
    expect(read(-0.4)).toBe(3600);
    // Stable à 3 100 kcal : jamais un objectif sous ce qu'il mange déjà pour prendre du poids.
    expect(read(0)).toBe(3450);
  });
});

describe('le coach regarde l’assiette avant de changer un exercice', () => {
  const p = { avgRpe: 8.5, suggestions: [] };
  it('calories loin de l’objectif, puis protéines basses, sinon rien', () => {
    expect(refineSuggestions(p, { kcalShare: 0.76 })[0]!.detail).toMatch(/76 %/);
    expect(refineSuggestions(p, { kcalShare: 0.95, proteinPerKg: 1.2 })[0]!.title).toMatch(
      /protéines/,
    );
    expect(refineSuggestions(p, { kcalShare: 0.95, proteinPerKg: 1.8 })).toEqual([]);
    expect(refineSuggestions(p, {})).toEqual([]);
  });
});
