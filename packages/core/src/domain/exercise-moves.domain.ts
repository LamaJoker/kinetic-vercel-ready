/**
 * Geste de chaque exercice du catalogue : deux exercices du même geste se remplacent l'un
 * l'autre (matériel pris, envie de varier). Muscles et matériel ne suffisent pas : un écarté
 * et un développé travaillent les pectoraux, un curl et un tirage les biceps.
 */
import { bothSidesId } from './workout-sets.domain.js';

/**
 * Geste → exercices, les plus proches entre eux côte à côte. Un exercice présent deux fois a
 * pour geste principal le premier des deux dans cet ordre.
 */
export const EXERCISE_MOVES: Readonly<Record<string, string>> = {
  squat:
    'zercher box_sq pause_sq sq fsq smith_sq hacksquat legpress legpress_h pendulum beltsq db_sq gobsquat kettle_sq',
  lunge:
    'lunges rev_lunge front_lunge bb_lunge smith_lunge bss side_lunge stepup pistol legpress_1',
  knee_extension: 'legext sissy wallsit',
  leg_curl: 'legcurl legcurl_lie legcurl_seat legcurl_stand nordicham',
  hinge:
    'def_dl rack_pull dl sumo trap_dl kettle_dl kettleswing db_rdl rdl goodmorning sldl pull_through slrdl',
  back_extension: 'back_ext hyper_ext superman birddog',
  hip_thrust: 'hipthrust hipthrust_m hipthrust_db glute_bridge',
  glute_kickback: 'glute_kick cable_glute',
  hip_abduction: 'abductor hip_abd_cable',
  hip_adduction: 'adductor side_lunge',
  calf: 'calfraise calf_smith calf_press calf_db seatedcalf',
  shin: 'tibialis',
  bench: 'floor_press smith_bp bp dbbp chest_mach pushup pushup_inc pushup_wide',
  incline: 'ibp smith_ibp dbibp ibp_mach pushup_dec landmine_p',
  decline: 'declinebp db_dbp dbp_mach dip_mach dip_assist dip ring_dip',
  chest_fly: 'fly lowfly highfly pecdeck db_fly idb_fly',
  overhead:
    'log_press pushpress ohp ohp_seat smith_ohp machohp db_ohp arnold db_ohp_1 kb_press landmine_p hspu',
  lateral_raise: 'latraise cableleraise latraise_cab1 latraise_m upright uprow_bb',
  front_raise: 'frontraise frontraise_c frontraise_d',
  rear_delt: 'rearraise rear_mach rear_cable facepull band_pull',
  external_rotation: 'db_ext_rot cable_ext facepull band_pull',
  shrug: 'shrug shrug_bb shrug_mach',
  vertical_pull:
    'muscleup ctb pullup chinup pullup_neutral pullup_assist lat_close lat_neutral lat_sup lat lat_mach',
  row: 'row_smith row pendlay row_yates tbrow landmine_r row_db kettle_row sarow row_inc chestRow cableRow row_mach row_cable_1 invrow ring_row',
  pullover: 'pullover pullover_mach strpulldown lat_neutral lat_mach',
  curl: 'curl curl_alt curl_bb curl_ez curl_mach cablebicurl curl_bayes inclinecurl preachercurl curl_ez_pre curl_db_pre curl_spider conccurl',
  hammer: 'curl_rope hammercurl zottman rev_curl curl_rev_bb',
  wrist: 'curl_wrist',
  wrist_extension: 'ext_wrist rev_curl curl_rev_bb',
  triceps_press: 'cgbp jm_press dip_mach pushup_dia dip_bench',
  triceps:
    'triext tri_rope tri_bar tri_1 tri_mach tri_oh_cable ohtriext skull skull_ez skull_db kickback',
  crunch: 'ghd situp crunch_dec crunch_mach crunch crunch_bw crunch_rev crunch_bike',
  leg_raise: 'hangingLeg kneeraise legraise crunch_rev ttb dragon_flag l_sit',
  hold: 'plank hollow deadbug abwheel pallof birddog',
  side: 'sideplan side_bend pallof woodchop twist_mach rustwist crunch_bike',
  carry: 'farmerswalk yoke_walk sandbag sled',
  olympic: 'snatch powerclean clean_jerk db_snatch kb_snatch',
  thruster: 'thruster_bb kb_thruster wallball',
  get_up: 'tgu',
  throw: 'med_slam wallball',
  flip: 'tire_flip',
  waves: 'battlerope',
  run: 'run_out treadmill walk elliptical stairs',
  ride: 'bike bike_out assault_bike elliptical',
  row_cardio: 'rower swim elliptical assault_bike',
  sprint: 'sprint run_out treadmill assault_bike',
  on_the_spot: 'jumprope jacks highknees mountain burpee',
  jump: 'box_jump jump_squat wallball burpee kettleswing',
};

/** Matériel rare, mouvement technique ou très dur : après les autres, sauf pour qui le fait. */
export const RARE_EXERCISE =
  /^(zercher|def_dl|pendulum|beltsq|pistol|sissy|muscleup|ctb|hspu|log_press|jm_press|ring_dip|zottman|dragon_flag|ghd|tire_flip|sprint|powerclean|clean_jerk|(.b_)?snatch)$/;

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
