/**
 * Sources : Mifflin-St Jeor (1990), ISSN 2023, ACSM/AND/DC 2016, Helms 2014
 */

export type Sex = 'male' | 'female';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';
export type Goal = 'lose_fat' | 'gain_muscle' | 'recomp' | 'performance' | 'maintain';

export interface UserMeasurements {
  sex: Sex;
  ageYears: number;
  heightCm: number;
  weightKg: number;
  bodyFatPct: number | null;
  activity: ActivityLevel;
  goal: Goal;
}

export interface MacroTarget {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  waterMl: number;
}

export interface NutritionPlan {
  bmrKcal: number;
  tdeeKcal: number;
  targetKcal: number;
  macros: MacroTarget;
  notes: string[];
  /** true : `tdeeKcal` est la maintenance mesurée (et non la formule). */
  measuredMaintenance?: boolean;
  weeklyFatLossG: number | null;
}

const ACTIVITY_MULT: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

export function bmrKcal(m: UserMeasurements): number {
  if (m.bodyFatPct && m.bodyFatPct > 5 && m.bodyFatPct < 60) {
    // Katch-McArdle — plus précis si % MG connu
    return Math.round(370 + 21.6 * m.weightKg * (1 - m.bodyFatPct / 100));
  }
  // Mifflin-St Jeor
  const base = 10 * m.weightKg + 6.25 * m.heightCm - 5 * m.ageYears;
  return Math.round(m.sex === 'male' ? base + 5 : base - 161);
}

export function tdeeKcal(m: UserMeasurements): number {
  return Math.round(bmrKcal(m) * ACTIVITY_MULT[m.activity]);
}

const SEXES: readonly Sex[] = ['male', 'female'];
const ACTIVITIES = Object.keys(ACTIVITY_MULT) as ActivityLevel[];
const GOALS: readonly Goal[] = ['lose_fat', 'gain_muscle', 'recomp', 'performance', 'maintain'];

/** Bornes plausibles d'un adulte : au-delà, les équations ne sont plus valables. */
export const MEASUREMENT_BOUNDS = {
  ageYears: [12, 100],
  heightCm: [120, 230],
  weightKg: [30, 250],
} as const;

function inRange(v: unknown, [min, max]: readonly [number, number]): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;
}

/**
 * Valide un profil lu du stockage avant tout calcul. Sexe, âge, taille et poids
 * sont indispensables et bornés (sinon null : pas de plan faux, avec NaN).
 * Activité et objectif inconnus retombent sur « modéré » et « maintien » ;
 * un % de masse grasse hors 5–60 % est ignoré.
 */
export function toUserMeasurements(raw: unknown): UserMeasurements | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const sex = SEXES.includes(r['sex'] as Sex) ? (r['sex'] as Sex) : null;
  const ageYears = inRange(r['ageYears'], MEASUREMENT_BOUNDS.ageYears);
  const heightCm = inRange(r['heightCm'], MEASUREMENT_BOUNDS.heightCm);
  const weightKg = inRange(r['weightKg'], MEASUREMENT_BOUNDS.weightKg);
  if (!sex || ageYears === null || heightCm === null || weightKg === null) return null;
  return {
    sex,
    ageYears,
    heightCm,
    weightKg,
    bodyFatPct: inRange(r['bodyFatPct'], [5, 60]),
    activity: ACTIVITIES.includes(r['activity'] as ActivityLevel)
      ? (r['activity'] as ActivityLevel)
      : 'moderate',
    goal: GOALS.includes(r['goal'] as Goal) ? (r['goal'] as Goal) : 'maintain',
  };
}

/** Plancher calorique d'un déficit sans suivi : jamais sous le métabolisme de base. */
const MIN_KCAL: Record<Sex, number> = { female: 1200, male: 1500 };

/**
 * Poids de référence des protéines : le poids réel, plafonné à celui d'un IMC de 25.
 * Les g/kg de l'ISSN sont établis sur des sportifs à masse grasse modérée ; appliqués
 * au poids total d'une personne en surpoids, ils surestiment le besoin (la masse
 * grasse n'en demande pas). Même principe que le « poids ajusté » en diététique.
 */
