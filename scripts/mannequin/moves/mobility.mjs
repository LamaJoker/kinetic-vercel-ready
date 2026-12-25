/**
 * Échauffements, mobilité et étirements : un mouvement par geste de la bibliothèque
 * (packages/core/src/domain/mobility-library.domain.ts), qui en écrit les consignes. Un geste
 * « par côté » montre le gauche ; l'app le retourne pour l'autre.
 */
import {
  AHEAD,
  CHEST,
  FLOOR,
  LEFT,
  LFOOT,
  LTHIGH,
  METAL,
  OVER,
  PAD,
  PLATE,
  RIGHT,
  RTHIGH,
  THUMBS_UP,
  aim,
  bench,
  board,
  chestAt,
  crate,
  feet,
  fit,
  hangFrom,
  highBar,
  hinge,
  hold,
  hoop,
  joints,
  kneel,
  lean,
  onHeel,
  onKnees,
  onLegs,
  pad,
  rod,
  shift,
  stand,
  stick,
  tiptoe,
  travelling,
  tube,
  wall,
} from '../kit.mjs';
import { add, place, scale, unit } from '../../../apps/web/src/lib/mannequin/pose.ts';
import { fours, supine } from './core.mjs';
import { calf, lunge, squat, step } from './legs.mjs';

const D = Math.PI / 180;
const round = (v) => v.map((n) => +n.toFixed(2));
/** Étirement tenu : on y entre doucement, on reste, on en sort. */
const HELD = { s: [14, 12, 25] };
/** Au sol, vu de profil et d'un peu haut. */
const GROUND = { v: 68, u: 14 };
/** Paume à plat contre un mur, doigts en haut. */
const ON_WALL = [176, 4];

/** Direction donnée dans le repère d'un os de la pose, en angles pour un membre. */
export const from = (key, bone, v, side = 1) => {
  const [x, y, z] = joints(key)[side > 0 ? 0 : 1].bones[bone];
  return aim(add(add(scale(x, v[0]), y, v[1]), z, v[2]), side);
};
/** Point d'un os (3 = tête… numéros de BONES, pose.ts). */
export const at = (key, bone, v, side = 1) =>
  round(place(joints(key)[side > 0 ? 0 : 1].bones[bone], v));
const shoulder = (key, side = 1) => joints(key)[side > 0 ? 0 : 1].bones[7][3];
/** Bras tendu depuis l'épaule vers `dir` : la main au bout, à `slack` cm près. */
const stretch = (key, dir, side = 1, long = 54.4) =>
  round(add(shoulder(key, side), unit(dir), long));

/** Pied couché sur le côté : même direction, sans la semelle au sol (`clear`, pose.ts). */
const onEdge = (v, side = 1) => {
  const [a, b] = aim(v, side);
  return [a + 180, 180 - b];
};

// ─── Au sol ─────────────────────────────────────────────────────────────────
/** Main posée à plat au sol, à l'aplomb de l'épaule dans la planche bras tendus. */
const PLANK = board(57);
const under = shoulder({ ...PLANK, a: [0, 0, 0, 0, 0, 0] })[2];
const planted = (x, z, pole = [-84, 40]) => [x, 3.4, +z.toFixed(1), ...pole, 90, 4];

/** Fente basse en appui sur les mains, pied gauche à côté de la main ; puis le bras s'ouvre. */
function spider() {
  const foot = [35, 8.5, under - 8, 120, 26, 90, 8];
  const right = [-9, ...PLANK.l.slice(1)];
  const plank = { ...PLANK, a: planted(21, under), A: planted(-21, under), l: PLANK.l, L: right };
  const deep = (deg, y, twist = 0) => ({
    ...{ p: [2, y, under - 48.5], r: [0, deg - 6, 0], c: [deg, 0, twist], h: [deg - 26, 0] },
    ...{ l: foot, L: [-9, 17, right[2], 40, 4, 12, 4] },
  });
  const down = deep(76, 36);
  const elbow = deep(90, 33);
  // Le pied passe au-dessus du sol, genou vers l'extérieur.
  const passing = {
    ...{ p: [0, 47, under - 52], r: [0, 78, 0], c: [78, 0, 0], h: [58, 0] },
    ...{ l: [27, 27, -26, 100, 60, 60, 20], L: [-9, 17, right[2], 20, 4, 8, 2] },
  };
  const open = { ...deep(72, 37, 74), h: [60, 40] };
  return [
    plank,
    { ...passing, a: planted(21, under), A: planted(-21, under) },
    { ...down, a: planted(20, under), A: planted(-21, under) },
    { ...elbow, a: [16, 3.4, under + 12, -110, 60, 90, -6], A: planted(-21, under, [-84, 60]) },
    { ...open, a: [...stretch(open, [0.16, 1, -0.05]), -90, 10, 180, 4], A: planted(-21, under) },
  ];
}

