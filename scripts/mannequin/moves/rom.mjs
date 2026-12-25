/**
 * Tests d'amplitude (ROM_TESTS, packages/core/src/domain/mobility-library.domain.ts) : la position à
 * prendre et le mouvement mesuré, comme le protocole les écrit. En couleur, ce qu'on cherche à
 * assouplir. Un test « par côté » montre le gauche.
 */
import {
  AHEAD,
  FLOOR,
  LEFT,
  METAL,
  OVER,
  aim,
  chestAt,
  crate,
  feet,
  fit,
  flat,
  hipY,
  hold,
  joints,
  kneel,
  lean,
  onKnees,
  onLegs,
  pad,
  stand,
  wall,
} from '../kit.mjs';
import { add, unit } from '../../../apps/web/src/lib/mannequin/pose.ts';
import { supine } from './core.mjs';
import { at, from, knees } from './mobility.mjs';

const round = (v) => v.map((n) => +n.toFixed(2));
/** Position atteinte lentement, gardée le temps de mesurer. */
const MEASURED = { s: [16, 12, 20] };

/** Debout sur la marche, orteils au bord, genoux tendus : le buste s'enroule vers les pieds. */
const STEP = 24;
const fold = (pelvis, chest, back) =>
  onLegs(
    {
      ...{ p: [0, 0, back], r: [0, pelvis, 0], c: [chest, 0, 0], h: [chest * 1.08, 0] },
      ...{ a: [0, 2, 0, 1, ...OVER], l: feet(7, 0, 3, STEP) },
    },
    1,
  );

/** Dos au mur, bras gauche tendu levé devant soi : `a` = 0 le long du corps, 180 à la verticale. */
const raised = (a) => ({
  ...stand({ p: [0, hipY(10, 10) - 0.6, 0], l: feet(10, 10, 6) }),
  ...{ a: [a, 3, a, 2, 90 + a, 0], A: [2, 7, 5, 5, ...AHEAD] },
});

/** Fesses sur les talons, avant-bras droit au sol, main gauche dans le dos : le buste s'ouvre. */
const ELBOW = [-17, 4.8, 21];
const locked = (twist) => {
  const pose = (deg) => ({
    ...{ p: onKnees(-60), r: [0, 72, 0], c: [deg, 0, twist], h: [deg - 14, twist * 0.4] },
    ...{ a: [0, 0, 0, 0, 0, 0], l: kneel(10) },
  });
  const shoulder = (key) => joints(key)[1].bones[7][3];
  const gap = (key) => add(ELBOW, shoulder(key), -1);
  const key = pose(fit((deg) => 29 - Math.hypot(...gap(pose(deg))), 70, 130));
  const hand = add(ELBOW, unit([0.2, 0, 1]), 34);
  return {
    ...key,
    a: [...at(key, 2, [3, 2, -14]), ...from(key, 2, [1, 0, -0.5]), ...from(key, 2, [-1, 0, 0])],
    A: [...round(hand), ...aim(add(gap(key), add(hand, shoulder(key), -1), -0.5), -1), 180, 0],
  };
};

/** Bassin au bord du banc, genou droit serré contre soi : la cuisse gauche descend dans le vide. */
const hanging = (thigh, shank, toes) => {
  const key = chestAt(
    {
      ...supine(-90, { hips: -112, head: -84 }),
      ...{ L: [222, 4, 108, 3, 190, 3], l: [thigh, 4, shank, 2, toes, 2] },
    },
    [0, 14, 0],
    [0, 57, -8],
  );
  const grip = (x) => [...at(key, 13, [x, -6, 6], -1), 60, 60, 0, -70];
  return { ...key, a: grip(6), A: grip(-6) };
};

/** Genou au mur : le téléphone se pose à plat sur l'avant du tibia, juste sous le genou. */
const LUNGE = knees(71, -6, 12, [20, 122, 28, -50, 34, 176, 4]);
const phone = () => {
  const [, y] = joints(LUNGE)[0].bones[13];
  const tilt = (Math.atan2(y[2], y[1]) * 180) / Math.PI;
  return pad(METAL, FLOOR, at(LUNGE, 13, [0, -13, 5.8]), [3.8, 7.8, 0.9], 0.6, +tilt.toFixed(1));
};

export const ROM = {
  'knee-to-wall': { like: 'mob-genou-mur' },
  'fente-angle-tibia': {
    o: 1,
    k: hold(LUNGE),
    m: 2,
    g: [phone(), wall(34)],
    v: 104,
    ...MEASURED,
  },
  'squat-profond': { like: 'dyn-squat-lent', s: [30, 12, 15] },
  'toe-touch': {
    k: [
      { ...stand({ l: feet(7, 0, 3, STEP) }, 7), ...lean(0) },
      fold(40, 74, -8),
      fold(74, 132, -12),
    ].map((k, i) => (i ? k : { ...k, p: [0, k.p[1] + STEP, 0], a: [2, 4, 2, 3, ...OVER] })),
    m: 1,
    g: crate(1, 18, STEP, 26),
    v: 96,
    ...MEASURED,
  },
  'flexion-epaule-mur': {
    o: 1,
    k: [4, 94, 184].map(raised),
    m: 1,
    g: [wall(-17, { top: 214 })],
    v: 74,
    ...MEASURED,
  },
  'flexion-epaule-angle': {
    like: 'flexion-epaule-mur',
    g: [pad(METAL, LEFT, [-3, 5, 0], [0.9, 7.8, 3.8], 0.6), wall(-17, { top: 214 })],
    v: 42,
  },
  'rotation-thoracique': {
    o: 1,
    k: [locked(0), locked(28), locked(52)],
    m: 1,
    v: 268,
    u: 16,
    ...MEASURED,
  },
  'thomas-modifie': {
    o: 1,
    k: [hanging(222, 108, 190), hanging(150, 70, 150), hanging(90, 14, 90)],
    g: flat(),
    v: 76,
    ...MEASURED,
  },
};
