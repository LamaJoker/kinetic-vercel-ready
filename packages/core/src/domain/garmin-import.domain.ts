/**
 * API Personal Garmin (G2) → charge d'import commune (`HealthPayload`, health-import.domain).
 *
 * Chaque personne crée SA clé sur Garmin Connect Web (« Personal API Key », 30 jours à 1 an).
 * L'app l'échange contre un jeton de 24 h (POST, en-tête `Authorization: ApiKey <clé>`, corps
 * = JWT en texte brut) puis lit quelques points d'accès en GET (`Authorization: Bearer`), par
 * le HTTP natif de Capacitor (lib/garmin/client.ts : le navigateur est bloqué par CORS).
 *
 * RIEN dans les réponses n'est fiable : seuls des nombres bornés, des jours et des instants
 * validés et des valeurs de listes fermées sortent d'ici. Liste blanche de champs : le nom,
 * la photo et le lieu de l'activité (`owner*`, `locationName`, coordonnées) ne sont jamais
 * lus. Ce qui n'a pas la forme attendue est ignoré (jamais d'exception) et compté dans
 * `rejected` ; une mesure simplement absente (nuit sans montre, stress −1) est ignorée sans
 * être comptée.
 *
 * Module pur, chargé avec health-import.domain (LAZY_CORE_COMPANIONS).
 */

import { bodyFatPctIssue, bodyweightIssue } from './body-composition.domain.js';
import { frDate } from './fr-format.domain.js';
import {
  HEALTH_LIMITS,
  healthDayOk,
  instantToLocal,
  localMinute,
  workoutTypeOf,
  type HealthDayValue,
  type HealthPayload,
  type HealthSessionRow,
} from './health-import.domain.js';

// ─── Accès à l'API ───────────────────────────────────────────────────────────

export const GARMIN_API_BASE = 'https://personal.connectapi.garmin.com';
/** Échange de la clé contre un jeton (POST). */
export const GARMIN_TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';
/** Jours relus au plus (les points d'accès pas et stress refusent plus de 28 jours). */
export const GARMIN_SYNC_DAYS = 28;
/** Jeton gardé en mémoire moins longtemps que ses 24 h. */
export const GARMIN_TOKEN_TTL_MS = 23 * 3600_000;
/** Éléments lus au plus par réponse (au-delà : ignorés et comptés comme rejetés). */
export const GARMIN_MAX_ITEMS = { days: 62, activities: 100, weights: 100, hrValues: 2000 };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/**
 * Clé collée (espaces et retours à la ligne retirés) si elle a la forme d'une clé Garmin,
 * sinon null. Jamais journalisée ni affichée.
 */
export function garminKeyClean(text: unknown): string | null {
  if (typeof text !== 'string' || text.length > 4096) return null;
  const key = text.replace(/\s+/g, '');
  return /^[A-Za-z0-9._~+/=-]{32,1024}$/.test(key) ? key : null;
}

/** Corps de la réponse d'échange : un JWT (3 segments base64url, 8 Ko au plus), sinon null. */
export function garminTokenOk(body: unknown): string | null {
  if (typeof body !== 'string' || body.length > 8192) return null;
  const jwt = body.trim();
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(jwt) ? jwt : null;
}

function addDay(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return localMinute(new Date(y, m - 1, d + n, 12)).slice(0, 10);
}

/** Jour « AAAA-MM-JJ » qui existe vraiment (pas de 2026-02-31). */
function realDay(day: unknown): day is string {
  return typeof day === 'string' && DAY_RE.test(day) && addDay(day, 0) === day;
}

/**
 * Jours à relire (inclus) : 28 au premier passage, puis de la dernière synchro − 2 jours
 * (la montre se synchronise parfois en retard) à aujourd'hui, au moins 3 jours.
 */
export function garminWindow(lastSync: string | null, now: Date): { start: string; end: string } {
  const end = localMinute(now).slice(0, 10);
  const oldest = addDay(end, 1 - GARMIN_SYNC_DAYS);
  const ms = lastSync ? Date.parse(lastSync) : Number.NaN;
  if (!Number.isFinite(ms) || ms > now.getTime()) return { start: oldest, end };
  const from = addDay(localMinute(new Date(ms)).slice(0, 10), -2);
  const latest = addDay(end, -2);
  return { start: from < oldest ? oldest : from > latest ? latest : from, end };
}

