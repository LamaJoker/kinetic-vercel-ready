/** Squats, fentes, machines à jambes et mollets. */
import {
  AHEAD,
  CHEST,
  FLOOR,
  RIGHT,
  LFOOT,
  LTHIGH,
  METAL,
  OVER,
  PAD,
  PELVIS,
  PLATE,
  RFOOT,
  RTHIGH,
  THUMBS_UP,
  barbell,
  cable,
  chestAt,
  crate,
  dumbbell,
  dumbbells,
  feet,
  hold,
  hoop,
  kettlebell,
  lean,
  onHeel,
  onLegs,
  pad,
  plate,
  rails,
  rod,
  seat,
  sit,
  stand,
  tiptoe,
  tower,
  tube,
  upright,
  wall,
} from '../kit.mjs';

const D = Math.PI / 180;
/** Barre sur les trapèzes, dans le repère du buste, et mains qui la tiennent. */
const REAR = [0, 29.5, -11.8];
const onBack = [42, 29.5, -11.8, -20, 20, ...OVER];
/** Barre posée sur l'avant des épaules, coudes hauts. */
const FRONT = [0, 34.7, 7.3];
const inRack = [23, 34.7, 7.3, 74, 19, ...OVER];
const RACK = [-2, 2, -105, 0];
const rearBar = barbell(CHEST, 22.5, REAR);

/**
 * Squat : pieds à plat, écartés de `x`, bassin à `down` en bas, buste penché de `deg` ; le point
 * `load` du buste (la charge) reste au-dessus du milieu du pied.
 */
export function squat(
  o,
  { x = 20, out = 24, down = 45, deg = 41, up = 5, load = REAR, over = 4 } = {},
) {
  const key = (y, d) =>
    chestAt({ ...stand(o), p: [0, y, 0], ...lean(d, d * 0.35), l: feet(x, 0, out) }, load, [
      null,
      null,
      over,
    ]);
  return [onLegs(key(90, up), 0.8), key(down, deg)];
}
const SQUAT = { v: 48, s: [15, 11] };
const PRESS = { v: 74, s: [15, 11] };

/** Fente : pied avant à `ahead`, pied arrière sur la pointe à `behind`. */
const front = (x, z) => feet(x, z, 4);
const behind = (x, z, y = 0) => tiptoe(x, z, 32, { y, out: 2, pole: [50, 4] });
const sides = [3, 9, 8, 7, ...AHEAD];

/** Presse : le chariot glisse à `d` degrés au-dessus de l'horizontale, à `gap` cm des hanches. */
const push = (tilt) => 8.5 * (1 - Math.cos(tilt * D)) + 13 * Math.sin(tilt * D);
function press(gap, { d = 45, x = 13, tilt = 0, back = -52, slide = 0 } = {}) {
  const [u, w] = [Math.sin(d * D), Math.cos(d * D)];
  // Pointe de pied poussée (`tilt`) : c'est l'avant du pied qui reste posé sur le plateau.
  const slip = push(tilt);
  const down = 13 * (1 - Math.cos(tilt * D)) - 8.5 * Math.sin(tilt * D);
  const [far, low] = [gap - slip, -down];
  return {
    p: [0, 38, 0].map((v, i) => v - slide * [0, u, w][i]),
    ...lean(back, back + 14),
    a: [31, 34, 4 - slide, -80, 25, ...AHEAD],
    l: [
      ...[x, 38 + (far - slide) * u + low * w, (far - slide) * w - low * u],
      ...[180 + d + 4, 24, 180 + d - tilt, 0],
    ],
  };
}
/** Bâti de la presse : assise, dossier, rails, plateau et disques portés par le pied gauche. */
function pressFrame({ d = 45, back = -52, x = 13 } = {}) {
  const [u, w] = [Math.sin(d * D), Math.cos(d * D)];
  const b = -back * D;
  const rail = (s, x1, lift = 0) => [x1, 38 + s * u - lift * w, s * w + lift * u];
  return [
    pad(PAD, FLOOR, [0, 24.5, 4], [17, 3.4, 14], 2.4, -(90 + back) * 0.35),
    pad(
      PAD,
      FLOOR,
      [0, 38 + 32 * Math.cos(b) - 15 * Math.sin(b), -32 * Math.sin(b) - 15 * Math.cos(b)],
      [17, 33, 3.2],
      2.6,
      back,
    ),
    tube(METAL, FLOOR, [0, 4, 6], [0, 22, 4], 3),
    tube(METAL, FLOOR, [-24, 3, -44], [24, 3, -44], 2.4),
    tube(METAL, FLOOR, [0, 3, -44], [0, 40, -36], 2.4),
    pad(METAL, LFOOT, [-x, -10.4, 5], [30, 1.8, 24], 1.4),
    ...[1, -1].flatMap((s) => [
      tube(PLATE, LFOOT, [s * 32 - x, -17, 5], [s * 39 - x, -17, 5], 18),
      tube(METAL, FLOOR, rail(14, s * 27, 18), rail(116, s * 27, 18), 2.2),
      tube(METAL, FLOOR, rail(114, s * 27, 18), [s * 27, 0, 116 * w + 24], 2.2),
      tube(METAL, FLOOR, rail(15, s * 27, 18), [s * 24, 3, -44], 2.2),
      tube(METAL, FLOOR, [s * 31, 34, -1], [s * 31, 34, 17], 1.7),
    ]),
  ];
}