/** Assis au sol, genoux à angle droit, l'un devant, l'autre sur le côté ; puis genoux levés. */
const ninety = () =>
  [
    {
      ...{ p: [0, 11.6, 0], r: [40, -6, 0], c: [4, 0, 6], h: [2, 0] },
      l: [41.5, 5, 42, ...aim([0.81, -0.02, -0.58]), ...onEdge([0.98, -0.02, 0.2])],
      L: [-65, 5, 12, ...aim([0.1, -0.02, 0.99], -1), ...onEdge([-0.93, -0.12, 0.36], -1)],
    },
    {
      ...{ p: [0, 11.6, 0], r: [0, -20, 0], c: [-8, 0, 0], h: [0, 0] },
      l: [50, 8.5, 34, 180, 14, 90, 34],
    },
  ].map((k) => ({ L: [-k.l[0], ...k.l.slice(1)], ...k }));

/** Marche des mains jusqu'à la planche, puis des pieds jusqu'aux mains. */
function inchworm() {
  const toes = tiptoe(9, 13, 4, { out: 2 });
  const plank = { ...PLANK, ...shift(PLANK, [0, 0, PLANK.l[2]], [null, null, toes[2]]) };
  const front = under + toes[2] - PLANK.l[2];
  const far = +(front - 34).toFixed(1);
  const hand = (z, s = 1) => [s * 19, 3.4, +z.toFixed(1), -84, 40, 90, 4];
  const foot = (z, s = 1) => feet(s * 9, z, 4);
  const tip = (z, a, s = 1) => tiptoe(s * 9, z + 13, a, { out: 3 });
  /** Penché en avant, bassin haut : `at` = avancée des pieds. */
  const fold = (z, y, pelvis, chest) => ({
    ...{ p: [0, y, z], r: [0, pelvis, 0], c: [chest, 0, 0], h: [chest - 14, 0] },
  });
  const start = { ...stand({ l: foot(0) }, 9), a: [22, 90.6, 5, -80, 10, 16, 4] };
  const bent = { ...fold(-16, 76, 96, 132), a: hand(32), l: foot(0) };
  const keys = [
    start,
    bent,
    { ...fold(5, 76, 104, 128), a: hand(66), A: hand(46, -1), l: foot(0) },
    { ...fold(32, 67, 98, 112), a: hand(84), A: hand(100, -1), l: tip(0, 58) },
    { ...plank, a: hand(front), l: toes },
    { ...fold(81, 57, 86, 92), a: hand(front), l: tip(40, 62), L: tip(6, 30, -1) },
    { ...fold(87, 77, 102, 126), a: hand(front), l: tip(46, 58), L: foot(78, -1) },
    { ...bent, p: [0, 76, far - 16], a: hand(front), l: foot(far) },
  ].map((k) => ({
    ...k,
    A: k.A ?? [-k.a[0], ...k.a.slice(1)],
    L: k.L ?? [-k.l[0], ...k.l.slice(1)],
  }));
  return travelling(keys, far);
}

/** Main derrière la tête, coude ouvert, dans une pose dont le buste tourne. */
const nape = (key, side = 1, elbow = [1, 0.35, 0.1]) => [
  ...at(key, 4, [side * 8.5, 1, -11], side),
  ...from(key, 2, [side * elbow[0], elbow[1], elbow[2]], side),
  ...from(key, 2, [-side, 0.2, 0], side),
];
/** À quatre pattes, fesses vers les talons : le coude gauche va du bras d'appui au plafond. */
const thread = (twist) => {
  const key = { ...fours, p: onKnees(-20), r: [0, 82, 0], c: [89, 0, twist], h: [74, twist * 0.3] };
  return { ...key, a: nape(key), A: [-13, 3.4, 37, -90, 10, 90, 4] };
};

// ─── Debout ─────────────────────────────────────────────────────────────────
/** Appui à hauteur de hanche, tenu d'une main : `s` = 1 à sa gauche. */
const post = (s, x = 34, z = 14, top = 108) => [
  tube(METAL, FLOOR, [s * x, 0, z], [s * x, top, z], 1.9),
  pad(METAL, FLOOR, [s * x, 1.5, z], [12, 1.5, 12], 1),
];
/** Jambe gauche qui se balance autour de la hanche, de plus en plus loin : `far` = [arrière, avant]. */
const swinging = (leg, far) =>
  [0.45, 0.72, 1].flatMap((n) => far.map((a) => leg(+(a * n).toFixed(1))));

/** Bras tendus sur les côtés qui tracent `rings` cercles vers l'avant, de rayon croissant. */
const circles = (rings) =>
  rings.flatMap((r) =>
    [0, 1, 2, 3].map((q) => {
      const a = 180 - 90 * q;
      return stand({ a: [a, 90 - r, a, 90 - r, ...AHEAD] });
    }),
  );