/** Chemins lus (liste blanche ; les jours viennent de garminWindow). */
export function garminPaths(
  w: { start: string; end: string },
  activities: number,
): { summaries: string; sleep: string; hrv: string; activities: string; weights: string } {
  if (!realDay(w.start) || !realDay(w.end)) throw new Error('jours');
  const n = Math.max(1, Math.min(GARMIN_MAX_ITEMS.activities, Math.round(activities)));
  const q = `startDate=${w.start}&endDate=${w.end}`;
  return {
    summaries: `/usersummary-service/v2/dailysummaries?${q}`,
    sleep: `/sleep-service/sleep/dailySleepSummariesByDate?${q}`,
    hrv: `/hrv-service/hrv/daily/${w.start}/${w.end}`,
    activities: `/activitylist-service/activities/search/activities?start=0&limit=${n}`,
    weights: `/weight-service/weight/range/${w.start}/${w.end}?includeAll=true`,
  };
}

/** FC de la journée (FC moyenne d'une séance Kinetic faite sans lancer d'activité). */
export function garminHeartRatePath(day: string): string {
  if (!realDay(day)) throw new Error('jour');
  return `/wellness-service/wellness/dailyHeartRate?date=${day}`;
}

// ─── Expiration de la clé (date saisie par l'utilisateur) ────────────────────

/** Fin des messages « clé à refaire » (le Profil réaffiche alors le champ de la clé). */
const RENEW =
  'crée-en une nouvelle sur connect.garmin.com et colle-la dans Profil › Réglages › Garmin Connect.';

/** Date d'expiration saisie (`<input type="date">`) si c'est un vrai jour, sinon null. */
export function garminExpiryDay(text: unknown): string | null {
  return realDay(text) ? text : null;
}

export interface GarminExpiryNotice {
  /** Jours restants (0 : aujourd'hui ; négatif : expirée). */
  days: number;
  expired: boolean;
  text: string;
}

