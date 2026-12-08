/**
 * Health Connect (application Android) et Apple Santé (IPA d'essai iPhone) : enregistre
 * les pesées et lit les pas et le sommeil pour valider automatiquement les tâches
 * correspondantes de la routine. Sans effet sur le web ni dans l'IPA iPhone normale.
 * Android lit aussi le cœur, l'énergie, les pesées et les activités d'autres apps (Garmin
 * Connect…) : import à la demande, lib/health-connect-import.ts.
 */
import { Capacitor } from '@capacitor/core';
import { STORAGE_KEYS, localDayDate } from '@kinetic/core';
import type { HealthDataType, HealthSample } from '@capgo/capacitor-health';

export const STEPS_GOAL = 8000;
export const SLEEP_GOAL_MIN = 7 * 60;

/** iPhone (IPA d'essai HealthKit) : inchangé, pas de nouvelle feuille d'autorisation. */
const READ: HealthDataType[] = ['steps', 'sleep'];
/** Android : aussi le cœur, l'énergie, les pesées d'autres apps et les séances (Garmin…). */
export const READ_ANDROID: HealthDataType[] = [
  ...READ,
  'restingHeartRate',
  'heartRateVariability',
  'heartRate',
  'calories',
  'distance', // distance des séances (queryWorkouts)
  'weight',
  'bodyFat',
  'workouts',
];
export const WRITE: HealthDataType[] = ['weight', 'bodyFat'];

export interface HealthToday {
  steps: number | null;
  sleepMinutes: number | null;
}

/**
 * Le plugin est renvoyé DANS UN OBJET, jamais directement depuis une fonction async :
 * l'objet d'un plugin Capacitor relaie TOUT appel de méthode au natif, y compris le
 * `.then` que la résolution d'une promesse lui demande — d'où « "Health.then()" is not
 * implemented on android » et chaque appel Health Connect en échec (vu au test Android).
 */
export async function loadPlugin(): Promise<{
  health: (typeof import('@capgo/capacitor-health'))['Health'];
}> {
  const { Health } = await import('@capgo/capacitor-health');
  return { health: Health };
}

export type HealthPlatform = 'android' | 'ios';

/**
 * Android : Health Connect. iPhone : Apple Santé, SEULEMENT dans l'IPA d'essai qui
 * embarque le plugin et l'entitlement HealthKit (KINETIC_IOS_HEALTH, apps.yml). L'IPA
 * normale ne contient pas le plugin : `isPluginAvailable` y est faux, donc jamais
 * d'appel HealthKit sans l'entitlement, même avec l'option restée cochée.
 */
export function healthPlatform(): HealthPlatform | null {
  if (!Capacitor.isNativePlatform()) return null;
  const platform = Capacitor.getPlatform();
  if (platform === 'android') return 'android';
  return platform === 'ios' && Capacitor.isPluginAvailable('Health') ? 'ios' : null;
}

export function healthEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.HEALTH_ENABLED) === '1';
  } catch {
    return false;
  }
}

function setHealthEnabled(on: boolean): void {
  try {
    if (on) localStorage.setItem(STORAGE_KEYS.HEALTH_ENABLED, '1');
    else localStorage.removeItem(STORAGE_KEYS.HEALTH_ENABLED);
  } catch {
    /* ignore */
  }
}

export type HealthAvailability = 'available' | 'not-installed' | 'unsupported';

export async function healthAvailability(): Promise<HealthAvailability> {
  const platform = healthPlatform();
  if (!platform) return 'unsupported';
  try {
    if ((await (await loadPlugin()).health.isAvailable()).available) return 'available';
    // Rien à installer sur iPhone (Santé absent : iPad, par exemple).
    return platform === 'ios' ? 'unsupported' : 'not-installed';
  } catch {
    return 'unsupported';
  }
}

/**
 * Demande les autorisations. Android : vrai si au moins une lecture ou écriture est
 * accordée. iPhone : vrai dès que la demande aboutit, car HealthKit ne révèle jamais
 * si la lecture est permise (un échec signale plutôt l'entitlement HealthKit absent).
 */
export async function enableHealth(): Promise<boolean> {
  const platform = healthPlatform();
  if (!platform) return false;
  try {
    const status = await (
      await loadPlugin()
    ).health.requestAuthorization({
      read: platform === 'android' ? READ_ANDROID : READ,
      write: WRITE,
    });
    const granted =
      platform === 'ios' || status.readAuthorized.length + status.writeAuthorized.length > 0;
    setHealthEnabled(granted);
    return granted;
  } catch {
    // Jamais l'objet d'erreur natif (il peut citer des données de santé).
    console.warn('[health] authorization failed');
    setHealthEnabled(false);
    return false;
  }
}

export function disableHealth(): void {
  setHealthEnabled(false);
}

export async function openHealthSettings(): Promise<void> {
  try {
    await (await loadPlugin()).health.openHealthConnectSettings();
  } catch {
    /* ignore */
  }
}

