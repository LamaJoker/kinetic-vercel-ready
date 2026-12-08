/**
 * Apple Santé via l'app Raccourcis d'iPhone (guide : docs/iphone.md, « Apple Santé via Raccourcis »).
 *
 * Aller : Kinetic lance le raccourci « Kinetic Santé » par x-callback-url
 * (`shortcuts://x-callback-url/run-shortcut?…&x-success=…`, `shortcutRunUrl`) avec, en
 * entrée, les fenêtres horaires de ses dernières séances (`buildImportRequest`).
 * Retour : Raccourcis rouvre `com.lamajoker.kinetic://open/sante?n=<jeton>&result=<texte>`
 * (le raccourci peut aussi ouvrir lui-même `…open/sante?n=<jeton>&d=<texte encodé>`). Le
 * texte est fait de lignes `clé=élément;élément`, champs séparés par `_`
 * (`parseHealthPayload`). Le jeton `n`, tiré à chaque lancement, prouve que Kinetic a
 * lancé l'import (`launchTokenValid`) : un lien ouvert par une autre app est refusé.
 *
 * RIEN dans le lien n'est fiable : chaque valeur est bornée, chaque date vérifiée, chaque
 * libellé (phase de sommeil, type d'activité) ramené à une liste fermée. Seuls des nombres,
 * des dates validées et des valeurs de ces listes sortent du parseur : aucun texte libre
 * n'est stocké ni affiché.
 *
 * Module pur : aucune I/O, la date du jour est passée par l'appelant. Chargé à la demande
 * (LAZY_CORE_MODULES, apps/web/vite.config.ts).
 */

import { bodyFatPctIssue, bodyweightIssue } from './body-composition.domain.js';

// ─── Format ──────────────────────────────────────────────────────────────────

export const HEALTH_PAYLOAD_VERSION = 1;
/** Nom exact du raccourci d'import dans l'app Raccourcis. */
export const HEALTH_SHORTCUT_NAME = 'Kinetic Santé';
/** Début exact du lien de retour (toute autre forme est refusée). */
export const HEALTH_LINK_PREFIX = 'com.lamajoker.kinetic://open/sante?';
/** Retours d'erreur et d'annulation de Raccourcis (x-error, x-cancel). */
export const HEALTH_ERROR_PREFIX = 'com.lamajoker.kinetic://open/sante-erreur?';
export const HEALTH_CANCEL_PREFIX = 'com.lamajoker.kinetic://open/sante-annule?';
/** Pesée écrite dans Santé par le raccourci d'envoi (x-success, lot C). */
export const HEALTH_WEIGHT_OK_PREFIX = 'com.lamajoker.kinetic://open/sante-pesee?';
/** Durée de validité d'un lancement (le temps d'autoriser Santé la première fois). */
export const HEALTH_LAUNCH_TTL_MS = 15 * 60_000;

/** Clés du texte de retour (ordre du guide). `ent` : réservée aux entraînements détaillés. */
export const HEALTH_PAYLOAD_KEYS = [
  'v',
  'r',
  'pas',
  'kcal',
  'ex',
  'som',
  'fcr',
  'vfc',
  'poids',
  'mg',
  'seance',
  'ent',
] as const;
export type HealthPayloadKey = (typeof HEALTH_PAYLOAD_KEYS)[number];

/** Bornes de validation : une valeur hors bornes est rejetée, jamais « corrigée ». */
export const HEALTH_LIMITS = {
  /** Longueur maximale du lien entier. */
  maxUrlLength: 48_000,
  /** Lignes `clé=…` au plus. */
  maxLines: 60,
  /** Dates acceptées : de `now − pastDays` à aujourd'hui (jamais demain). */
  pastDays: 35,
  /** Éléments au plus par clé (au-delà : ignorés et comptés comme rejetés). */
  maxItems: {
    pas: 31,
    kcal: 31,
    ex: 31,
    som: 800,
    fcr: 100,
    vfc: 300,
    poids: 60,
    mg: 60,
    seance: 3,
    ent: 60,
  },
  steps: { min: 0, max: 100_000 },
  kcalDay: { min: 0, max: 10_000 },
  exerciseMin: { min: 0, max: 1440 },
  sleepPhaseMin: { min: 1, max: 960 },
  restingHr: { min: 25, max: 150 },
  hrv: { min: 5, max: 300 },
  // Mêmes valeurs que HEALTH_SESSION_LIMITS (health-session.domain, test d'égalité) : deux
  // tables pour que ce lot ne charge pas celui de l'historique des séances.
  sessionKcal: { min: 0, max: 3000 },
  sessionHr: { min: 30, max: 230 },
  workoutMin: { min: 1, max: 600 },
  workoutKcal: { min: 0, max: 3000 },
  /** Body Battery et stress (Garmin). */
  score: { min: 0, max: 100 },
  /**
   * Jours gardés dans HEALTH_DAYS (63 : référence de 4 semaines du coach + fenêtre de 7 jours,
   * avec de la marge pour les jours manquants) et activités gardées (jours).
   */
  keepDays: 63,
  keepActivityDays: 90,
} as const;

/** Séances envoyées au raccourci : au plus 3, terminées depuis 3 jours, 10 à 300 min. */
export const HEALTH_REQUEST = { maxSessions: 3, withinDays: 3, minMin: 10, maxMin: 300, days: 14 };

// ─── Types ───────────────────────────────────────────────────────────────────

export type SleepStage = 'inBed' | 'awake' | 'core' | 'deep' | 'rem' | 'asleep';
export type HealthWorkoutType =
  | 'marche'
  | 'course'
  | 'velo'
  | 'natation'
  | 'muscu'
  | 'hiit'
  | 'yoga'
  | 'autre';

/** Valeur d'un jour (`day` : « AAAA-MM-JJ »). */
export interface HealthDayValue {
  day: string;
  value: number;
}
/** Mesure ponctuelle (`at` : instant local « AAAA-MM-JJTHH:mm »). */
export interface HealthInstantValue {
  at: string;
  value: number;
}
export interface HealthSleepSample {
  start: string;
  end: string;
  stage: SleepStage;
}
/** Énergie active et FC moyenne mesurées sur la fenêtre d'une séance Kinetic. */
export interface HealthSessionRow {
  start: string;
  kcal: number | null;
  hrAvg: number | null;
}
export interface HealthWorkoutRow {
  start: string;
  end: string;
  type: HealthWorkoutType;
  kcal: number | null;
  /** `hc:<platformId>` ou `garmin:<activityId>` ; absent : `sante:<début>:<type>`. */
  id?: string;
  hrAvg?: number | null;
  /** Distance en km, au dixième. */
  km?: number | null;
}

/**
 * Source d'un import : raccourci Apple Santé, Health Connect (Android) ou API Garmin.
 * Priorité garmin > hc > sante ; une valeur absente ou inconnue (données d'avant) = `sante`.
 */
export type HealthSource = 'sante' | 'hc' | 'garmin';
export const HEALTH_SOURCE_RANK: Readonly<Record<HealthSource, number>> = {
  sante: 0,
  hc: 1,
  garmin: 2,
};
/** Rang d'une source lue dans des données synchronisées (inconnue → 0, comme `sante`). */
export function sourceRank(source: unknown): number {
  return typeof source === 'string' &&
    Object.prototype.hasOwnProperty.call(HEALTH_SOURCE_RANK, source)
    ? HEALTH_SOURCE_RANK[source as HealthSource]
    : 0;
}
/** Source d'une activité, d'après le préfixe de son identifiant. */
function activityRank(id: unknown): number {
  return sourceRank(typeof id === 'string' ? id.slice(0, id.indexOf(':')) : '');
}

export interface HealthPayload {
  steps: HealthDayValue[];
  kcal: HealthDayValue[];
  exerciseMin: HealthDayValue[];
  sleep: HealthSleepSample[];
  restingHr: HealthInstantValue[];
  hrv: HealthInstantValue[];
  weight: HealthInstantValue[];
  bodyFat: HealthInstantValue[];
  sessions: HealthSessionRow[];
  workouts: HealthWorkoutRow[];
  /** Garmin : nuits déjà résumées par jour de réveil (remplacent `sleep` pour ce jour). */
  nights?: Array<{ day: string; sleepMin: number; stages: SleepNight['stages'] }>;
  /** Garmin : Body Battery (pic du jour) et stress moyen du jour, 0–100. */
  bodyBattery?: HealthDayValue[];
  stress?: HealthDayValue[];
}

export type HealthParseFailure = 'format' | 'size' | 'version' | 'empty';
export type HealthParseResult =
  | {
      ok: true;
      data: HealthPayload;
      /** Éléments valides reçus (0 : Santé n'a rien donné). */
      received: number;
      rejected: number;
      raccourci: number | null;
    }
  | { ok: false; reason: HealthParseFailure; message: string };