/** Rouleau sur l'avant (1) ou l'arrière (−1) des chevilles, et son bras de levier depuis `pivot`. */
const rollers = (side, pivot, up = 6) => [
  tube(PAD, LFOOT, [-7, up, side * 7.6], [7, up, side * 7.6], 4.2),
  tube(PAD, RFOOT, [-7, up, side * 7.6], [7, up, side * 7.6], 4.2),
  rod(METAL, FLOOR, pivot, LFOOT, [9, up, side * 7.6], 1.8),
];

/** Hack squat : le dos glisse le long d'un rail penché de `d` degrés. */
function hack(gap, { d = 33, out = 18 } = {}) {
  const [u, w] = [Math.cos(d * D), -Math.sin(d * D)];
  const foot = [30, 8.5];
  return {
    p: [0, 30 + gap * u, 34 + gap * w],
    ...lean(-d, -d + 10),
    a: [23, 31, 19, -14, 18, ...AHEAD],
    l: [15, 12 + foot[1] * 0.9, 50, 100, out, 112, out],
  };
}

/** Épaulières d'un hack squat et leurs poignées. */
const yoke = [1, -1].flatMap((s) => [
  pad(PAD, CHEST, [s * 13.5, 36, 0], [5.5, 3, 11], 2.4),
  tube(METAL, CHEST, [s * 14, 36, 10], [s * 23, 31, 13], 1.6),
  tube(METAL, CHEST, [s * 23, 31, 12], [s * 23, 31, 26], 1.6),
]);

/** Fente dynamique : le pied avant (ou arrière) quitte le sol, se pose, puis le bassin descend. */
export function lunge(forward, o = { a: sides }) {
  const start = stand({ ...o, l: feet(9, 0, 4) }, 9);
  const mid = forward
    ? { p: [0, 88, 12], ...lean(5, 3), l: feet(9, 26, 2, 14), L: tiptoe(-9, 13, 62, { out: 2 }) }
    : {
        p: [0, 88, -14],
        ...lean(8, 4),
        l: feet(9, 0, 4),
        L: tiptoe(-9, -30, 40, { y: 12, out: 2 }),
      };
  const low = forward
    ? { p: [0, 51, -2], ...lean(8, 4), l: front(9, 40), L: behind(-9, 13 - 59) }
    : { p: [0, 51, -42], ...lean(10, 4), l: front(9, 0), L: behind(-9, -86) };
  return [start, mid, low];
}
/** Fente sur place : les pieds ne bougent pas. */
const split = (o, y) => ({
  ...stand(o),
  p: [0, y, 0],
  ...lean(4, 2),
  l: front(9, 34),
  L: behind(-9, -42),
});
const LUNGE = { v: 62, s: [9, 8] };
/** Fentes marchées : une jambe puis l'autre. */
function walking() {
  const [start, mid, low] = lunge(true);
  return { k: [start, mid, low, mid], c: 2, g: dumbbells(), v: 62, s: [8, 8] };
}