// ─── Chevilles, hanches, haut du dos ────────────────────────────────────────
/** Pied gauche à plat en `z`, jambe arrière sur la pointe : le genou avant dépasse les orteils. */
export const knees = (y, z, deg, a) => ({
  ...{ p: [0, y, z], ...lean(deg, deg * 0.3) },
  ...{ l: [9, 8.5, 0, 90, 5, 90, 3], L: tiptoe(-9, -44, 34, { out: 2, pole: [50, 4] }), a },
});
/** Mains posées sur la cuisse gauche ou droite, l'une au-dessus de l'autre. */
const onThigh = (key, side = 1) => ({
  ...key,
  a: [...at(key, 11, side > 0 ? [1, -26, 14] : [2, -31, 11.5], side), -50, 46, ...OVER],
  A: [...at(key, 11, side > 0 ? [-2, -31, 11.5] : [-1, -26, 14], side), -50, 46, ...OVER],
});
/** Un genou au sol derrière (`side` : celui de devant), cuisse arrière penchée de `deg`. */
const onOneKnee = (deg, back, { side = 1, ahead = 44, up = 0, tilt = 0 } = {}) => {
  const [, y, z] = onKnees(deg);
  const front = [side * 10, 8.5, ahead, 90, 6, 90, 4];
  const rear = [-side * 9, 7.5 + up, -41.3, 90, 2, -78, 2];
  return onThigh(
    {
      ...{ p: [0, y + up, z], r: [0, back + tilt, 0], c: [back, 0, 0], h: [back * 0.3, 0] },
      ...(side > 0 ? { l: front, L: rear } : { l: rear, L: front }),
    },
    side,
  );
};
/** À quatre pattes, genoux écartés de `x` : hauteur du bassin quand il recule de `back` cm. */
const wide = (x, back) => +(5.4 + Math.sqrt(42.3 ** 2 - (x - 9) ** 2 - back ** 2)).toFixed(2);
const kneesOut = (x) => [x, 7.5, -41.3, 90, 40, -78, 24];

/** Allongé, haut du dos sur le rouleau : le buste s'ouvre par-dessus. */
const overRoller = (deg) => {
  const pose = (hips) => {
    const key = { ...supine(deg, { hips, z: 46, x: 13 }), h: [deg - 12, 0] };
    return chestAt(key, [0, 21, -12.6], [0, 15.6, -46]);
  };
  const key = pose(fit((hips) => pose(hips).p[1] - 14.6, -100, -40));
  return { ...key, l: feet(13, key.p[2] + 45, 8), a: nape(key, 1, [0.9, 0.5, 0.5]) };
};

/** Allongé sur le côté droit, genoux à angle droit : le bras gauche s'ouvre comme un livre. */
const book = (arm, twist) => ({
  ...{ p: [0, 18.4, 0], r: [0, 0, -90], c: [0, -78, twist], h: [0, twist * 0.55] },
  ...{ a: [arm, 0, arm, 0, 180, 0], A: [90, 20, 88, -14, 180, 0] },
  ...{ l: [90, -3, 90, 88, 60, 60], L: [90, -2, 90, -88, 60, -60] },
});

/** Mollet gauche sur le rouleau, mains au sol derrière, fesses décollées. */
const rolling = (z) => ({
  ...{ p: [0, 17.5, z], r: [0, -46, 0], c: [-40, 0, 0], h: [-6, 0] },
  a: [23, 3.4, -96, -120, 24, 90, 30],
  ...{ l: [9, 21.4, z + 83, 150, 2, 172, 3], L: [-13, 8.5, -6, 160, 8, 90, 8] },
});

// ─── Étirements tenus ───────────────────────────────────────────────────────
/**
 * Face au mur, mains dessus, jambe gauche derrière : `lead` = angle de son tibia vers l'avant,
 * `behind` = place du pied, `bent` = genoux pliés.
 */
const atWall = (lead, { behind = -62, bent = 0, deg = 12 } = {}) => {
  const t = lead * D;
  const long = 83.6 - bent;
  const hips = [
    0,
    +(8.5 + long * Math.cos(t)).toFixed(2),
    +(behind + long * Math.sin(t)).toFixed(2),
  ];
  return {
    ...{ p: hips, ...lean(deg, deg * 0.4) },
    a: [21, 128, 31.4, -40, 40, ...ON_WALL],
    ...{ l: [9, 8.5, behind, 90, 1, 90, 0], L: [-9, 8.5, -6, 90, 4, 90, 3] },
  };
};
const WALL = [wall(37.2)];
/** Avant-bras gauche contre un montant de porte ; le corps avance et se tourne à l'opposé. */
const doorway = (step, twist) => {
  const key = {
    ...onLegs({ p: [0, 90, step], l: feet(9, -12, 6), L: feet(-10, 22, 6) }, 1),
    ...{ r: [twist * 0.5, 2, 0], c: [3, 0, twist * 0.5], h: [0, twist * 0.3] },
  };
  return {
    ...key,
    a: [50, 168, -10, ...aim([0.72, -0.68, -0.1]), 180, -30],
    A: [2, 9, 8, 6, ...AHEAD],
  };
};
const frame = [pad(PLATE, FLOOR, [52, 100, 0], [4, 100, 6.5], 1)];
/**
 * À genoux devant le banc, coudes posés dessus : le bassin recule de `back` degrés ; les
 * avant-bras se redressent de `lift` degrés, une fois la tête passée dessous.
 */
