/**
 * Import — parse les exports de Strong / Hevy / Kinetic et fusionne dans le
 * stockage local sans perdre les données existantes.
 *
 * Trois formats reconnus :
 *   - Kinetic JSON (sortie de `buildJsonExport`, version 1)
 *   - Strong CSV  (Date,Workout Name,Exercise Name,Set Order,Weight,Reps,…,RPE)
 *   - Hevy CSV    (title,start_time,end_time,…,exercise_title,…,weight_kg,reps,…,rpe)
 *
 * Politique de fusion :
 *   - Sessions  : dédupliquées par `id`. En cas d'absence d'id (CSV externe),
 *     un id stable est dérivé du couple (startedAt + nom). Une session existante
 *     n'est pas écrasée — on ignore le doublon (l'utilisateur peut réinitialiser
 *     puis ré-importer s'il veut tout remplacer).
 *   - Exercices : auto-création si inconnu, slug stable (kebab-case).
 *   - Séries chronométrées / de distance (gainage, cardio, farmer walk) :
 *     colonnes Seconds / Distance (Strong) et duration_seconds / distance_km
 *     (Hevy) → `durationSec` / `distanceM` avec `reps` à 0 ; l'exercice créé
 *     reçoit la mesure correspondante (`time` ou `distance`).
 *
 * Conçu pour être testable sans I/O : `parse*` retournent un ImportBundle
 * immuable, `mergeIntoStorage` applique le bundle au StoragePort fourni.
 */

import type { StoragePort } from '@kinetic/core';
import { STORAGE_KEYS, orderSetEntries } from '@kinetic/core';
import type { Exercise, WorkoutSession, SessionExerciseEntry, SetEntry } from './types';
import {
  loadCustomExercises,
  loadExercises,
  loadSessions,
  saveCustomExercises,
  saveExercises,
  saveSessions,
} from './storage';
import { remapImportedExercises } from './import-match';
import { plural } from '../plural';
import { underlyingStorage } from '../write-journal';

/** « W » échauffement, « D » dégressive (colonne « Set Order » de Strong). */
function strongSetKind(raw: string): Pick<SetEntry, 'kind'> {
  const v = raw.trim().toUpperCase();
  if (v === 'W') return { kind: 'warmup' };
  if (v === 'D') return { kind: 'drop' };
  return {};
}

/** Colonne « set_type » de Hevy : « warmup », « dropset » (« normal », « failure » : travail). */
function hevySetKind(raw: string): Pick<SetEntry, 'kind'> {
  const v = raw.trim().toLowerCase();
  if (v === 'warmup') return { kind: 'warmup' };
  if (v === 'dropset') return { kind: 'drop' };
  return {};
}

export interface ImportBundle {
  sessions: readonly WorkoutSession[];
  exercises: readonly Exercise[];
  /** Exercices détectés mais à fusionner (créés si inconnus). */
  createdExercises: readonly Exercise[];
  /** Sauvegarde complète (export JSON version 2) : autres données de l'application. */
  data?: Record<string, unknown>;
  /** Date de l'export (sauvegarde Kinetic), si connue. */
  exportedAt?: string;
  /** Version du schéma local des données de la sauvegarde (absente : version 1 ou 2). */
  schemaVersion?: number;
}

export interface ImportReport {
  source: 'kinetic-json' | 'strong-csv' | 'hevy-csv';
  parsedSessions: number;
  importedSessions: number; // sessions effectivement ajoutées (hors doublons)
  duplicateSessions: number;
  createdExercises: number;
  /** Exercices de Strong / Hevy rattachés à un exercice déjà connu (import-match.ts). */
  matchedExercises: number;
  skippedRows: number;
}

// ─── Détection du format ─────────────────────────────────────────────────────

export type ImportFormat = ImportReport['source'];

export function detectFormat(content: string): ImportFormat {
  const trimmed = content.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'kinetic-json';
  // Hevy a une colonne "weight_kg" (underscore), Strong utilise "Weight" en titre
  // et a une colonne "Workout Name". On regarde la première ligne (header).
  const firstLine = trimmed.split(/\r?\n/, 1)[0]?.toLowerCase() ?? '';
  if (/weight_kg|exercise_title|set_index/.test(firstLine)) return 'hevy-csv';
  return 'strong-csv';
}

