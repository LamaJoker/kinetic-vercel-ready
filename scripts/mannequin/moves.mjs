/**
 * Mouvements du mannequin : `MOVES` par exercice du catalogue (exercises.v1.json) ; `MOBILITY` par
 * geste d'échauffement ou d'étirement, `ROM` par test d'amplitude (packages/core,
 * mobility-library.domain.ts) ; `tapes` par tour de corps (page Mensurations).
 */
import { ARMS } from './moves/arms.mjs';
import { CARDIO } from './moves/cardio.mjs';
import { CORE } from './moves/core.mjs';
import { HINGE } from './moves/hinge.mjs';
import { LEGS } from './moves/legs.mjs';
import { POWER } from './moves/power.mjs';
import { PULL } from './moves/pull.mjs';
import { PUSH } from './moves/push.mjs';

export { MOBILITY } from './moves/mobility.mjs';
export { ROM } from './moves/rom.mjs';
export { tapes } from './moves/tapes.mjs';

export const MOVES = {
  ...{ ...LEGS, ...HINGE, ...POWER, ...PUSH },
  ...{ ...PULL, ...ARMS, ...CORE, ...CARDIO },
};

const at = (i, ids) => Object.fromEntries(ids.split(' ').map((id) => [id, i]));
/**
 * Instant le plus parlant d'un mouvement, pour son image fixe : 0 le départ, 1 l'arrivée. Absent :
 * l'arrivée, ou le milieu d'une boucle.
 */
export const STILL = {
  // Charge encore au sol, bras tendus ou ouverts.
  ...at(0, 'dl def_dl sumo rack_pull trap_dl kettle_dl db_snatch pull_through stepup wallball'),
  ...at(0, 'pushup pushup_wide pushup_dia pushup_inc pushup_dec fly lowfly highfly pecdeck'),
  ...at(0, 'arnold adductor st-figure4 ch-traction-excentrique'),
  ...at(0.25, 'lunges sprint swim birddog deadbug act-dead-bug abwheel'),
  ...at(0.25, 'chest_mach dbp_mach dyn-chenille st-genoux-poitrine'),
  // À mi-course : plus haut, l'avant-bras ou le coude cache le muscle.
  ...at(0.5, 'curl hammercurl rev_curl curl_bb curl_ez curl_rev_bb curl_rope curl_bayes'),
  ...at(0.5, 'cablebicurl inclinecurl preachercurl curl_db_pre curl_ez_pre curl_mach curl_spider'),
  ...at(0.5, 'sarow kettle_row jm_press crunch back_ext'),
  ...{ box_jump: 0.33, muscleup: 0.5, tire_flip: 0.5, tgu: 0.67, snatch: 0.75, powerclean: 0.75 },
};