/** Santé n'a rien donné : le plus souvent, Raccourcis n'a pas (encore) accès à Santé. */
export const HEALTH_NO_DATA_MESSAGE =
  'Aucune donnée reçue de Santé. Vérifie que Raccourcis a accès à Santé (app Santé › ta photo › Apps › Raccourcis : active tout).';

const FAILURE_MESSAGES: Readonly<Record<HealthParseFailure, string>> = {
  format: 'Lien Santé illisible.',
  size: 'Données trop longues.',
  version: 'Ton raccourci «\u00a0Kinetic Santé\u00a0» est trop ancien : reprends le guide.',
  empty: HEALTH_NO_DATA_MESSAGE,
};

// ─── Nombres ─────────────────────────────────────────────────────────────────

/**
 * Nombre écrit par Raccourcis, en français ou en anglais : « 8 532 », « 8,532 », « 72,4 »,
 * « 72.4 kg », « 58 bpm ». `int` : « 8,532 » / « 8.532 » = milliers, arrondi à l'unité.
 * `dec` : une seule virgule ou un seul point, toujours décimal. Négatif, vide ou illisible → null.
 */
export function parseHealthNumber(text: unknown, kind: 'int' | 'dec'): number | null {
  if (typeof text !== 'string' || text.length > 40) return null;
  const m = /^([\d.,]+)[a-zA-Zµ%/]{0,12}$/.exec(text.replace(/[\s\u00a0\u202f]/g, ''));
  if (!m) return null;
  let digits = m[1]!;
  if (kind === 'int' && /^\d{1,3}([.,]\d{3})+$/.test(digits)) digits = digits.replace(/[.,]/g, '');
  else if ((digits.match(/[.,]/g) ?? []).length > 1) return null;
  const n = Number(digits.replace(',', '.'));
  if (!Number.isFinite(n) || !/\d/.test(digits)) return null;
  return kind === 'int' ? Math.round(n) : n;
}

// ─── Dates ───────────────────────────────────────────────────────────────────

/**
 * « AAAA-MM-JJ », « AAAA-MM-JJTHH:mm » ou « AAAA-MM-JJ HH:mm » (format envoyé au raccourci),
 * secondes et décalage horaire ISO 8601 (« …T18:30:00+01:00 », « Z ») tolérés.
 */
const DATE_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const DAY_MS = 86_400_000;

interface ParsedDate {
  day: string;
  /** « AAAA-MM-JJTHH:mm », null pour un jour sans heure. */
  instant: string | null;
  ms: number;
}

/**
 * Date réelle (pas de 2026-02-31 ni 25:00), en heure LOCALE. Avec un décalage horaire,
 * l'instant est ramené à l'heure locale de l'appareil.
 */
function readDate(text: string): ParsedDate | null {
  const m = DATE_RE.exec(text);
  if (!m) return null;
  const [y, mo, d, h, mi] = [+m[1]!, +m[2]!, +m[3]!, m[4] ? +m[4] : 0, m[5] ? +m[5] : 0];
  if (h > 23 || mi > 59 || (m[6] && +m[6] > 59)) return null;
  const date = new Date(y, mo - 1, d, h, mi);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  if (!m[4]) return { day: text.slice(0, 10), instant: null, ms: date.getTime() };
  const zone = m[7];
  if (!zone) {
    const instant = localMinute(date);
    return { day: instant.slice(0, 10), instant, ms: date.getTime() };
  }
  const z = zone === 'Z' ? null : /^([+-])(\d{2}):?(\d{2})$/.exec(zone)!;
  const offsetMin = z ? (z[1] === '-' ? -1 : 1) * (+z[2]! * 60 + +z[3]!) : 0;
  if (offsetMin < -14 * 60 || offsetMin > 14 * 60) return null;
  const local = new Date(Date.UTC(y, mo - 1, d, h, mi) - offsetMin * 60_000);
  const instant = localMinute(local);
  return { day: instant.slice(0, 10), instant, ms: local.getTime() };
}

/** Date du lien entre `now − 35 j` et aujourd'hui (jour local ; demain refusé), sinon null. */
function healthDate(text: string, now: Date, needTime: boolean): ParsedDate | null {
  const d = readDate(text);
  if (!d || (needTime && d.instant === null)) return null;
  if (d.ms < now.getTime() - HEALTH_LIMITS.pastDays * DAY_MS || d.day > dayOf(now)) return null;
  return d;
}

/** Instant local « AAAA-MM-JJTHH:mm » d'une date. */
export function localMinute(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Instant (ms) mesuré par Health Connect ou Garmin → instant local « AAAA-MM-JJTHH:mm », s'il
 * tombe entre `now − 35 j` et aujourd'hui (jamais demain), sinon null.
 */
export function instantToLocal(ms: unknown, now: Date): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
  const at = localMinute(new Date(ms));
  return ms >= now.getTime() - HEALTH_LIMITS.pastDays * DAY_MS && at.slice(0, 10) <= dayOf(now)
    ? at
    : null;
}

/** Jour « AAAA-MM-JJ » réel, entre `now − 35 j` et aujourd'hui. */
export function healthDayOk(day: unknown, now: Date): day is string {
  return (
    typeof day === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    healthDate(day, now, false) !== null
  );
}

function minuteMs(instant: string): number {
  return readDate(instant)?.ms ?? Number.NaN;
}

function dayOf(d: Date): string {
  return localMinute(d).slice(0, 10);
}

function addDays(day: string, n: number): string {
  const d = readDate(day)!;
  const x = new Date(d.ms);
  x.setDate(x.getDate() + n);
  return dayOf(x);
}

// ─── Libellés → listes fermées ───────────────────────────────────────────────

function normalize(label: unknown): string {
  if (typeof label !== 'string') return '';
  return label
    .slice(0, 60)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Phase de sommeil d'un libellé Santé (français, anglais ou valeur HealthKit 0–5).
 * Inconnu → null (élément rejeté). Le libellé brut n'est jamais gardé.
 */
export function sleepStageOf(label: unknown): SleepStage | null {
  const s = normalize(label).trim();
  const byCode: readonly SleepStage[] = ['inBed', 'asleep', 'awake', 'core', 'deep', 'rem'];
  if (/^[0-5]$/.test(s)) return byCode[+s]!;
  if (/\b(lit|bed)\b/.test(s)) return 'inBed';
  if (/eveil|awake/.test(s)) return 'awake';
  if (/paradox|\brem\b/.test(s)) return 'rem';
  if (/profond|deep/.test(s)) return 'deep';
  if (/essentiel|\bcore\b|leger|light/.test(s)) return 'core';
  if (/endormi|asleep|sommeil|sleep/.test(s)) return 'asleep';
  return null;
}

/** Type d'activité d'un libellé Santé, ramené à une liste fermée (« autre » à défaut). */
export function workoutTypeOf(label: unknown): HealthWorkoutType {
  // « strength_training » (Garmin), « bikingStationary » (Health Connect) : mots séparés.
  const s = normalize(
    typeof label === 'string' ? label.slice(0, 60).replace(/([a-z])([A-Z])/g, '$1 $2') : label,
  ).replace(/_/g, ' ');
  if (/muscu|strength|force|haltero|weight|calisthen/.test(s)) return 'muscu';
  if (/hiit|fractionn|interval|cross ?train|boot ?camp|cardio/.test(s)) return 'hiit';
  if (/course|running|\brun\b|jogging/.test(s)) return 'course';
  if (/marche|walk|randonnee|hiking/.test(s)) return 'marche';
  if (/velo|cycl|bik|\bride\b/.test(s)) return 'velo';
  if (/natation|swim|nage/.test(s)) return 'natation';
  if (/yoga|pilates|etirement|stretch/.test(s)) return 'yoga';
  return 'autre';
}

// ─── Parseur ─────────────────────────────────────────────────────────────────

function emptyPayload(): HealthPayload {
  return {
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
}

const inRange = (n: number | null, b: { min: number; max: number }): n is number =>
  n !== null && n >= b.min && n <= b.max;
const round1 = (n: number): number => Math.round(n * 10) / 10;

function fail(reason: HealthParseFailure): HealthParseResult {
  return { ok: false, reason, message: FAILURE_MESSAGES[reason] };
}

/**
 * Paramètres du lien après `prefix` (`&` ou `?` : Raccourcis ajoute `result` à l'URL
 * x-success, qui a déjà `?n=`). Premier de chaque nom ; valeurs encore encodées.
 */
function linkParams(url: string, prefix: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of url.slice(prefix.length).split('#')[0]!.split(/[&?]/)) {
    const eq = part.indexOf('=');
    const name = eq < 0 ? part : part.slice(0, eq);
    if (name !== '' && !out.has(name)) out.set(name, eq < 0 ? '' : part.slice(eq + 1));
  }
  return out;
}

/** Jeton de lancement `n` d'un lien de retour (import, erreur, annulation, pesée), sinon null. */
export function healthLinkNonce(url: unknown): string | null {
  if (typeof url !== 'string' || url.length > HEALTH_LIMITS.maxUrlLength) return null;
  const prefix = [
    HEALTH_LINK_PREFIX,
    HEALTH_ERROR_PREFIX,
    HEALTH_CANCEL_PREFIX,
    HEALTH_WEIGHT_OK_PREFIX,
  ].find((p) => url.startsWith(p));
  const n = prefix ? linkParams(url, prefix).get('n') : undefined;
  return n !== undefined && /^[A-Za-z0-9]{16,64}$/.test(n) ? n : null;
}

/** Lancement en attente (gardé par l'app au lancement du raccourci). */
export interface HealthPendingLaunch {
  n: string;
  /** Date ISO du lancement. */
  at: string;
}

/** Le lien vient-il du lancement en attente (même jeton, moins de 15 min) ? */
export function launchTokenValid(
  received: string | null,
  pending: HealthPendingLaunch | null,
  now: Date,
): boolean {
  if (!received || !pending || received !== pending.n) return false;
  const age = now.getTime() - Date.parse(pending.at);
  return age >= -60_000 && age <= HEALTH_LAUNCH_TTL_MS;
}

/** Texte décodé de `d` (ou `result`, x-success), `''` s'il manque, null si illisible. */
function payloadText(url: unknown): string | null | 'size' {
  if (typeof url !== 'string' || !url.startsWith(HEALTH_LINK_PREFIX)) return null;
  if (url.length > HEALTH_LIMITS.maxUrlLength) return 'size';
  const params = linkParams(url, HEALTH_LINK_PREFIX);
  const raw = params.get('d') ?? params.get('result') ?? '';
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' '));
  } catch {
    return null;
  }
}

