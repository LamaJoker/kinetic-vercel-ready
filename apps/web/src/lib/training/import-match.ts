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
 * Identifiant du catalogue → noms usuels de Strong et Hevy, séparés par « | » : « base (matériel) »
 * normalisée, matériel réduit à son premier mot (« Cable - Straight Bar » → cable),
 * ou la base seule pour un exercice sans matériel.
 */
const NAMES: Readonly<Record<string, string>> = {
  sq: 'squat (barbell)|back squat (barbell)',
  fsq: 'front squat (barbell)',
  box_sq: 'box squat (barbell)',
  pause_sq: 'pause squat (barbell)',
  zercher: 'zercher squat (barbell)',
  bp: 'bench press (barbell)',
  dbbp: 'bench press (dumbbell)',
  ibp: 'incline bench press (barbell)',
  dbibp: 'incline bench press (dumbbell)',
  declinebp: 'decline bench press (barbell)',
  cgbp: 'close grip bench press (barbell)|bench press close grip (barbell)',
  floor_press: 'floor press (barbell)',
  skull:
    'skullcrusher (barbell)|skull crusher (barbell)|lying triceps extension (barbell)|triceps extension (barbell)',
  dl: 'deadlift (barbell)',
  trap_dl: 'deadlift (trap)|trap bar deadlift',
  rdl: 'romanian deadlift (barbell)',
  sumo: 'sumo deadlift (barbell)',
  rack_pull: 'rack pull (barbell)',
  goodmorning: 'good morning (barbell)',
  ohp: 'overhead press (barbell)|strict military press (barbell)|shoulder press (barbell)',
  db_ohp: 'overhead press (dumbbell)|shoulder press (dumbbell)|seated overhead press (dumbbell)',
  machohp: 'shoulder press (machine)|seated shoulder press (machine)',
  arnold: 'arnold press (dumbbell)',
  pushpress: 'push press (barbell)',
  powerclean: 'power clean (barbell)',
  row: 'bent over row (barbell)|barbell row',
  pendlay: 'pendlay row (barbell)',
  tbrow: 't bar row|t bar row (machine)',
  sarow: 'bent over one arm row (dumbbell)|dumbbell row|dumbbell row (dumbbell)',
  hipthrust: 'hip thrust (barbell)|hip thrust',
  db_fly: 'chest fly (dumbbell)|fly (dumbbell)',
  fly: 'chest fly (cable)|cable crossover|cable fly crossovers',
  latraise: 'lateral raise (dumbbell)',
  cableleraise: 'lateral raise (cable)',
  rearraise: 'reverse fly (dumbbell)|rear delt reverse fly (dumbbell)',
  frontraise: 'front raise (dumbbell)',
  curl: 'bicep curl (dumbbell)|biceps curl (dumbbell)',
  cablebicurl: 'bicep curl (cable)',
  hammercurl: 'hammer curl (dumbbell)',
  inclinecurl: 'incline curl (dumbbell)',
  conccurl: 'concentration curl (dumbbell)',
  curl_ez_pre: 'preacher curl (barbell)',
  curl_db_pre: 'preacher curl (dumbbell)',
  preachercurl: 'preacher curl (machine)',
  curl_rev_bb: 'reverse curl (barbell)',
  triext: 'triceps pushdown (cable)|triceps pushdown',
  tri_oh_cable: 'overhead triceps extension (cable)|triceps extension (cable)',
  ohtriext: 'overhead triceps extension (dumbbell)|triceps extension (dumbbell)',
  kickback: 'triceps kickback (dumbbell)',
  shrug: 'shrug (dumbbell)',
  pullover: 'pullover (dumbbell)',
  lat: 'lat pulldown (cable)',
  lat_mach: 'lat pulldown (machine)',
  strpulldown: 'straight arm pulldown (cable)',
  facepull: 'face pull (cable)|face pull',
  uprow_bb: 'upright row (barbell)',
  crunch: 'cable crunch|crunch (cable)',
  legpress: 'leg press|leg press (machine)',
  hacksquat: 'hack squat|hack squat (machine)',
  legcurl_lie: 'lying leg curl (machine)',
  legcurl_seat: 'seated leg curl (machine)',
  legcurl: 'leg curl (machine)',
  legext: 'leg extension (machine)',
  calfraise: 'standing calf raise (machine)|calf raise (machine)|standing calf raise',
  seatedcalf: 'seated calf raise (machine)|seated calf raise (plate)',
  abductor: 'hip abductor (machine)|hip abduction (machine)',
  adductor: 'hip adductor (machine)|hip adduction (machine)',
  back_ext: 'back extension|back extension (hyperextension)',
  chest_mach:
    'chest press (machine)|seated chest press (machine)|iso lateral chest press (machine)',
  pecdeck: 'butterfly (pec deck)|pec deck (machine)|chest fly (machine)',
  gobsquat: 'goblet squat (kettlebell)|goblet squat (dumbbell)|goblet squat',
  bss: 'bulgarian split squat (dumbbell)|bulgarian split squat|split squat (dumbbell)',
  lunges: 'walking lunge (dumbbell)|walking lunge',
  rev_lunge: 'reverse lunge (dumbbell)',
  stepup: 'step up (dumbbell)',
  slrdl: 'single leg romanian deadlift (dumbbell)',
  kettleswing: 'kettlebell swing',
  pullup: 'pull up|pull up (weighted)|wide pull up',
  dip: 'chest dip|triceps dip|dips|chest dip (weighted)|triceps dip (weighted)',
  pushup: 'push up|push up (weighted)',
  plank: 'plank',
  sideplan: 'side plank',
  abwheel: 'ab wheel',
  rustwist: 'russian twist',
  ttb: 'toes to bar',
  muscleup: 'muscle up',
  invrow: 'inverted row',
  hspu: 'handstand push up',
  box_jump: 'box jump',
  jumprope: 'jump rope',
  burpee: 'burpee',
  landmine_p: 'landmine press',
  rower: 'rowing (machine)|rowing machine',
  bike: 'cycling|cycling (indoor)|stationary bike|spinning',
  treadmill: 'running (treadmill)|treadmill',
  elliptical: 'elliptical trainer',
  rev_curl: 'reverse curl (dumbbell)',
  legcurl_stand: 'standing leg curl (machine)|standing leg curls',
  tri_rope: 'triceps rope pushdown|triceps pushdown (rope)',
  tri_1: 'single arm triceps pushdown (cable)',
  tri_mach: 'triceps extension (machine)',
  skull_db: 'skullcrusher (dumbbell)',
  upright: 'upright row (cable)|upright row (dumbbell)',
  curl_bb: 'bicep curl (barbell)|biceps curl (barbell)',
  curl_mach: 'bicep curl (machine)',
  curl_ez: 'ez bar biceps curl|bicep curl (ez)',
  curl_bayes: 'behind the back curl (cable)',
  curl_wrist:
    'behind the back bicep wrist curl (barbell)|wrist curl (barbell)|seated palms up wrist curl',
  ext_wrist: 'seated wrist extension (barbell)',
  curl_spider: 'spider curl (dumbbell)|spider curl (barbell)',
  curl_rope: 'hammer curl (cable)|rope cable curl',
  zottman: 'zottman curl (dumbbell)',
  smith_sq: 'squat (smith)',
  db_sq: 'squat (dumbbell)',
  pendulum: 'squat (machine)|pendulum squat (machine)',
  beltsq: 'belt squat (machine)',
  sissy: 'sissy squat (weighted)|sissy squat',
  wallsit: 'wall sit',
  pistol: 'pistol squat',
  jump_squat: 'jump squat',
  smith_bp: 'bench press (smith)',
  smith_ibp: 'incline bench press (smith)',
  db_dbp: 'decline bench press (dumbbell)',
  ibp_mach: 'incline chest press (machine)',
  dbp_mach: 'decline chest press (machine)',
  idb_fly: 'incline chest fly (dumbbell)|incline fly (dumbbell)',
  lowfly: 'low cable fly crossovers',
  smith_ohp: 'shoulder press (smith)|overhead press (smith)',
  ohp_seat: 'seated overhead press (barbell)',
  db_ohp_1: 'single arm overhead press (dumbbell)',
  latraise_m: 'lateral raise (machine)',
  latraise_cab1: 'single arm lateral raise (cable)',
  frontraise_c: 'front raise (cable)',
  frontraise_d: 'front raise (plate)|plate front raise',
  rear_mach: 'reverse fly (machine)|rear delt reverse fly (machine)',
  rear_cable: 'reverse fly (cable)|rear delt reverse fly (cable)',
  band_pull: 'band pullaparts|band pull apart',
  row_db: 'bent over row (dumbbell)',
  row_inc:
    'incline row (dumbbell)|chest supported incline row (dumbbell)|chest supported row (dumbbell)',
  cableRow:
    'seated row (cable)|seated cable row|seated cable row v grip (cable)|seated cable row bar grip',
  row_mach:
    'seated row (machine)|iso lateral row (machine)|iso lateral high row (machine)|iso lateral low row',
  row_cable_1: 'single arm cable row (cable)',
  row_yates: 'bent over row underhand (barbell)|yates row (barbell)',
  row_smith: 'bent over row (smith)',
  landmine_r: 'landmine row',
  kettle_row: 'kettlebell row',
  lat_close: 'lat pulldown close grip (cable)',
  lat_sup: 'lat pulldown underhand (cable)|reverse grip lat pulldown (cable)',
  pullover_mach: 'pullover (machine)',
  chinup: 'chin up|chin up (weighted)',
  pullup_assist: 'chin up (assisted)|pull up (assisted)',
  pullup_neutral: 'neutral grip pull up',
  dip_assist: 'chest dip (assisted)|triceps dip (assisted)',
  dip_mach: 'seated dip machine|triceps dip (machine)',
  dip_bench: 'bench dip',
  ring_dip: 'ring dips',
  shrug_bb: 'shrug (barbell)',
  shrug_mach: 'shrug (machine)|shrug (smith)',
  sldl: 'stiff leg deadlift (barbell)|straight leg deadlift',
  db_rdl: 'romanian deadlift (dumbbell)',
  def_dl: 'deficit deadlift (barbell)',
  pull_through: 'cable pull through',
  hipthrust_m: 'hip thrust (machine)',
  hipthrust_db: 'hip thrust (dumbbell)',
  glute_bridge: 'glute bridge',
  glute_kick: 'glute kickback (machine)|rear kick (machine)',
  cable_glute: 'standing cable glute kickbacks',
  hip_abd_cable: 'cable hip abduction',
  nordicham: 'nordic hamstrings curls',
  front_lunge: 'lunge (dumbbell)',
  bb_lunge: 'lunge (barbell)',
  side_lunge: 'lateral lunge',
  legpress_1: 'single leg press (machine)',
  legpress_h: 'leg press horizontal (machine)|seated leg press (machine)',
  calf_press: 'calf press (machine)|calf press on leg press',
  calf_db: 'standing calf raise (dumbbell)',
  calf_smith: 'standing calf raise (smith)',
  crunch_bw: 'crunch',
  crunch_mach: 'crunch (machine)',
  crunch_rev: 'reverse crunch',
  crunch_dec: 'decline crunch|decline crunch (weighted)',
  crunch_bike: 'bicycle crunch',
  situp: 'sit up',
  hangingLeg: 'hanging leg raise|hanging knee raise',
  kneeraise: 'knee raise (captain s chair)|knee raise parallel bars|leg raise parallel bars',
  legraise: 'lying leg raise',
  hollow: 'hollow rock',
  mountain: 'mountain climber',
  twist_mach: 'torso rotation',
  side_bend: 'side bend (dumbbell)|side bend',
  superman: 'superman',
  birddog: 'bird dog',
  deadbug: 'dead bug',
  woodchop: 'cable twist|cable twist down to up',
  pushup_dia: 'diamond push up',
  pushup_inc: 'incline push ups',
  pushup_dec: 'decline push up',
  pushup_wide: 'wide push up',
  run_out: 'running',
  walk: 'walking',
  swim: 'swimming',
  bike_out: 'cycling (outdoor)',
  stairs: 'stair machine|climbmill',
  assault_bike: 'air bike',
  jacks: 'jumping jack',
  highknees: 'high knees',
  farmerswalk: 'farmers walk',
  tgu: 'turkish get up (kettlebell)|kettlebell turkish get up',
  snatch: 'snatch (barbell)',
  clean_jerk: 'clean and jerk (barbell)',
  thruster_bb: 'thruster (barbell)',
  kb_thruster: 'thruster (kettlebell)',
  wallball: 'wall ball',
  battlerope: 'battle ropes',
  sled: 'sled push',
  sprint: 'sprints',
  med_slam: 'ball slams',
};

const ALIASES: ReadonlyMap<string, string> = new Map(
  Object.entries(NAMES).flatMap(([id, names]) =>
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
