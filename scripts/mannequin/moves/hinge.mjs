/** Soulevés de terre, charnières de hanche et extensions du dos. */
import {
  AHEAD,
  CHEST,
  FLOOR,
  HANDS,
  LEFT,
  METAL,
  OVER,
  PAD,
  PELVIS,
  PLATE,
  RIGHT,
  barbell,
  bench,
  cable,
  chestAt,
  dumbbells,
  feet,
  hang,
  hinge,
  kettlebell,
  lean,
  onLegs,
  pad,
  pelvisPoint,
  plate,
  rod,
  stand,
  tower,
  tube,
} from '../kit.mjs';

const up = (o, opts = {}) => hinge(o, 1, { over: 11, slack: 0.4, ...opts });
/** Debout, la charge contre le haut des cuisses : bras légèrement en avant. */
const lock = (o, opts = {}) => {
  const [, b, , c, ...thumb] = o.a;
  return up({ ...o, a: [13, b, 13, c, ...thumb] }, { over: -3, ...opts });
};
/** Bras croisés sur la poitrine, dans le repère du buste (`f: 1`) : la main gauche au-dessus. */
const CROSSED = { a: [-8, 19, 16, 40, 20, 180, 0], A: [8, 7, 15, 40, 20, 180, 0] };
const PULL = { v: 124, s: [8, 7] };
const LOWER = { v: 116, s: [16, 12] };
const plates = barbell(HANDS, 22.5);

/** Départ du sol, barre au genou, debout. */
const deadlift = (o, { deg = 60, x = 13, out = 10, over = 7, y = 22.5, step = 0 } = {}) => {
  const from = { x, out, step };
  return [
    hinge(o, deg, { ...from, over, y: y + step }),
    hinge(o, deg - 9, { ...from, over: over + 2, y: 48 + step }),
    lock(o, from),
  ];
};
/** Mains sur une barre fixée au bassin. */
const onHips = (key, x, y = 8.5, z = 13.2) => {
  const [px, py, pz] = pelvisPoint(key, [x, y, z]);
  return { ...key, a: [px, py, pz, -70, 30, ...OVER] };
};
/** Hip thrust : les omoplates pivotent sur le bord du banc. */
const thrust = (hands) =>
  [-46, -91].map((d) => {
    const key = {
      ...stand(),
      ...lean(d, d === -91 ? -62 : -34),
      l: feet(17, 42, 14),
    };
    return hands(chestAt(key, [0, 20, -13], [0, 41, -43]));
  });
const THRUST = { v: 68, s: [9, 12] };

/** Kettlebell : balancier entre les jambes puis devant. */
const swing = [
  { ...hinge({ a: [-34, -13, -30, -16, ...OVER] }, 62, { x: 25, out: 30, over: -6, slack: 9 }) },
  { ...hinge({ a: [30, -10, 34, -10, ...OVER] }, 20, { x: 25, out: 30, over: 4, slack: 3 }) },
  { ...up({ a: [84, -10, 86, -10, ...OVER] }, { x: 25, out: 30, over: -2 }), ...lean(-3, 2) },
];