const ELBOW = [15, 46.6, 47];
const prayer = (back, deg, nod, lift) => {
  const pose = (hips) => ({
    ...{ p: onKnees(back), r: [0, hips, 0], c: [deg, 0, 0], h: [deg + nod, 0], l: kneel(10) },
    a: [0, 0, 0, 0, 0, 0],
  });
  const gap = (k) => add(ELBOW, shoulder(k), -1);
  const key = pose(fit((hips) => Math.hypot(...gap(pose(hips))) - 29, deg - 40, deg + 30));
  const hand = add(ELBOW, unit([-14, 27 * Math.sin(lift * D), 27 * Math.cos(lift * D)]), 34);
  const line = add(hand, shoulder(key), -1);
  return { ...key, a: [...round(hand), ...aim(add(gap(key), line, -0.5)), lift + 90, 0] };
};
/** Mains posées au sol le long du corps, avant d'attraper les cuisses. */
const ASIDE = [30, 5, -2, 180, 60, 90, -60];
/** Sur le dos : cuisses à `thigh` degrés (180 : à la verticale), bassin enroulé au-delà. */
const onBack = (thigh, legs) => {
  const key = {
    ...supine(-90, { hips: -90 - Math.max(0, thigh - 184) * 0.6, head: -84 }),
    ...legs,
  };
  return chestAt(key, [0, 14, 0], [0, 13, -39]);
};
/** Cheville gauche sur le genou droit ; les mains ramènent la cuisse d'appui. */
const figure4 = (thigh, shank, toes = shank + 88) => {
  const key = onBack(thigh, { L: [thigh, 2, shank, 2, toes, 2], l: [0, 0, 0, 0, 0, 0] });
  const hold = (x) => [...at(key, 11, [x, -23, -11], -1), 40, 60, 0, -90];
  return {
    ...key,
    l: [...at(key, 11, [4, -40, 10], -1), ...from(key, 0, [1, -0.35, 0.3]), 176, 20],
    // La main gauche part du ventre : elle passe entre les cuisses.
    ...(thigh > 180
      ? { a: hold(4), A: hold(-4) }
      : { a: [...at(key, 0, [9, -2, 14]), 60, 60, 60, -60], A: [-30, ...ASIDE.slice(1)] }),
  };
};
/** Debout, main gauche derrière la tête ; la droite pousse le coude. */
const overhead = (roll, pull) => {
  const key = { ...stand(), r: [0, 0, roll * 0.2], c: [0, roll, 0], h: [6, 0] };
  const elbow = add(shoulder(key), unit([0.12 - pull, 1, -0.1 - pull * 0.5]), 29);
  const hand = add(elbow, unit([-0.42, -0.86, -0.5]), 34);
  const line = add(hand, shoulder(key), -1);
  return {
    ...key,
    a: [...round(hand), ...aim(add(add(elbow, shoulder(key), -1), line, -0.5)), 0, -90],
    A: [...round(add(elbow, [-1, 5.6, -5])), 170, 60, 60, -80],
  };
};
/** Genoux ramenés vers la poitrine, tenus par l'arrière des cuisses. */
const hugging = (thigh, shank, toes = shank + 84) => {
  const key = onBack(thigh, { l: [thigh, 4, shank, 3, toes, 3] });
  return { ...key, a: thigh > 180 ? [...at(key, 11, [6, -29, -12.5]), 60, 70, 0, -70] : ASIDE };
};
/** Sur le dos, jambe gauche tendue levée à `deg` degrés, sangle sous le pied. */
const strapped = (deg) => ({
  ...supine(-90, { head: -84 }),
  ...{ l: [90 + deg, 2, 90 + deg, 1, 180 + deg, 2], L: [92, 4, 90, 2, 172, 4] },
  a: [13, 44 + deg * 0.12, -26 - deg * 0.06, 0, 40, ...THUMBS_UP],
});
/** Adducteurs : sur les avant-bras, genoux très écartés, chevilles dans l'alignement. */
const frog = (back) => {
  const elbow = [18, 4.8, 52];
  const pose = (deg) => ({
    ...{ p: [0, wide(41, back), -back], r: [0, deg - 4, 0], c: [deg, 0, 0], h: [deg - 14, 0] },
    ...{ a: [0, 0, 0, 0, 0, 0], l: [41, 7.5, -41.3, 90, 60, -84, 62] },
  });
  const gap = (key) => add(elbow, shoulder(key), -1);
  const key = pose(fit((deg) => 29 - Math.hypot(...gap(pose(deg))), 70, 110));
  const hand = add(elbow, unit([-0.16, -0.02, 1]), 34);
  return {
    ...key,
    a: [...round(hand), ...aim(add(gap(key), add(hand, shoulder(key), -1), -0.5)), 180, 0],
  };
};

