/**
 * Import Strong / Hevy : rattacher les exercices importés au catalogue Kinetic.
 *
 * Sans ce rattachement, « Bench Press (Barbell) » devenait un nouvel exercice sans
 * muscles : pas de volume par muscle, pas de records ni de conseils du coach sur le
 * « Développé couché » déjà connu. Ici, un nom importé est reconnu :
 *   1. par une table des noms usuels de Strong et Hevy (« Nom (Matériel) ») ;
 *   2. sinon par le nom exact d'un exercice connu (catalogue en anglais ou en
 *      français, exercices de l'utilisateur), avec ou sans le matériel.
 * Un nom non reconnu reste un nouvel exercice, comme avant.
 *
 * Pur : aucune I/O ; appliqué par mergeIntoStorage (import.ts).
 */
import { orderSetEntries } from '@kinetic/core';
import type { Exercise, SessionExerciseEntry, WorkoutSession } from './types';
import { EXERCISE_NAMES_FR } from './exercise-names-fr';
import { IMPORTED_NAMES } from './import-names';

/** Minuscules, sans accents, tirets et ponctuation en espaces. */
export function normalizeExerciseName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9()]+/g, ' ')
    .replace(/\s*\(\s*/g, ' (')
    .replace(/\s*\)\s*/g, ')')
    .replace(/\s+/g, ' ')
    .trim();
}

/** « bench press (barbell) » → base « bench press », matériel « barbell » (1er mot). */
function splitEquipment(normalized: string): { base: string; equipment: string } {
  const m = /^(.*?) \(([^)]*)\)$/.exec(normalized);
  if (!m) return { base: normalized, equipment: '' };
  return { base: m[1]!.trim(), equipment: (m[2] ?? '').trim().split(' ')[0] ?? '' };
}

const ALIASES: ReadonlyMap<string, string> = new Map(
  Object.entries(IMPORTED_NAMES).flatMap(([id, names]) =>
    names.split('|').map((n): [string, string] => [n, id]),
  ),
);

/** Variante absente de l'appareil (ancien catalogue, hors ligne) : l'exercice général. */
const GENERAL: Readonly<Record<string, string>> = {
  legcurl_seat: 'legcurl',
  legcurl_lie: 'legcurl',
  lat_mach: 'lat',
  curl_ez_pre: 'preachercurl',
  curl_db_pre: 'preachercurl',
  curl_rev_bb: 'rev_curl',
  tri_oh_cable: 'ohtriext',
  uprow_bb: 'upright',
};

/** Les matériels « par défaut » d'un nom de catalogue sans précision. */
const PLAIN_EQUIPMENT = new Set(['', 'barbell', 'bodyweight', 'machine']);

/**
 * Identifiant d'un exercice connu pour ce nom importé, ou null. `known` : exercices
 * de l'appareil (catalogue et exercices de l'utilisateur).
 */
export function matchImportedExercise(name: string, known: readonly Exercise[]): string | null {
  const ids = new Set(known.map((e) => e.id));
  const n = normalizeExerciseName(name);
  if (!n) return null;
  const { base, equipment } = splitEquipment(n);
  const alias = ALIASES.get(equipment ? `${base} (${equipment})` : base) ?? ALIASES.get(n);
  if (alias && ids.has(alias)) return alias;
  const general = alias && GENERAL[alias];
  if (general && ids.has(general)) return general;

  // Noms exacts : nom affiché (français ou renommé), nom d'origine du catalogue.
  const byName = new Map<string, string>();
  for (const e of known) {
    byName.set(normalizeExerciseName(e.name), e.id);
    const names = EXERCISE_NAMES_FR[e.id];
    if (names) {
      for (const v of names) {
        const k = normalizeExerciseName(v);
        if (!byName.has(k)) byName.set(k, e.id);
      }
    }
  }
  const candidates = [n];
  if (PLAIN_EQUIPMENT.has(equipment)) candidates.push(base);
  if (equipment === 'dumbbell') candidates.push(`dumbbell ${base}`, `${base} haltere`);
  if (equipment === 'cable') candidates.push(`cable ${base}`);
  for (const c of candidates) {
    const id = byName.get(c);
    if (id) return id;
  }
  return null;
}

/**
 * Remplace, dans les séances importées, les exercices reconnus par ceux de
 * l'appareil. Deux noms importés rattachés au même exercice dans une séance
 * (« Lying » et « Seated Leg Curl ») sont réunis, séries renumérotées.
 */
export function remapImportedExercises(
  sessions: readonly WorkoutSession[],
  created: readonly Exercise[],
  known: readonly Exercise[],
): { sessions: WorkoutSession[]; created: Exercise[]; matched: number } {
  const knownIds = new Set(known.map((e) => e.id));
  const map = new Map<string, string>();
  const remaining: Exercise[] = [];
  for (const e of created) {
    if (knownIds.has(e.id)) {
      remaining.push(e);
      continue;
    }
    const id = matchImportedExercise(e.name, known);
    if (id) map.set(e.id, id);
    else remaining.push(e);
  }
  if (map.size === 0) return { sessions: [...sessions], created: remaining, matched: 0 };

  const out = sessions.map((s) => {
    if (!s.entries.some((e) => map.has(e.exerciseId))) return s;
    const entries: SessionExerciseEntry[] = [];
    for (const e of s.entries) {
      const exerciseId = map.get(e.exerciseId) ?? e.exerciseId;
      const prev = entries.find((x) => x.exerciseId === exerciseId);
      if (prev) {
        const i = entries.indexOf(prev);
        entries[i] = { ...prev, sets: orderSetEntries([...prev.sets, ...e.sets]) };
      } else {
        entries.push({ ...e, exerciseId });
      }
    }
    return { ...s, entries };
  });
  return { sessions: out, created: remaining, matched: map.size };
}
