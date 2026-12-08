/**
 * Cas fictifs du coach transversal (coach.domain) : constructeurs déterministes de
 * séances, de jours santé (HEALTH_DAYS), de check-ins et de journaux, autour d'une date
 * fixe (8 déc. 2026, 9 h, heure locale). Aucune personne réelle.
 */
import { shiftLocalDay, type CoachInput, type CoachSession } from '@kinetic/core';

export const NOW = new Date(2026, 11, 8, 9, 0);
export const TODAY = '2026-12-08';

/** Jour local `i` jours avant aujourd'hui. */
export const day = (i: number): string => shiftLocalDay(TODAY, -i);

/** Série : [charge, reps, RPE]. */
export type SetSpec = [number, number, number];

/** Séance terminée `daysAgo` jours avant, à 7 h (heure locale, avant NOW). */
export function session(
  daysAgo: number,
  exercises: Record<string, SetSpec[]>,
  extra: Partial<CoachSession> = {},
): CoachSession {
  const d = new Date(2026, 11, 8 - daysAgo, 7, 0);
  return {
    sessionId: `s-${daysAgo}`,
    startedAt: d.toISOString(),
    entries: Object.entries(exercises).map(([exerciseId, sets]) => ({
      exerciseId,
      sets: sets.map(([weightKg, reps, rpe]) => ({ weightKg, reps, rpe })),
    })),
    ...extra,
  };
}

/** Séances régulières (tous les 3 jours) : `ref` d'abord, puis `recent` (la plus récente en dernier). */
export function squatHistory(
  ref: SetSpec[],
  recent: SetSpec[][],
  exercise = 'squat',
): CoachSession[] {
  const all = [...Array.from({ length: 5 }, () => ref), ...recent];
  return all.map((sets, i) => session(3 * (all.length - 1 - i), { [exercise]: sets }));
}

/** Jours santé de `from` à `to` jours avant aujourd'hui ; `fn` donne les champs du jour. */
export function healthDays(
  to: number,
  fn: (i: number) => Record<string, unknown> | null,
  from = 0,
  base: Record<string, unknown> = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (let i = from; i <= to; i++) {
    const rec = fn(i);
    if (rec) out[day(i)] = { ...(out[day(i)] as object), ...rec, at: 'x' };
  }
  return out;
}

/** VFC de référence qui varie (≈ 52 ms ± 3) : valeur du jour `i`. */
export const REF_HRV = [50, 54, 52, 56, 48, 53, 51];
export const refHrv = (i: number): number => REF_HRV[i % REF_HRV.length]!;

export function checkIn(
  daysAgo: number,
  c: {
    energy: number;
    soreness?: 'none' | 'light' | 'heavy';
    sleep?: 'bad' | 'ok' | 'good';
  } & Record<string, unknown>,
): Record<string, unknown> {
  return {
    [day(daysAgo)]: { date: day(daysAgo), sleep: 'ok', soreness: 'none', ...c },
  };
}

export function input(patch: Partial<CoachInput> = {}): CoachInput {
  return { now: NOW, sessions: [], checkIns: {}, healthDays: {}, ...patch };
}

// ─── Cas fictifs ─────────────────────────────────────────────────────────────

/** Léa : Squat −6 % deux fois, VFC basse (au-delà d'un écart type), nuits de 5 h 40. */
export function lea(): CoachInput {
  return input({
    sessions: squatHistory([[100, 5, 8]], [[[94, 5, 8]], [[94, 5, 8]]]),
    healthDays: healthDays(34, (i) => ({
      hrv: i < 7 ? 47 : refHrv(i),
      hrvBy: `garmin:${i < 7 ? 47 : refHrv(i)}`,
      by: 'garmin',
      sleepMin: i < 3 ? 340 : 450,
      rhr: 55,
    })),
    exerciseNames: { squat: 'Squat' },
  });
}

/** Marc : VFC basse seule, charges stables. */
export function marc(): CoachInput {
  return input({
    sessions: squatHistory([[100, 5, 8]], [[[100, 5, 8]], [[100, 5, 8]]]),
    healthDays: healthDays(34, (i) => ({ hrv: i < 7 ? 47 : refHrv(i), by: 'hc', sleepMin: 450 })),
  });
}

/** Sam : VFC basse et record au développé couché cette semaine. */
export function sam(): CoachInput {
  return input({
    sessions: squatHistory([[80, 5, 8]], [[[80, 5, 8]], [[85, 5, 8]]], 'bench'),
    healthDays: healthDays(34, (i) => ({ hrv: i < 7 ? 47 : refHrv(i), by: 'garmin' })),
    exerciseNames: { bench: 'Développé couché' },
  });
}

/** Inès : passage d'Apple Santé (SDNN) à Garmin (rMSSD) au milieu de la référence. */
export function ines(): CoachInput {
  return input({
    healthDays: healthDays(34, (i) =>
      i < 18
        ? { hrv: 70, hrvBy: 'garmin:70', by: 'garmin' }
        : { hrv: refHrv(i) - 10, hrvBy: `sante:${refHrv(i) - 10}` },
    ),
  });
}

/** Tom : 10 jours d'historique santé seulement, rien d'autre. */
export function tom(): CoachInput {
  return input({ healthDays: healthDays(9, () => ({ hrv: 50, rhr: 56, by: 'garmin' }), 3) });
}

/** Nora : forme déclarée basse (34/100), rien d'autre. */
export function nora(): CoachInput {
  return input({ checkIns: checkIn(0, { sleep: 'bad', energy: 2, soreness: 'light' }) });
}

/** Paul : convergence (comme Léa), avec `n` jours d'adaptation ou de piste sur les 13 d'avant. */
export function paul(n: number): CoachInput {
  return {
    ...lea(),
    history: Array.from({ length: 13 }, (_, i) => ({
      day: day(i + 1),
      niveau: i < n ? (i % 2 ? 'piste' : 'adaptation') : 'stable',
    })),
  };
}

/** Zoé : déficit d'environ 650 kcal/j, Squat −6 % deux fois, nuits courtes. */
export function zoe(): CoachInput {
  const intakes = Array.from({ length: 14 }, (_, i) => ({
    date: day(i + 1),
    logged: true,
    kcal: 1850,
    proteinG: 140,
  }));
  return input({
    sessions: squatHistory([[100, 5, 8]], [[[94, 5, 8]], [[94, 5, 8]]]),
    healthDays: healthDays(34, (i) => ({ sleepMin: i < 3 ? 330 : 450, by: 'garmin' })),
    intakes,
    maintenanceKcal: 2500,
    weights: [{ date: day(2), weight: 62 }],
    exerciseNames: { squat: 'Squat' },
  });
}