export function proteinReferenceKg(m: UserMeasurements): number {
  const h = m.heightCm / 100;
  return Math.min(m.weightKg, 25 * h * h);
}

export interface NutritionPlanOptions {
  /**
   * Maintenance mesurée sur les données de l'utilisateur (apports notés et pesées,
   * energy-calibration.domain) : remplace l'estimation par formule si elle est plausible.
   */
  maintenanceKcal?: number | null;
}

/** Maintenance mesurée retenue : 1 200 à 5 000 kcal, sinon ignorée. */
export function plausibleMaintenance(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 1200 && v <= 5000
    ? Math.round(v)
    : null;
}

export function buildNutritionPlan(
  m: UserMeasurements,
  opts: NutritionPlanOptions = {},
): NutritionPlan {
  const bmr = bmrKcal(m);
  const measured = plausibleMaintenance(opts.maintenanceKcal);
  const tdee = measured ?? tdeeKcal(m);
  const deltas: Record<Goal, number> = {
    lose_fat: Math.max(-700, Math.round(-tdee * 0.2)),
    gain_muscle: Math.min(350, Math.round(5 * m.weightKg)),
    recomp: Math.round(-tdee * 0.08),
    performance: 0,
    maintain: 0,
  };
  const notes: string[] = [
    measured
      ? 'Maintenance mesurée sur tes repas notés et tes pesées.'
      : 'Calculs TDEE ±10 % — réévalue si poids stagne 2 semaines.',
  ];

  let target = Math.round(tdee + deltas[m.goal]);
  // Plancher : un déficit ne descend ni sous le métabolisme de base, ni sous
  // 1200 (femme) / 1500 kcal (homme), seuils usuels d'un régime sans suivi médical.
  // Si l'estimation d'entretien est elle-même plus basse, on reste à l'entretien.
  const floor = Math.min(tdee, Math.max(bmr, MIN_KCAL[m.sex]));
  if (target < tdee && target < floor) {
    target = floor;
    notes.push(
      'Déficit limité : ton besoin estimé est bas. Pour aller plus loin, demande conseil à un professionnel de santé.',
    );
  }

  // Protéines : ISSN 2017/2023 — 1.6 g/kg suffit à la plupart ; en déficit, des
  // apports plus hauts (≈ 2.3–3.1 g/kg de masse maigre, Helms 2014) limitent la perte
  // musculaire. 2.4 g/kg du poids de référence reste dans cette fourchette.
  const protFactors: Record<Goal, number> = {
    lose_fat: 2.4,
    gain_muscle: 1.8,
    recomp: 2.2,
    performance: 1.8,
    maintain: 1.6,
  };
  // Plafond à 35 % des kcal : un déficit marqué ne pousse pas les protéines à des
  // niveaux irréalistes qui écraseraient glucides et lipides.
  const proteinG = Math.round(
    Math.min(proteinReferenceKg(m) * protFactors[m.goal], (target * 0.35) / 4),
  );

  // Lipides : 28 % des kcal, jamais sous 0.5 g/kg. Glucides : le reste, au moins 100 g.
  const fatMin = Math.round(0.5 * m.weightKg);
  let fatG = Math.max(fatMin, Math.round((target * 0.28) / 9));
  let carbsG = Math.round((target - proteinG * 4 - fatG * 9) / 4);
  if (carbsG < 100) {
    // Glucides sous leur minimum : on prend d'abord sur les lipides, jusqu'à leur plancher.
    carbsG = 100;
    fatG = Math.max(fatMin, Math.floor((target - proteinG * 4 - carbsG * 4) / 9));
  }
  // Les macros affichées font toujours le total annoncé : si les planchers le
  // dépassent encore (cas extrême), c'est la cible qui suit, pas l'inverse.
  target = Math.max(target, proteinG * 4 + carbsG * 4 + fatG * 9);

  if (m.goal === 'lose_fat')
    notes.push('Cible : −0,5 à 1 % du poids / semaine (préserver la masse).');
  if (m.goal === 'gain_muscle')
    notes.push('Cible : +0,25 à 0,5 % du poids / semaine (au-delà, surtout du gras).');
  if (proteinG / m.weightKg >= 2) notes.push('Protéines élevées : 4–5 prises de 30–40 g / repas.');

  const delta = target - tdee;
  return {
    bmrKcal: bmr,
    tdeeKcal: tdee,
    targetKcal: target,
    macros: {
      kcal: target,
      proteinG,
      carbsG,
      fatG,
      fiberG: m.sex === 'male' ? 38 : 25,
      waterMl: Math.round(
        m.weightKg * 35 + (['active', 'very_active'].includes(m.activity) ? 500 : 0),
      ),
    },
    notes,
    ...(measured ? { measuredMaintenance: true } : {}),
    weeklyFatLossG: delta < 0 ? Math.round(((-delta * 7) / 7700) * 1000) : null,
  };
}

