/**
 * Mouvements du mannequin : `MOVES` par exercice du catalogue (exercises.v1.json) ; `MOBILITY` par
 * geste d'échauffement ou d'étirement, `ROM` par test d'amplitude (packages/core,
 * mobility-library.domain.ts).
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

export const MOVES = {
  ...{ ...LEGS, ...HINGE, ...POWER, ...PUSH },
  ...{ ...PULL, ...ARMS, ...CORE, ...CARDIO },
};