type Fields = readonly string[];
type Bounds = { readonly min: number; readonly max: number };

/** `jour_valeur` (pas, kcal, minutes d'exercice). */
function dayItem(f: Fields, now: Date, kind: 'int' | 'dec', b: Bounds): HealthDayValue | null {
  const d = f.length === 2 ? healthDate(f[0]!, now, false) : null;
  const n = d ? parseHealthNumber(f[1], kind) : null;
  return d && inRange(n, b) ? { day: d.day, value: Math.round(n) } : null;
}

/** `instant_valeur` (FC repos, VFC, poids, masse grasse) ; jour sans heure : midi. */
function instantItem(
  f: Fields,
  now: Date,
  accept: (n: number) => number | null,
): HealthInstantValue | null {
  const d = f.length === 2 ? healthDate(f[0]!, now, false) : null;
  const n = d ? parseHealthNumber(f[1], 'dec') : null;
  const v = n === null ? null : accept(n);
  return d && v !== null ? { at: d.instant ?? `${d.day}T12:00`, value: v } : null;
}

/** `début_fin_phase` (sommeil). */
function sleepItem(f: Fields, now: Date): HealthSleepSample | null {
  if (f.length < 3) return null;
  const start = healthDate(f[0]!, now, true);
  const end = healthDate(f[1]!, now, true);
  const stage = sleepStageOf(f.slice(2).join(' '));
  if (!start || !end || !stage) return null;
  const min = (end.ms - start.ms) / 60_000;
  return inRange(min, HEALTH_LIMITS.sleepPhaseMin)
    ? { start: start.instant!, end: end.instant!, stage }
    : null;
}

/** Nombre facultatif arrondi : vide ou 0 = inconnu (0) ; illisible ou hors bornes = null. */
function optionalNumber(text: string | undefined, b: Bounds): number | null {
  if (text === undefined || text === '') return 0;
  const n = parseHealthNumber(text, 'int');
  return n === 0 || inRange(n, b) ? n : null;
}

/** `début_kcal_fcmoy` (fenêtre d'une séance) ; `'empty'` : rien de mesuré (pas une erreur). */
function sessionItem(f: Fields, now: Date): HealthSessionRow | 'empty' | null {
  const start = f.length === 3 ? healthDate(f[0]!, now, true) : null;
  const kcal = optionalNumber(f[1], HEALTH_LIMITS.sessionKcal);
  const hr = optionalNumber(f[2], HEALTH_LIMITS.sessionHr);
  if (!start || kcal === null || hr === null) return null;
  if (kcal === 0 && hr === 0) return 'empty';
  return { start: start.instant!, kcal: kcal > 0 ? kcal : null, hrAvg: hr > 0 ? hr : null };
}

/** `début_fin_type_kcal` (réservé : entraînements détaillés). */
function workoutItem(f: Fields, now: Date): HealthWorkoutRow | null {
  if (f.length < 4) return null;
  const start = healthDate(f[0]!, now, true);
  const end = healthDate(f[1]!, now, true);
  const last = f[f.length - 1]!;
  const kcal = last === '' ? null : parseHealthNumber(last, 'dec');
  if (!start || !end || !inRange((end.ms - start.ms) / 60_000, HEALTH_LIMITS.workoutMin))
    return null;
  if (last !== '' && !inRange(kcal, HEALTH_LIMITS.workoutKcal)) return null;
  return {
    start: start.instant!,
    end: end.instant!,
    type: workoutTypeOf(f.slice(2, -1).join(' ')),
    kcal: kcal === null ? null : Math.round(kcal),
  };
}

/** Première occurrence de chaque clé connue ; clés inconnues ignorées (`__proto__` compris). */
function readLines(lines: readonly string[]): Map<HealthPayloadKey, string> {
  const raw = new Map<HealthPayloadKey, string>();
  for (const line of lines) {
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim() as HealthPayloadKey;
    if (!(HEALTH_PAYLOAD_KEYS as readonly string[]).includes(key) || raw.has(key)) continue;
    raw.set(key, line.slice(eq + 1));
  }
  return raw;
}

const keepPct = (n: number): number | null => {
  // HealthKit rend parfois une fraction (0,152 pour 15,2 %).
  const pct = n <= 1 ? n * 100 : n;
  return bodyFatPctIssue(pct) ? null : round1(pct);
};
const keepRounded =
  (b: Bounds) =>
  (n: number): number | null =>
    inRange(n, b) ? Math.round(n) : null;

/**
 * Lit le lien de retour du raccourci. Rejette le lien entier s'il n'a pas la bonne forme
 * (préfixe, taille, version) ; sinon garde les éléments valides et compte les autres.
 */
export function parseHealthPayload(url: unknown, now: Date): HealthParseResult {
  const text = payloadText(url);
  if (text === 'size') return fail('size');
  if (text === null) return fail('format');
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim() !== '');
  // Raccourcis sans accès à Santé : rien du tout en retour.
  if (lines.length === 0) return fail('empty');
  if (lines.length > HEALTH_LIMITS.maxLines) return fail('format');
  const raw = readLines(lines);
  const version = raw.get('v')?.trim() ?? '';
  if (!/^\d{1,3}$/.test(version) || +version !== HEALTH_PAYLOAD_VERSION) return fail('version');
  const r = parseHealthNumber(raw.get('r')?.trim(), 'int');

  const data = emptyPayload();
  let rejected = 0;
  /** Éléments valides d'une clé (au-delà du maximum, ou invalides : comptés comme rejetés). */
  const collect = <T>(
    key: Exclude<HealthPayloadKey, 'v' | 'r'>,
    read: (f: Fields) => T | 'empty' | null,
    out: T[],
  ): void => {
    const items = (raw.get(key) ?? '')
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s !== '');
    const max = HEALTH_LIMITS.maxItems[key];
    if (items.length > max) rejected += items.length - max;
    for (const item of items.slice(0, max)) {
      const v = read(item.split('_').map((f) => f.trim()));
      if (v === null) rejected++;
      else if (v !== 'empty') out.push(v);
    }
  };
  collect('pas', (f) => dayItem(f, now, 'int', HEALTH_LIMITS.steps), data.steps);
  // kcal en mode `int` : « 1,234 » (anglais) = 1 234, jamais 1 kcal ; arrondies de toute façon.
  collect('kcal', (f) => dayItem(f, now, 'int', HEALTH_LIMITS.kcalDay), data.kcal);
  collect('ex', (f) => dayItem(f, now, 'int', HEALTH_LIMITS.exerciseMin), data.exerciseMin);
  collect('som', (f) => sleepItem(f, now), data.sleep);
  collect('fcr', (f) => instantItem(f, now, keepRounded(HEALTH_LIMITS.restingHr)), data.restingHr);
  collect('vfc', (f) => instantItem(f, now, keepRounded(HEALTH_LIMITS.hrv)), data.hrv);
  collect(
    'poids',
    (f) => instantItem(f, now, (n) => (bodyweightIssue(n) ? null : round1(n))),
    data.weight,
  );
  collect('mg', (f) => instantItem(f, now, keepPct), data.bodyFat);
  collect('seance', (f) => sessionItem(f, now), data.sessions);
  collect('ent', (f) => workoutItem(f, now), data.workouts);

  return {
    ok: true,
    data,
    received: Object.values(data).reduce((n: number, list: unknown[]) => n + list.length, 0),
    rejected,
    raccourci: r !== null && r >= 1 && r <= 999 ? r : null,
  };
}

