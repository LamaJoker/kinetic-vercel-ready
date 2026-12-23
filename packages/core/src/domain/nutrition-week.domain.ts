/**
 * Point de la semaine (Nutrition) : calories, protéines et poids des 7 derniers jours
 * complets, et UNE seule correction, la première qui s'applique :
 *
 *  1. `weight`   objectif calculé pour un poids qui n'est plus le bon (pesées récentes) ;
 *  2. `fast`     poids qui bouge trop vite, sur 3 semaines au moins (avant, l'eau et le
 *                contenu du ventre comptent trop) ;
 *  3. `adjust` / `adherence`  poids qui ne suit pas l'objectif (energy-calibration) ;
 *  4. `low`      apports notés loin sous l'objectif : repas oubliés ou régime trop dur ;
 *  5. `protein`  moins de 1,6 g/kg en moyenne sur la semaine ;
 *  6. `weigh`    aucune pesée récente : impossible de juger les calories.
 *
 * Repères : prise 0,25 à 0,5 % du poids par semaine et 1,6 à 2,2 g/kg de protéines (Iraki
 * 2019), au-delà surtout du gras (Helms 2023) ; perte 0,5 à 1 % par semaine (Helms 2014).
 *
 * Pur — aucune I/O. Rien n'est changé sans l'accord de l'utilisateur.
 */
import {
  STALL_RULES,
  stallAdvice,
  type StallAdvice,
  type StallInput,
} from './energy-calibration.domain.js';
import {
  KCAL_PER_KG,
  daySpan,
  estimateMaintenance,
  formatKcal,
  roundTo50,
  shiftDay,
  summarizeIntakes,
  type WeightPoint,
} from './nutrition-history.domain.js';
import { nutritionShortDate } from './nutrition-day.domain.js';
import {
  bmrKcal,
  buildNutritionPlan,
  proteinReferenceKg,
  type UserMeasurements,
} from './nutrition.domain.js';
import { recentWeeklyTrend } from './body-trend.domain.js';

export const WEEK_RULES = {
  /** Jours notés minimum sur 7 pour afficher le point. */
  minLogged: 4,
  /** Écart entre le poids du profil et les pesées : 2 kg et 3 %. */
  driftKg: 2,
  driftPct: 3,
  /** Une pesée plus ancienne ne corrige plus l'objectif. */
  driftMaxDays: 90,
  /** Vitesse conseillée, en % du poids par semaine. */
  gainPct: [0.25, 0.5],
  losePct: [0.5, 1],
  /** Pesées couvrant presque 3 semaines avant de parler de vitesse. */
  minWeighSpanDays: 20,
  /** Changement maximal proposé par rapport à ce qui est mangé aujourd'hui. */
  maxStepKcal: 250,
  /** Apports sous 85 % de l'objectif (14 jours, 7 notés au moins). */
  lowShare: 0.85,
  lowMinLogged: 7,
  /** Jour sans doute incomplet : moins de la moitié d'un jour habituel. */
  partialShare: 0.5,
  proteinPerKg: 1.6,
  /** Pesée de plus de 7 jours : à refaire. */
  weighEveryDays: 7,
} as const;

export type WeekAdvice =
  | Exclude<StallAdvice, { kind: 'none' }>
  | { kind: 'weight'; title: string; text: string; weightKg: number; newTargetKcal: number }
  | {
      kind: 'fast';
      title: string;
      text: string;
      /** Maintenance à retenir pour que le plan donne `newTargetKcal`. */
      maintenanceKcal: number;
      newTargetKcal: number;
    }
  | { kind: 'fast-adherence' | 'low' | 'protein' | 'weigh'; title: string; text: string };

export interface WeekRow {
  label: string;
  value: string;
  note: string;
  /** Pesée à faire : lien vers la page Poids. */
  weigh?: boolean;
}

export interface NutritionWeek {
  rows: WeekRow[];
  advice: WeekAdvice | null;
  /** Phrase affichée sans correction. */
  calm: string;
}

const CALM = 'Rien à changer : continue comme ça.';

export interface WeekInput extends StallInput {
  /** Jour où le poids du profil a été saisi : une pesée plus ancienne ne le corrige pas. */
  weightSince?: string | null | undefined;
  /** Maintenance mesurée déjà acceptée. */
  calibratedKcal?: number | null | undefined;
}

