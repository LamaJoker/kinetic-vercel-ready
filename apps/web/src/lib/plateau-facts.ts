/**
 * Ce qu'on vérifie avant de changer un exercice qui stagne (plateau.domain,
 * `refineSuggestions`) : sommeil et poids lus dans le stockage, séries et fréquence du
 * muscle tirées de l'historique. Chargé par Progression, et par Séances avec le coach.
 */
import {
  MAX_SESSION_SETS,
  STORAGE_KEYS,
  WEEKLY_VOLUME_DAYS,
  buildMuscleMap,
  dayIntake,
  localDay,
  proteinReferenceKg,
  recentSleepHours,
  recentWeeklyTrend,
  regionRhythm,
  regionWeights,
  shiftDay,
  toUserMeasurements,
  unloggableDates,
  volumeStep,
  weeklySetsOf,
  weightPoints,
  withUnloggable,
  type PlateauFacts,
  type StoragePort,
} from '@kinetic/core';
import type { Exercise, WorkoutSession } from './training/types';

export type LifeFacts = Pick<
  PlateauFacts,
  'sleepHours' | 'weightPctPerWeek' | 'kcalShare' | 'proteinPerKg'
>;

/** Apports notés des 14 derniers jours complets (7 jours notés au moins, sinon rien). */
async function intakeFacts(
  storage: StoragePort,
  today: string,
  weightKg: number,
): Promise<LifeFacts> {
  const dates = Array.from({ length: 14 }, (_, i) => shiftDay(today, -(i + 1)));
  const [plan, profile, marks, ...logs] = await Promise.all([
    storage.get<{ targetKcal?: number }>(STORAGE_KEYS.NUTRITION_PLAN),
    storage.get<unknown>(STORAGE_KEYS.USER_PROFILE),
    storage.get<unknown>(STORAGE_KEYS.NUTRITION_UNLOGGABLE),
    ...dates.map((d) => storage.get<unknown>(STORAGE_KEYS.NUTRITION_LOG(d))),
  ]);
  const days = withUnloggable(
    dates.map((d, i) => dayIntake(d, logs[i])),
    unloggableDates(marks),
  ).filter((d) => d.logged);
  if (days.length < 7) return {};
  const avg = (k: 'kcal' | 'proteinG') => days.reduce((s, d) => s + d[k], 0) / days.length;
  const target = plan?.targetKcal ?? 0;
  const m = toUserMeasurements(profile);
  const refKg = m ? proteinReferenceKg({ ...m, weightKg: weightKg || m.weightKg }) : 0;
  return {
    kcalShare: target > 0 ? avg('kcal') / target : null,
    proteinPerKg: refKg > 0 ? avg('proteinG') / refKg : null,
  };
}

/** Sommeil, tendance du poids et apports ; vides sans données (rien n'est supposé). */
export async function readLifeFacts(storage: StoragePort, now: Date): Promise<LifeFacts> {
  const [health, checkIns, weights] = await Promise.all([
    storage.get<unknown>(STORAGE_KEYS.HEALTH_DAYS),
    storage.get<unknown>(STORAGE_KEYS.WELLNESS_CHECKINS),
    storage.get<unknown>(STORAGE_KEYS.BODYWEIGHT_ENTRIES),
  ]);
  const today = localDay(now);
  const points = weightPoints(weights);
  const perWeek = recentWeeklyTrend(points, today);
  const last = points.at(-1)?.weight ?? 0;
  return {
    ...(await intakeFacts(storage, today, last)),
    sleepHours: recentSleepHours(health, checkIns, now),
    weightPctPerWeek: perWeek !== null && last > 0 ? (perWeek / last) * 100 : null,
  };
}

/** Séries et fréquence du muscle principal de chaque exercice (14 jours). */
export function muscleFacts(
  sessions: readonly WorkoutSession[],
  exercises: readonly Exercise[],
  now: Date,
): (exerciseId: string) => PlateauFacts {
  const days = WEEKLY_VOLUME_DAYS;
  const muscles = new Map(exercises.map((e) => [e.id, e.muscles ?? []]));
  const musclesOf = (id: string) => muscles.get(id) ?? [];
  const before = new Date(now.getTime() - days * 86_400_000);
  const map = buildMuscleMap({ sessions, musclesOf, days, now });
  const previous = buildMuscleMap({ sessions, musclesOf, days, now: before });
  const rhythm = regionRhythm({ sessions, musclesOf, days, now });
  return (id) => {
    const main = musclesOf(id).slice(0, 1);
    const weeklySets = weeklySetsOf(map, main);
    if (!weeklySets) return {};
    const old = weeklySetsOf(previous, main);
    const regions = [...regionWeights(main).keys()].flatMap((r) => rhythm.get(r) ?? []);
    const maxSession = Math.max(0, ...regions.map((r) => r.maxSession));
    return {
      weeklySets,
      perWeek: Math.max(0, ...regions.map((r) => r.perWeek)),
      // Palier de 20 % déjà pris ces deux semaines, ou séance déjà pleine : pas de série de plus.
      volumeOk:
        maxSession + 1 <= MAX_SESSION_SETS && (old === 0 || weeklySets - old < volumeStep(old)),
    };
  };
}