export interface MealTiming {
  mealName: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  notes: string;
}

export function mealTimingPlan(plan: NutritionPlan, training: boolean): MealTiming[] {
  const m = plan.macros;
  if (!training)
    return [
      {
        mealName: 'Matin',
        kcal: Math.round(m.kcal * 0.35),
        proteinG: Math.round(m.proteinG * 0.34),
        carbsG: Math.round(m.carbsG * 0.4),
        fatG: Math.round(m.fatG * 0.3),
        notes: "Œufs, fromage blanc, flocons d'avoine.",
      },
      {
        mealName: 'Déjeuner',
        kcal: Math.round(m.kcal * 0.35),
        proteinG: Math.round(m.proteinG * 0.34),
        carbsG: Math.round(m.carbsG * 0.35),
        fatG: Math.round(m.fatG * 0.35),
        notes: 'Repas équilibré — glucides légèrement réduits jour repos.',
      },
      {
        mealName: 'Dîner',
        kcal: Math.round(m.kcal * 0.3),
        proteinG: Math.round(m.proteinG * 0.32),
        carbsG: Math.round(m.carbsG * 0.25),
        fatG: Math.round(m.fatG * 0.35),
        notes: 'Protéines lentes (caséine, œufs), légumes à volonté.',
      },
    ];
  return [
    {
      mealName: 'Matin',
      kcal: Math.round(m.kcal * 0.28),
      proteinG: Math.round(m.proteinG * 0.24),
      carbsG: Math.round(m.carbsG * 0.28),
      fatG: Math.round(m.fatG * 0.28),
      notes: 'Petit-déjeuner complet.',
    },
    {
      mealName: 'Pré-séance (−90 min)',
      kcal: Math.round(m.kcal * 0.2),
      proteinG: Math.round(m.proteinG * 0.2),
      carbsG: Math.round(m.carbsG * 0.3),
      fatG: Math.round(m.fatG * 0.1),
      notes: 'Glucides complexes + protéines légères. Limiter lipides.',
    },
    {
      mealName: 'Post-séance (< 2 h)',
      kcal: Math.round(m.kcal * 0.25),
      proteinG: Math.round(m.proteinG * 0.3),
      carbsG: Math.round(m.carbsG * 0.25),
      fatG: Math.round(m.fatG * 0.15),
      notes: 'Protéines et glucides : un repas normal suffit, l’heure exacte compte peu.',
    },
    {
      mealName: 'Dîner',
      kcal: Math.round(m.kcal * 0.27),
      proteinG: Math.round(m.proteinG * 0.26),
      carbsG: Math.round(m.carbsG * 0.17),
      fatG: Math.round(m.fatG * 0.47),
      notes: 'Caséine ou œufs — lipides OK le soir.',
    },
  ];
}

export function macroProgress(
  consumed: { kcal: number; proteinG: number; carbsG: number; fatG: number },
  target: MacroTarget,
) {
  const pct = (a: number, b: number) => Math.min(150, Math.round((a / Math.max(1, b)) * 100));
  const kcalPct = pct(consumed.kcal, target.kcal);
  const proteinPct = pct(consumed.proteinG, target.proteinG);
  const carbsPct = pct(consumed.carbsG, target.carbsG);
  const fatPct = pct(consumed.fatG, target.fatG);
  return {
    kcalPct,
    proteinPct,
    carbsPct,
    fatPct,
    score: Math.round((proteinPct * 2 + carbsPct + fatPct + kcalPct) / 5),
  };
}