const dec = (n: number, d = 1): string => n.toFixed(d).replace('.', ',').replace(/,0$/, '');
const median = (xs: readonly number[]): number =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

/** Poids actuel : médiane des 3 dernières pesées d'une même semaine (une faute de frappe seule est ignorée). */
export function currentWeight(
  weights: readonly WeightPoint[],
  today: string,
): { kg: number; date: string } | null {
  const past = weights.filter((w) => w.date <= today);
  const last = past.at(-1);
  if (!last) return null;
  const near = past.slice(-3).filter((w) => daySpan(w.date, last.date) < 7);
  return { kg: near.length < 3 ? last.weight : median(near.map((w) => w.weight)), date: last.date };
}

/** Maintenance (à 10 kcal près) dont le plan donne l'objectif voulu, planchers compris. */
function baseFor(m: UserMeasurements, targetKcal: number): number {
  let best = 1200;
  let gap = Infinity;
  for (let k = 1200; k <= 5000; k += 10) {
    const d = Math.abs(buildNutritionPlan(m, { maintenanceKcal: k }).targetKcal - targetKcal);
    if (d < gap) [gap, best] = [d, k];
  }
  return best;
}

function weightAdvice(input: WeekInput, m: UserMeasurements): WeekAdvice | null {
  const R = WEEK_RULES;
  const now = currentWeight(input.weights, input.today);
  if (!now || daySpan(now.date, input.today) > R.driftMaxDays) return null;
  if (input.weightSince && now.date < input.weightSince) return null;
  const diff = Math.abs(now.kg - m.weightKg);
  if (diff < R.driftKg || (diff / m.weightKg) * 100 < R.driftPct) return null;
  const next = buildNutritionPlan(
    { ...m, weightKg: now.kg },
    { maintenanceKcal: input.calibratedKcal ?? null },
  ).targetKcal;
  return {
    kind: 'weight',
    title: 'Ton poids a changé',
    text: `Ton objectif est calculé pour ${dec(m.weightKg)} kg, mais tu pèses ${dec(now.kg)} kg (${nutritionShortDate(now.date, input.today)}). À ce poids, il passe à ${formatKcal(next)} kcal par jour.`,
    weightKg: now.kg,
    newTargetKcal: next,
  };
}

function fastAdvice(input: WeekInput, m: UserMeasurements, target: number): WeekAdvice | null {
  const R = WEEK_RULES;
  const { today } = input;
  if (m.goal !== 'lose_fat' && m.goal !== 'gain_muscle') return null;
  if (input.calibratedAt && daySpan(input.calibratedAt, today) < STALL_RULES.afterCalibrationDays)
    return null;
  const days = STALL_RULES.windowDays;
  const range = { from: shiftDay(today, -days), to: shiftDay(today, -1), days };
  const e = estimateMaintenance({ intakes: input.intakes, weights: input.weights, range, today });
  if (!e.ok || !e.plausible || e.days < STALL_RULES.minLoggedSpanDays) return null;
  if (e.weighIns < STALL_RULES.minWeighIns || e.weighSpanDays < R.minWeighSpanDays) return null;

  const lose = m.goal === 'lose_fat';
  const kg = currentWeight(input.weights, today)?.kg ?? m.weightKg;
  const pct = ((lose ? -e.kgPerWeek : e.kgPerWeek) / kg) * 100;
  const [low, high] = lose ? R.losePct : R.gainPct;
  if (pct <= high + 0.05) return null;

  const title = lose ? 'Tu perds un peu vite' : 'Tu prends un peu vite';
  const sur = `Sur ${e.weeks} semaines : ${dec(Math.abs(e.kgPerWeek))} kg par semaine, soit ${dec(pct)} % de ton poids. Le repère est de ${dec(low, 2)} à ${dec(high)} % : au-delà, ${lose ? 'tu risques de perdre aussi du muscle' : 'c’est surtout du gras en plus'}.`;
  const off = lose
    ? e.avgKcal < target - STALL_RULES.adherenceKcal
    : e.avgKcal > target + STALL_RULES.adherenceKcal;
  if (off)
    return {
      kind: 'fast-adherence',
      title,
      text: `${sur} Tu es à ${formatKcal(e.avgKcal)} kcal par jour : ${lose ? 'remonte' : 'redescends'} d’abord vers ton objectif de ${formatKcal(target)} kcal.`,
    };
  const extraKg = ((pct - (low + high) / 2) / 100) * kg;
  const step = Math.min(R.maxStepKcal, (extraKg * KCAL_PER_KG) / 7);
  const next = roundTo50(e.avgKcal + (lose ? step : -step));
  if ((lose ? next - target : target - next) < STALL_RULES.minChangeKcal) return null;
  const maintenanceKcal = baseFor(m, next);
  // Ce que le plan donnera vraiment (planchers compris) : le bouton annonce le bon chiffre.
  const newTargetKcal = buildNutritionPlan(m, { maintenanceKcal }).targetKcal;
  return {
    kind: 'fast',
    title,
    text: `${sur} Tu manges environ ${formatKcal(e.avgKcal)} kcal par jour : vise ${formatKcal(newTargetKcal)} kcal.`,
    maintenanceKcal,
    newTargetKcal,
  };
}

