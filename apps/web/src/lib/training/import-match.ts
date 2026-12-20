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

/**
 * Noms usuels de Strong et Hevy → identifiant du catalogue. Clé : « base (matériel) »
 * normalisée, matériel réduit à son premier mot (« Cable - Straight Bar » → cable),
 * ou la base seule pour un exercice sans matériel.
 */
const ALIASES: Readonly<Record<string, string>> = {
  'squat (barbell)': 'sq',
  'back squat (barbell)': 'sq',
  'front squat (barbell)': 'fsq',
  'box squat (barbell)': 'box_sq',
  'pause squat (barbell)': 'pause_sq',
  'zercher squat (barbell)': 'zercher',
  'bench press (barbell)': 'bp',
  'bench press (dumbbell)': 'dbbp',
  'incline bench press (barbell)': 'ibp',
  'incline bench press (dumbbell)': 'dbibp',
  'decline bench press (barbell)': 'declinebp',
  'close grip bench press (barbell)': 'cgbp',
  'bench press close grip (barbell)': 'cgbp',
  'floor press (barbell)': 'floor_press',
  'skullcrusher (barbell)': 'skull',
  'skull crusher (barbell)': 'skull',
  'lying triceps extension (barbell)': 'skull',
  'deadlift (barbell)': 'dl',
  'deadlift (trap)': 'trap_dl',
  'trap bar deadlift': 'trap_dl',
  'romanian deadlift (barbell)': 'rdl',
  'sumo deadlift (barbell)': 'sumo',
  'rack pull (barbell)': 'rack_pull',
  'good morning (barbell)': 'goodmorning',
  'overhead press (barbell)': 'ohp',
  'strict military press (barbell)': 'ohp',
  'shoulder press (barbell)': 'ohp',
  'overhead press (dumbbell)': 'db_ohp',
  'shoulder press (dumbbell)': 'db_ohp',
  'seated overhead press (dumbbell)': 'db_ohp',
  'shoulder press (machine)': 'machohp',
  'arnold press (dumbbell)': 'arnold',
  'push press (barbell)': 'pushpress',
  'power clean (barbell)': 'powerclean',
  'bent over row (barbell)': 'row',
  'barbell row': 'row',
  'pendlay row (barbell)': 'pendlay',
  't bar row': 'tbrow',
  't bar row (machine)': 'tbrow',
  'bent over one arm row (dumbbell)': 'sarow',
  'dumbbell row': 'sarow',
  'dumbbell row (dumbbell)': 'sarow',
  'hip thrust (barbell)': 'hipthrust',
  'chest fly (dumbbell)': 'db_fly',
  'fly (dumbbell)': 'db_fly',
  'chest fly (cable)': 'fly',
  'cable crossover': 'fly',
  'cable fly crossovers': 'fly',
  'lateral raise (dumbbell)': 'latraise',
  'lateral raise (cable)': 'cableleraise',
  'reverse fly (dumbbell)': 'rearraise',
  'rear delt reverse fly (dumbbell)': 'rearraise',
  'front raise (dumbbell)': 'frontraise',
  'bicep curl (dumbbell)': 'curl',
  'biceps curl (dumbbell)': 'curl',
  'bicep curl (cable)': 'cablebicurl',
  'hammer curl (dumbbell)': 'hammercurl',
  'incline curl (dumbbell)': 'inclinecurl',
  'concentration curl (dumbbell)': 'conccurl',
  'preacher curl (barbell)': 'preachercurl',
  'preacher curl (dumbbell)': 'preachercurl',
  'preacher curl (machine)': 'preachercurl',
  'reverse curl (barbell)': 'rev_curl',
  'triceps pushdown (cable)': 'triext',
  'triceps pushdown': 'triext',
  'overhead triceps extension (cable)': 'ohtriext',
  'overhead triceps extension (dumbbell)': 'ohtriext',
  'triceps extension (dumbbell)': 'ohtriext',
  'triceps kickback (dumbbell)': 'kickback',
  'shrug (dumbbell)': 'shrug',
  'pullover (dumbbell)': 'pullover',
  'lat pulldown (cable)': 'lat',
  'lat pulldown (machine)': 'lat',
  'straight arm pulldown (cable)': 'strpulldown',
  'face pull (cable)': 'facepull',
  'face pull': 'facepull',
  'upright row (barbell)': 'upright',
  'cable crunch': 'crunch',
  'crunch (cable)': 'crunch',
  'leg press': 'legpress',
  'leg press (machine)': 'legpress',
  'hack squat': 'hacksquat',
  'hack squat (machine)': 'hacksquat',
  'lying leg curl (machine)': 'legcurl',
  'seated leg curl (machine)': 'legcurl',
  'leg curl (machine)': 'legcurl',
  'leg extension (machine)': 'legext',
  'standing calf raise (machine)': 'calfraise',
  'calf raise (machine)': 'calfraise',
  'seated calf raise (machine)': 'seatedcalf',
  'hip abductor (machine)': 'abductor',
  'hip adductor (machine)': 'adductor',
  'back extension': 'back_ext',
  'back extension (hyperextension)': 'back_ext',
  'chest press (machine)': 'chest_mach',
  'butterfly (pec deck)': 'pecdeck',
  'pec deck (machine)': 'pecdeck',
  'goblet squat (kettlebell)': 'gobsquat',
  'goblet squat (dumbbell)': 'gobsquat',
  'bulgarian split squat (dumbbell)': 'bss',
  'walking lunge (dumbbell)': 'lunges',
  'reverse lunge (dumbbell)': 'rev_lunge',
  'step up (dumbbell)': 'stepup',
  'single leg romanian deadlift (dumbbell)': 'slrdl',
  'kettlebell swing': 'kettleswing',
  'pull up': 'pullup',
  'pull up (weighted)': 'pullup',
  'chest dip': 'dip',
  'triceps dip': 'dip',
  dips: 'dip',
  'chest dip (weighted)': 'dip',
  'push up': 'pushup',
  plank: 'plank',
  'side plank': 'sideplan',
  'ab wheel': 'abwheel',
  'russian twist': 'rustwist',
  'toes to bar': 'ttb',
  'muscle up': 'muscleup',
  'inverted row': 'invrow',
  'handstand push up': 'hspu',
  'box jump': 'box_jump',
  'jump rope': 'jumprope',
  burpee: 'burpee',
  'landmine press': 'landmine_p',
  'rowing (machine)': 'rower',
  'rowing machine': 'rower',
  cycling: 'bike',
  'cycling (indoor)': 'bike',
  'running (treadmill)': 'treadmill',
  treadmill: 'treadmill',
  'elliptical trainer': 'elliptical',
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
  const alias = ALIASES[equipment ? `${base} (${equipment})` : base] ?? ALIASES[n];
  if (alias && ids.has(alias)) return alias;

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