/**
 * Enregistre une pesée (et la masse grasse) dans Health Connect ou Apple Santé. `day` (« AAAA-MM-JJ »,
 * local) : pesée d'un jour passé, datée de ce jour à midi pour ne pas passer pour le
 * poids actuel ; sans `day` (ou pour aujourd'hui), datée de maintenant.
 */
export async function writeBodyweight(
  weightKg: number,
  bodyFatPct: number | null,
  day?: string,
): Promise<void> {
  const platform = healthPlatform();
  if (!platform || !healthEnabled()) return;
  try {
    const { health } = await loadPlugin();
    const now = new Date();
    const past = day ? localDayDate(day) : null;
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (past) past.setHours(12);
    const at = (past && past < startOfToday ? past : now).toISOString();
    await health.saveSample({
      dataType: 'weight',
      value: weightKg,
      unit: 'kilogram',
      startDate: at,
      endDate: at,
    });
    if (bodyFatPct != null && bodyFatPct > 0) {
      await health.saveSample({
        dataType: 'bodyFat',
        // HealthKit attend une fraction (0,152 pour 15,2 %), Health Connect un pourcentage.
        value: platform === 'ios' ? bodyFatPct / 100 : bodyFatPct,
        unit: 'percent',
        startDate: at,
        endDate: at,
      });
    }
  } catch {
    console.warn('[health] weight write failed');
  }
}

/** Minutes de sommeil réel d'une session (sans les éveils quand les phases sont connues). */
export function sleepMinutes(sample: HealthSample): number {
  if (sample.hasStageData && sample.stages?.length) {
    return sample.stages
      .filter((stage) => stage.stage !== 'awake' && stage.stage !== 'inBed')
      .reduce((sum, stage) => sum + stage.durationMinutes, 0);
  }
  return sample.value;
}

/**
 * Nuit Apple Santé (iPhone) : un échantillon par phase, parfois de plusieurs sources
 * (montre, iPhone, autre app) qui se chevauchent. Durée de l'union des phases
 * endormies ; à défaut (iPhone seul, qui n'enregistre que « au lit »), union des
 * périodes au lit. Null sans aucune phase utile.
 */
export function unionSleepMinutes(samples: readonly HealthSample[]): number | null {
  const state = (s: HealthSample): string | undefined => s.sleepState ?? s.stages?.[0]?.stage;
  const asleep = samples.filter((s) => state(s) !== 'awake' && state(s) !== 'inBed');
  const kept = asleep.length > 0 ? asleep : samples.filter((s) => state(s) === 'inBed');
  const spans = kept
    .map((s) => [Date.parse(s.startDate), Date.parse(s.endDate)] as const)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  if (spans.length === 0) return null;
  let total = 0;
  let [from, to] = spans[0]!;
  for (const [a, b] of spans) {
    if (a > to) {
      total += to - from;
      from = a;
    }
    if (b > to) to = b;
  }
  return Math.round((total + to - from) / 60000);
}

/** Nuit rattachée à `now` : sessions qui se terminent entre 18 h la veille et maintenant. */
export function lastNightWindow(now: Date): { start: Date; end: Date } {
  const start = new Date(now);
  start.setDate(start.getDate() - 1);
  start.setHours(18, 0, 0, 0);
  return { start, end: now };
}

export async function readHealthToday(now: Date = new Date()): Promise<HealthToday> {
  const empty: HealthToday = { steps: null, sleepMinutes: null };
  const platform = healthPlatform();
  if (!platform || !healthEnabled()) return empty;
  const { health } = await loadPlugin();
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);

  let steps: number | null = null;
  try {
    const { samples } = await health.queryAggregated({
      dataType: 'steps',
      startDate: midnight.toISOString(),
      endDate: now.toISOString(),
      bucket: 'day',
      aggregation: 'sum',
    });
    // iPhone : lecture refusée dans Santé = liste vide sans erreur → rien, pas un faux 0.
    if (platform !== 'ios' || samples.length > 0)
      steps = Math.round(samples.reduce((sum, sample) => sum + sample.value, 0));
  } catch {
    console.warn('[health] steps read failed');
  }

  let sleep: number | null = null;
  try {
    const { start, end } = lastNightWindow(now);
    const { samples } = await health.readSamples({
      dataType: 'sleep',
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      // iPhone : une nuit avec montre compte des dizaines de phases (100 par défaut).
      ...(platform === 'ios' ? { limit: 500 } : {}),
    });
    const nights = samples.filter((sample) => Date.parse(sample.endDate) >= start.getTime());
    if (platform === 'ios') sleep = unionSleepMinutes(nights);
    else if (nights.length > 0)
      sleep = Math.round(nights.reduce((sum, s) => sum + sleepMinutes(s), 0));
  } catch {
    console.warn('[health] sleep read failed');
  }

  return { steps, sleepMinutes: sleep };
}