/** Avis à partir de 7 jours avant l'expiration, et après ; null sinon (ou sans date). */
export function garminExpiryNotice(expires: unknown, now: Date): GarminExpiryNotice | null {
  if (!realDay(expires)) return null;
  const today = localMinute(now).slice(0, 10);
  const days = Math.round(
    (Date.parse(`${expires}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / DAY_MS,
  );
  if (days > 7) return null;
  const [y, m, d] = expires.split('-').map(Number) as [number, number, number];
  const date = frDate(new Date(y, m - 1, d), { day: 'numeric', month: 'long' });
  if (days < 0)
    return { days, expired: true, text: `Ta clé Garmin a expiré le ${date} : ${RENEW}` };
  const when =
    days === 0 ? 'aujourd’hui' : days === 1 ? 'demain' : `le ${date} (dans ${days} jours)`;
  return { days, expired: false, text: `Ta clé Garmin expire ${when}.` };
}

/**
 * Échec d'un appel, réduit à un code (jamais le message natif : il part dans les journaux).
 * `partial` : synchro faite, mais au moins un point d'accès n'a pas répondu correctement.
 */
export type GarminErrorCode = 'key' | 'network' | 'rate' | 'http' | 'partial';

export const GARMIN_ERROR_TEXT: Readonly<Record<GarminErrorCode, string>> = {
  key: `Ta clé Garmin n’est plus valable : ${RENEW}`,
  network: 'Garmin ne répond pas. Kinetic réessaiera plus tard.',
  rate: 'Garmin limite les demandes. Réessaie dans un moment.',
  http: 'Réponse inattendue de Garmin. Réessaie plus tard.',
  partial: 'Une partie de tes données Garmin n’a pas pu être lue. Kinetic réessaiera.',
};

/** Code d'erreur gardé dans l'état de l'appareil, s'il est connu ; sinon null. */
export function garminErrorCode(v: unknown): GarminErrorCode | null {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(GARMIN_ERROR_TEXT, v)
    ? (v as GarminErrorCode)
    : null;
}

// ─── Réponses → charge d'import ──────────────────────────────────────────────

/** Réponses brutes de l'API (formes notées lors d'un essai réel, non vérifiées ici). */
export interface GarminRawInput {
  /** `usersummary-service/v2/dailysummaries` : `{ data: [...] }`. */
  summaries?: unknown;
  /** `sleep-service/sleep/dailySleepSummariesByDate` : tableau. */
  sleep?: unknown;
  /** `hrv-service/hrv/daily` : `{ hrvSummaries: [...] }`. */
  hrv?: unknown;
  /** `activitylist-service/activities/search/activities` : tableau. */
  activities?: unknown;
  /** `weight-service/weight/range` : `{ dailyWeightSummaries: [...] }`. */
  weights?: unknown;
  /** Réponses `dailyHeartRate` (une par jour demandé). */
  heartRate?: unknown;
  /** Fenêtres (ms) des séances Kinetic à mesurer avec la FC de la journée. */
  windows?: ReadonlyArray<{ start: number; end: number }>;
}

export interface GarminImportResult {
  data: HealthPayload;
  /** Éléments valides reçus. */
  received: number;
  rejected: number;
}

type Obj = Record<string, unknown>;
type Bounds = { readonly min: number; readonly max: number };
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const within = (n: number | null, b: Bounds): n is number => n !== null && n >= b.min && n <= b.max;
const round1 = (n: number): number => Math.round(n * 10) / 10;
/** Champ d'un objet imbriqué (`obj.a.b`), sans jamais suivre le prototype. */
function pick(o: unknown, ...path: string[]): unknown {
  let cur = o;
  for (const k of path) {
    if (!isObj(cur) || !Object.prototype.hasOwnProperty.call(cur, k)) return undefined;
    cur = cur[k];
  }
  return cur;
}

/** « AAAA-MM-JJ HH:MM:SS » en UTC sans « Z » (format Garmin) → ms, sinon NaN. */
export function garminGmtMs(text: unknown): number {
  if (
    typeof text !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,3})?$/.test(text)
  )
    return Number.NaN;
  return Date.parse(`${text.replace(' ', 'T')}Z`);
}

/**
 * Fenêtres de séance sans activité de la montre qui les recouvre au moins à moitié : leur
 * FC moyenne se calcule avec la FC de la journée (au plus 3 jours demandés).
 */
export function garminWindowsToMeasure(
  windows: ReadonlyArray<{ start: number; end: number }>,
  activities: unknown,
): { windows: Array<{ start: number; end: number }>; days: string[] } {
  const spans = (Array.isArray(activities) ? activities.slice(0, GARMIN_MAX_ITEMS.activities) : [])
    .map((a) => {
      const start = garminGmtMs(pick(a, 'startTimeGMT'));
      const end = garminGmtMs(pick(a, 'endTimeGMT'));
      const dur = num(pick(a, 'duration'));
      return [start, Number.isFinite(end) ? end : start + (dur ?? 0) * 1000] as const;
    })
    .filter(([a, b]) => Number.isFinite(a) && b > a);
  const left = windows.filter(
    (w) =>
      !spans.some(([a, b]) => Math.min(b, w.end) - Math.max(a, w.start) >= (w.end - w.start) / 2),
  );
  const days = [
    ...new Set(
      left.flatMap((w) => [
        localMinute(new Date(w.start)).slice(0, 10),
        localMinute(new Date(w.end)).slice(0, 10),
      ]),
    ),
  ].slice(0, 3);
  return { windows: left, days };
}

/** Lecteur des réponses : charge en cours et compte des éléments rejetés. */
class Reader {
  rejected = 0;
  readonly data: HealthPayload = {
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
    nights: [],
    bodyBattery: [],
    stress: [],
  };

  constructor(readonly now: Date) {}

  /** Objets d'une liste (tronquée à `max`, le reste compté comme rejeté). */
  items(list: unknown, max: number): Obj[] {
    if (!Array.isArray(list)) return [];
    if (list.length > max) this.rejected += list.length - max;
    const kept = list.slice(0, max).filter(isObj);
    this.rejected += Math.min(list.length, max) - kept.length;
    return kept;
  }

  /** Valeur facultative : absente (undefined, null) ou `skip` → ignorée ; hors bornes → rejetée. */
  value(v: unknown, b: Bounds, skip?: (n: number) => boolean): number | null {
    if (v === undefined || v === null) return null;
    const n = num(v);
    if (n !== null && skip?.(n)) return null;
    if (within(n, b)) return n;
    this.rejected++;
    return null;
  }

  /** Résumés du jour : pas, kcal actives, minutes d'intensité, FC repos, Body Battery, stress. */
  summaries(raw: unknown): void {
    const d = this.data;
    for (const s of this.items(pick(raw, 'data'), GARMIN_MAX_ITEMS.days)) {
      const day = s.calendarDate;
      if (!healthDayOk(day, this.now)) {
        this.rejected++;
        continue;
      }
      const put = (list: HealthDayValue[], v: number | null) => {
        if (v !== null) list.push({ day, value: Math.round(v) });
      };
      put(d.steps, this.value(pick(s, 'movement', 'steps', 'value'), HEALTH_LIMITS.steps));
      put(d.kcal, this.value(pick(s, 'calories', 'burnedActive'), HEALTH_LIMITS.kcalDay));
      const mod = pick(s, 'intensityMinutes', 'moderate');
      const vig = pick(s, 'intensityMinutes', 'vigorous');
      if (mod != null || vig != null)
        put(
          d.exerciseMin,
          this.value((num(mod) ?? 0) + (num(vig) ?? 0), HEALTH_LIMITS.exerciseMin),
        );
      const rhr = this.value(pick(s, 'heartRate', 'restingValue'), HEALTH_LIMITS.restingHr);
      if (rhr !== null) d.restingHr.push({ at: `${day}T12:00`, value: Math.round(rhr) });
      put(d.bodyBattery!, this.value(pick(s, 'bodyBattery', 'maxValue'), HEALTH_LIMITS.score));
      // −1, −2 : pas assez de mesures ce jour-là (pas une erreur).
      put(
        d.stress!,
        this.value(pick(s, 'stress', 'avgLevel'), HEALTH_LIMITS.score, (n) => n < 0),
      );
    }
  }

  /** Sommeil : une nuit par jour de réveil (règle de Kinetic) ; nuit sans montre = tout nul. */
  sleep(raw: unknown): void {
    const phase = (s: Obj, key: string): number | null => {
      const v = s[key];
      if (v === undefined || v === null) return 0;
      const n = num(v);
      return n !== null && n >= 0 && n / 60 <= HEALTH_LIMITS.sleepPhaseMin.max
        ? Math.round(n / 60)
        : null;
    };
    for (const s of this.items(raw, GARMIN_MAX_ITEMS.days)) {
      const total = s.sleepTimeSeconds;
      if (s.calendarDate == null || total == null || total === 0) continue;
      const day = s.calendarDate;
      const sleepMin = Math.round((num(total) ?? Number.NaN) / 60);
      const [deep, core, rem, awake] = [
        'deepSleepSeconds',
        'lightSleepSeconds',
        'remSleepSeconds',
        'awakeSleepSeconds',
      ].map((k) => phase(s, k));
      if (
        !healthDayOk(day, this.now) ||
        !within(sleepMin, { min: 1, max: 1080 }) ||
        [deep, core, rem, awake].includes(null)
      ) {
        this.rejected++;
        continue;
      }
      this.data.nights!.push({
        day,
        sleepMin,
        stages: { deep: deep!, core: core!, rem: rem!, awake: awake!, asleep: 0 },
      });
    }
  }

  /** VFC de la nuit (la moyenne de la semaine, `weeklyAvg`, n'est pas une mesure du jour). */
  hrv(raw: unknown): void {
    for (const h of this.items(pick(raw, 'hrvSummaries'), GARMIN_MAX_ITEMS.days)) {
      const v = this.value(h.lastNightAvg, HEALTH_LIMITS.hrv);
      if (v === null) continue;
      if (healthDayOk(h.calendarDate, this.now))
        this.data.hrv.push({ at: `${h.calendarDate}T12:00`, value: Math.round(v) });
      else this.rejected++;
    }
  }

  /** Activités : liste blanche de champs (jamais le nom, le lieu ni la personne). */
  activities(raw: unknown): void {
    for (const a of this.items(raw, GARMIN_MAX_ITEMS.activities)) {
      const rawId = a.activityId;
      const idText =
        typeof rawId === 'number' && Number.isSafeInteger(rawId) && rawId >= 0
          ? String(rawId)
          : typeof rawId === 'string'
            ? rawId
            : '';
      const startMs = garminGmtMs(a.startTimeGMT);
      // Liste triée du plus récent au plus ancien, historique compris : une activité plus
      // ancienne que les 35 jours gardés est normale (ignorée, pas « rejetée »).
      if (startMs < this.now.getTime() - HEALTH_LIMITS.pastDays * DAY_MS) continue;
      const endGmt = garminGmtMs(a.endTimeGMT);
      const dur = num(a.duration);
      const endMs = Number.isFinite(endGmt) ? endGmt : startMs + (dur ?? Number.NaN) * 1000;
      const start = instantToLocal(startMs, this.now);
      const end = instantToLocal(endMs, this.now);
      if (
        !/^\d{1,20}$/.test(idText) ||
        !start ||
        !end ||
        !within((endMs - startMs) / 60_000, HEALTH_LIMITS.workoutMin)
      ) {
        this.rejected++;
        continue;
      }
      // `calories` compte le métabolisme de base (`bmrCalories`) : kcal ACTIVES comme Santé et
      // Health Connect (vérifié sur une vraie réponse : bmr = 15 à 30 % des calories).
      const total = num(a.calories);
      const bmr = num(a.bmrCalories);
      const k = total !== null && bmr !== null && bmr >= 0 && bmr < total ? total - bmr : total;
      const h = num(a.averageHR);
      const d = num(a.distance);
      const kcal = within(k, HEALTH_LIMITS.workoutKcal) && k > 0 ? Math.round(k) : null;
      const hrAvg = within(h, HEALTH_LIMITS.sessionHr) ? Math.round(h) : null;
      this.data.workouts.push({
        id: `garmin:${idText}`,
        start,
        end,
        type: workoutTypeOf(pick(a, 'activityType', 'typeKey')),
        kcal,
        hrAvg,
        km: d !== null && d >= 50 && d <= 1_000_000 ? round1(d / 1000) : null,
      });
      // Énergie et FC de la montre sur une séance Kinetic (rattachée par matchSessionMetrics).
      if (kcal !== null || hrAvg !== null) this.data.sessions.push({ start, kcal, hrAvg });
    }
  }

  /**
   * Pesées (balance Index) : grammes (20 000–400 000) ou kilos (20–400), plages disjointes.
   * Jour : `calendarDate` (jour de la personne). `date` est l'heure LOCALE codée comme de
   * l'UTC (≠ `timestampGMT`, le vrai instant) : jamais lue comme un instant, sinon une pesée
   * de 23 h 30 à Paris tomberait le lendemain. Heure : `timestampGMT` s'il tombe ce jour-là
   * (fuseau du téléphone), sinon celle de `date`, sinon midi.
   */
  weights(raw: unknown): void {
    for (const w of this.items(pick(raw, 'dailyWeightSummaries'), GARMIN_MAX_ITEMS.weights)) {
      const latest = isObj(w.latestWeight) ? w.latestWeight : w;
      const g = num(latest.weight);
      const kg = g === null ? null : g >= 20_000 && g <= 400_000 ? g / 1000 : g;
      const day = [latest.calendarDate, w.summaryDate].find((x) => healthDayOk(x, this.now));
      const gmt = instantToLocal(num(latest.timestampGMT), this.now);
      const coded = num(latest.date);
      const time =
        gmt && (!day || gmt.startsWith(day))
          ? gmt.slice(11)
          : coded !== null && Math.abs(coded) <= 8.64e15
            ? new Date(coded).toISOString().slice(11, 16)
            : '12:00';
      const at = day ? `${day}T${time}` : gmt;
      if (kg === null || bodyweightIssue(kg) || !at) {
        this.rejected++;
        continue;
      }
      this.data.weight.push({ at, value: round1(kg) });
      const fat = num(latest.bodyFat);
      if (fat !== null && fat > 0 && !bodyFatPctIssue(fat))
        this.data.bodyFat.push({ at, value: round1(fat) });
    }
  }

  /** FC moyenne des séances Kinetic sans activité de la montre (FC de la journée, ≥ 5 points). */
  heartRate(raw: unknown, windows: ReadonlyArray<{ start: number; end: number }>): void {
    const points: Array<[number, number]> = [];
    for (const r of Array.isArray(raw) ? raw.slice(0, 3) : []) {
      const values = pick(r, 'heartRateValues');
      for (const p of Array.isArray(values) ? values.slice(0, GARMIN_MAX_ITEMS.hrValues) : []) {
        const t = Array.isArray(p) ? num(p[0]) : null;
        const bpm = Array.isArray(p) ? num(p[1]) : null;
        if (t !== null && within(bpm, HEALTH_LIMITS.sessionHr)) points.push([t, bpm]);
      }
    }
    for (const w of windows.slice(0, 3)) {
      const start = instantToLocal(w.start, this.now);
      const inside = points.filter(([t]) => t >= w.start && t <= w.end).map(([, b]) => b);
      if (!start || inside.length < 5) continue;
      const hrAvg = Math.round(inside.reduce((sum, b) => sum + b, 0) / inside.length);
      this.data.sessions.push({ start, kcal: null, hrAvg } satisfies HealthSessionRow);
    }
  }
}

/**
 * Lit les réponses de l'API Garmin. `now` : date du jour (jours acceptés : 35 derniers,
 * jamais demain).
 */
export function garminToPayload(raw: GarminRawInput, now: Date): GarminImportResult {
  const input: GarminRawInput = isObj(raw) ? raw : {};
  const r = new Reader(now);
  r.summaries(input.summaries);
  r.sleep(input.sleep);
  r.hrv(input.hrv);
  r.activities(input.activities);
  r.weights(input.weights);
  r.heartRate(input.heartRate, Array.isArray(input.windows) ? input.windows : []);
  const received = Object.values(r.data).reduce(
    (n: number, l: unknown[] | undefined) => n + (l?.length ?? 0),
    0,
  );
  return { data: r.data, received, rejected: r.rejected };
}