function lowAdvice(input: WeekInput, m: UserMeasurements, target: number): WeekAdvice | null {
  const R = WEEK_RULES;
  const from = shiftDay(input.today, -14);
  const kcals = input.intakes
    .filter((d) => d.logged && d.date >= from && d.date < input.today)
    .map((d) => d.kcal);
  if (kcals.length < R.lowMinLogged) return null;
  const usual = median(kcals);
  const full = kcals.filter((k) => k >= usual * R.partialShare);
  const avg = full.reduce((a, b) => a + b, 0) / full.length;
  if (avg >= target * R.lowShare) return null;
  // Le poids avance au bon rythme : les calories conviennent, quoi que dise le journal.
  const trend = recentWeeklyTrend(input.weights, input.today, STALL_RULES.windowDays);
  if (trend !== null) {
    const pct = (trend / m.weightKg) * 100;
    if (m.goal === 'lose_fat' && pct <= -R.losePct[0] && pct >= -R.losePct[1]) return null;
    if (m.goal === 'gain_muscle' && pct >= R.gainPct[0]) return null;
  }
  const partial = kcals.length - full.length;
  const aside = partial
    ? `, sans compter ${partial} jour${partial > 1 ? 's' : ''} incomplet${partial > 1 ? 's' : ''}`
    : '';
  const bmr = bmrKcal(m);
  const rest =
    avg < bmr * 0.95
      ? ` C’est moins que ce que ton corps dépense au repos (${formatKcal(bmr)} kcal).`
      : '';
  return {
    kind: 'low',
    title: 'Tu notes peu de calories',
    text: `Environ ${formatKcal(roundTo50(avg))} kcal par jour sur 2 semaines${aside}, pour un objectif de ${formatKcal(target)} kcal.${rest} Vérifie d’abord que tout est noté (huile, sauces, boissons, grignotage) ; si oui, mange un peu plus : trop bas longtemps, on perd du muscle.`,
  };
}

function weekRows(
  avg: { kcal: number; proteinG: number },
  perKg: number,
  input: WeekInput,
  target: number,
): WeekRow[] {
  const R = WEEK_RULES;
  const { today } = input;
  const last = currentWeight(input.weights, today);
  const stale = !last || daySpan(last.date, today) > R.weighEveryDays;
  const trend = stale ? null : recentWeeklyTrend(input.weights, today, STALL_RULES.windowDays);
  const window = input.weights.filter((w) => w.date > shiftDay(today, -28) && w.date <= today);
  const span = window.length ? daySpan(window[0]!.date, window.at(-1)!.date) : 0;
  const goal = input.measures?.goal;
  const band = goal === 'gain_muscle' ? R.gainPct : goal === 'lose_fat' ? R.losePct : null;
  const sign = goal === 'lose_fat' ? '−' : '+';
  let value = 'À peser';
  let note = last
    ? `dernière pesée : ${nutritionShortDate(last.date, today)}`
    : 'aucune pesée pour l’instant';
  if (last && !stale) {
    value = `${dec(last.kg)} kg`;
    note = 'pèse-toi 2 à 3 fois par semaine pour voir la tendance';
  }
  if (last && trend !== null && span >= 7) {
    value = `${trend < 0 ? '−' : '+'}${dec(Math.abs(trend))} kg/sem.`;
    const ref = band
      ? `repère : ${sign}${dec((band[0] * last.kg) / 100)} à ${dec((band[1] * last.kg) / 100)} kg`
      : '';
    note = [ref, span < R.minWeighSpanDays ? 'à confirmer' : ''].filter(Boolean).join(', ');
  }
  return [
    {
      label: 'Calories',
      value: `${formatKcal(avg.kcal)} kcal`,
      note: `objectif : ${formatKcal(target)}`,
    },
    {
      label: 'Protéines',
      value: `${Math.round(avg.proteinG)} g`,
      note: `${dec(perKg)} g par kg, repère : au moins 1,6`,
    },
    { label: 'Poids', value, note, weigh: stale },
  ];
}