/** Contenu d'un fichier choisi par la personne ; `skipped` : lignes de CSV illisibles. */
export function parseImport(content: string): {
  format: ImportFormat;
  bundle: ImportBundle;
  skipped: number;
} {
  const format = detectFormat(content);
  return format === 'kinetic-json'
    ? { format, bundle: parseKineticJson(content), skipped: 0 }
    : { format, ...(format === 'hevy-csv' ? parseHevyCsv : parseStrongCsv)(content) };
}

/** « 12 séances importées (3 doublons ignorés) ». */
export function importedLabel({ importedSessions, duplicateSessions }: ImportReport): string {
  if (!importedSessions) return `Aucune nouvelle séance (${plural(duplicateSessions, 'doublon')})`;
  const same = duplicateSessions
    ? ` (${plural(duplicateSessions, 'doublon ignoré', 'doublons ignorés')})`
    : '';
  return plural(importedSessions, 'séance importée', 'séances importées') + same;
}

// ─── Kinetic JSON ────────────────────────────────────────────────────────────

export function parseKineticJson(content: string): ImportBundle {
  const data = JSON.parse(content);
  const sessions = Array.isArray(data?.sessions) ? data.sessions : [];
  const exercises = Array.isArray(data?.exercises) ? data.exercises : [];
  const extra = data?.data;
  const hasData = extra !== null && typeof extra === 'object' && !Array.isArray(extra);
  const exportedAt: unknown = data?.exportedAt;
  const schemaVersion: unknown = data?.schemaVersion;
  return {
    sessions: sessions.map(sanitizeSession).filter((x: WorkoutSession | null) => x !== null),
    exercises: exercises.filter(isValidExercise),
    createdExercises: [],
    ...(hasData ? { data: extra as Record<string, unknown> } : {}),
    ...(typeof exportedAt === 'string' ? { exportedAt } : {}),
    ...(typeof schemaVersion === 'number' && Number.isFinite(schemaVersion)
      ? { schemaVersion }
      : {}),
  };
}

function isValidSession(value: unknown): value is WorkoutSession {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    v.id !== '' &&
    typeof v.name === 'string' &&
    typeof v.startedAt === 'string' &&
    Number.isFinite(Date.parse(v.startedAt)) &&
    Array.isArray(v.entries)
  );
}

/** Nombre ≥ 0 lu d'une sauvegarde (« 80 » texte accepté), sinon `fallback`. */
function nonNegative(value: unknown, fallback: number): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * Séance d'une sauvegarde JSON, nettoyée avant d'être écrite : une sauvegarde éditée
 * à la main ou abîmée ne doit pas faire apparaître « NaN kg » dans les totaux. Date de
 * début illisible → séance ignorée ; fin illisible → retirée ; série non objet ou
 * exercice sans identifiant → ignorés ; nombres illisibles ou négatifs → 0
 * (RPE 0 = non saisie, comme à la saisie ; plafonnée à 10).
 * Les champs inconnus sont gardés tels quels (compatibilité avec les versions futures).
 */
function sanitizeSession(value: unknown): WorkoutSession | null {
  if (!isValidSession(value)) return null;
  const session = { ...value } as WorkoutSession & Record<string, unknown>;
  if (session.endedAt !== undefined && !Number.isFinite(Date.parse(String(session.endedAt))))
    delete session.endedAt;
  const entries = (value.entries as unknown[]).filter(
    (e): e is Record<string, unknown> =>
      !!e &&
      typeof e === 'object' &&
      typeof (e as Record<string, unknown>)['exerciseId'] === 'string' &&
      (e as Record<string, unknown>)['exerciseId'] !== '',
  );
  session.entries = entries.map((e) => {
    const sets = (Array.isArray(e['sets']) ? (e['sets'] as unknown[]) : []).filter(
      (x): x is Record<string, unknown> => !!x && typeof x === 'object',
    );
    return {
      ...e,
      sets: sets.map((x, i) => {
        const set: Record<string, unknown> = {
          ...x,
          setIndex: nonNegative(x['setIndex'], i),
          reps: Math.round(nonNegative(x['reps'], 0)),
          weightKg: nonNegative(x['weightKg'], 0),
          rpe: Math.min(10, nonNegative(x['rpe'], 0)), // 0 = RPE non saisie
          performedAt:
            typeof x['performedAt'] === 'string' && Number.isFinite(Date.parse(x['performedAt']))
              ? x['performedAt']
              : session.startedAt,
        };
        for (const k of ['durationSec', 'distanceM'] as const) {
          if (set[k] === undefined) continue;
          const n = nonNegative(set[k], -1);
          if (n < 0) delete set[k];
          else set[k] = n;
        }
        return set;
      }),
    };
  }) as unknown as WorkoutSession['entries'];
  return session;
}

