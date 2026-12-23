/**
 * Geste de chaque exercice du catalogue : deux exercices du même geste se remplacent l'un
 * l'autre (matériel pris, envie de varier). Muscles et matériel ne suffisent pas : un écarté
 * et un développé travaillent les pectoraux, un curl et un tirage les biceps.
 */
import { bothSidesId } from './workout-sets.domain.js';

/** Geste → exercices, les plus proches entre eux côte à côte. */
export const EXERCISE_MOVES: Readonly<Record<string, string>> = {
  squat:
    'sq fsq box_sq pause_sq zercher smith_sq hacksquat pendulum beltsq legpress legpress_h db_sq gobsquat kettle_sq',
  lunge:
    'lunges rev_lunge front_lunge bb_lunge smith_lunge bss side_lunge stepup pistol legpress_1',
  knee_extension: 'legext sissy wallsit',
  leg_curl: 'legcurl legcurl_lie legcurl_seat legcurl_stand nordicham',
  hinge:
    'dl trap_dl sumo def_dl rack_pull rdl db_rdl sldl slrdl goodmorning kettle_dl pull_through',
  back_extension: 'back_ext hyper_ext superman birddog',
  hip_thrust: 'hipthrust hipthrust_m hipthrust_db glute_bridge glute_kick cable_glute',
  hip_abduction: 'abductor hip_abd_cable',
  hip_adduction: 'adductor side_lunge',
  calf: 'calfraise calf_smith calf_press calf_db seatedcalf',
  shin: 'tibialis',
  bench: 'bp smith_bp dbbp chest_mach floor_press pushup pushup_inc pushup_wide',
  incline: 'ibp smith_ibp dbibp ibp_mach pushup_dec landmine_p',
  decline: 'declinebp db_dbp dbp_mach dip ring_dip dip_assist dip_mach',
  chest_fly: 'fly lowfly highfly pecdeck db_fly idb_fly',
  overhead:
    'ohp ohp_seat smith_ohp machohp db_ohp db_ohp_1 arnold kb_press log_press pushpress hspu landmine_p',
  lateral_raise: 'latraise cableleraise latraise_cab1 latraise_m upright uprow_bb',
  front_raise: 'frontraise frontraise_c frontraise_d',
  rear_delt: 'rearraise rear_mach rear_cable facepull band_pull',
  external_rotation: 'db_ext_rot cable_ext',
  shrug: 'shrug shrug_bb shrug_mach',
  vertical_pull:
    'pullup chinup pullup_neutral pullup_assist lat lat_close lat_neutral lat_sup lat_mach ctb muscleup',
  row: 'row pendlay row_yates tbrow landmine_r row_smith row_mach chestRow row_inc row_db sarow kettle_row cableRow row_cable_1 invrow ring_row',
  pullover: 'pullover pullover_mach strpulldown',
  curl: 'curl curl_alt curl_bb curl_ez curl_mach cablebicurl curl_bayes inclinecurl preachercurl curl_ez_pre curl_db_pre curl_spider conccurl hammercurl curl_rope zottman',
  forearm: 'rev_curl curl_rev_bb curl_wrist ext_wrist',
  triceps:
    'triext tri_rope tri_bar tri_1 tri_mach tri_oh_cable ohtriext skull skull_ez skull_db kickback jm_press',
  triceps_press: 'cgbp dip_mach dip_bench pushup_dia jm_press',
  crunch: 'crunch crunch_bw crunch_mach crunch_dec situp ghd crunch_rev crunch_bike',
  leg_raise: 'hangingLeg kneeraise legraise ttb crunch_rev l_sit',
  hold: 'plank hollow deadbug abwheel dragon_flag pallof birddog',
  side: 'sideplan side_bend pallof',
  twist: 'woodchop twist_mach rustwist crunch_bike',
  carry: 'farmerswalk yoke_walk sandbag sled',
  olympic: 'snatch powerclean clean_jerk db_snatch kb_snatch',
  thruster: 'thruster_bb kb_thruster wallball',
  whole_body: 'tgu med_slam tire_flip kettleswing burpee battlerope sled',
  jump: 'box_jump jump_squat',
  run: 'treadmill run_out walk sprint elliptical stairs',
  ride: 'bike bike_out assault_bike elliptical',
  row_cardio: 'rower swim elliptical assault_bike',
  on_the_spot: 'jumprope jacks highknees mountain burpee',
};

let byExercise: Map<string, string[]> | null = null;

/** Gestes d'un exercice (un ou deux), vide pour un exercice perso. */
export function exerciseMoves(exerciseId: string): readonly string[] {
  if (!byExercise) {
    byExercise = new Map();
    for (const [move, ids] of Object.entries(EXERCISE_MOVES)) {
      for (const id of ids.split(' ')) byExercise.set(id, [...(byExercise.get(id) ?? []), move]);
    }
  }
  return byExercise.get(bothSidesId(exerciseId)) ?? [];
}

/** Proximité dans un geste, 0 à 1 : voisins dans la liste ci-dessus, donc presque pareils. */
export function moveCloseness(move: string, a: string, b: string): number {
  const ids = (EXERCISE_MOVES[move] ?? '').split(' ');
  const gap = Math.abs(ids.indexOf(bothSidesId(a)) - ids.indexOf(bothSidesId(b)));
  return Math.max(0, 1 - gap / 10);
}
