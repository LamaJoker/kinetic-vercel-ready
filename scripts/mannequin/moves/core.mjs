/** Abdominaux, gainage et rotations du buste. */
import {
  AHEAD,
  CHEST,
  FLOOR,
  HANDS,
  LEFT,
  METAL,
  OVER,
  PAD,
  PLATE,
  RIGHT,
  THUMBS_UP,
  board,
  chestAt,
  declined,
  dipBars,
  dumbbell,
  feet,
  flat,
  headPoint,
  highBar,
  hangFrom,
  hold,
  kneel,
  lean,
  onKnees,
  onLegs,
  pad,
  rod,
  seat,
  sit,
  stand,
  tower,
  tube,
} from '../kit.mjs';

const D = Math.PI / 180;
const FACING = [-90, 0];
const FLOORED = { v: 68, u: 14 };
/** Mains aux tempes, coudes ouverts. */
const temples = (key, pole = [180, 80]) => ({
  ...key,
  a: [...headPoint(key, [9.5, 3, -3]).map((v) => +v.toFixed(2)), ...pole, 180, 0],
});
/** Allongé sur le dos, genoux pliés, pieds à plat. */
export const supine = (deg, { hips = -90, head = deg + 14, x = 12, z = 44, y = 12.5 } = {}) => ({
  p: [0, y, 0],
  r: [0, hips, 0],
  c: [deg, 0, 0],
  h: [head, 0],
  l: feet(x, z, 8),
});
const BAR = 226;
/** Suspendu bras tendus : bassin à `hips`, buste à `deg`, bras inclinés de `arms` vers l'avant. */
const hanging = (hips, deg, arms, legs) =>
  hangFrom(
    {
      ...stand(),
      ...{ r: [0, hips, 0], c: [deg, 0, 0], h: [deg * 0.4, 0] },
      ...{ a: [24, BAR, 0, 10, 50, ...OVER], l: legs },
    },
    arms,
  );
const STILL = { s: [16, 16] };

/** Drapeau : le corps pivote sur le haut du dos, qui s'arrondit ; la tête reste sur le banc. */
const flag = (deg, head) => {
  const up = deg - 90;
  const key = {
    ...stand(),
    ...lean(-90 - up * 0.72, head, -90 - up * 0.95),
    l: [deg, 2, deg, 1, deg + 30, 2],
  };
  return {
    ...chestAt(key, [0, 25, -12], [0, 45.6 + up * 0.03, -38]),
    a: [12, 40, -80, 180, 30, ...THUMBS_UP],
  };
};
/** Assis en appui sur le bassin, buste incliné, pieds levés. */
const boat = (twist) => ({
  p: [0, 14, 0],
  r: [0, -40, 0],
  c: [-32, 0, twist],
  h: [-8, twist * 0.3],
  a: [5, 6, 30, 0, 50, 180, 0],
  l: [112, 6, 74, 2, 150, 4],
});
/** Quatre pattes. */
export const fours = {
  p: onKnees(0),
  r: [0, 82, 0],
  c: [84, 0, 0],
  h: [76, 0],
  a: [18, 3.2, 53, -90, 10, 90, 4],
  l: kneel(9),
};

/** Gainage bras tendus, épaules au-dessus des mains, bassin remonté à `hips` cm. */
const pike = (hips) => {
  const deg = 90 - Math.asin((57 - hips) / 52.5) / D;
  return chestAt(
    { ...board(57), p: [0, hips, 0], ...lean(deg, deg - 12) },
    [0, 27.5, -1.5],
    [null, null, 38],
  );
};