function isValidExercise(value: unknown): value is Exercise {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.id === 'string' && typeof v.name === 'string' && Array.isArray(v.muscles);
}

// ─── CSV parsing utilitaires ─────────────────────────────────────────────────

/**
 * parseCsv — parseur RFC 4180 minimaliste mais correct.
 * Gère : guillemets, virgules échappées (""), retours à la ligne CRLF/LF.
 * Séparateur lu dans l'en-tête : `,`, ou `;` (Strong sur les téléphones réglés en français).
 */
export function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  // Retire le BOM UTF-8 éventuel (présent dans nos propres exports CSV)
  const text = content.replace(/^\uFEFF/, '');
  const header = text.split('\n', 1)[0]!;
  const separator = header.split(';').length > header.split(',').length ? ';' : ',';

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === separator) {
      row.push(cell);
      cell = '';
      continue;
    }
    if (ch === '\r') continue;
    if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      continue;
    }
    cell += ch;
  }
  // Dernière cellule / dernière ligne (fichier sans \n final)
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  // Filtre les lignes vides (parfois un \n final laisse [''])
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

// ─── Strong CSV ──────────────────────────────────────────────────────────────

/**
 * Strong (iOS/Android) — colonnes en français-anglais selon la locale, mais
 * l'en-tête anglais est universel à l'export. Format de date local :
 *   "2025-12-01 18:32:48"
 */
export function parseStrongCsv(content: string): { bundle: ImportBundle; skipped: number } {
  const rows = parseCsv(content);
  if (rows.length < 2) return { bundle: emptyBundle(), skipped: 0 };

  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const idx = {
    date: header.indexOf('date'),
    workoutName: header.indexOf('workout name'),
    exerciseName: header.indexOf('exercise name'),
    setOrder: header.indexOf('set order'),
    weight: findColumn(header, 'weight'),
    weightUnit: header.indexOf('weight unit'),
    reps: header.indexOf('reps'),
    rpe: header.indexOf('rpe'),
    duration: Math.max(header.indexOf('workout duration'), findColumn(header, 'duration')),
    seconds: findColumn(header, 'seconds'),
    distance: findColumn(header, 'distance'),
    distanceUnit: header.indexOf('distance unit'),
  };
  // Unités d'après l'en-tête (« Weight (lbs) », « Distance (mi) ») ; Strong
  // exporte sinon dans les unités métriques : kg et km.
  const weightFactor = unitFactor(header[idx.weight] ?? '', WEIGHT_UNITS, 1);
  const distanceFactor = unitFactor(header[idx.distance] ?? '', DISTANCE_UNITS, 1000);

  // sessionKey = `${date} ${workoutName}` → regroupe sets en sessions
  const sessionMap = new Map<string, MutableSession>();
  let skipped = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]!;
    const date = pick(r, idx.date);
    const workoutName = pick(r, idx.workoutName) || 'Strong session';
    const exerciseName = pick(r, idx.exerciseName);
    // Unité écrite sur chaque ligne (« Weight Unit ») : prioritaire sur l'en-tête.
    const weight =
      num(pick(r, idx.weight)) * (WEIGHT_UNITS[pick(r, idx.weightUnit)] ?? weightFactor);
    const rpeRaw = num(pick(r, idx.rpe));
    const setOrderRaw = pick(r, idx.setOrder);
    const setOrder = Math.max(0, Number(setOrderRaw) - 1);
    const measured = measuredSet(
      pick(r, idx.reps),
      pick(r, idx.seconds),
      pick(r, idx.distance),
      DISTANCE_UNITS[pick(r, idx.distanceUnit)] ?? distanceFactor,
    );

    // Lignes « Rest Timer » des exports Strong récents : pas une série.
    const performedAt = readLocalDateTime(date);
    if (!performedAt || !exerciseName || !measured || /rest/i.test(setOrderRaw)) {
      skipped++;
      continue;
    }

    const sessionKey = `${date}|${workoutName}`;
    const session =
      sessionMap.get(sessionKey) ??
      createMutableSession(performedAt, workoutName, minutesOf(pick(r, idx.duration)));
    sessionMap.set(sessionKey, session);

    const exId = slugify(exerciseName);
    let entry = session.entries.find((e) => e.exerciseId === exId);
    if (!entry) {
      entry = { exerciseId: exId, sets: [] };
      session.entries.push(entry);
    }
    entry.sets.push({
      setIndex: Number.isFinite(setOrder) ? setOrder : entry.sets.length,
      ...measured,
      weightKg: Number.isFinite(weight) ? roundKg(weight) : 0,
      rpe: clamp(Number.isFinite(rpeRaw) && rpeRaw > 0 ? rpeRaw : 7, 6, 10),
      performedAt,
      // Strong note les échauffements « W » et les dégressives « D » dans « Set Order ».
      ...strongSetKind(setOrderRaw),
    });
    session.exerciseNames.set(exId, exerciseName);
  }

  return finalizeMutableSessions(sessionMap, skipped);
}

