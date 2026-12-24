/**
 * Health Connect (Android) → charge d'import commune (`HealthPayload`, health-import.domain).
 *
 * L'app lit Health Connect par le plugin (apps/web/src/lib/health-connect-import.ts) et passe
 * ici les réponses brutes : rien n'y est fiable (autres apps, données altérées). Seuls des
 * nombres bornés, des dates validées et des valeurs de listes fermées sortent d'ici ; tout ce
 * qui n'a pas la forme attendue est ignoré (jamais d'exception) et compté dans `rejected`.
 *
 * - Pesées et masse grasse écrites par Kinetic lui-même (`sourceId` = KINETIC_APP_ID) :
 *   ignorées, sinon chaque pesée reviendrait comme une pesée importée (boucle).
 * - Dates ISO de Health Connect (jusqu'à 9 décimales) : `Date.parse`, puis heure locale.
 * - Segments journaliers de `queryAggregated` (24 h à partir du début demandé) : rattachés
 *   au jour local de `début + 12 h` (juste aussi au passage à l'heure d'été ou d'hiver).
 *
 * Module pur, chargé avec health-import.domain (LAZY_CORE_COMPANIONS).
 */

import { bodyFatPctIssue, bodyweightIssue } from './body-composition.domain.js';
import {
  HEALTH_LIMITS,
  healthDayOk,
  instantToLocal,
  localMinute,
  workoutTypeOf,
  type HealthInstantValue,
  type HealthPayload,
  type HealthSleepSample,
  type SleepStage,
} from './health-import.domain.js';

/** Identifiant Android de Kinetic (capacitor.config.ts, appId). */
export const KINETIC_APP_ID = 'com.lamajoker.kinetic';

/**
 * Éléments lus au plus par type, les plus récents d'abord (au-delà : ignorés et comptés comme
 * rejetés). `hrv` : une montre peut écrire une VFC toutes les 5 minutes de la nuit.
 */
export const HC_MAX_ITEMS = { days: 62, samples: 300, hrv: 10_000, sleep: 400, workouts: 100 };

/** Réponses brutes du plugin (formes de @capgo/capacitor-health, non vérifiées). */
export interface HcRawInput {
  /** queryAggregated(steps, sum, day). */
  steps?: unknown;
  /** queryAggregated(calories, sum, day) : kcal actives. */
  calories?: unknown;
  /** readSamples(restingHeartRate). */
  restingHr?: unknown;
  /** readSamples(heartRateVariability). */
  hrv?: unknown;
  /** readSamples(sleep). */
  sleep?: unknown;
  weight?: unknown;
  bodyFat?: unknown;
  /** queryWorkouts. */
  workouts?: unknown;
  /** Mesures sur la fenêtre des séances Kinetic : { start, end (ISO), kcal, hrAvg }. */
  sessions?: unknown;
}