// ─── Sommeil ─────────────────────────────────────────────────────────────────

export interface SleepNight {
  /** Minutes dormies (union des phases endormies ; à défaut, des périodes au lit). */
  sleepMin: number;
  /** Minutes par phase (union propre à chaque phase). */
  stages: { deep: number; core: number; rem: number; awake: number; asleep: number };
}

const ASLEEP: readonly SleepStage[] = ['asleep', 'core', 'deep', 'rem'];

function unionMinutes(spans: ReadonlyArray<readonly [number, number]>): number {
  const sorted = spans.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  if (sorted.length === 0) return 0;
  let total = 0;
  let [from, to] = sorted[0]!;
  for (const [a, b] of sorted) {
    if (a > to) {
      total += to - from;
      from = a;
    }
    if (b > to) to = b;
  }
  return Math.round((total + to - from) / 60_000);
}

/**
 * Nuits par jour de réveil : une phase qui se termine entre 18 h la veille et 18 h le jour J
 * est rattachée au jour J. Plusieurs sources (montre + iPhone) qui se chevauchent ne
 * comptent qu'une fois.
 */
export function buildSleepNights(
  samples: readonly HealthSleepSample[],
): Record<string, SleepNight> {
  const byNight = new Map<string, Array<{ stage: SleepStage; span: [number, number] }>>();
  for (const s of samples) {
    const a = minuteMs(s.start);
    const b = minuteMs(s.end);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) continue;
    const endDay = s.end.slice(0, 10);
    const night = Number(s.end.slice(11, 13)) >= 18 ? addDays(endDay, 1) : endDay;
    const list = byNight.get(night) ?? [];
    list.push({ stage: s.stage, span: [a, b] });
    byNight.set(night, list);
  }
  const out: Record<string, SleepNight> = {};
  for (const [night, list] of byNight) {
    const spansOf = (pred: (st: SleepStage) => boolean) =>
      list.filter((p) => pred(p.stage)).map((p) => p.span);
    const asleep = spansOf((st) => ASLEEP.includes(st));
    const sleepMin = unionMinutes(asleep.length > 0 ? asleep : spansOf((st) => st === 'inBed'));
    if (sleepMin <= 0) continue;
    out[night] = {
      sleepMin,
      stages: {
        deep: unionMinutes(spansOf((st) => st === 'deep')),
        core: unionMinutes(spansOf((st) => st === 'core')),
        rem: unionMinutes(spansOf((st) => st === 'rem')),
        awake: unionMinutes(spansOf((st) => st === 'awake')),
        asleep: unionMinutes(spansOf((st) => st === 'asleep')),
      },
    };
  }
  return out;
}

// ─── Pesées ──────────────────────────────────────────────────────────────────

/** Pesée de `BODYWEIGHT_ENTRIES` (champs utiles ici ; les autres sont gardés tels quels). */
export interface HealthWeightEntry {
  date: string;
  weight: number;
  bodyFatPct?: number | null;
  note?: string | null;
  updatedAt?: string;
  /**
   * Pesée importée (sans `updatedAt` : une saisie à la main gagne) : `'sante'` (Apple Santé),
   * `'hc'` (Health Connect) ou `'garmin'`. Absent : saisie à la main.
   */
  source?: string;
  /** Instant local de la mesure dans la source. */
  healthAt?: string;
}

export interface WeightImportPlan<T> {
  entries: Array<T | HealthWeightEntry>;
  added: number;
  updated: number;
}

/** Pesée importée (Santé, Health Connect, Garmin), par opposition à une saisie à la main. */
export function importedWeightSource(source: unknown): source is HealthSource {
  return (
    typeof source === 'string' && Object.prototype.hasOwnProperty.call(HEALTH_SOURCE_RANK, source)
  );
}

/**
 * Pesées importées à ajouter : la dernière mesure de chaque jour (masse grasse du même jour).
 * Un jour écarté (`dismissed`, quelle que soit la source) ou qui a déjà une pesée saisie à la
 * main n'est jamais touché ; une pesée d'une source plus prioritaire non plus
 * (HEALTH_SOURCE_RANK) ; une pesée identique ne change pas (relancer l'import ne change rien).
 */
export function planWeightImport<T extends { date: string }>(
  entries: readonly T[],
  weights: readonly HealthInstantValue[],
  fats: readonly HealthInstantValue[],
  dismissed: readonly string[],
  source: HealthSource = 'sante',
): WeightImportPlan<T> {
  const lastOfDay = (list: readonly HealthInstantValue[]) => {
    const m = new Map<string, HealthInstantValue>();
    for (const w of list) {
      const day = w.at.slice(0, 10);
      const cur = m.get(day);
      if (!cur || w.at >= cur.at) m.set(day, w);
    }
    return m;
  };
  const lastWeight = lastOfDay(weights);
  const lastFat = lastOfDay(fats);
  const skip = new Set(dismissed);
  const next: Array<T | HealthWeightEntry> = [...entries];
  let added = 0;
  let updated = 0;
  for (const [day, w] of lastWeight) {
    if (skip.has(day)) continue;
    const entry: HealthWeightEntry = {
      date: day,
      weight: w.value,
      bodyFatPct: lastFat.get(day)?.value ?? null,
      note: null,
      source,
      healthAt: w.at,
    };
    const idx = next.findIndex((e) => e.date === day);
    if (idx < 0) {
      next.push(entry);
      added++;
      continue;
    }
    const cur = next[idx] as HealthWeightEntry;
    // Saisie à la main (même ancienne), ou pesée d'une source plus prioritaire : jamais écrasée.
    if (!importedWeightSource(cur.source) || sourceRank(cur.source) > HEALTH_SOURCE_RANK[source])
      continue;
    if (
      cur.weight === entry.weight &&
      (cur.bodyFatPct ?? null) === entry.bodyFatPct &&
      cur.healthAt === entry.healthAt &&
      cur.source === source
    )
      continue;
    next[idx] = entry;
    updated++;
  }
  if (added > 0) next.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { entries: added + updated > 0 ? next : [...entries], added, updated };
}

// ─── Séances ─────────────────────────────────────────────────────────────────

/** Séance Kinetic (champs lus ici). */
export interface HealthSessionLike {
  id: string;
  startedAt: string;
  endedAt?: string;
  durationMin?: number;
}

/** Métriques Santé d'une séance (HEALTH_SESSION_METRICS[id]). */
export interface HealthSessionMetric {
  kcal: number | null;
  hrAvg?: number;
  /** Source de la mesure (absente : `sante`). */
  src?: HealthSource;
  /** Début de la séance mesurée (absent avant ce champ) : séance déplacée → mesure périmée. */
  start?: string;
  at: string;
}

/**
 * La mesure gardée vaut-elle pour ce début de séance ? Faux si la séance a été déplacée
 * depuis (plus d'une minute d'écart) ; vrai pour une mesure sans `start` (données d'avant).
 * Même règle que healthSessionMetric (health-session.domain, gardée en double pour que ce
 * lot ne charge pas celui de l'historique).
 */
function metricFitsSession(m: unknown, startedAt: string): boolean {
  const start = isObject(m) ? m.start : undefined;
  if (start === undefined) return true;
  const diff =
    typeof start === 'string' ? Math.abs(Date.parse(start) - Date.parse(startedAt)) : NaN;
  return diff <= 60_000;
}

function sessionWindow(s: HealthSessionLike): { start: number; end: number | null } | null {
  const start = Date.parse(s.startedAt);
  if (!Number.isFinite(start)) return null;
  const ended = s.endedAt ? Date.parse(s.endedAt) : Number.NaN;
  if (Number.isFinite(ended) && ended > start) return { start, end: ended };
  if (typeof s.durationMin === 'number' && s.durationMin > 0)
    return { start, end: start + s.durationMin * 60_000 };
  return { start, end: null };
}