// ─── Hevy CSV ────────────────────────────────────────────────────────────────

export function parseHevyCsv(content: string): { bundle: ImportBundle; skipped: number } {
  const rows = parseCsv(content);
  if (rows.length < 2) return { bundle: emptyBundle(), skipped: 0 };

  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const idx = {
    title: header.indexOf('title'),
    startTime: header.indexOf('start_time'),
    endTime: header.indexOf('end_time'),
    exerciseTitle: header.indexOf('exercise_title'),
    setIndex: header.indexOf('set_index'),
    weight: header.indexOf('weight_kg'),
    weightLbs: header.indexOf('weight_lbs'),
    reps: header.indexOf('reps'),
    rpe: header.indexOf('rpe'),
    setType: header.indexOf('set_type'),
    seconds: header.indexOf('duration_seconds'),
    distanceKm: header.indexOf('distance_km'),
    distanceMi: header.indexOf('distance_miles'),
  };

  const sessionMap = new Map<string, MutableSession>();
  let skipped = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]!;
    const title = pick(r, idx.title) || 'Hevy session';
    const start = pick(r, idx.startTime);
    const exerciseName = pick(r, idx.exerciseTitle);
    const weight =
      idx.weight >= 0 ? num(pick(r, idx.weight)) : num(pick(r, idx.weightLbs)) * LB_TO_KG;
    const rpeRaw = num(pick(r, idx.rpe));
    const setIdx = Number(pick(r, idx.setIndex));
    const measured =
      idx.distanceKm >= 0 || idx.distanceMi < 0
        ? measuredSet(pick(r, idx.reps), pick(r, idx.seconds), pick(r, idx.distanceKm), 1000)
        : measuredSet(pick(r, idx.reps), pick(r, idx.seconds), pick(r, idx.distanceMi), MI_TO_M);

    const performedAt = readLocalDateTime(start);
    if (!performedAt || !exerciseName || !measured) {
      skipped++;
      continue;
    }

    const sessionKey = `${start}|${title}`;
    const end = readLocalDateTime(pick(r, idx.endTime));
    const session =
      sessionMap.get(sessionKey) ??
      createMutableSession(
        performedAt,
        title,
        end ? boundedMinutes((Date.parse(end) - Date.parse(performedAt)) / 60_000) : undefined,
      );
    sessionMap.set(sessionKey, session);

    const exId = slugify(exerciseName);
    let entry = session.entries.find((e) => e.exerciseId === exId);
    if (!entry) {
      entry = { exerciseId: exId, sets: [] };
      session.entries.push(entry);
    }
    entry.sets.push({
      setIndex: Number.isFinite(setIdx) ? setIdx : entry.sets.length,
      ...measured,
      weightKg: Number.isFinite(weight) ? roundKg(weight) : 0,
      rpe: clamp(Number.isFinite(rpeRaw) && rpeRaw > 0 ? rpeRaw : 7, 6, 10),
      performedAt,
      ...hevySetKind(pick(r, idx.setType)),
    });
    session.exerciseNames.set(exId, exerciseName);
  }

  return finalizeMutableSessions(sessionMap, skipped);
}

