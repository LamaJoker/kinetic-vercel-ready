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
  localDay,
  recentSleepHours,
  recentWeeklyTrend,
  regionRhythm,
  regionWeights,
  volumeStep,
  weeklySetsOf,
  weightPoints,
  type PlateauFacts,
  type StoragePort,
} from '@kinetic/core';
import type { Exercise, WorkoutSession } from './training/types';

export type LifeFacts = Pick<PlateauFacts, 'sleepHours' | 'weightPctPerWeek'>;

/** Sommeil et tendance du poids ; vides sans données (rien n'est supposé). */
export async function readLifeFacts(storage: StoragePort, now: Date): Promise<LifeFacts> {
  const [health, checkIns, weights] = await Promise.all([
    storage.get<unknown>(STORAGE_KEYS.HEALTH_DAYS),
    storage.get<unknown>(STORAGE_KEYS.WELLNESS_CHECKINS),
    storage.get<unknown>(STORAGE_KEYS.BODYWEIGHT_ENTRIES),
  ]);
  const points = weightPoints(weights);
  const perWeek = recentWeeklyTrend(points, localDay(now));
  const last = points.at(-1)?.weight ?? 0;
  return {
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