/**
 * Rattache les lignes `seance` aux séances : même début (à `toleranceMin` près), sinon
 * chevauchement d'au moins 50 % de la séance (fenêtre de même durée que la séance). Les
 * paires les plus proches passent d'abord : chaque séance et chaque ligne ne servent
 * qu'une fois (à égalité, la première ligne lue).
 */
export function matchSessionMetrics(
  sessions: readonly HealthSessionLike[],
  rows: readonly HealthSessionRow[],
  toleranceMin = 2,
): Record<string, { kcal: number | null; hrAvg: number | null }> {
  const pairs: Array<{ row: number; id: string; diff: number }> = [];
  rows.forEach((row, i) => {
    const at = minuteMs(row.start);
    if (!Number.isFinite(at)) return;
    for (const s of sessions) {
      const w = sessionWindow(s);
      if (!w) continue;
      const diff = Math.abs(at - w.start);
      const half = w.end === null ? 0 : (w.end - w.start) / 2;
      if (diff <= Math.max(toleranceMin * 60_000, half)) pairs.push({ row: i, id: s.id, diff });
    }
  });
  pairs.sort((a, b) => a.diff - b.diff || a.row - b.row);
  const out: Record<string, { kcal: number | null; hrAvg: number | null }> = {};
  const usedRows = new Set<number>();
  for (const p of pairs) {
    if (usedRows.has(p.row) || Object.prototype.hasOwnProperty.call(out, p.id)) continue;
    usedRows.add(p.row);
    out[p.id] = { kcal: rows[p.row]!.kcal, hrAvg: rows[p.row]!.hrAvg };
  }
  return out;
}

/** Entrée JSON du raccourci : fenêtres des séances récentes sans métriques Santé. */
export interface HealthImportRequest {
  v: number;
  jours: number;
  seances: Array<{ debut: string; fin: string }>;
  /** Jeton du lancement (à renvoyer en `n=` si le raccourci ouvre lui-même le lien). */
  n?: string;
}

/** « AAAA-MM-JJ HH:mm » local (format que « Obtenir les dates de l'entrée » reconnaît). */
function shortcutDate(ms: number): string {
  return localMinute(new Date(ms)).replace('T', ' ');
}

/**
 * Fenêtres (ms) des séances récentes à mesurer : au plus 3, terminées depuis moins de 3 jours,
 * de 10 à 300 min, sans mesure valable d'une source au moins aussi prioritaire que `source`.
 */
export function pendingSessionWindows(
  sessions: readonly HealthSessionLike[],
  metrics: Readonly<Record<string, unknown>> | null,
  now: Date,
  source: HealthSource = 'sante',
): Array<{ start: number; end: number }> {
  const since = now.getTime() - HEALTH_REQUEST.withinDays * DAY_MS;
  return sessions
    .filter((s) => {
      const m =
        metrics && Object.prototype.hasOwnProperty.call(metrics, s.id) ? metrics[s.id] : null;
      return (
        !m ||
        !metricFitsSession(m, s.startedAt) ||
        sourceRank(isObject(m) ? m.src : undefined) < HEALTH_SOURCE_RANK[source] ||
        // Android, Garmin : sans FC (montre pas encore synchronisée), redemandée 3 jours.
        (source !== 'sante' &&
          sourceRank(isObject(m) ? m.src : undefined) === HEALTH_SOURCE_RANK[source] &&
          !(isObject(m) && typeof m.hrAvg === 'number'))
      );
    })
    .map((s) => sessionWindow(s))
    .filter((w): w is { start: number; end: number } => {
      if (!w || w.end === null) return false;
      const min = (w.end - w.start) / 60_000;
      return (
        w.end >= since &&
        w.end <= now.getTime() &&
        min >= HEALTH_REQUEST.minMin &&
        min <= HEALTH_REQUEST.maxMin
      );
    })
    .sort((a, b) => b.end - a.end)
    .slice(0, HEALTH_REQUEST.maxSessions);
}

export function buildImportRequest(
  sessions: readonly HealthSessionLike[],
  metrics: Readonly<Record<string, unknown>> | null,
  now: Date,
  nonce?: string,
): HealthImportRequest {
  const windows = pendingSessionWindows(sessions, metrics, now);
  return {
    v: HEALTH_PAYLOAD_VERSION,
    jours: HEALTH_REQUEST.days,
    seances: windows.map((w) => ({ debut: shortcutDate(w.start), fin: shortcutDate(w.end) })),
    ...(nonce ? { n: nonce } : {}),
  };
}

/**
 * Lien qui lance un raccourci avec un texte en entrée, par x-callback-url : Raccourcis
 * rouvre Kinetic par `x-success` (avec `result`), `x-error` (raccourci absent ou en
 * erreur) ou `x-cancel` (annulé). Le jeton `nonce` est dans chacun de ces liens.
 * `success` : lien de réussite (import : `open/sante?`, envoi d'une pesée : `open/sante-pesee?`).
 */
export function shortcutRunUrl(
  name: string,
  inputText: string,
  nonce: string,
  success: string = HEALTH_LINK_PREFIX,
): string {
  const back = (prefix: string) => encodeURIComponent(`${prefix}n=${nonce}`);
  return (
    `shortcuts://x-callback-url/run-shortcut?name=${encodeURIComponent(name)}` +
    `&input=text&text=${encodeURIComponent(inputText)}` +
    `&x-success=${back(success)}&x-error=${back(HEALTH_ERROR_PREFIX)}` +
    `&x-cancel=${back(HEALTH_CANCEL_PREFIX)}`
  );
}

// ─── Kinetic → Santé : envoi d'une pesée (raccourci « Kinetic Pesée ») ───────

/** Nom exact du raccourci d'écriture (définition : docs/raccourcis/kinetic-pesee.md). */
export const HEALTH_WEIGHT_SHORTCUT_NAME = 'Kinetic Pesée';

/**
 * Liens iCloud des deux raccourcis, une fois partagés (« Partager › Copier le lien
 * iCloud »). Vides tant qu'ils ne sont pas publiés : le Profil montre alors le guide.
 * Seule une adresse `https://www.icloud.com/shortcuts/<id>` est utilisée
 * (`icloudShortcutLink`).
 */
export const HEALTH_SHORTCUT_ICLOUD_URL = '';
export const HEALTH_WEIGHT_SHORTCUT_ICLOUD_URL = '';

/** Lien iCloud d'un raccourci s'il a la forme attendue, sinon null (jamais une autre adresse). */
export function icloudShortcutLink(url: unknown): string | null {
  return typeof url === 'string' &&
    /^https:\/\/www\.icloud\.com\/shortcuts\/[0-9a-f]{32}$/.test(url)
    ? url
    : null;
}

/** Entrée JSON de « Kinetic Pesée ». `mg` : masse grasse en %, seulement si mesurée. */
export interface HealthWeightRequest {
  v: number;
  kg: number;
  mg?: number;
  /** « AAAA-MM-JJ HH:mm » local. */
  date: string;
  /** Jeton du lancement, renvoyé par le raccourci dans `open/sante-pesee?n=…`. */
  n: string;
}

/**
 * Entrée de « Kinetic Pesée » pour une pesée saisie dans Kinetic. Datée de maintenant
 * pour aujourd'hui, de midi pour un jour passé (comme l'envoi direct à Santé, lib/health.ts :
 * une pesée passée ne devient pas le poids actuel). Null si la valeur ou le jour n'est pas
 * valable (hors bornes de saisie, jour futur ou mal formé) : rien n'est envoyé.
 */
export function buildWeightRequest(
  kg: unknown,
  bodyFatPct: unknown,
  day: string,
  now: Date,
  nonce: string,
): HealthWeightRequest | null {
  if (typeof kg !== 'number' || !Number.isFinite(kg) || kg <= 0 || bodyweightIssue(kg)) return null;
  const today = dayOf(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !readDate(day) || day > today) return null;
  const mg =
    typeof bodyFatPct === 'number' &&
    Number.isFinite(bodyFatPct) &&
    bodyFatPct > 0 &&
    !bodyFatPctIssue(bodyFatPct)
      ? bodyFatPct
      : null;
  return {
    v: HEALTH_PAYLOAD_VERSION,
    kg,
    ...(mg !== null ? { mg } : {}),
    date: day === today ? shortcutDate(now.getTime()) : `${day} 12:00`,
    n: nonce,
  };
}