export const HINGE = {
  dl: { k: deadlift({ a: hang(25) }), g: plates, ...PULL },
  def_dl: {
    k: deadlift({ a: hang(26) }, { deg: 67, y: 14.5, step: 8, over: 8.5 }),
    g: [pad(PLATE, FLOOR, [0, 4, 3], [30, 4, 18], 1.4), ...plates],
    ...PULL,
  },
  sumo: {
    k: deadlift({ a: hang(14) }, { deg: 47, x: 40, out: 50, over: 6.5 }),
    g: plates,
    ...PULL,
    v: 140,
  },
  rack_pull: {
    k: [hinge({ a: hang(25) }, 50, { over: 9.5, y: 50 }), lock({ a: hang(25) })],
    g: [
      ...[1, -1].flatMap((s) => [
        tube(METAL, FLOOR, [s * 44, 46.6, -16], [s * 44, 46.6, 30], 2),
        tube(METAL, FLOOR, [s * 44, 0, 30], [s * 44, 176, 30], 2.4),
        tube(METAL, FLOOR, [s * 44, 0, -16], [s * 44, 48, -16], 2.4),
      ]),
      tube(METAL, FLOOR, [-44, 175, 30], [44, 175, 30], 2.4),
      ...plates,
    ],
    ...PULL,
  },
  rdl: {
    k: [lock({ a: hang(24) }), hinge({ a: hang(24, OVER, -3) }, 70, { over: 10, slack: 3 })],
    g: plates,
    ...LOWER,
  },
  sldl: {
    k: [lock({ a: hang(24) }), hinge({ a: hang(24) }, 86, { over: 12, slack: 0.5 })],
    g: barbell(HANDS, 19),
    ...LOWER,
  },
  db_rdl: {
    k: [lock({ a: hang(19) }), hinge({ a: hang(20, OVER, -3) }, 70, { over: 13, slack: 3 })],
    g: dumbbells(),
    ...LOWER,
  },
  slrdl: {
    o: 1,
    k: [
      stand({ p: [5, 91.4, 0], l: feet(9, 0, 4), L: [-4, 4, -8, 4, 86, 4], a: hang(25, AHEAD) }),
      {
        p: [6, 86, -9],
        ...lean(80, 52),
        r: [0, 82, 0],
        L: [-94, 4, -90, 4, 0, 4],
        a: hang(20, AHEAD),
      },
    ],
    g: dumbbells(),
    ...LOWER,
  },
  trap_dl: {
    k: deadlift({ a: hang(31, AHEAD) }, { deg: 44, over: 2, y: 25, x: 14 }).map((k, i) => ({
      ...k,
      p: [0, k.p[1], k.p[2] - (i === 2 ? 9 : 2)],
    })),
    g: [
      ...[1, -1].flatMap((s) => [
        tube(METAL, HANDS, [s * 31, 0, -26], [s * 31, 0, 26], 1.6),
        tube(METAL, HANDS, [s * 31, 0, 26], [s * 14, 0, 44], 1.6),
        tube(METAL, HANDS, [s * 31, 0, -26], [s * 14, 0, -44], 1.6),
        tube(METAL, HANDS, [s * 31, 0, 0], [s * 72, 0, 0], 2.4),
        tube(PLATE, HANDS, [s * 48, 0, 0], [s * 53, 0, 0], 22.5),
        tube(PLATE, HANDS, [s * 53.4, 0, 0], [s * 58, 0, 0], 20),
      ]),
      tube(METAL, HANDS, [-14, 0, 44], [14, 0, 44], 1.6),
      tube(METAL, HANDS, [-14, 0, -44], [14, 0, -44], 1.6),
    ],
    ...PULL,
  },
  kettle_dl: {
    k: [
      hinge({ a: hang(3.5) }, 50, { x: 17, out: 18, over: 4, y: 24 }),
      up({ a: hang(3.5, OVER, 19) }, { x: 17, out: 18, over: -2 }),
    ],
    g: kettlebell(HANDS, [0, 0, 0], true),
    s: [11, 14],
    v: 124,
  },
  kettleswing: { k: swing, g: kettlebell(HANDS, [0, 0, 0], true), v: 118, s: [4, 5] },
  goodmorning: {
    k: [6, 76].map((d) =>
      onLegs(
        chestAt(
          { ...stand(), ...lean(d, d * 0.5), a: [42, 29.5, -11.8, -20, 20, ...OVER], l: feet(15) },
          [0, 29.5, -11.8],
          [null, null, 5],
        ),
        d > 10 ? 3 : 0.6,
      ),
    ),
    f: 1,
    g: barbell(CHEST, 19, [0, 29.5, -11.8]),
    ...LOWER,
  },
  pull_through: {
    k: [
      hinge({ a: [-28, -13, -34, -16, ...OVER] }, 72, { x: 25, out: 28, over: -4, slack: 3 }),
      { ...up({ a: [21, -13, 16, -14, ...OVER] }, { x: 25, out: 28, over: -1 }) },
    ],
    g: [
      ...tower(22, -86),
      ...cable([0, 22, -86]),
      tube(PAD, LEFT, [0, 0, -5], [0, 0, 6], 1.8),
      tube(PAD, RIGHT, [0, 0, -5], [0, 0, 6], 1.8),
    ],
    s: [11, 14],
    v: 128,
  },
  hipthrust: {
    k: thrust((k) => onHips(k, 32)),
    g: [
      ...bench(-58, 14, 40),
      ...barbell(PELVIS, 22.5, [0, 8.5, 13.2]),
      tube(PAD, PELVIS, [-19, 8.5, 13.2], [19, 8.5, 13.2], 4.4),
    ],
    ...THRUST,
  },
  hipthrust_db: {
    k: thrust((k) => onHips(k, 15, 11.5, 16)),
    g: [
      ...bench(-58, 14, 40),
      tube(METAL, PELVIS, [-9, 11.5, 16.5], [9, 11.5, 16.5], 1.8),
      ...[1, -1].map((s) => tube(PLATE, PELVIS, [s * 7, 11.5, 16.5], [s * 17, 11.5, 16.5], 7.6)),
    ],
    ...THRUST,
  },
  hipthrust_m: {
    k: thrust((k) => onHips(k, 24, 9.5, 14)),
    g: [
      ...bench(-58, 14, 40),
      tube(PAD, PELVIS, [-24, 9.5, 14], [24, 9.5, 14], 5.6),
      tube(METAL, PELVIS, [-44, 9.5, 14], [44, 9.5, 14], 1.7),
      ...[1, -1].flatMap((s) => [
        rod(METAL, FLOOR, [s * 48, 32, -66], PELVIS, [s * 44, 9.5, 14], 2.2),
        tube(METAL, FLOOR, [s * 48, 0, -66], [s * 48, 34, -66], 2.6),
        tube(PLATE, PELVIS, [s * 46, 9.5, 14], [s * 53, 9.5, 14], 15),
      ]),
      plate(48, 34, 18),
      tube(METAL, FLOOR, [-48, 3, -66], [48, 3, -66], 2.4),
    ],
    ...THRUST,
  },
  glute_bridge: {
    k: [
      { ...lean(-90, -84), p: [0, 12.5, 0] },
      { ...lean(-112, -76), r: [0, -118, 0], p: [0, 33, 2] },
    ].map((k) => ({
      ...k,
      a: [25, 4, 1, 180, 60, 90, 6],
      l: feet(14, 38, 8),
    })),
    m: 2,
    s: [10, 13],
    v: 44,
    u: 14,
  },
  back_ext: {
    k: [158, 88].map((d) => ({
      p: [0, 86, 0],
      r: [0, d > 100 ? 116 : 92, 0],
      c: [d, 0, 0],
      h: [d - 14, 0],
      ...CROSSED,
      l: [9, 84, -82, 0, 6, 0, 4],
    })),
    f: 1,
    g: [
      pad(PAD, FLOOR, [0, 70, -9], [16, 5, 13], 3.4),
      tube(METAL, FLOOR, [0, 0, -30], [0, 66, -9], 3),
      tube(METAL, FLOOR, [0, 64, -9], [0, 68, -84], 2.4),
      tube(METAL, FLOOR, [0, 0, -84], [0, 98, -84], 2.4),
      tube(PAD, FLOOR, [-17, 95, -76], [17, 95, -76], 4.6),
      tube(PAD, FLOOR, [-17, 73, -76], [17, 73, -76], 4.6),
      pad(METAL, FLOOR, [0, 82, -98], [17, 13, 1.6], 1),
      ...[-84, 6].map((z) => pad(METAL, FLOOR, [0, 2, z], [26, 2, 3], 1)),
      tube(METAL, FLOOR, [0, 2, -84], [0, 2, 6], 2.4),
    ],
    s: [12, 15],
    v: 46,
    u: 26,
  },
  hyper_ext: {
    k: [122, 42].map((d) => ({
      p: [0, 79, 2],
      r: [0, d > 100 ? 78 : 45, 0],
      c: [d, 0, 0],
      h: [d - 12, 0],
      ...CROSSED,
      l: [10, 20.5, -57, 40, 4, 45, 4],
    })),
    f: 1,
    g: [
      pad(PAD, FLOOR, [0, 64, 8], [15, 13, 3.6], 3, 45),
      tube(METAL, FLOOR, [0, 6, -52], [0, 62, 6], 3),
      pad(METAL, FLOOR, [0, 10.5, -61.3], [18, 1.6, 16], 1.2, 45),
      tube(PAD, FLOOR, [-17, 30, -60], [17, 30, -60], 4.6),
      tube(METAL, FLOOR, [0, 6, -52], [0, 30, -60], 2),
      tube(METAL, FLOOR, [0, 0, 26], [0, 54, 8], 2.6),
      ...[-56, 26].map((z) => pad(METAL, FLOOR, [0, 2, z], [24, 2, 3], 1)),
      tube(METAL, FLOOR, [0, 2, -56], [0, 2, 26], 2.4),
    ],
    s: [12, 15],
    v: 112,
    u: 22,
  },
  nordicham: {
    k: [2, 22, 42, 62].map((d) => {
      const t = (d * Math.PI) / 180;
      return {
        p: [0, +(6 + 42 * Math.cos(t)).toFixed(1), +(42 * Math.sin(t)).toFixed(1)],
        ...lean(d, d - 4),
        a: [d + 28, 16, d + 118, -14, d + 180, 0],
        l: [9, 7, -41, 90, 2, -78, 2],
      };
    }),
    m: 1,
    g: [
      pad(PAD, FLOOR, [0, 1.6, -8], [24, 1.6, 40], 1.4),
      tube(PAD, FLOOR, [-22, 19.4, -40], [22, 19.4, -40], 5),
      ...[1, -1].map((s) => tube(METAL, FLOOR, [s * 24, 0, -40], [s * 24, 24, -40], 2.2)),
      tube(METAL, FLOOR, [-24, 19.4, -40], [24, 19.4, -40], 1.6),
    ],
    s: [18, 14],
    v: 118,
  },
  shrug: {
    k: [-1, 7.5].map((h) => ({ ...stand({ a: hang(24, AHEAD) }), e: [h, 0, 0, 0] })),
    g: dumbbells(7.4),
    v: 152,
    s: [8, 11],
  },
  shrug_bb: {
    k: [-1, 7.5].map((h) => ({ ...lock({ a: hang(25) }), e: [h, 0, 0, 0] })),
    g: plates,
    v: 152,
    s: [8, 11],
  },
  shrug_mach: {
    k: [-1, 7.5].map((h) => ({ ...stand({ a: hang(27, AHEAD) }), e: [h, 0, 0, 0] })),
    g: [
      tube(METAL, LEFT, [0, 0, -9], [0, 0, 9], 1.7),
      tube(METAL, RIGHT, [0, 0, -9], [0, 0, 9], 1.7),
      ...[1, -1].flatMap((s) => [
        rod(METAL, FLOOR, [s * 34, 66, -56], s > 0 ? LEFT : RIGHT, [s * 5, 0, -9], 2),
        tube(METAL, s > 0 ? LEFT : RIGHT, [0, 0, -9], [s * 5, 0, -9], 1.7),
        tube(METAL, FLOOR, [s * 34, 0, -56], [s * 34, 68, -56], 2.6),
        tube(PLATE, FLOOR, [s * 38, 66, -56], [s * 45, 66, -56], 17),
      ]),
      tube(METAL, FLOOR, [-34, 3, -56], [34, 3, -56], 2.4),
      tube(METAL, FLOOR, [-45, 66, -56], [45, 66, -56], 2),
      plate(-6, 36, 24),
    ],
    v: 152,
    s: [8, 11],
  },
};