/** Assis sur une machine à jambes, assise à 50 cm, mains aux poignées. */
const seated = (l, x = 23) =>
  sit({ ...lean(-8, -2), a: [x, 52.5, 4, -60, 20, ...AHEAD], l }, { top: 50, back: 8 });
const handles = (top, x = 23) =>
  [1, -1].flatMap((s) => [
    tube(METAL, FLOOR, [s * x, top + 2.5, -6], [s * x, top + 2.5, 14], 1.7),
    tube(METAL, FLOOR, [s * x, top + 2.5, 0], [s * 15, top - 4, 0], 1.7),
  ]);
const MACHINE = { v: 62, s: [11, 15] };

/** À plat ventre sur la machine : les talons montent vers les fessiers. */
const prone = (shanks) => ({
  k: shanks.map((b) => ({
    p: [0, 66, -14],
    ...lean(90, 78),
    r: [0, 84, 0],
    a: [17, 42, 44, 20, 40, ...THUMBS_UP],
    l: [-90, 5, b, 4, b + 90, 4],
  })),
  g: [
    pad(PAD, FLOOR, [0, 50.5, 12], [16, 3.4, 44], 2.6),
    pad(METAL, FLOOR, [0, 43, 10], [3, 4, 44], 1),
    ...[44, -28].flatMap((z) => [
      tube(METAL, FLOOR, [0, 0, z], [0, 42, z], 2.8),
      pad(METAL, FLOOR, [0, 2, z], [24, 2, 3], 1),
    ]),
    ...[1, -1].map((s) => tube(METAL, FLOOR, [s * 17, 32, 44], [s * 17, 52, 44], 1.7)),
    tube(METAL, FLOOR, [-17, 34, 44], [17, 34, 44], 1.7),
    ...rollers(-1, [22, 62, -57]),
    tube(METAL, FLOOR, [0, 43, -32], [22, 62, -57], 2),
  ],
  v: 72,
  s: [11, 15],
});

/** Mollets debout : seul l'avant du pied est posé sur la marche, les jambes restent tendues. */
export const calf = (o) =>
  [106, 58].map((t) => onLegs({ ...stand(o), l: tiptoe(11, 12, t, { y: 10, out: 4 }) }, 0.4));
export const step = [pad(PLATE, FLOOR, [0, 5, 16], [26, 5, 10], 1.6)];
const CALF = { v: 128, s: [9, 12] };