/**
 * Faut-il envoyer la pesée à Santé ? Oui pour une nouvelle pesée, ou si le poids ou la
 * masse grasse du jour changent (la correction s'ajoute dans Santé, qui garde l'ancienne
 * valeur : le guide dit de la supprimer dans l'app Santé). Non si seule la note change, ou
 * pour une pesée venue de Santé gardée telle quelle : Santé l'a déjà.
 */
export function weightSendNeeded(
  prev: { weight?: unknown; bodyFatPct?: unknown } | null | undefined,
  next: { weight: number; bodyFatPct: number | null },
): boolean {
  if (!prev) return true;
  return prev.weight !== next.weight || (prev.bodyFatPct ?? null) !== next.bodyFatPct;
}

// ─── Application d'un import ─────────────────────────────────────────────────

/** Données d'un jour (HEALTH_DAYS[jour]) ; `at` : date de la dernière modification. */
export interface HealthDayRecord {
  steps?: number;
  kcal?: number;
  exMin?: number;
  sleepMin?: number;
  sleep?: SleepNight['stages'];
  rhr?: number;
  hrv?: number;
  /**
   * Source de `hrv`, avec la valeur qu'elle a écrite : « garmin:52 ». SDNN pour `sante`
   * (Apple Santé), rMSSD pour `hc` et `garmin` : jamais comparés entre eux. Valable seulement
   * si la valeur correspond à `hrv` (une version d'avant qui réécrit `hrv` ne la met pas à
   * jour) ; sinon, ou absente (données d'avant) : `by`, sinon `sante`. Voir `hrvSourceOf`
   * (coach.domain).
   */
  hrvBy?: `${HealthSource}:${number}`;
  /** Body Battery (pic du jour) et stress moyen du jour, 0–100 (Garmin). */
  bb?: number;
  stress?: number;
  /** Source la plus prioritaire qui a écrit ce jour (absente : `sante`). */
  by?: HealthSource;
  at: string;
}
export type HealthDays = Record<string, HealthDayRecord>;

/** Activité détaillée (HEALTH_ACTIVITIES), seulement si le raccourci renvoie `ent`. */
export interface HealthActivity {
  id: string;
  start: string;
  end: string;
  type: HealthWorkoutType;
  kcal?: number;
  hrAvg?: number;
  km?: number;
}

export interface HealthImportState<W extends { date: string }> {
  days: unknown;
  weights: readonly W[] | null;
  dismissed: unknown;
  metrics: unknown;
  activities: unknown;
  sessions: readonly HealthSessionLike[];
}