// ─── Élastiques et barre ────────────────────────────────────────────────────
const BAR = 226;
/** Barre assez basse pour monter d'un banc : départ menton à la barre, descente, on remonte. */
const LOW = 204;
function negative() {
  const at = (drop, back, deg, legs) => ({
    ...chestAt({ ...stand(), ...lean(deg, -4), ...legs }, [0, 27.5, -1.5], [0, LOW - drop, -back]),
    a: [30, LOW, 0, -34, 52, ...OVER],
  });
  const standing = tiptoe(9, 27, 84, { y: 46, out: 6 });
  const step = (key, l, L) => ({ ...key, l, L });
  return [
    step(at(15, 13, -12), standing, [-9, ...standing.slice(1)]),
    step(at(16, 12, -13), [9, 62, -14, 70, 6, 30, 4], [-9, 62, -14, 70, 6, 30, 4]),
    step(at(34, 9, -9), [9, 42, -30, 70, 6, 20, 4], [-9, 42, -30, 70, 6, 20, 4]),
    step(at(52, 5, -5), [9, 26, -34, 70, 6, 16, 4], [-9, 26, -34, 70, 6, 16, 4]),
    step(at(65.6, 0, -2), [9, 17, -34, 70, 6, 14, 4], [-9, 17, -34, 70, 6, 14, 4]),
    step(at(65, 1, -3), [9, 64, -14, 70, 6, 30, 4], [-9, 17, -32, 70, 6, 15, 4]),
    step(at(61, 4, -5), standing, [-9, 64, -14, 70, 6, 30, 4]),
  ];
}
/** Demi-flexion, pas chassés vers sa gauche : `wide` cm par pas, vus en le suivant. */
function sidestep(wide) {
  const key = (x, l, L, y = 0, Y = 0) => ({
    ...stand({ p: [x, 78, -14], ...lean(24, 6), a: [44, -8, 104, -30, ...THUMBS_UP] }),
    ...{ l: feet(l, 0, 8, y), L: feet(L, 0, 8, Y) },
  });
  return travelling(
    [
      key(0, 14, -14),
      key(3, 14 + wide * 0.6, -14, 6),
      key(wide / 2, 14 + wide, -14),
      key(wide - 3, 14 + wide, wide * 0.4 - 14, 0, 6),
    ],
    wide,
    0,
  );
}
/** Élastique au-dessus des genoux. */
const band = [
  hoop(PAD, LTHIGH, [0, -34, 0], [0, 1, 0], 7.4, 1.1),
  hoop(PAD, RTHIGH, [0, -34, 0], [0, 1, 0], 7.4, 1.1),
  rod(PAD, LTHIGH, [-1, -34, 7.6], RTHIGH, [1, -34, 7.6], 1.1),
  rod(PAD, LTHIGH, [-1, -34, -7.6], RTHIGH, [1, -34, -7.6], 1.1),
];