export const LEGS = {
  sq: { k: squat({ a: onBack }), f: 1, g: rearBar, ...SQUAT },
  pause_sq: (() => {
    const [a, b] = squat({ a: onBack });
    return { k: [a, b, b], f: 1, g: rearBar, ...SQUAT };
  })(),
  smith_sq: { k: squat({ a: onBack }), f: 1, g: [...rails(4, 58), ...rearBar], ...SQUAT },
  fsq: {
    k: squat({ a: inRack, e: RACK }, { load: FRONT, deg: 25, down: 42, up: 2 }),
    f: 1,
    g: barbell(CHEST, 22.5, FRONT),
    ...SQUAT,
  },
  box_sq: (() => {
    const [a] = squat({ a: onBack }, { x: 26 });
    const b = { ...a, p: [0, 53, -33], ...lean(43, 14), l: feet(26, 0, 30) };
    return { k: [a, b], f: 1, g: [...crate(-38, 16, 42, 24), ...rearBar], ...SQUAT, v: 60 };
  })(),
  zercher: {
    k: squat({ a: [11, 29, 23, 12, 18, 180, -60] }, { load: [0, 4, 15], deg: 33, up: 4 }),
    f: 1,
    g: barbell(CHEST, 22.5, [0, 3.5, 15.5]),
    ...SQUAT,
  },
  gobsquat: {
    k: squat(
      { a: [5.5, 21, 17, 20, 32, ...THUMBS_UP] },
      { load: [0, 14, 17], deg: 24, down: 38, up: 1 },
    ),
    f: 1,
    g: upright(CHEST, [0, 12, 19]),
    ...SQUAT,
  },
  kettle_sq: {
    k: squat(
      { a: [6, 20, 17, 20, 32, ...THUMBS_UP] },
      { load: [0, 14, 17], deg: 24, down: 38, up: 1 },
    ),
    f: 1,
    g: kettlebell(CHEST, [0, 24, 19], true),
    ...SQUAT,
  },
  db_sq: {
    k: squat(
      { a: [3, 14, 8, 13, ...AHEAD] },
      { x: 14, out: 12, load: [0, 27.5, -1.5], deg: 36, down: 46, up: 2 },
    ),
    g: dumbbells(),
    ...SQUAT,
  },
  beltsq: {
    k: squat(
      { a: [16, 104, 34, -20, 30, ...OVER] },
      { x: 24, load: [0, 10, 0], deg: 22, down: 42, up: 3, over: 0 },
    ).map((k) => ({ ...k, l: feet(24, 0, 26, 16), p: [k.p[0], k.p[1] + 16, k.p[2]] })),
    g: [
      ...crate(4, 24, 16, 13, 27),
      ...crate(4, 24, 16, 13, -27),
      hoop(PAD, PELVIS, [0, 5, 0], [0, 1, 0], 17, 2.6),
      rod(METAL, FLOOR, [0, 4, 0], PELVIS, [0, 4, 14], 0.9),
      tube(PLATE, FLOOR, [-6, 8, 0], [6, 8, 0], 8),
      tube(METAL, FLOOR, [-24, 104, 34], [24, 104, 34], 1.7),
      tube(METAL, FLOOR, [24, 104, 34], [24, 0, 40], 2),
      tube(METAL, FLOOR, [-24, 104, 34], [-24, 0, 40], 2),
    ],
    ...SQUAT,
  },
  sissy: {
    k: [
      stand({ a: [19, 104, 34, -10, 30, ...OVER] }),
      {
        p: [0, 64, 9],
        ...lean(-42, -30),
        l: tiptoe(13, 13, 34, { pole: [70, 6] }),
      },
    ],
    g: [
      tube(METAL, FLOOR, [-34, 104, 34], [34, 104, 34], 1.8),
      ...[1, -1].map((s) => tube(METAL, FLOOR, [s * 34, 104, 34], [s * 34, 0, 34], 2.2)),
    ],
    v: 68,
    s: [16, 12],
  },
  wallsit: {
    k: hold(
      sit({ ...lean(0, 0), a: [2, 9, 20, 8, ...AHEAD] }, { top: 39, back: 0, foot: 43, x: 13 }),
    ),
    g: [wall(-17)],
    v: 55,
    s: [16, 16],
  },
  pistol: {
    o: 1,
    k: [
      stand({
        p: [6, 91.8, 0],
        a: [84, 6, 86, 2, 180, 0],
        l: feet(9, 0, 6),
        L: [24, 2, 10, 2, 100, 0],
      }),
      {
        p: [4, 31, -19],
        ...lean(42, 6),
        c: [46, 0, 0],
        a: [96, 6, 98, 2, 180, 0],
        L: [97, 4, 95, 2, 178, 0],
      },
    ],
    v: 62,
    s: [17, 13],
  },
  legpress: { k: [press(81), press(43)], g: pressFrame(), ...PRESS },
  legpress_1: {
    o: 1,
    k: [81, 43].map((gap) => ({ ...press(gap), L: feet(-17, 64, 10) })),
    g: pressFrame(),
    ...PRESS,
  },
  legpress_h: {
    k: [press(81, { d: 8, back: -22 }), press(42, { d: 8, back: -22 })],
    g: pressFrame({ d: 8, back: -22 }),
    ...PRESS,
  },
  hacksquat: {
    k: [hack(63.5), hack(30)],
    f: 1,
    g: [
      pad(PAD, CHEST, [0, 0, -17], [17, 38, 3], 2.6),
      ...yoke,
      pad(METAL, FLOOR, [0, 7, 54], [30, 2, 22], 1.4, -22),
      ...[1, -1].flatMap((s) => [
        tube(METAL, FLOOR, [s * 35, 6, 42], [s * 35, 172, -66], 2.4),
        tube(METAL, FLOOR, [s * 35, 171, -66], [s * 35, 0, -66], 2.4),
        tube(PLATE, CHEST, [s * 38, 6, -21], [s * 47, 6, -21], 18),
      ]),
      tube(METAL, FLOOR, [-35, 171, -66], [35, 171, -66], 2.4),
      tube(METAL, CHEST, [-38, 6, -21], [38, 6, -21], 2),
    ],
    v: 66,
    s: [15, 11],
  },
  pendulum: {
    k: [hack(65, { d: 24 }), hack(30, { d: 40 })],
    f: 1,
    g: [
      pad(PAD, CHEST, [0, 0, -17], [17, 38, 3], 2.6),
      ...yoke,
      pad(METAL, FLOOR, [0, 7, 54], [30, 2, 22], 1.4, -22),
      ...[1, -1].flatMap((s) => [
        rod(METAL, FLOOR, [s * 38, 196, -34], CHEST, [s * 38, 10, -21], 2.2),
        tube(METAL, FLOOR, [s * 38, 196, -34], [s * 38, 0, -70], 2.4),
        tube(METAL, FLOOR, [s * 38, 196, -34], [s * 38, 0, 24], 2.4),
        tube(PLATE, CHEST, [s * 41, 4, -21], [s * 49, 4, -21], 18),
      ]),
      tube(METAL, FLOOR, [-38, 196, -34], [38, 196, -34], 2.4),
      tube(METAL, CHEST, [-41, 4, -21], [41, 4, -21], 2),
    ],
    v: 66,
    s: [15, 11],
  },
  lunges: walking(),
  front_lunge: { o: 1, k: lunge(true), g: dumbbells(), ...LUNGE },
  rev_lunge: { o: 1, k: lunge(false), g: dumbbells(), ...LUNGE },
  bb_lunge: { o: 1, k: lunge(true, { a: onBack }), f: 1, g: barbell(CHEST, 20, REAR), ...LUNGE },
  smith_lunge: {
    o: 1,
    k: [split({ a: onBack }, 84), split({ a: onBack }, 50)],
    f: 1,
    g: [...rails(-1, 58), ...barbell(CHEST, 20, REAR)],
    ...LUNGE,
  },
  bss: {
    o: 1,
    k: [87, 50].map((y, i) => ({
      ...stand({ a: sides }),
      p: [0, y, i ? -6 : 2],
      ...lean(i ? 20 : 8, 6),
      l: front(10, 24),
      L: [-10, 50.5, -58, 40, 3, -60, 0],
    })),
    g: [...crate(-68, 15, 44, 34), ...dumbbells()],
    ...LUNGE,
  },
  side_lunge: {
    o: 1,
    k: [
      stand({ a: [5.5, 21, 17, 20, 32, ...THUMBS_UP], l: feet(12, 0, 8) }, 12),
      {
        p: [26, 80, -5],
        ...lean(16, 6),
        l: feet(52, 0, 10, 14),
        L: feet(-12, 0, 6),
      },
      // La jambe qui reste sur place se tend, le pied à plat.
      {
        p: [62, 52, -19],
        ...lean(34, 12),
        l: feet(80, 0, 12),
        L: feet(-12, 0, 6),
      },
    ],
    f: 1,
    g: upright(CHEST, [0, 12, 19]),
    v: 22,
    s: [9, 7],
  },
  stepup: {
    o: 1,
    k: [
      stand({
        p: [0, 88, -16],
        ...lean(18, 8),
        a: sides,
        l: feet(10, 22, 4, 40),
        L: feet(-10, -22, 4),
      }),
      { p: [2, 104, 0], ...lean(20, 8), L: tiptoe(-10, -11, 40, { y: 8, out: 4 }) },
      { p: [3, 124, 14], ...lean(12, 5), L: [-10, 60, -14, 80, 4, 66, 4] },
      { p: [3, 132, 20], ...lean(4, 2), L: feet(-10, 18, 4, 40) },
    ],
    g: [...crate(24, 20, 40, 30), ...dumbbells()],
    v: 62,
    s: [8, 8],
  },
  legext: {
    k: [-8, 84].map((b) => seated([90, 5, b, 5, b + 90, 5])),
    g: [...seat(8, { top: 50 }), ...handles(50), ...rollers(1, [24, 44, 41])],
    ...MACHINE,
  },
  legcurl_seat: {
    k: [72, -12].map((b) => seated([88, 5, b, 5, b + 92, 5])),
    g: [
      ...seat(8, { top: 50 }),
      ...handles(50),
      ...rollers(-1, [24, 44, 41]),
      tube(PAD, FLOOR, [-24, 71, 30], [24, 71, 30], 4.6),
    ],
    ...MACHINE,
  },
  legcurl: prone([-88, -196]),
  legcurl_lie: prone([-88, -196]),
  legcurl_stand: {
    o: 1,
    k: [2, -98].map((b, i) => ({
      ...stand({ a: [20, 112, 36, -40, 30, ...AHEAD] }),
      p: [-5, 92, 0],
      ...lean(16, 6),
      l: [i ? -6 : -2, 5, b, 5, b + 94, 5],
      L: feet(-10, 0, 6),
    })),
    g: [
      pad(PAD, FLOOR, [0, 116, 34], [16, 12, 3], 2.4, 16),
      pad(PAD, FLOOR, [9, 62, 15], [8, 9, 3], 2.4),
      tube(METAL, FLOOR, [0, 62, 40], [9, 62, 17], 1.7),
      tube(METAL, FLOOR, [0, 0, 40], [0, 126, 40], 3.4),
      plate(20, 22, 34),
      ...[1, -1].map((s) => tube(METAL, FLOOR, [s * 20, 112, 31], [s * 20, 112, 44], 1.7)),
      tube(METAL, FLOOR, [-20, 112, 42], [20, 112, 42], 1.7),
      tube(PAD, LFOOT, [-7, 6, -7.6], [7, 6, -7.6], 4.2),
      rod(METAL, FLOOR, [20, 51, 4], LFOOT, [9, 6, -7.6], 1.8),
      tube(METAL, FLOOR, [4, 51, 40], [20, 51, 4], 2),
    ],
    v: 118,
    s: [11, 15],
  },
  calfraise: {
    k: calf({ a: [15, 33, 13, 40, 40, ...AHEAD] }),
    f: 1,
    g: [
      ...step,
      pad(PAD, CHEST, [14, 35.4, 0], [6, 3.2, 12], 2.6),
      pad(PAD, CHEST, [-14, 35.4, 0], [6, 3.2, 12], 2.6),
      tube(METAL, CHEST, [-15, 37, 12], [15, 37, 12], 2),
      tube(METAL, FLOOR, [0, 0, 44], [0, 168, 44], 3.4),
      rod(METAL, FLOOR, [0, 128, 44], CHEST, [0, 37, 12], 2.2),
      pad(METAL, FLOOR, [0, 2, 40], [20, 2, 16], 1),
    ],
    ...CALF,
  },
  calf_smith: { k: calf({ a: onBack }), f: 1, g: [...step, ...rails(0, 58), ...rearBar], ...CALF },
  calf_db: {
    k: calf({ a: [27, 112, 36, -60, 20, ...THUMBS_UP], A: [2, 9, 4, 8, ...AHEAD] }),
    g: [
      ...step,
      ...dumbbell(RIGHT),
      tube(METAL, FLOOR, [27, 0, 36], [27, 134, 36], 1.9),
      pad(METAL, FLOOR, [27, 1.5, 36], [12, 1.5, 12], 1),
    ],
    ...CALF,
  },
  seatedcalf: {
    k: [104, 62].map((t) => {
      const foot = tiptoe(12, 44, t, { y: 9, out: 4, pole: [100, 4] });
      // Genou au-dessus de la cheville : la cuisse suit la montée du talon.
      return sit({ ...lean(4, 2), a: [13, 72, 36, -30, 40, ...AHEAD], l: foot }, { top: 42 });
    }),
    g: [
      ...crate(-2, 17, 42, 17),
      pad(PLATE, FLOOR, [0, 4.5, 48], [24, 4.5, 9], 1.6),
      pad(PAD, LTHIGH, [0, -36, 10.5], [7.5, 7, 3], 2.4),
      pad(PAD, RTHIGH, [0, -36, 10.5], [7.5, 7, 3], 2.4),
      rod(METAL, FLOOR, [0, 40, 78], LTHIGH, [-9, -36, 13], 2),
      tube(METAL, FLOOR, [0, 2, 30], [0, 2, 78], 2.4),
      tube(METAL, FLOOR, [0, 2, 78], [0, 40, 78], 2.4),
    ],
    v: 62,
    s: [9, 12],
  },
  // Presse horizontale : le plateau est fixe, c'est le siège qui recule.
  calf_press: {
    k: [-14, 34].map((t) => press(80 + push(t), { d: 8, back: -22, tilt: t, slide: push(t) })),
    g: [
      pad(PAD, PELVIS, [0, 30, -17.4], [17, 34, 3.2], 2.6),
      pad(PAD, PELVIS, [0, -13.5, 2], [17, 3.4, 15], 2.4, 20),
      pad(METAL, FLOOR, [0, 51, 92.2], [30, 24, 1.8], 1.4, 8),
      tube(METAL, FLOOR, [0, 3, 96], [0, 50, 92], 3),
      ...[1, -1].map((s) => tube(METAL, FLOOR, [s * 14, 14, -40], [s * 14, 14, 92], 2.2)),
      ...[-36, 92].flatMap((z) => [
        tube(METAL, FLOOR, [-18, 3, z], [18, 3, z], 2.4),
        ...[1, -1].map((s) => tube(METAL, FLOOR, [s * 14, 3, z], [s * 14, 14, z], 2)),
      ]),
    ],
    v: 74,
    s: [9, 12],
  },
  tibialis: {
    k: [90, 122].map((t) => ({
      ...stand({ a: [4, 9, 8, 6, ...AHEAD] }),
      p: [0, 87.4, -26],
      ...lean(-2, 4),
      l: onHeel(11, 0, t, { out: 6 }),
    })),
    g: [wall(-42, { top: 184, wide: 40 })],
    w: [[20], []],
    v: 62,
    s: [8, 10],
  },
  abductor: {
    k: [6, 32].map((b) => seated([88, b, 0, 3, 90, b], 28)),
    g: [
      ...seat(10, { top: 50 }),
      ...handles(50, 28),
      pad(PAD, LTHIGH, [11, -34, 0], [2.8, 8, 7], 2.4),
      pad(PAD, RTHIGH, [-11, -34, 0], [2.8, 8, 7], 2.4),
      rod(METAL, FLOOR, [10, 46, 6], LTHIGH, [15, -34, 0], 1.8),
      rod(METAL, FLOOR, [-10, 46, 6], RTHIGH, [-15, -34, 0], 1.8),
    ],
    s: [10, 13],
    v: 58,
    u: 22,
  },
  adductor: {
    k: [34, 7].map((b) => seated([88, b, 0, 3, 90, b], 28)),
    g: [
      ...seat(10, { top: 50 }),
      ...handles(50, 28),
      pad(PAD, LTHIGH, [-8, -35, 0], [2.4, 8, 7], 2.2),
      pad(PAD, RTHIGH, [8, -35, 0], [2.4, 8, 7], 2.2),
      rod(METAL, FLOOR, [4, 40, 8], LTHIGH, [-9, -35, -7], 1.8),
      rod(METAL, FLOOR, [-4, 40, 8], RTHIGH, [9, -35, -7], 1.8),
    ],
    v: 24,
    s: [10, 13],
  },
  hip_abd_cable: {
    o: 1,
    k: [2, 34].map((b, i) => ({
      ...stand({ a: [10, 12, 30, 0, ...AHEAD], A: [-44, 108, 8, -60, 30, ...AHEAD] }),
      p: [-6, 92, 0],
      r: [0, 0, i ? -3 : 0],
      l: [0, b, 0, b, 90, b * 0.5],
      L: feet(-11, 0, 6),
    })),
    g: [
      ...tower(9, 30, -62),
      tube(METAL, FLOOR, [-44, 108, -3], [-44, 108, 22], 1.7),
      tube(METAL, FLOOR, [-44, 108, 21], [-62, 108, 34], 1.7),
      tube(PAD, LFOOT, [0, 1, -1], [0, 6, -1], 5.6),
      ...cable([-62, 9, 30], LFOOT, [-3, 3, 5]),
    ],
    s: [11, 14],
    v: 200,
  },
  glute_kick: {
    o: 1,
    k: [
      [52, -38],
      [-26, -58],
    ].map(([a, b]) => ({
      ...stand({ a: [19, 104, 52, -30, 30, ...THUMBS_UP] }),
      p: [0, 90, -4],
      ...lean(38, 14),
      l: [a, 3, b, 3, b + 90, 3],
      L: feet(-10, 0, 6),
    })),
    g: [
      pad(PAD, FLOOR, [0, 112, 36], [16, 16, 3], 2.4, 38),
      tube(METAL, FLOOR, [0, 0, 54], [0, 106, 44], 3.2),
      plate(26, 22, 38),
      ...[1, -1].map((s) => tube(METAL, FLOOR, [s * 19, 98, 52], [s * 19, 116, 52], 1.7)),
      tube(METAL, FLOOR, [-19, 100, 52], [19, 100, 52], 1.7),
      pad(METAL, LFOOT, [0, -10.2, 4], [9, 1.6, 13], 1.2),
      rod(METAL, FLOOR, [22, 88, 30], LFOOT, [6, -11, 0], 2),
      tube(METAL, FLOOR, [0, 88, 48], [22, 88, 30], 2),
    ],
    s: [11, 14],
    v: 128,
  },
  cable_glute: {
    o: 1,
    k: [
      [18, 4],
      [-32, -40],
    ].map(([a, b], i) => ({
      ...stand({ a: [18, 112, 40, -30, 30, ...THUMBS_UP] }),
      p: [0, 91.6, -4],
      ...lean(i ? 30 : 22, 10),
      l: [a, 3, b, 3, b + 90, 3],
      L: feet(-10, 0, 6),
    })),
    g: [
      ...tower(12, 58),
      tube(METAL, FLOOR, [18, 104, 40], [18, 122, 40], 1.7),
      tube(METAL, FLOOR, [-18, 104, 40], [-18, 122, 40], 1.7),
      tube(METAL, FLOOR, [-18, 113, 42], [18, 113, 42], 1.7),
      tube(METAL, FLOOR, [0, 113, 42], [0, 113, 60], 2),
      tube(PAD, LFOOT, [0, 1, -1], [0, 6, -1], 5.6),
      ...cable([0, 12, 58], LFOOT, [0, 3, 5]),
    ],
    s: [11, 14],
    v: 128,
  },
};