export interface HealthImportResult<W extends { date: string }> {
  days: HealthDays;
  weights: Array<W | HealthWeightEntry>;
  metrics: Record<string, HealthSessionMetric>;
  activities: HealthActivity[];
  changed: { days: boolean; weights: boolean; metrics: boolean; activities: boolean };
  /** Éléments ajoutés ou modifiés (0 : rien de nouveau). */
  changes: number;
  /** Pesées, séances (énergie, FC) et activités ajoutées ou modifiées (message de fin). */
  counts: { weights: number; sessions: number; activities: number };
  /** Jours avec des mesures du jour (pas, énergie, sommeil, cœur) : pesées et activités à part. */
  dayCount: number;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function sameRecord(a: object, b: object): boolean {
  const ka = Object.keys(a).filter((k) => k !== 'at');
  const kb = Object.keys(b).filter((k) => k !== 'at');
  return (
    ka.length === kb.length &&
    ka.every(
      (k) =>
        JSON.stringify((a as Record<string, unknown>)[k]) ===
        JSON.stringify((b as Record<string, unknown>)[k]),
    )
  );
}

function averageByDay(list: readonly HealthInstantValue[]): Map<string, number> {
  const sums = new Map<string, { s: number; n: number }>();
  for (const v of list) {
    const day = v.at.slice(0, 10);
    const cur = sums.get(day) ?? { s: 0, n: 0 };
    sums.set(day, { s: cur.s + v.value, n: cur.n + 1 });
  }
  return new Map([...sums].map(([d, { s, n }]) => [d, Math.round(s / n)]));
}

function maxByDay(list: readonly HealthDayValue[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const v of list) m.set(v.day, Math.max(m.get(v.day) ?? 0, v.value));
  return m;
}

/**
 * Deux activités sont-elles la même, vue par deux sources (Health Connect et Garmin) ?
 * Débuts à 3 min près et durées proches (3 min ou 10 % de la plus longue). Le type n'est pas
 * comparé : « weightlifting » d'un côté, « strength_training » de l'autre.
 */
export function sameActivity(
  a: { start: string; end: string },
  b: { start: string; end: string },
): boolean {
  const [as, ae, bs, be] = [a.start, a.end, b.start, b.end].map(minuteMs) as [
    number,
    number,
    number,
    number,
  ];
  const da = ae - as;
  const db = be - bs;
  return (
    Math.abs(as - bs) <= 3 * 60_000 &&
    Math.abs(da - db) <= Math.max(3 * 60_000, 0.1 * Math.max(da, db))
  );
}

/** Champs du jour d'une charge, par jour. */
function incomingDays(data: HealthPayload): Map<string, Omit<HealthDayRecord, 'at'>> {
  const incoming = new Map<string, Omit<HealthDayRecord, 'at'>>();
  const put = (day: string, patch: Omit<HealthDayRecord, 'at'>): void => {
    incoming.set(day, { ...incoming.get(day), ...patch });
  };
  for (const [d, v] of maxByDay(data.steps)) put(d, { steps: v });
  for (const [d, v] of maxByDay(data.kcal)) put(d, { kcal: v });
  for (const [d, v] of maxByDay(data.exerciseMin)) put(d, { exMin: v });
  for (const [d, n] of Object.entries(buildSleepNights(data.sleep)))
    put(d, { sleepMin: n.sleepMin, sleep: n.stages });
  for (const [d, v] of averageByDay(data.restingHr)) put(d, { rhr: v });
  for (const [d, v] of averageByDay(data.hrv)) put(d, { hrv: v });
  for (const n of data.nights ?? []) put(n.day, { sleepMin: n.sleepMin, sleep: n.stages });
  for (const [d, v] of maxByDay(data.bodyBattery ?? [])) put(d, { bb: v });
  for (const [d, v] of maxByDay(data.stress ?? [])) put(d, { stress: v });
  return incoming;
}

/** Source de la VFC d'un jour déjà enregistré (même règle que `hrvSourceOf`, coach.domain). */
function keptHrvTag(rec: HealthDayRecord): HealthDayRecord['hrvBy'] | undefined {
  if (typeof rec.hrv !== 'number' || !Number.isFinite(rec.hrv)) return undefined;
  const m = /^(sante|hc|garmin):(\d+(?:\.\d+)?)$/.exec(String(rec.hrvBy ?? ''));
  if (m && Number(m[2]) === rec.hrv) return rec.hrvBy;
  const by = sourceRank(rec.by) > 0 ? (rec.by as HealthSource) : 'sante';
  return `${by}:${rec.hrv}`;
}

/**
 * Jours : 63 gardés ; la source la plus prioritaire d'un jour garde ses champs. La VFC garde
 * sa propre source (`hrvBy`), fixée avant la fusion pour un jour d'avant qui n'en a pas.
 */
function mergeDays(
  prev: unknown,
  incoming: Map<string, Omit<HealthDayRecord, 'at'>>,
  oldest: string,
  source: HealthSource,
  nowIso: string,
): { days: HealthDays; changed: boolean; changes: number } {
  const rank = HEALTH_SOURCE_RANK[source];
  const tag = source === 'sante' ? {} : { by: source };
  const days: HealthDays = {};
  let changed = false;
  let changes = 0;
  for (const [d, rec] of Object.entries(isObject(prev) ? prev : {})) {
    if (d >= oldest && isObject(rec)) days[d] = rec as unknown as HealthDayRecord;
    else changed = true;
  }
  for (const [d, patch] of incoming) {
    if (d < oldest) continue;
    const cur = days[d];
    // Jour de la démo (`demo: true`) : remplacé, jamais mêlé aux vraies données.
    const kept = cur && (cur as { demo?: unknown }).demo !== true ? cur : null;
    const hrvBy = kept ? keptHrvTag(kept) : undefined;
    const base = kept && hrvBy ? { ...kept, hrvBy } : kept;
    if (typeof patch.hrv === 'number') patch.hrvBy = `${source}:${patch.hrv}`;
    const merged = (
      !base || rank >= sourceRank(base.by)
        ? { ...base, ...patch, ...tag, at: nowIso }
        : { ...patch, ...base, at: nowIso }
    ) as HealthDayRecord;
    if (cur && sameRecord(cur, merged)) continue;
    days[d] = merged;
    changed = true;
    changes++;
  }
  return { days, changed, changes };
}

/** Valeur déjà enregistrée (données synchronisées : bornée), sinon null. */
function kept(rec: unknown, key: string, b: Bounds): number | null {
  const v = isObject(rec) ? rec[key] : undefined;
  return typeof v === 'number' && Number.isFinite(v) && inRange(v, b) ? v : null;
}

/**
 * Métriques de séance : une mesure valable d'une source plus prioritaire est gardée. Même
 * source (hors `sante`, inchangé) : une valeur déjà lue n'est pas effacée par une relecture
 * qui ne l'a pas (FC arrivée avant ou après l'énergie).
 */
function mergeMetrics(
  prev: unknown,
  sessions: readonly HealthSessionLike[],
  rows: readonly HealthSessionRow[],
  source: HealthSource,
  nowIso: string,
): { metrics: Record<string, HealthSessionMetric>; changes: number } {
  const metrics: Record<string, HealthSessionMetric> = isObject(prev)
    ? ({ ...prev } as Record<string, HealthSessionMetric>)
    : {};
  let changes = 0;
  const startOf = new Map(sessions.map((s) => [s.id, s.startedAt]));
  for (const [id, m] of Object.entries(matchSessionMetrics(sessions, rows))) {
    const start = startOf.get(id);
    const cur = metrics[id];
    const same =
      source !== 'sante' &&
      isObject(cur) &&
      typeof start === 'string' &&
      metricFitsSession(cur, start) &&
      sourceRank(cur.src) === HEALTH_SOURCE_RANK[source];
    const hrAvg = m.hrAvg ?? (same ? kept(cur, 'hrAvg', HEALTH_LIMITS.sessionHr) : null);
    const next: HealthSessionMetric = {
      kcal: m.kcal ?? (same ? kept(cur, 'kcal', HEALTH_LIMITS.sessionKcal) : null),
      ...(hrAvg !== null ? { hrAvg } : {}),
      ...(typeof start === 'string' ? { start } : {}),
      ...(source === 'sante' ? {} : { src: source }),
      at: nowIso,
    };
    if (cur && sameRecord(cur, next)) continue;
    const keep =
      isObject(cur) &&
      typeof start === 'string' &&
      metricFitsSession(cur, start) &&
      sourceRank(cur.src) > HEALTH_SOURCE_RANK[source];
    if (keep) continue;
    metrics[id] = next;
    changes++;
  }
  return { metrics, changes };
}

/** Activités (90 jours, les plus récentes en tête) ; déjà vue par une source ≥ : ignorée. */
function mergeActivities(
  prev: unknown,
  workouts: readonly HealthWorkoutRow[],
  oldest: string,
  source: HealthSource,
): { activities: HealthActivity[]; changed: boolean; changes: number } {
  const rank = HEALTH_SOURCE_RANK[source];
  const prevList = Array.isArray(prev)
    ? (prev.filter((a) => isObject(a) && typeof a.id === 'string') as HealthActivity[])
    : [];
  const activities = prevList.filter((a) => String(a.start) >= oldest);
  let changes = 0;
  for (const w of workouts) {
    const act: HealthActivity = {
      id: w.id ?? `sante:${w.start}:${w.type}`,
      start: w.start,
      end: w.end,
      type: w.type,
      ...(w.kcal !== null ? { kcal: w.kcal } : {}),
      ...(typeof w.hrAvg === 'number' ? { hrAvg: w.hrAvg } : {}),
      ...(typeof w.km === 'number' ? { km: w.km } : {}),
    };
    const seen = activities.some(
      (a) =>
        a.id !== act.id &&
        typeof a.start === 'string' &&
        typeof a.end === 'string' &&
        activityRank(a.id) >= rank &&
        sameActivity(a, act),
    );
    if (act.start < oldest || seen) continue;
    const idx = activities.findIndex((a) => a.id === act.id);
    // FC moyenne : rattachée tant que la séance Kinetic était à mesurer ; gardée ensuite.
    const prevHr = idx >= 0 ? kept(activities[idx], 'hrAvg', HEALTH_LIMITS.sessionHr) : null;
    if (act.hrAvg === undefined && prevHr !== null) act.hrAvg = prevHr;
    if (idx >= 0 && sameRecord(activities[idx]!, act)) continue;
    if (idx >= 0) activities[idx] = act;
    else activities.push(act);
    changes++;
  }
  if (changes > 0) activities.sort((a, b) => (a.start < b.start ? 1 : -1));
  return { activities, changed: changes > 0 || activities.length !== prevList.length, changes };
}

/**
 * Applique un import validé de `source` : jours (63 gardés ; la source la plus prioritaire
 * d'un jour, `by`, garde ses champs, une source moins prioritaire ne comble que les champs
 * absents), pesées (planWeightImport), métriques des séances (même règle de priorité),
 * activités (une activité déjà vue par une source au moins aussi prioritaire est ignorée).
 * Pur et idempotent : appliquer deux fois la même charge donne `changes = 0` la 2e fois.
 * `sante` (raccourci iPhone) n'écrit jamais `by` ni `src`. Seul changement pour lui : deux
 * activités qui se recouvrent (sameActivity, ex. Strava et la montre) ne comptent qu'une fois.
 */
export function applyHealthImport<W extends { date: string }>(
  state: HealthImportState<W>,
  data: HealthPayload,
  now: Date,
  source: HealthSource = 'sante',
): HealthImportResult<W> {
  const nowIso = now.toISOString();
  const incoming = incomingDays(data);
  const oldest = addDays(dayOf(now), -HEALTH_LIMITS.keepDays);
  const d = mergeDays(state.days, incoming, oldest, source, nowIso);
  const dismissed = Array.isArray(state.dismissed)
    ? state.dismissed.filter((x): x is string => typeof x === 'string')
    : [];
  const plan = planWeightImport(state.weights ?? [], data.weight, data.bodyFat, dismissed, source);
  const weights = plan.added + plan.updated;
  const m = mergeMetrics(state.metrics, state.sessions, data.sessions, source, nowIso);
  const a = mergeActivities(
    state.activities,
    data.workouts,
    addDays(dayOf(now), -HEALTH_LIMITS.keepActivityDays),
    source,
  );
  return {
    days: d.days,
    weights: plan.entries,
    metrics: m.metrics,
    activities: a.activities,
    changed: {
      days: d.changed,
      weights: weights > 0,
      metrics: m.changes > 0,
      activities: a.changed,
    },
    changes: d.changes + weights + m.changes + a.changes,
    counts: { weights, sessions: m.changes, activities: a.changes },
    dayCount: [...incoming.keys()].filter((x) => x >= oldest).length,
  };
}

// ─── Tendances (Récupération) ────────────────────────────────────────────────

/** Champs d'un jour affichés dans Récupération. */
export type HealthDayField =
  | 'rhr'
  | 'hrv'
  | 'steps'
  | 'kcal'
  | 'exMin'
  | 'sleepMin'
  | 'bb'
  | 'stress';

/** Bornes d'affichage (données synchronisées : une valeur hors bornes est ignorée). */
const FIELD_BOUNDS: Readonly<Record<HealthDayField, Bounds>> = {
  rhr: HEALTH_LIMITS.restingHr,
  hrv: HEALTH_LIMITS.hrv,
  steps: HEALTH_LIMITS.steps,
  kcal: HEALTH_LIMITS.kcalDay,
  exMin: HEALTH_LIMITS.exerciseMin,
  sleepMin: { min: 0, max: 1440 },
  bb: HEALTH_LIMITS.score,
  stress: HEALTH_LIMITS.score,
};

/** Valeur d'un champ d'un jour, si c'est un nombre dans les bornes. */
function dayValue(days: unknown, day: string, field: HealthDayField): number | null {
  if (!isObject(days)) return null;
  const rec = days[day];
  const v = isObject(rec) ? rec[field] : undefined;
  return typeof v === 'number' && Number.isFinite(v) && inRange(v, FIELD_BOUNDS[field]) ? v : null;
}

export interface VitalTrend {
  /** Moyenne des 7 derniers jours (aujourd'hui compris), arrondie au dixième. */
  avg: number;
  /** Écart avec les 7 jours d'avant (null s'ils ont moins de 3 valeurs). */
  delta: number | null;
  /** Nombre de valeurs sur les 7 derniers jours. */
  n: number;
}

/** Moyenne sur 7 jours comparée aux 7 jours d'avant ; null avec moins de 3 valeurs. */
export function vitalTrend(days: unknown, field: HealthDayField, now: Date): VitalTrend | null {
  const today = dayOf(now);
  const window = (from: number, to: number): number[] => {
    const out: number[] = [];
    for (let i = from; i < to; i++) {
      const v = dayValue(days, addDays(today, -i), field);
      if (v !== null) out.push(v);
    }
    return out;
  };
  const avg = (l: number[]) => l.reduce((s, v) => s + v, 0) / l.length;
  const cur = window(0, 7);
  if (cur.length < 3) return null;
  const prev = window(7, 14);
  const a = round1(avg(cur));
  return { avg: a, delta: prev.length >= 3 ? round1(a - avg(prev)) : null, n: cur.length };
}

/** Seuils du conseil de récupération : FC au repos +3 bpm, VFC −10 % sur une semaine. */
export const HEALTH_ALERT = { rhrRise: 3, hrvDropPct: 10 } as const;

export interface RecoveryAdvice {
  /** `watch` : signal à surveiller ; `ok` : stable ; `wait` : pas encore de tendance. */
  tone: 'ok' | 'watch' | 'wait';
  text: string;
}

/** Une phrase simple d'après les tendances de la FC au repos et de la VFC. */
export function recoveryAdvice(rhr: VitalTrend | null, hrv: VitalTrend | null): RecoveryAdvice {
  // Même arrondi que le chiffre affiché (vitalLabel) : « +3 bpm » n'est jamais « stable ».
  const rhrUp = !!rhr && rhr.delta !== null && Math.round(rhr.delta) >= HEALTH_ALERT.rhrRise;
  const before = hrv && hrv.delta !== null ? hrv.avg - hrv.delta : 0;
  const hrvDown =
    !!hrv &&
    hrv.delta !== null &&
    before > 0 &&
    (-hrv.delta / before) * 100 >= HEALTH_ALERT.hrvDropPct - 1e-9;
  if (rhrUp && hrvDown)
    return {
      tone: 'watch',
      text: 'FC au repos en hausse et VFC en baisse : accorde-toi une journée calme.',
    };
  if (rhrUp) return { tone: 'watch', text: 'FC au repos en hausse : pense à mieux récupérer.' };
  if (hrvDown)
    return {
      tone: 'watch',
      text: 'VFC en baisse : ton corps récupère moins bien, vas-y doucement.',
    };
  if (rhr?.delta == null && hrv?.delta == null)
    return { tone: 'wait', text: 'Encore quelques jours de mesures pour voir une tendance.' };
  return { tone: 'ok', text: 'Tes signaux de récupération sont stables.' };
}

/**
 * « 58 bpm · −2 bpm vs semaine d'avant », « 72/100 · +5 vs semaine d'avant » (Body Battery,
 * stress : sans espace, écart sans unité) ; « — » sans moyenne.
 */
export function vitalLabel(t: VitalTrend | null, unit: 'bpm' | 'ms' | '/100'): string {
  if (!t) return '—';
  const score = unit === '/100';
  const base = score ? `${Math.round(t.avg)}/100` : `${Math.round(t.avg)} ${unit}`;
  if (t.delta === null) return base;
  const d = Math.round(t.delta);
  const u = score ? '' : ` ${unit}`;
  const diff = d === 0 ? 'stable' : d > 0 ? `+${d}${u}` : `−${-d}${u}`;
  return `${base} · ${diff} vs semaine d’avant`;
}

/** Valeurs des 14 derniers jours, du plus ancien à aujourd'hui (null : pas de mesure). */
export function vitalBars(days: unknown, field: HealthDayField, now: Date): Array<number | null> {
  const today = dayOf(now);
  return Array.from({ length: 14 }, (_, i) => dayValue(days, addDays(today, i - 13), field));
}

/** HEALTH_DAYS a-t-il au moins une valeur affichable sur les 63 derniers jours ? */
export function hasHealthDays(days: unknown, now: Date = new Date()): boolean {
  if (!isObject(days)) return false;
  const oldest = addDays(dayOf(now), -HEALTH_LIMITS.keepDays);
  return Object.keys(days).some(
    (d) =>
      d >= oldest &&
      (Object.keys(FIELD_BOUNDS) as HealthDayField[]).some((f) => dayValue(days, d, f) !== null),
  );
}

/** « Aujourd'hui », « Hier », « ven. 4 ». */
function dayLabel(day: string, today: string): string {
  if (day === today) return 'Aujourd’hui';
  if (day === addDays(today, -1)) return 'Hier';
  return new Date(readDate(day)!.ms).toLocaleDateString('fr-FR', {
    weekday: 'short',
    day: 'numeric',
  });
}

export interface ActivityDay {
  day: string;
  label: string;
  steps: number | null;
  kcal: number | null;
  exMin: number | null;
}

/** Pas, kcal actives et minutes d'exercice des 7 derniers jours (le plus récent en tête). */
export function activityWeek(days: unknown, now: Date): ActivityDay[] {
  const today = dayOf(now);
  const out: ActivityDay[] = [];
  for (let i = 0; i < 7; i++) {
    const day = addDays(today, -i);
    const [steps, kcal, exMin] = (['steps', 'kcal', 'exMin'] as const).map((f) =>
      dayValue(days, day, f),
    );
    if (steps === null && kcal === null && exMin === null) continue;
    out.push({ day, label: dayLabel(day, today), steps, kcal, exMin } as ActivityDay);
  }
  return out;
}

const WORKOUT_LABELS: Readonly<Record<HealthWorkoutType, string>> = {
  marche: 'Marche',
  course: 'Course',
  velo: 'Vélo',
  natation: 'Natation',
  muscu: 'Musculation',
  hiit: 'HIIT',
  yoga: 'Yoga',
  autre: 'Activité',
};

/**
 * Activités détaillées (HEALTH_ACTIVITIES) des 14 derniers jours, plus récentes d'abord :
 * « Hier · Course · 42 min · 6,1 km · 380 kcal » (espaces insécables avant les unités). Type
 * inconnu → « Activité » ; dates illisibles ou à venir, identifiant en double → ignorée. Une
 * activité vue par deux sources (sameActivity) n'est affichée qu'une fois : celle de la
 * source la plus prioritaire (garmin > hc > sante), même après la fusion de deux appareils.
 */
export function activityRows(list: unknown, now: Date): Array<{ id: string; text: string }> {
  if (!Array.isArray(list)) return [];
  const today = dayOf(now);
  const oldest = addDays(today, -14);
  const seen = new Set<string>();
  const kept: Array<{ start: string; end: string }> = [];
  return list
    .filter(
      (a: unknown): a is Record<string, unknown> & { id: string; start: string; end: string } =>
        isObject(a) &&
        typeof a.id === 'string' &&
        typeof a.start === 'string' &&
        typeof a.end === 'string',
    )
    .sort((a, b) => activityRank(b.id) - activityRank(a.id))
    .flatMap((a) => {
      const start = minuteMs(a.start);
      const end = minuteMs(a.end);
      const min = Math.round((end - start) / 60_000);
      if (!inRange(min, HEALTH_LIMITS.workoutMin) || a.start < oldest || start > now.getTime())
        return [];
      // Donnée altérée : un identifiant en double casserait la liste (:key) ; le 1er compte.
      if (seen.has(a.id) || kept.some((k) => sameActivity(k, a))) return [];
      seen.add(a.id);
      kept.push(a);
      const type = Object.prototype.hasOwnProperty.call(WORKOUT_LABELS, a.type as string)
        ? (a.type as HealthWorkoutType)
        : 'autre';
      const kcal =
        typeof a.kcal === 'number' && inRange(a.kcal, HEALTH_LIMITS.workoutKcal) && a.kcal > 0
          ? ` · ${Math.round(a.kcal)}\u00a0kcal`
          : '';
      const km =
        typeof a.km === 'number' && a.km > 0 && a.km <= 1000
          ? ` · ${round1(a.km).toLocaleString('fr-FR')}\u00a0km`
          : '';
      const when = dayLabel(dayOf(new Date(start)), today);
      return [
        {
          id: a.id,
          start,
          text: `${when} · ${WORKOUT_LABELS[type]} · ${min}\u00a0min${km}${kcal}`,
        },
      ];
    })
    .sort((a, b) => b.start - a.start)
    .slice(0, 10)
    .map(({ id, text }) => ({ id, text }));
}

/** « Dernier import : aujourd'hui à 8 h 02 », « … hier à … », « … le 28 nov. à … », « Jamais importé ». */
export function lastImportLabel(iso: string | null, now: Date): string {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(ms)) return 'Jamais importé';
  const at = new Date(ms);
  const day = dayOf(at);
  const today = dayOf(now);
  const when =
    day === today
      ? 'aujourd’hui'
      : day === addDays(today, -1)
        ? 'hier'
        : `le ${at.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`;
  return `Dernier import : ${when} à ${at.getHours()} h ${String(at.getMinutes()).padStart(2, '0')}`;
}