/** Colonne à poulie sur sa gauche. */
const sideTower = (y, x, z = 14) => [
  pad(METAL, FLOOR, [x, 108, z], [3.4, 108, 3.4], 1),
  pad(METAL, FLOOR, [x, 2, z], [9, 2, 22], 1),
  tube(PLATE, FLOOR, [x - 6, y, z - 1.4], [x - 6, y, z + 1.4], 5),
];
export const CORE = {
  plank: {
    k: hold({ ...board(34.6), a: [2, -4, 90, -16, ...THUMBS_UP] }),
    ...FLOORED,
    ...STILL,
  },
  sideplan: {
    k: hold({
      p: [0, 36.6, 0],
      r: [0, 0, -74],
      c: [0, -74, 0],
      h: [0, 0],
      a: [180, 4, 180, 2, ...OVER],
      A: [2, 0, 88, 0, ...THUMBS_UP],
      l: [0, 75, 0, 77, 90, 10],
      L: [0, -75, 0, -77, 90, 10],
    }),
    v: 14,
    u: 12,
    ...STILL,
  },
  hollow: {
    k: hold({
      ...supine(-66, { hips: -94, head: -52 }),
      a: [238, 4, 244, 2, ...FACING],
      l: [104, 2, 106, 1, 140, 2],
    }),
    ...FLOORED,
    ...STILL,
    v: 50,
    u: 16,
  },
  superman: {
    k: [
      [88, 90, 90, -90],
      [64, 74, 112, -106],
    ].map(([c, h, a, l]) => ({
      p: [0, 13, 0],
      r: [0, 90, 0],
      c: [c, 0, 0],
      h: [h, 0],
      a: [a, 6, a + 2, 2, ...OVER],
      l: [l, 5, l, 4, l + 24, 4],
    })),
    m: 1,
    ...FLOORED,
    s: [10, 12],
    v: 68,
    u: 30,
  },
  birddog: {
    k: [
      { ...fours, A: [-18, 3.2, 53, -90, 10, 90, 4], L: [-9, ...kneel(9).slice(1)] },
      {
        ...fours,
        p: [0, 47.7, -1],
        a: [18, 62, 106, -90, 10, 92, 0],
        A: [-18, 3.2, 53, -90, 10, 90, 4],
        L: [-9, 57, -83, 0, 0, -20, 0],
      },
    ],
    c: 2,
    m: 2,
    ...FLOORED,
    s: [11, 11],
  },
  deadbug: {
    k: [
      {
        a: [180, 0, 180, 0],
        A: [180, 0, 180, 0],
        l: [176, 4, 92, 3, 180, 4],
        L: [176, 4, 92, 3, 180, 4],
      },
      {
        a: [256, 4, 260, 2],
        A: [180, 0, 180, 0],
        l: [176, 4, 92, 3, 180, 4],
        L: [102, 4, 98, 3, 166, 4],
      },
    ].map((k) => ({
      ...supine(-90, { head: -88 }),
      ...k,
      a: [...k.a, ...FACING],
      A: [...k.A, ...FACING],
    })),
    c: 2,
    ...FLOORED,
    s: [11, 11],
  },
  crunch_bw: {
    k: [temples(supine(-89, { head: -80 })), temples(supine(-54, { head: -26 }))],
    ...FLOORED,
    s: [10, 12],
  },
  situp: {
    k: [
      supine(-89, { head: -80 }),
      supine(-50, { hips: -66, head: -26 }),
      supine(4, { hips: -14, head: 12 }),
    ].map((k) => temples(k)),
    ...FLOORED,
    s: [7, 8],
  },
  crunch_bike: {
    k: [
      temples({
        ...supine(-58, { head: -34 }),
        c: [-58, 0, -30],
        l: [108, 4, 104, 2, 146, 4],
        L: [150, 4, 44, 2, 130, 4],
      }),
      temples({
        ...supine(-58, { head: -34 }),
        l: [128, 4, 76, 2, 140, 4],
        L: [132, 4, 70, 2, 140, 4],
      }),
    ],
    c: 2,
    ...FLOORED,
    s: [6, 6],
  },
  crunch_rev: {
    k: [
      { ...supine(-90, { head: -86 }), l: [172, 5, 76, 3, 170, 4] },
      {
        ...supine(-92, { hips: -132, head: -86 }),
        l: [226, 5, 130, 3, 220, 4],
        p: [0, 26, -5],
      },
    ].map((k) => ({ ...k, a: [24, 4, -1, 180, 60, 90, 4] })),
    m: 2,
    ...FLOORED,
    s: [10, 13],
  },
  legraise: {
    k: [
      { ...supine(-90, { head: -86 }), l: [98, 2, 98, 1, 136, 2] },
      { ...supine(-90, { hips: -98, head: -86, y: 14.6 }), l: [176, 2, 178, 1, 214, 2] },
    ].map((k) => ({ ...k, a: [21, 4, 0, 180, 60, 90, 4] })),
    m: 2,
    ...FLOORED,
    s: [12, 15],
  },
  crunch_dec: {
    k: [-108, -66].map((c) =>
      temples({
        p: [0, 67.4, 13.2],
        r: [0, -106, 0],
        c: [c, 0, 0],
        h: [c + 20, 0],
        l: [13, 40, 62, 150, 8, 60, 6],
      }),
    ),
    g: declined(),
    v: 62,
    u: 14,
    s: [10, 13],
  },
  dragon_flag: { k: [flag(152, -70), flag(106, -92)], g: flat(), v: 74, s: [15, 13] },
  ghd: {
    k: [
      [-118, -110],
      [-28, -14],
    ].map(([c, h]) => ({
      p: [0, 100, -4],
      r: [0, c < -100 ? -96 : -52, 0],
      c: [c, 0, 0],
      h: [h, 0],
      a: c < -100 ? [214, 10, 216, 6, ...FACING] : [74, 6, 80, 2, 180, 0],
      l: [10, 97, 78, 180, 8, 166, 6],
    })),
    m: 1,
    g: [
      pad(PAD, FLOOR, [0, 81, 16], [17, 7, 11], 6),
      tube(METAL, FLOOR, [0, 0, 14], [0, 76, 14], 3),
      tube(METAL, FLOOR, [0, 74, 14], [0, 84, 82], 2.4),
      tube(METAL, FLOOR, [0, 0, 82], [0, 108, 82], 2.6),
      tube(PAD, FLOOR, [-18, 106, 73], [18, 106, 73], 4.4),
      tube(PAD, FLOOR, [-18, 85, 76], [18, 85, 76], 4.4),
      ...[14, 82].map((z) => pad(METAL, FLOOR, [0, 2, z], [24, 2, 3], 1)),
      tube(METAL, FLOOR, [0, 2, 14], [0, 2, 82], 2.4),
    ],
    v: 64,
    s: [14, 13],
  },
  crunch: {
    k: [
      [30, 34, 24],
      [30, 96, 92],
    ].map(([r, c, h]) => {
      const key = {
        p: [0, 45, -10],
        r: [0, r, 0],
        c: [c, 0, 0],
        h: [h, 0],
        l: kneel(10),
      };
      return {
        ...key,
        a: [...headPoint(key, [9, 2, 11]).map((v) => +v.toFixed(2)), 60, 24, 180, 0],
      };
    }),
    g: [
      ...tower(206, 86),
      rod(METAL, FLOOR, [0, 206, 84], LEFT, [0, 0, 0]),
      rod(METAL, FLOOR, [0, 206, 84], RIGHT, [0, 0, 0]),
      tube(PAD, LEFT, [0, 0, -5], [0, 0, 8], 1.8),
      tube(PAD, RIGHT, [0, 0, -5], [0, 0, 8], 1.8),
    ],
    v: 66,
    s: [11, 13],
  },
  crunch_mach: {
    k: [
      [-6, -2],
      [46, 54],
    ].map(([c, h]) => {
      const key = { ...sit({}, { top: 46, back: 6, foot: 38 }), c: [c, 0, 0], h: [h, 0] };
      return {
        ...key,
        a: [...headPoint(key, [19, 0, 11]).map((v) => +v.toFixed(2)), 60, 30, 180, 0],
      };
    }),
    g: [
      ...seat(6, { top: 46, long: 24 }),
      ...[1, -1].map((s) =>
        rod(METAL, FLOOR, [s * 30, 136, -30], s > 0 ? LEFT : RIGHT, [0, 0, 7], 2),
      ),
      ...[1, -1].map((s) => tube(METAL, FLOOR, [s * 30, 0, -30], [s * 30, 136, -30], 2.6)),
      tube(METAL, FLOOR, [-30, 136, -30], [30, 136, -30], 2.4),
      tube(METAL, FLOOR, [-30, 3, -30], [30, 3, -30], 2.4),
      tube(METAL, LEFT, [0, 0, -7], [0, 0, 7], 1.7),
      tube(METAL, RIGHT, [0, 0, -7], [0, 0, 7], 1.7),
    ],
    v: 62,
    s: [10, 13],
  },
  hangingLeg: {
    k: [hanging(0, -2, 0, [6, 3, 0, 2, 40, 3]), hanging(-34, -14, 9, [104, 3, 98, 2, 130, 3])],
    g: highBar(BAR),
    v: 58,
    s: [12, 15],
  },
  ttb: {
    k: [
      hanging(0, -2, 0, [6, 3, 0, 2, 40, 3]),
      hanging(-60, -30, 20, [120, 3, 112, 2, 146, 3]),
      hanging(-104, -58, 33, [166, 5, 160, 3, 186, 3]),
    ],
    g: highBar(BAR),
    v: 74,
    s: [12, 14],
  },
  kneeraise: {
    k: [
      [6, -4, 0],
      [112, 22, -20],
    ].map(([t, s, r]) => ({
      p: [0, 116, 0],
      ...lean(0, 2),
      r: [0, r, 0],
      a: [6, 14, 90, 0, ...THUMBS_UP],
      l: [t, 4, s, 3, s + 70, 4],
    })),
    g: [
      pad(PAD, FLOOR, [0, 142, -17], [15, 26, 3.2], 2.6),
      tube(METAL, FLOOR, [0, 0, -24], [0, 150, -24], 3.2),
      pad(METAL, FLOOR, [0, 2, -14], [30, 2, 30], 1),
      ...[1, -1].flatMap((s) => [
        pad(PAD, FLOOR, [s * 27, 134, 12], [5.5, 3, 19], 2.4),
        tube(METAL, FLOOR, [s * 27, 129, -20], [s * 27, 129, 34], 2.2),
        tube(METAL, FLOOR, [s * 27, 129, -20], [0, 129, -24], 2.2),
        tube(METAL, FLOOR, [s * 27, 129, 34], [s * 27, 150, 34], 1.7),
        tube(METAL, FLOOR, [s * 27, 0, -14], [s * 27, 129, -14], 2.4),
      ]),
    ],
    s: [11, 14],
    v: 32,
  },
  l_sit: {
    k: hold({
      ...chestAt({ ...stand(), ...lean(6, 2) }, [0, 27.5, -1.5], [0, 119, -2]),
      a: [25, 58, 4, -90, 14, ...AHEAD],
      l: [92, 2, 91, 1, 128, 2],
    }),
    g: dipBars(56, 25, 20),
    v: 58,
    ...STILL,
  },
  abwheel: {
    k: [
      [-5, 52, 68, 58, 44],
      [24, 63, 76, 67, 92],
      [53, 74, 84, 76, 140],
    ].map(([knees, r, c, h, z]) => ({
      ...{ p: onKnees(knees), r: [0, r, 0], c: [c, 0, 0], h: [h, 0], l: kneel(9) },
      a: [9, 9.5, z, 100, 40, ...OVER],
    })),
    g: [
      tube(PLATE, HANDS, [-3, 0, 0], [3, 0, 0], 9),
      tube(METAL, HANDS, [-15, 0, 0], [15, 0, 0], 1.6),
      pad(PAD, FLOOR, [0, 1.2, -14], [20, 1.2, 34], 1),
    ],
    v: 72,
    s: [14, 14],
  },
  mountain: {
    k: [
      { ...pike(47), l: [9, 16, -17, 94, 6, 40, 4], L: [-9, 16, -90, 0, 0, 4, 0] },
      { ...pike(53), l: [9, 24, -52, 70, 6, 14, 4], L: [-9, 24, -52, 70, 6, 14, 4] },
    ].map((k) => ({ ...k, a: [20, 3.2, 40.5, -84, 40, 90, 4] })),
    c: 2,
    m: 2,
    v: 66,
    u: 12,
    s: [2.6, 2.6],
  },
  rustwist: {
    k: [boat(44), boat(-44)],
    c: 1,
    f: 1,
    v: 38,
    u: 14,
    s: [9, 9],
  },
  twist_mach: {
    k: [-38, 38].map((t) => ({
      ...sit({}, { top: 50, back: 0, foot: 30 }),
      ...lean(0, 0),
      c: [0, 0, t],
      a: [24, 14, 20, -30, 50, ...THUMBS_UP],
    })),
    f: 1,
    g: [
      pad(PAD, FLOOR, [0, 46.6, 0], [17, 3.4, 17], 2.6),
      pad(METAL, FLOOR, [0, 22, 0], [4, 22, 4], 1),
      pad(METAL, FLOOR, [0, 2, 0], [24, 2, 24], 1),
      pad(PAD, FLOOR, [21, 58, 26], [3, 8, 10], 2.4),
      pad(PAD, FLOOR, [-21, 58, 26], [3, 8, 10], 2.4),
      pad(PAD, CHEST, [0, 10, -17], [15, 18, 3], 2.6),
      ...[1, -1].flatMap((s) => [
        tube(PAD, CHEST, [s * 24, 4, 20], [s * 24, 26, 20], 2.6),
        tube(METAL, CHEST, [s * 24, 26, 20], [s * 26, 44, 14], 1.8),
        tube(METAL, CHEST, [s * 26, 44, 14], [s * 19, 44, -22], 1.8),
      ]),
      tube(METAL, CHEST, [-19, 44, -22], [19, 44, -22], 2),
      tube(METAL, CHEST, [0, 44, -22], [0, 26, -20], 2),
      tube(METAL, FLOOR, [0, 2, -24], [0, 112, -24], 3),
    ],
    v: 30,
    s: [12, 12],
  },
  side_bend: {
    o: 2,
    k: [-7, 27].map((roll) => ({
      ...stand(
        {
          a: [0, roll > 0 ? 3 : 10, 0, roll > 0 ? 3 : 8, ...AHEAD],
          A: [30, 62, -150, -34, 180, 0],
        },
        15,
      ),
      r: [0, 0, roll * 0.16],
      c: [0, roll, 0],
    })),
    g: dumbbell(LEFT, 7),
    v: 16,
    s: [11, 12],
  },
  woodchop: {
    k: [
      {
        c: [2, 6, 40],
        r: [16, 2, 0],
        a: [40, 178, 30, 60, 30, ...THUMBS_UP],
        A: [34, 172, 34, 60, 30, ...THUMBS_UP],
      },
      {
        c: [24, -8, -38],
        r: [-20, 12, 0],
        a: [-20, 86, 34, 60, 30, ...THUMBS_UP],
        A: [-28, 81, 30, 60, 30, ...THUMBS_UP],
      },
    ].map((k, i) => ({
      ...onLegs(
        { ...stand(), p: [i ? -4 : 4, 90, 0], l: feet(22, 0, 14), L: feet(-22, 0, 14) },
        i ? 7 : 1.5,
      ),
      ...k,
      h: [i ? 16 : -4, i ? -14 : 14],
    })),
    g: [
      ...sideTower(202, 96),
      rod(METAL, FLOOR, [90, 202, 14], HANDS, [0, 0, 0]),
      tube(METAL, HANDS, [-4, -4, 0], [4, 4, 0], 1.7),
    ],
    v: 14,
    s: [10, 13],
  },
  pallof: {
    k: [
      [6, 124, 16],
      [4, 126, 58],
    ].map(([x, y, z]) => ({
      ...onLegs({ ...stand(), p: [0, 90, 0], l: feet(16, 0, 10) }, 2.4),
      a: [x, y, z, 0, 40, ...THUMBS_UP],
    })),
    g: [
      ...sideTower(124, 96, 26),
      rod(METAL, FLOOR, [90, 124, 26], HANDS, [0, 0, 2]),
      tube(METAL, HANDS, [0, -7, 0], [0, 7, 0], 1.7),
    ],
    v: 30,
    s: [11, 13],
  },
};
