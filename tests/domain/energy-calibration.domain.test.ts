import { describe, it, expect } from 'vitest';
import {
  STALL_RULES,
  buildNutritionPlan,
  normalizeNutritionPrefs,
  nutritionWeek,
  stallAdvice,
  shiftDay,
  type DayIntake,
  type UserMeasurements,
  type WeightPoint,
} from '@kinetic/core';

const TODAY = '2026-12-15';
const man = (goal: UserMeasurements['goal']): UserMeasurements => ({
  sex: 'male',
  ageYears: 28,
  heightCm: 178,
  weightKg: 72.7,
  bodyFatPct: null,
  activity: 'moderate',
  goal,
});

/** 28 jours notés à `kcal` (jours avant aujourd'hui). */
function intakes(kcal: number, days = 28): DayIntake[] {
  return Array.from({ length: days }, (_, i) => ({
    date: shiftDay(TODAY, -(i + 1)),
    kcal,
    proteinG: 150,
    carbsG: 200,
    fatG: 70,
    logged: true,
    meals: [],
  }));
}

/** Pesées tous les 3 jours, du jour −28 à aujourd'hui, pente `kgPerWeek`. */
function weights(start: number, kgPerWeek: number): WeightPoint[] {
  const out: WeightPoint[] = [];
  for (let d = -28; d <= 0; d += 3)
    out.push({ date: shiftDay(TODAY, d), weight: start + ((d + 28) / 7) * kgPerWeek });
  return out;
}

const target = (goal: UserMeasurements['goal']) => buildNutritionPlan(man(goal)).targetKcal;

describe('objectif calculé sur la maintenance mesurée', () => {
  it('remplace la formule, garde l’écart et les planchers', () => {
    const formula = buildNutritionPlan(man('lose_fat'));
    expect(formula.measuredMaintenance).toBeUndefined();
    const p = buildNutritionPlan(man('lose_fat'), { maintenanceKcal: 2400 });
    expect(p.tdeeKcal).toBe(2400);
    expect(p.targetKcal).toBe(1920); // −20 %
    expect(p.measuredMaintenance).toBe(true);
    expect(p.notes[0]).toMatch(/^Maintenance mesurée/);
    // Plancher : jamais sous le métabolisme de base (1 705 kcal ici) ni 1 500 kcal (homme).
    expect(formula.bmrKcal).toBe(1705);
    expect(buildNutritionPlan(man('lose_fat'), { maintenanceKcal: 2000 }).targetKcal).toBe(1705);
    // Maintenance mesurée sous ce plancher : on reste à la maintenance.
    // (arrondi des macros : à quelques kcal près).
    const low = buildNutritionPlan(man('lose_fat'), { maintenanceKcal: 1650 }).targetKcal;
    expect(Math.abs(low - 1650)).toBeLessThanOrEqual(5);
    // Prise : +5 kcal/kg, plafonné à +350.
    expect(buildNutritionPlan(man('gain_muscle'), { maintenanceKcal: 2800 }).targetKcal).toBe(3150);
    // Valeur absurde : ignorée.
    expect(buildNutritionPlan(man('lose_fat'), { maintenanceKcal: 300 }).tdeeKcal).toBe(
      formula.tdeeKcal,
    );
  });

  it('réglages : maintenance acceptée gardée seulement si plausible', () => {
    expect(
      normalizeNutritionPrefs({ calibratedKcal: 2010.4, calibratedAt: '2026-12-01' }),
    ).toMatchObject({ calibratedKcal: 2010, calibratedAt: '2026-12-01', stallDismissedAt: null });
    expect(
      normalizeNutritionPrefs({ calibratedKcal: 90, calibratedAt: '2026-12-01' }),
    ).toMatchObject({ calibratedKcal: null, calibratedAt: null });
    expect(normalizeNutritionPrefs({}).calibratedKcal).toBeNull();
  });
});