export const MOBILITY = {
  // ─── S'échauffer ───────────────────────────────────────────────────────────
  'gen-cardio': { like: 'bike' },
  'gen-sans-materiel': { like: 'highknees' },
  'dyn-balancier-avant': {
    o: 1,
    k: swinging(
      (a) => ({
        // La hanche gauche se hausse un peu : le pied passe sans toucher le sol.
        ...stand({ p: [-2, 91.9, 0], r: [0, 0, -6], L: feet(-9, 0, 4) }),
        l: [a + 5, 4, a > 0 ? a * 0.86 - 9 : a * 1.35 - 12, 3, a > 0 ? a + 84 : a + 78, 2],
        a: [-a * 0.42, 15, 12 - a * 0.42, 8, ...AHEAD],
        A: [-34, 101, 14, -60, 26, ...OVER],
      }),
      [-30, 66],
    ),
    c: 1,
    g: post(-1),
    v: 92,
    s: [7.5, 7.5],
  },
  'dyn-balancier-lateral': {
    o: 1,
    k: swinging(
      (b) => ({
        ...stand({ p: [-4, 90.6, -4], ...lean(9, 6), L: feet(-9, 0, 4) }),
        l: [b < 0 ? 15 - b : 15, b, b < 0 ? 12 - b * 0.4 : 12, b * 1.05, 98, b * 0.6],
        a: [21, 130, 50.2, -30, 40, ...ON_WALL],
      }),
      [-22, 44],
    ),
    c: 1,
    m: 2,
    g: [wall(56)],
    v: 196,
    s: [7.5, 7.5],
  },
  'dyn-fente-rotation': {
    o: 1,
    k: (() => {
      const front = [86, -6, 88, -8, ...THUMBS_UP];
      const [start, mid, low] = lunge(true, { a: front });
      const keys = [start, mid, low].map((k) => ({ ...k, a: front, A: front }));
      return [
        ...keys,
        {
          ...keys[2],
          ...{ r: [6, 6, 0], c: [6, 0, 62], h: [2, 12] },
          ...{ a: [88, 60, 90, 58, ...THUMBS_UP], A: [88, -70, 90, -72, ...THUMBS_UP] },
        },
      ];
    })(),
    v: 56,
    s: [8, 7],
  },
  'dyn-squat-lent': {
    k: squat({ a: [22, 6, 32, 4, ...AHEAD] }, { x: 18, out: 20, down: 40, deg: 36, up: 2 }).map(
      (k, i) => (i ? { ...k, a: [86, 3, 88, 0, ...AHEAD] } : k),
    ),
    m: 1,
    v: 56,
    s: [30, 12],
  },
  'dyn-charniere-baton': {
    k: [
      [2, {}],
      [64, { over: 11, slack: 3 }],
    ].map(([deg, how]) => ({
      ...hinge(
        {
          a: [2, 39, -14.5, 150, 40, ...THUMBS_UP],
          A: [-2, -10, -14.5, -100, 40, 0, 0],
        },
        deg,
        how,
      ),
      ...lean(deg, deg - 4),
    })),
    f: 1,
    g: [tube(PLATE, CHEST, [0, -44, -14.5], [0, 60, -14.5], 1.5)],
    v: 106,
    s: [15, 12],
  },
  'dyn-cossack': {
    k: [
      {
        ...{ p: [31, 37, -16], r: [0, 24, 0], c: [32, -4, 0], h: [6, 0] },
        ...{ l: feet(56, 0, 28), L: onHeel(-56, 0, 128, { out: 16 }) },
      },
      {
        ...{ p: [0, 55, -18], r: [0, 24, 0], c: [32, 0, 0], h: [8, 0] },
        ...{ l: feet(56, 0, 26), L: feet(-56, 0, 26) },
      },
    ].map((k) => ({ ...k, a: [66, -14, 104, -21, ...THUMBS_UP] })),
    c: 2,
    m: 1,
    v: 16,
    s: [13, 13],
  },
  'dyn-cercles-bras': {
    k: circles([12, 26, 42]),
    c: 1,
    m: 1,
    v: 42,
    s: [3.4, 3.4],
  },
  'dyn-passage-baton': {
    k: [12, 98, 184, 262, 326].map((a) => ({
      ...stand({ a: [a, 44, a, 44, ...OVER] }),
      ...lean(a > 184 ? 5 : 0, a > 184 ? 8 : 0),
    })),
    g: stick(76),
    v: 38,
    s: [8, 8],
  },
  'dyn-fente-araignee': { o: 1, k: spider(), m: 2, v: 52, u: 16, s: [9, 8] },
  'dyn-90-90': {
    k: ninety().map((k) => ({ ...k, a: [4, 12, 25, -30, 40, ...THUMBS_UP] })),
    c: 2,
    f: 1,
    v: 10,
    u: 22,
    s: [12, 12],
  },
  'dyn-chenille': { k: inchworm(), c: 1, m: 2, v: 70, u: 11, s: [6, 6] },
  'dyn-rotation-quadrupedie': {
    o: 1,
    k: [-26, 16, 62].map(thread),
    m: 2,
    v: 118,
    u: 20,
    s: [8, 8],
  },
  'dyn-chat-vache': {
    k: [
      { r: [0, 46, 0], c: [106, 0, 0], h: [150, 0] },
      { r: [0, 106, 0], c: [68, 0, 0], h: [36, 0] },
    ].map((k) => ({ ...fours, ...k })),
    m: 2,
    v: 84,
    u: 14,
    s: [20, 20],
  },
  'dyn-glissement-mur': {
    k: [
      [50, 169],
      [34, 197],
    ].map(([x, y]) => ({
      ...stand({ p: [0, 88.6, 0], l: feet(14, 11, 8) }),
      ...{ a: [x, y, -11.4, ...aim([0.88, -0.46, -0.1]), 0, -90] },
    })),
    m: 1,
    g: [wall(-17, { top: 208 })],
    v: 24,
    s: [13, 13],
  },
  // ─── Activer ───────────────────────────────────────────────────────────────
  'act-pont-fessier': { like: 'glute_bridge', s: [10, 13, 20] },
  'act-pull-apart': { like: 'band_pull' },
  'act-dead-bug': { like: 'deadbug' },
  'act-rotation-externe': {
    o: 1,
    k: [-54, 50].map((b) => ({
      ...stand({ a: [10, 6, 88, b, ...THUMBS_UP], A: [-6, 34, 60, -46, ...AHEAD] }),
    })),
    g: [
      tube(METAL, FLOOR, [-78, 0, 30], [-78, 176, 30], 2.4),
      pad(METAL, FLOOR, [-78, 1.5, 30], [14, 1.5, 14], 1),
      rod(PAD, FLOOR, [-76, 116, 30], LEFT, [0, 0, 0], 1.1),
    ],
    v: 130,
    u: 22,
    s: [11, 15],
  },
  'act-tirage-omoplates': {
    k: [1, -7].map((up) =>
      hangFrom({
        ...stand({ a: [27, BAR, 0, -40, 60, ...OVER], l: [4, 5, -24, 3, 40, 4] }),
        ...{ e: [up, 0, 0, 0], c: [up < 0 ? -9 : 0, 0, 0], r: [0, up < 0 ? -3 : 0, 0] },
      }),
    ),
    g: highBar(BAR),
    v: 150,
    s: [9, 11, 10],
  },
  'act-pompe-scapulaire': {
    k: [-5, 6].map((out) => {
      const key = { ...PLANK, a: planted(21, under), e: [0, out, 0, 0] };
      const y = fit((h) => shoulder({ ...key, ...board(h) })[1] - 57.4, 46, 66);
      return { ...key, ...board(y) };
    }),
    m: 2,
    ...GROUND,
    v: 60,
    s: [11, 11],
  },
  'act-marche-laterale': {
    k: sidestep(26),
    c: 1,
    m: 1,
    g: band,
    v: 158,
    s: [5, 5],
    w: [[15, 14], []],
  },
  // ─── Mobilité ──────────────────────────────────────────────────────────────
  'mob-genou-mur': {
    o: 1,
    k: [
      knees(82, -22, 8, [20, 124, 28, -50, 34, ...ON_WALL]),
      knees(71, -6, 12, [20, 122, 28, -50, 34, ...ON_WALL]),
    ],
    m: 2,
    g: [wall(34)],
    v: 104,
    s: [12, 11, 20],
  },
  'mob-cheville-elastique': {
    o: 1,
    k: [onOneKnee(-4, 14, { ahead: 30 }), onOneKnee(17, 18, { ahead: 30 })],
    g: [
      tube(METAL, FLOOR, [9, 0, -74], [9, 60, -74], 2.6),
      pad(METAL, FLOOR, [9, 1.5, -74], [14, 1.5, 12], 1),
      hoop(PAD, LFOOT, [0, 1.5, 0], [0, 1, 0], 6, 1.2),
      rod(PAD, FLOOR, [7, 7, -73], LFOOT, [-5.4, 1.5, 0], 1.1),
      rod(PAD, FLOOR, [11, 7, -73], LFOOT, [5.4, 1.5, 0], 1.1),
    ],
    v: 100,
    s: [12, 11, 20],
  },
  'mob-rock-back': {
    k: [
      { p: [0, wide(27, 0), 0], r: [0, 84, 0], c: [82, 0, 0], h: [70, 0] },
      { p: [0, wide(27, -31), -31], r: [0, 78, 0], c: [80, 0, 0], h: [68, 0] },
    ].map((k) => ({ ...k, a: [18, 3.4, 50, -90, 10, 90, 4], l: kneesOut(27) })),
    m: 2,
    v: 40,
    u: 9,
    s: [14, 14],
  },
  'mob-extension-rouleau': {
    k: [overRoller(-54), overRoller(-84)],
    m: 2,
    g: [tube(PAD, FLOOR, [-23, 7.6, -46], [23, 7.6, -46], 7.6)],
    v: 118,
    u: 6,
    s: [14, 14],
  },
  'mob-livre-ouvert': {
    o: 1,
    k: [book(90, 0), book(176, 36), book(258, 74)],
    m: 1,
    v: 24,
    u: 34,
    s: [12, 12],
  },
  'mob-rouleau': {
    o: 1,
    k: [rolling(-46), rolling(-62)],
    m: 2,
    g: [tube(PAD, FLOOR, [-6, 7.6, 14], [40, 7.6, 14], 7.6)],
    v: 74,
    u: 7,
    s: [20, 20],
  },
  // ─── S'étirer ──────────────────────────────────────────────────────────────
  'st-mollet-tendu': { o: 1, k: [atWall(20), atWall(33)], m: 2, g: WALL, v: 112, ...HELD },
  'st-soleaire': {
    o: 1,
    k: [atWall(6, { behind: -36, bent: 3, deg: 8 }), atWall(16, { behind: -36, bent: 17, deg: 8 })],
    m: 2,
    g: WALL,
    v: 112,
    ...HELD,
  },
  'st-ischios': {
    o: 1,
    k: [6, 50].map((deg) => {
      const key = {
        ...stand({ l: onHeel(9, 76, 148, { y: 42, out: 4 }), L: feet(-9, 0, 4) }),
        ...{ ...lean(deg, deg * 0.8), r: [0, deg * 0.7, 0] },
      };
      return { ...key, a: [...at(key, 11, [3, deg > 9 ? -40 : -14, 12]), -60, 40, ...OVER] };
    }),
    g: bench(74, 15, 42, 26, 9),
    v: 104,
    u: 5,
    ...HELD,
  },
  'st-flechisseurs': {
    o: 1,
    k: [0, 20].map((deg) => onOneKnee(deg, 2, { side: -1, up: 4, tilt: deg ? -12 : 0 })),
    g: [pad(PAD, FLOOR, [9, 2, 0], [11, 2, 13], 1.8)],
    v: 74,
    ...HELD,
  },
  'st-couch': {
    o: 1,
    k: [
      [32, 30],
      [20, 4],
    ].map(([deg, back]) => {
      const [, y, z] = onKnees(deg);
      return onThigh(
        {
          ...{ p: [0, y + 4, z], r: [0, back + 6, 0], c: [back, 0, 0], h: [back * 0.4, 0] },
          ...{ l: [9, 50.5, -8, 10, 2, 180, 0], L: [-10, 8.5, 50, 90, 6, 90, 4] },
        },
        -1,
      );
    }),
    g: [pad(PAD, FLOOR, [9, 2, 3], [11, 2, 11], 1.8), wall(-19, { top: 120 })],
    v: 72,
    ...HELD,
  },
  'st-pectoral-porte': { o: 1, k: [doorway(-8, 0), doorway(4, -40)], g: frame, v: -28, ...HELD },
  'st-dorsal-priere': {
    k: [prayer(0, 62, 8, 4), prayer(-26, 76, 26, 40), prayer(-52, 88, 40, 98)],
    g: bench(63, 17, 42, 40),
    v: 100,
    u: 16,
    ...HELD,
  },
  'st-grenouille': { k: [frog(0), frog(17)], v: 24, u: 9, ...HELD },
  'st-figure4': {
    o: 1,
    k: [figure4(139, 13, 92), figure4(210, 109), figure4(216, 114)],
    m: 1,
    v: -34,
    u: 10,
    ...HELD,
  },
  'st-triceps-dorsal': { o: 1, k: [overhead(0, 0), overhead(-16, 0.34)], m: 1, v: 52, ...HELD },
  'st-genoux-poitrine': {
    k: [hugging(139, 13, 92), hugging(208, 100), hugging(224, 112)],
    m: 1,
    v: 38,
    u: 8,
    w: [[8, 14], []],
    ...HELD,
  },
  'pnf-ischios': {
    o: 1,
    k: [40, 66, 62, 80].map(strapped),
    g: [LEFT, RIGHT].map((hand) => rod(PAD, LFOOT, [0, -9.4, 9], hand, [0, 0, 0], 1.1)),
    ...GROUND,
    ...HELD,
  },
  'pnf-flechisseurs': {
    o: 1,
    k: [0, 16, 13, 25].map((deg) => onOneKnee(deg, 2, { side: -1, up: 4, tilt: -deg * 0.6 })),
    g: [pad(PAD, FLOOR, [9, 2, 0], [11, 2, 13], 1.8)],
    v: 74,
    ...HELD,
  },
  'pnf-pectoral': {
    o: 1,
    k: [doorway(-8, 0), doorway(2, -28), doorway(0, -22), doorway(6, -48)],
    g: frame,
    v: -28,
    ...HELD,
  },
  'pnf-mollet': {
    o: 1,
    k: [atWall(20), atWall(30), atWall(28), atWall(36)],
    m: 2,
    g: WALL,
    v: 112,
    ...HELD,
  },
  // ─── Mobilité chargée ──────────────────────────────────────────────────────
  'ch-gobelet-tenu': { like: 'gobsquat', s: [16, 12, 30] },
  'ch-squat-tempo': { like: 'sq', s: [30, 12, 10] },
  'ch-rdl-tempo': { like: 'db_rdl', s: [35, 13] },
  'ch-ecarte-tenu': { like: 'db_fly', s: [20, 14, 25] },
  'ch-suspension': {
    k: hold(
      hangFrom({
        ...stand({ a: [27, BAR, 0, -40, 60, ...OVER], l: [4, 5, -24, 3, 40, 4] }),
        e: [2, 0, 0, 0],
      }),
    ),
    g: highBar(BAR),
    v: 150,
    s: [18, 18],
  },
  'ch-traction-excentrique': {
    k: negative(),
    c: 1,
    g: [...highBar(LOW), ...crate(30, 16, 46, 22)],
    v: 146,
    s: [9, 9],
  },
  'ch-mollet-excentrique': {
    k: calf({ a: [27, 112, 36, -60, 20, ...THUMBS_UP], A: [2, 9, 4, 8, ...AHEAD] }),
    g: [
      ...step,
      tube(METAL, FLOOR, [27, 0, 36], [27, 134, 36], 1.9),
      pad(METAL, FLOOR, [27, 1.5, 36], [12, 1.5, 12], 1),
    ],
    v: 128,
    s: [10, 30],
  },
  // ─── Retour au calme ───────────────────────────────────────────────────────
  'calme-marche-respiration': { like: 'walk', s: [4.6, 4.6] },
  'calme-respiration-sol': {
    k: hold({
      ...supine(-90, { hips: -92, head: -88 }),
      ...{ l: [179, 5, 179, 4, 262, 6], a: [80, 40, 86, 36, 0, 90] },
    }),
    m: 1,
    g: [wall(20, { top: 120 })],
    v: 98,
    u: 20,
    s: [24, 28],
  },
};