// ─── Fusion dans le storage ──────────────────────────────────────────────────

export async function mergeIntoStorage(
  storage: StoragePort,
  input: ImportBundle,
  source: ImportFormat,
): Promise<ImportReport> {
  let bundle = input;
  const [existingSessions, existingExercises] = await Promise.all([
    loadSessions(storage),
    loadExercises(storage),
  ]);

  const existingSessionIds = new Set(existingSessions.map((s) => s.id));
  const existingExerciseIds = new Set(existingExercises.map((e) => e.id));

  // Strong / Hevy : « Bench Press (Barbell) » rattaché au Développé couché déjà connu.
  let matched = 0;
  if (source !== 'kinetic-json') {
    const r = remapImportedExercises(bundle.sessions, bundle.createdExercises, existingExercises);
    bundle = { ...bundle, sessions: r.sessions, createdExercises: r.created };
    matched = r.matched;
  }

  const newSessions: WorkoutSession[] = [];
  let duplicates = 0;
  for (const s of bundle.sessions) {
    if (existingSessionIds.has(s.id)) {
      duplicates++;
      continue;
    }
    newSessions.push(s);
    existingSessionIds.add(s.id);
  }

  const newExercises: Exercise[] = [];
  const allFromBundle = [...bundle.exercises, ...bundle.createdExercises];
  for (const e of allFromBundle) {
    if (existingExerciseIds.has(e.id)) continue;
    newExercises.push(e);
    existingExerciseIds.add(e.id);
  }

  if (newSessions.length > 0) {
    await saveSessions(storage, newSessions);
  }
  if (newExercises.length > 0) {
    await saveExercises(storage, [...existingExercises, ...newExercises]);
    // Exercices perso d'une autre sauvegarde Kinetic : rangés avec ceux de l'utilisateur.
    const custom = newExercises.filter((e) => e.custom);
    if (custom.length > 0) {
      await saveCustomExercises(storage, [...(await loadCustomExercises(storage)), ...custom]);
    }
  }

  // Un seul événement pour tout l'import : un par séance faisait relire et recopier tout
  // l'historique autant de fois (app figée). Sans séance jointe, chacun se relit.
  // Restauration (écritures journalisées) : aucun. L'app redémarre, et un objectif encore en
  // mémoire serait réécrit par-dessus celui de la sauvegarde.
  if (
    typeof window !== 'undefined' &&
    newSessions.length > 0 &&
    underlyingStorage(storage) === storage
  ) {
    window.dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_SESSION_SAVED));
  }

  return {
    source,
    parsedSessions: bundle.sessions.length,
    importedSessions: newSessions.length,
    duplicateSessions: duplicates,
    createdExercises: newExercises.length,
    matchedExercises: matched,
    skippedRows: 0, // les skipped CSV sont retournés en amont
  };
}

// ─── Helpers internes ────────────────────────────────────────────────────────

interface MutableSession {
  id: string;
  name: string;
  startedAt: string;
  durationMin?: number;
  entries: Array<{ exerciseId: string; sets: SetEntry[] }>;
  exerciseNames: Map<string, string>;
}