describe('stagnation du poids', () => {
  const base = (goal: UserMeasurements['goal'], kcal: number, kgPerWeek: number) => ({
    measures: man(goal),
    intakes: intakes(kcal),
    weights: weights(72.7, kgPerWeek),
    targetKcal: target(goal),
    today: TODAY,
  });

  it('perte : poids stable sous l’objectif → objectif plus bas, sur la maintenance réelle', () => {
    const t = target('lose_fat');
    const a = stallAdvice(base('lose_fat', t - 400, 0));
    expect(a.kind).toBe('adjust');
    if (a.kind !== 'adjust') return;
    expect(a.maintenanceKcal).toBe(Math.round((t - 400) / 50) * 50);
    expect(a.newTargetKcal).toBeLessThan(t);
    expect(t - a.newTargetKcal).toBeLessThanOrEqual(STALL_RULES.maxStepKcal);
    expect(a.title).toBe('Ton poids ne baisse pas');
    expect(a.text).toMatch(/ton poids est resté stable/);
    expect(a.text).toMatch(/Pour perdre du poids, vise/);
  });

  it('prise : poids stable au niveau de l’objectif → objectif plus haut', () => {
    const t = target('gain_muscle');
    const a = stallAdvice(base('gain_muscle', t, 0.02));
    expect(a.kind).toBe('adjust');
    if (a.kind !== 'adjust') return;
    expect(a.newTargetKcal).toBeGreaterThan(t);
    expect(a.newTargetKcal - t).toBeLessThanOrEqual(STALL_RULES.maxStepKcal);
    expect(a.title).toBe('Ton poids ne monte pas');
    expect(a.text).toMatch(/Pour prendre du poids, vise/);
  });

  it('objectif non tenu : on conseille de le tenir, sans le changer', () => {
    const lose = stallAdvice(base('lose_fat', target('lose_fat') + 300, 0));
    expect(lose.kind).toBe('adherence');
    if (lose.kind === 'adherence') expect(lose.text).toMatch(/au-dessus de ton objectif/);
    const gain = stallAdvice(base('gain_muscle', target('gain_muscle') - 300, 0));
    expect(gain.kind).toBe('adherence');
    if (gain.kind === 'adherence') expect(gain.text).toMatch(/en dessous de ton objectif/);
  });

  it('le poids suit l’objectif : rien', () => {
    expect(stallAdvice(base('lose_fat', target('lose_fat'), -0.4)).kind).toBe('none');
    expect(stallAdvice(base('gain_muscle', target('gain_muscle'), 0.25)).kind).toBe('none');
  });

  it('autres buts ou données insuffisantes : rien', () => {
    expect(stallAdvice(base('maintain', 2400, 0)).kind).toBe('none');
    expect(stallAdvice(base('recomp', 2400, 0)).kind).toBe('none');
    expect(stallAdvice({ ...base('lose_fat', 2000, 0), measures: null }).kind).toBe('none');
    // Moins de 3 semaines notées.
    expect(stallAdvice({ ...base('lose_fat', 2000, 0), intakes: intakes(2000, 14) }).kind).toBe(
      'none',
    );
    // Trop peu de pesées.
    expect(
      stallAdvice({ ...base('lose_fat', 2000, 0), weights: weights(72.7, 0).slice(0, 3) }).kind,
    ).toBe('none');
    expect(stallAdvice({ ...base('lose_fat', 2000, 0), targetKcal: null }).kind).toBe('none');
  });

  it('attend 3 semaines après un ajustement, 7 jours après « Plus tard »', () => {
    const b = base('lose_fat', target('lose_fat') - 400, 0);
    expect(stallAdvice({ ...b, calibratedAt: shiftDay(TODAY, -10) }).kind).toBe('none');
    expect(stallAdvice({ ...b, calibratedAt: shiftDay(TODAY, -21) }).kind).toBe('adjust');
    expect(stallAdvice({ ...b, dismissedAt: shiftDay(TODAY, -3) }).kind).toBe('none');
    expect(stallAdvice({ ...b, dismissedAt: shiftDay(TODAY, -7) }).kind).toBe('adjust');
  });

  it('écart trop faible avec l’objectif actuel : rien à proposer', () => {
    // Maintenance réelle 1 750 kcal : le plancher (1 705) laisse un objectif de 1 700,
    // à 50 kcal de l'objectif actuel : pas de proposition.
    const b = base('lose_fat', 1750, 0);
    expect(stallAdvice({ ...b, targetKcal: 1750 }).kind).toBe('none');
    expect(stallAdvice({ ...b, targetKcal: 1900 }).kind).toBe('adjust');
  });
});

describe('stagnation : plancher et arrondi', () => {
  it('moins que la dépense au repos : journal incomplet, l’objectif ne descend pas', () => {
    // 1 250 kcal notées sans maigrir, pour 1 705 kcal au repos : il manque des repas.
    for (const targetKcal of [target('lose_fat'), 1700]) {
      const input = {
        measures: man('lose_fat'),
        intakes: intakes(1250),
        weights: weights(72.7, 0),
        targetKcal,
        today: TODAY,
      };
      const advice = nutritionWeek(input)?.advice;
      expect(advice?.kind).toBe('adherence');
      expect(advice?.text).toMatch(/moins que ce que ton corps dépense au repos \(1\s705 kcal\)/);
      expect(advice?.text).toMatch(/il manque donc des aliments dans ton journal/);
    }
  });

  it('perte : l’objectif proposé est toujours sous la maintenance mesurée', () => {
    for (const activity of ['light', 'moderate', 'active', 'very_active'] as const)
      for (let kcal = 1750; kcal <= 2600; kcal += 50) {
        const measures = { ...man('lose_fat'), activity };
        const a = stallAdvice({
          measures,
          intakes: intakes(kcal),
          weights: weights(72.7, 0),
          targetKcal: buildNutritionPlan(measures).targetKcal,
          today: TODAY,
        });
        if (a.kind !== 'adjust') continue;
        expect(a.newTargetKcal, `${activity} ${kcal}`).toBeLessThan(a.maintenanceKcal);
        expect(a.avgKcal - a.newTargetKcal).toBeLessThanOrEqual(STALL_RULES.maxStepKcal + 25);
      }
  });

  it('objectif bloqué au métabolisme de base : le dit, écart arrondi à 50 kcal', () => {
    const t = buildNutritionPlan(man('lose_fat')).targetKcal; // 2 114
    const a = stallAdvice({
      measures: man('lose_fat'),
      intakes: intakes(1750),
      weights: weights(72.7, 0),
      targetKcal: t,
      today: TODAY,
    });
    expect(a.kind).toBe('adjust');
    if (a.kind !== 'adjust') return;
    expect(a.newTargetKcal).toBe(1700);
    expect(a.text).toMatch(/vise 1.700 kcal par jour \(−400 kcal\)/);
    expect(a.text).toMatch(/ne descend pas sous ton métabolisme de base/);
  });
});