export interface HcImportResult {
  data: HealthPayload;
  /** Éléments valides reçus. */
  received: number;
  rejected: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const within = (n: number | null, b: { min: number; max: number }): n is number =>
  n !== null && n >= b.min && n <= b.max;
const round1 = (n: number): number => Math.round(n * 10) / 10;
const ms = (v: unknown): number => (typeof v === 'string' ? Date.parse(v) : Number.NaN);

/** Phases de sommeil du plugin → liste fermée (« light » = sommeil léger, « core » chez Apple). */
const HC_SLEEP_STAGES: Readonly<Record<string, SleepStage>> = {
  light: 'core',
  deep: 'deep',
  rem: 'rem',
  awake: 'awake',
  asleep: 'asleep',
  inBed: 'inBed',
};

/** Identifiant Health Connect d'une activité (UUID) ; autre forme → null. */
export function hcActivityId(platformId: unknown): string | null {
  return typeof platformId === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(platformId)
    ? `hc:${platformId}`
    : null;
}

/**
 * Lit les réponses de Health Connect. `now` : date du jour (jours acceptés : 35 derniers,
 * jamais demain).
 */
export function hcToPayload(raw: HcRawInput, now: Date): HcImportResult {
  const input: HcRawInput = isObj(raw) ? raw : {};
  const data: HealthPayload = {
    steps: [],
    kcal: [],
    exerciseMin: [],
    sleep: [],
    restingHr: [],
    hrv: [],
    weight: [],
    bodyFat: [],
    sessions: [],
    workouts: [],
  };
  let rejected = 0;
  /** Éléments d'une liste (tronquée à `max`, le reste compté comme rejeté). */
  const items = (list: unknown, max: number): Obj[] => {
    if (!Array.isArray(list)) return [];
    if (list.length > max) rejected += list.length - max;
    const kept = list.slice(0, max).filter(isObj);
    rejected += Math.min(list.length, max) - kept.length;
    return kept;
  };

  // Totaux par jour (pas, kcal actives).
  const daily = (list: unknown, b: { min: number; max: number }, out: HealthPayload['steps']) => {
    for (const s of items(list, HC_MAX_ITEMS.days)) {
      const start = ms(s.startDate);
      const day = Number.isFinite(start)
        ? localMinute(new Date(start + 12 * 3600_000)).slice(0, 10)
        : '';
      const v = num(s.value);
      if (healthDayOk(day, now) && within(v, b)) out.push({ day, value: Math.round(v) });
      else rejected++;
    }
  };
  daily(input.steps, HEALTH_LIMITS.steps, data.steps);
  daily(input.calories, HEALTH_LIMITS.kcalDay, data.kcal);

  // Mesures ponctuelles. `skipKinetic` : ce que Kinetic a écrit lui-même n'est pas relu.
  const instants = (
    list: unknown,
    accept: (n: number) => number | null,
    out: HealthInstantValue[],
    skipKinetic = false,
    max = HC_MAX_ITEMS.samples,
  ) => {
    for (const s of items(list, max)) {
      if (skipKinetic && s.sourceId === KINETIC_APP_ID) continue;
      const at = instantToLocal(ms(s.startDate), now);
      const n = num(s.value);
      const v = n === null ? null : accept(n);
      if (at && v !== null) out.push({ at, value: v });
      else rejected++;
    }
  };
  const rounded = (b: { min: number; max: number }) => (n: number) =>
    within(n, b) ? Math.round(n) : null;
  instants(input.restingHr, rounded(HEALTH_LIMITS.restingHr), data.restingHr);
  instants(input.hrv, rounded(HEALTH_LIMITS.hrv), data.hrv, false, HC_MAX_ITEMS.hrv);
  instants(input.weight, (n) => (bodyweightIssue(n) ? null : round1(n)), data.weight, true);
  // Health Connect donne toujours un pourcentage (BodyFatRecord.percentage), jamais une fraction.
  instants(input.bodyFat, (n) => (bodyFatPctIssue(n) ? null : round1(n)), data.bodyFat, true);

  // Sommeil : une phase par segment ; une session sans phases compte comme « endormi ».
  const phase = (start: unknown, end: unknown, stage: SleepStage | undefined) => {
    const a = instantToLocal(ms(start), now);
    const b = instantToLocal(ms(end), now);
    const min = (ms(end) - ms(start)) / 60_000;
    if (a && b && stage && within(min, { min: 0, max: HEALTH_LIMITS.sleepPhaseMin.max })) {
      // Phase de moins d'une minute : normale (pas une erreur), simplement sans durée.
      if (b > a) data.sleep.push({ start: a, end: b, stage } satisfies HealthSleepSample);
    } else rejected++;
  };
  for (const s of items(input.sleep, HC_MAX_ITEMS.sleep)) {
    const stages = Array.isArray(s.stages) ? s.stages.slice(0, 200) : [];
    if (stages.length === 0) phase(s.startDate, s.endDate, 'asleep');
    for (const st of stages) {
      const key = isObj(st) && typeof st.stage === 'string' ? st.stage : '';
      phase(
        isObj(st) ? st.startDate : null,
        isObj(st) ? st.endDate : null,
        Object.prototype.hasOwnProperty.call(HC_SLEEP_STAGES, key)
          ? HC_SLEEP_STAGES[key]
          : undefined,
      );
    }
  }

  // Mesures sur la fenêtre des séances Kinetic (énergie active, FC moyenne).
  const windows: Array<{ start: number; end: number; hrAvg: number | null }> = [];
  for (const s of items(input.sessions, 3)) {
    const start = instantToLocal(ms(s.start), now);
    const k = num(s.kcal);
    const h = num(s.hrAvg);
    const kcal = within(k, HEALTH_LIMITS.sessionKcal) && k > 0 ? Math.round(k) : null;
    const hrAvg = within(h, HEALTH_LIMITS.sessionHr) ? Math.round(h) : null;
    if (!start) rejected++;
    else if (kcal !== null || hrAvg !== null) {
      data.sessions.push({ start, kcal, hrAvg });
      windows.push({ start: ms(s.start), end: ms(s.end), hrAvg });
    }
  }

  // Activités (montre, autre app) : identifiant `hc:<platformId>`.
  for (const w of items(input.workouts, HC_MAX_ITEMS.workouts)) {
    const id = hcActivityId(w.platformId);
    const a = ms(w.startDate);
    const b = ms(w.endDate);
    const start = instantToLocal(a, now);
    const end = instantToLocal(b, now);
    if (!id || !start || !end || !within((b - a) / 60_000, HEALTH_LIMITS.workoutMin)) {
      rejected++;
      continue;
    }
    const k = num(w.totalEnergyBurned);
    const d = num(w.totalDistance);
    // FC moyenne : celle de la séance Kinetic qu'elle recouvre au moins à moitié.
    const hr = windows.find(
      (x) => x.hrAvg !== null && Math.min(b, x.end) - Math.max(a, x.start) >= (b - a) / 2,
    )?.hrAvg;
    data.workouts.push({
      id,
      start,
      end,
      type: workoutTypeOf(w.workoutType),
      kcal: within(k, HEALTH_LIMITS.workoutKcal) && k > 0 ? Math.round(k) : null,
      hrAvg: hr ?? null,
      km: d !== null && d >= 50 && d <= 1_000_000 ? round1(d / 1000) : null,
    });
  }

  const received = Object.values(data).reduce((n: number, l: unknown[]) => n + l.length, 0);
  return { data, received, rejected };
}