function createMutableSession(
  startedAt: string,
  name: string,
  durationMin?: number,
): MutableSession {
  return {
    // id déterministe : permet la déduplication entre imports répétés du même CSV
    id: `import-${hash(startedAt + '|' + name)}`,
    name,
    startedAt,
    ...(durationMin ? { durationMin } : {}),
    entries: [],
    exerciseNames: new Map(),
  };
}

function finalizeMutableSessions(
  map: Map<string, MutableSession>,
  skipped: number,
): { bundle: ImportBundle; skipped: number } {
  const sessions: WorkoutSession[] = [];
  const exercisesById = new Map<string, Exercise>();

  for (const s of map.values()) {
    if (s.entries.length === 0) continue;
    // Fin : début + durée de l'export ; à défaut, la dernière série.
    const allPerformedAt = s.entries.flatMap((e) => e.sets.map((set) => set.performedAt)).sort();
    const endedAt = s.durationMin
      ? new Date(Date.parse(s.startedAt) + s.durationMin * 60_000).toISOString()
      : (allPerformedAt[allPerformedAt.length - 1] ?? s.startedAt);
    sessions.push({
      id: s.id,
      name: s.name,
      startedAt: s.startedAt,
      endedAt,
      ...(s.durationMin ? { durationMin: s.durationMin } : {}),
      entries: s.entries.map(
        (e): SessionExerciseEntry => ({
          exerciseId: e.exerciseId,
          // Échauffements (« W » de Strong, sans numéro) d'abord, puis numérotation
          // contiguë : pas de setIndex en double (clés d'affichage uniques).
          sets: orderSetEntries([...e.sets].sort((a, b) => a.setIndex - b.setIndex)),
        }),
      ),
    });
    for (const [id, name] of s.exerciseNames) {
      if (!exercisesById.has(id)) {
        const sets = s.entries.find((e) => e.exerciseId === id)?.sets ?? [];
        const measure = importedMeasure(sets);
        exercisesById.set(id, {
          id,
          name,
          muscles: [],
          equipment: 'other',
          incrementKg: 2.5,
          ...(measure ? { measure } : {}),
        });
      }
    }
  }

  return {
    bundle: {
      sessions,
      exercises: [],
      createdExercises: [...exercisesById.values()],
    },
    skipped,
  };
}

const LB_TO_KG = 0.45359237;
const MI_TO_M = 1609.344;
const WEIGHT_UNITS: Record<string, number> = { kg: 1, kgs: 1, lbs: LB_TO_KG, lb: LB_TO_KG };
const DISTANCE_UNITS: Record<string, number> = { mi: MI_TO_M, km: 1000, m: 1, meters: 1 };

/** Nombre d'un export, virgule décimale acceptée (« 62,5 »). */
function num(raw: string): number {
  return Number(raw.includes('.') ? raw : raw.replace(',', '.'));
}

/** Durée d'une séance en minutes : entre 1 minute et 24 heures, sinon ignorée. */
function boundedMinutes(minutes: number): number | undefined {
  const n = Math.round(minutes);
  return n >= 1 && n <= 1440 ? n : undefined;
}

/** Durée d'un export Strong : « 1h 5m », « 52m », « 45s », ou des secondes (« 3900 »). */
export function minutesOf(raw: string): number | undefined {
  if (/^\d+$/.test(raw)) return boundedMinutes(Number(raw) / 60);
  const part = (unit: string) => Number(new RegExp(`(\\d+)\\s*${unit}`, 'i').exec(raw)?.[1] ?? 0);
  return boundedMinutes(part('h') * 60 + part('m') + part('s') / 60);
}

/** Colonne « name » ou « name (unité) » (en-têtes Strong récents). */
function findColumn(header: readonly string[], name: string): number {
  const exact = header.indexOf(name);
  if (exact >= 0) return exact;
  return header.findIndex((h) => h.startsWith(`${name} (`));
}

/** Facteur d'unité lu entre parenthèses dans l'en-tête, sinon `fallback`. */
function unitFactor(header: string, units: Record<string, number>, fallback: number): number {
  const unit = /\(([a-z]+)\)\s*$/.exec(header)?.[1];
  return unit && unit in units ? units[unit]! : fallback;
}

function roundKg(kg: number): number {
  return Math.round(kg * 100) / 100;
}