/** Point de la semaine ; `null` s'il n'y a rien à montrer (trop peu de jours, écarté, sans plan). */
export function nutritionWeek(input: WeekInput): NutritionWeek | null {
  const R = WEEK_RULES;
  const m = input.measures;
  const target = Number(input.targetKcal);
  const { today } = input;
  if (!m || !(target > 0)) return null;
  if (input.dismissedAt && daySpan(input.dismissedAt, today) < STALL_RULES.snoozeDays) return null;

  const week = summarizeIntakes(input.intakes, {
    from: shiftDay(today, -7),
    to: shiftDay(today, -1),
    days: 7,
  });
  const raw = stallAdvice(input);
  // Changement plafonné (500 kcal) : la maintenance retenue donne bien l'objectif annoncé.
  const stall =
    raw.kind === 'adjust' &&
    Math.abs(
      buildNutritionPlan(m, { maintenanceKcal: raw.maintenanceKcal }).targetKcal -
        raw.newTargetKcal,
    ) > 50
      ? { ...raw, maintenanceKcal: baseFor(m, raw.newTargetKcal) }
      : raw;
  const now = currentWeight(input.weights, today);
  const first =
    weightAdvice(input, m) ??
    fastAdvice(input, m, target) ??
    (stall.kind === 'none' ? null : stall) ??
    lowAdvice(input, m, target);
  if (!week.average || week.loggedDays < R.minLogged) {
    // Trop peu de jours notés pour un résumé : seulement une correction utile.
    return first ? { rows: [], advice: first, calm: CALM } : null;
  }
  const refKg = proteinReferenceKg({ ...m, weightKg: now?.kg ?? m.weightKg });
  const perKg = week.average.proteinG / refKg;
  let advice = first;
  if (!advice && perKg < R.proteinPerKg - 0.05) {
    advice = {
      kind: 'protein',
      title: 'Un peu plus de protéines',
      text: `Tu es à ${dec(perKg)} g par kg en moyenne. Ajoute environ ${Math.max(5, Math.ceil((R.proteinPerKg * refKg - week.average.proteinG) / 5) * 5)} g par jour (un yaourt grec, deux œufs ou une part de viande en plus).`,
    };
  }
  if (
    !advice &&
    (m.goal === 'lose_fat' || m.goal === 'gain_muscle') &&
    (!now || daySpan(now.date, today) > R.weighEveryDays)
  )
    advice = {
      kind: 'weigh',
      title: 'Pèse-toi cette semaine',
      text: 'Sans pesée récente, impossible de savoir si tes calories sont bien réglées. Le matin à jeun, 2 à 3 fois par semaine.',
    };
  // Rythme trop rapide, mais sur trop peu de jours : le dire sans rien changer.
  const trend = recentWeeklyTrend(input.weights, today, STALL_RULES.windowDays);
  const pct = trend === null ? 0 : (trend / m.weightKg) * 100;
  const quick =
    (m.goal === 'gain_muscle' && pct > R.gainPct[1]) ||
    (m.goal === 'lose_fat' && pct < -R.losePct[1]);
  return {
    rows: weekRows(week.average, perKg, input, target),
    advice,
    calm: quick
      ? `Ton poids ${pct > 0 ? 'monte' : 'baisse'} vite, mais c’est trop tôt pour conclure : garde ton objectif et continue de te peser.`
      : CALM,
  };
}