/**
 * Série importée : en répétitions si `reps` > 0, sinon chronométrée
 * (`seconds`) et/ou de distance (`distance` × `distanceFactor` → mètres).
 * null si la ligne ne décrit aucune série exploitable.
 */
export function measuredSet(
  repsRaw: string,
  secondsRaw: string,
  distanceRaw: string,
  distanceFactor: number,
): { reps: number; durationSec?: number; distanceM?: number } | null {
  const reps = num(repsRaw);
  if (repsRaw !== '' && Number.isFinite(reps) && reps > 0) return { reps };
  const seconds = num(secondsRaw);
  const distance = num(distanceRaw) * distanceFactor;
  const hasTime = secondsRaw !== '' && Number.isFinite(seconds) && seconds > 0;
  const hasDistance = distanceRaw !== '' && Number.isFinite(distance) && distance > 0;
  if (!hasTime && !hasDistance) return null;
  return {
    reps: 0,
    ...(hasTime ? { durationSec: Math.round(seconds) } : {}),
    ...(hasDistance ? { distanceM: Math.round(distance) } : {}),
  };
}

/** Mesure d'un exercice importé : distance ou temps si toutes ses séries le sont. */
export function importedMeasure(sets: readonly SetEntry[]): 'time' | 'distance' | undefined {
  if (sets.length === 0 || sets.some((x) => x.reps > 0)) return undefined;
  if (sets.some((x) => (x.distanceM ?? 0) > 0)) return 'distance';
  if (sets.some((x) => (x.durationSec ?? 0) > 0)) return 'time';
  return undefined;
}

function emptyBundle(): ImportBundle {
  return { sessions: [], exercises: [], createdExercises: [] };
}

function pick(row: string[], idx: number): string {
  if (idx < 0) return '';
  return (row[idx] ?? '').trim();
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Mois écrits en lettres (français, anglais) : trois premières lettres sans accent. */
const MONTHS = 'jan fev mar avr mai jun jul aou sep oct nov dec'.split(' ');
const ENGLISH_MONTHS: Record<string, string> = { feb: 'fev', apr: 'avr', may: 'mai', aug: 'aou' };

function monthIndex(word: string): number {
  const w = word
    .normalize('NFD')
    .replace(/[^a-z]/gi, '')
    .toLowerCase();
  const key = w.startsWith('juin') ? 'jun' : w.startsWith('juil') ? 'jul' : w.slice(0, 3);
  return MONTHS.indexOf(ENGLISH_MONTHS[key] ?? key);
}

/** Comme `readLocalDateTime`, date illisible → maintenant. */
export function parseLocalDateTime(text: string): string {
  return readLocalDateTime(text) ?? new Date().toISOString();
}

/**
 * readLocalDateTime — "2025-12-01 18:32:48" → ISO en assumant le fuseau local.
 * Strong et Hevy exportent en heure locale sans timezone. Illisible → null : la ligne est
 * ignorée, jamais rangée à la date du jour.
 */
export function readLocalDateTime(text: string): string | null {
  // Format ISO-like avec espace : "YYYY-MM-DD HH:MM:SS"
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (m) {
    const [, y, mo, d, h, mi, s] = m;
    const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
    return date.toISOString();
  }
  // Format date seul : "YYYY-MM-DD"
  const d = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (d) {
    const date = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]));
    return date.toISOString();
  }
  // Hevy : « 28 Mar 2025, 17:29 », « 5 févr. 2025, 07:05 »
  const w = text.match(/^(\d{1,2}) (\D+?) (\d{4}),? (?:à )?(\d{1,2}):(\d{2})(?::\d{2})?$/);
  const month = w ? monthIndex(w[2]!) : -1;
  if (w && month >= 0)
    return new Date(+w[3]!, month, +w[1]!, Number(w[4]), Number(w[5])).toISOString();
  // Fallback : laisser Date deviner (ISO complet, etc.)
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/**
 * hash — FNV-1a 32 bits, suffisant pour dédupliquer un id de session entre
 * imports répétés (collision improbable à l'échelle d'un utilisateur).
 */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
