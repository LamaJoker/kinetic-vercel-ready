/** Haltérophilie, kettlebells, objets et strongman. */
import {
  AHEAD,
  BACKHAND,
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
  atChest,
  ball,
  barbell,
  chestAt,
  dumbbell,
  dumbbells,
  feet,
  fix,
  gait,
  hang,
  hinge,
  hoop,
  inChest,
  kettlebell,
  lean,
  onLegs,
  pad,
  rod,
  stand,
  tiptoe,
  tube,
} from '../kit.mjs';

const plates = barbell(HANDS, 22.5);
const RACK = [23, 34.7, 7.3];
/** Barre posée sur l'avant des épaules, poignets cassés, coudes devant. */
const racked = (key, pole = [74, 19]) => ({ ...atChest(key, RACK, pole), e: [-2, 2, -105, 0] });
/** La même prise dans le repère du buste (`f: 1`) : la barre ne quitte pas les épaules. */
const rack = (key) => ({ ...key, a: [...RACK, 74, 19, ...OVER], e: [-2, 2, -105, 0] });
const straight = (key) => ({ ...key, e: [0, 0, 0, 0] });
/** Bras tendus au-dessus de la tête, mains écartées de `x`. */
const overhead = (key, x = 25, thumb = OVER) => {
  const b = 180 - (Math.asin((x - 18.8) / 62.4) * 180) / Math.PI;
  return straight(fix({ ...key, a: [0, b, 0, b, ...thumb], A: undefined }, [100, 40], thumb));
};
/** La barre passe devant le visage avant de monter. */
const brow = (key, x = 24) => ({
  ...straight(key),
  a: [x, 168, 18, 20, 54, ...OVER],
  e: [0, 0, 0, 0],
});
/** Debout ou fléchi, charge du buste `load` au-dessus du pied. */
const squatted = (y, deg, x = 18, out = 20, load = [0, 28, 8]) =>
  chestAt({ ...stand(), p: [0, y, 0], ...lean(deg, deg * 0.3), l: feet(x, 0, out) }, load, [
    null,
    null,
    5,
  ]);
const tall = (x = 13, z = 0) => onLegs({ ...stand(), p: [0, 90, z], l: feet(x, 0, 12) }, 0.4);
/** Sur la pointe des pieds, hanches ouvertes. */
const reach = (x, t = 50, z = 6) =>
  onLegs({ ...stand(), p: [0, 90, z], ...lean(-4, 0), l: tiptoe(x, 13, t, { out: 10 }) }, 0.4);

/** Du sol aux hanches, barre tenue mains écartées de `x`. */
const pull = (x, deg = 57) => [
  straight(fix(hinge({ a: hang(x) }, deg + 3, { over: 7, y: 22.5 }), [-20, 60])),
  straight(fix(hinge({ a: hang(x) }, deg - 11, { over: 9, y: 54 }), [-20, 60])),
];
const OLYMPIC = { g: plates, v: 58, s: [4.5, 4] };

/** Doigts glissés sous une charge, pouces vers l'extérieur. */
const UNDERSIDE = [90, 40];
/** Kettlebell épaulée : paume vers soi ; puis paume devant, bras tendu. */
const [INWARD, FORWARD] = [
  [-90, 0],
  [-90, -90],
];
/** Relevé turc : la charge reste à la verticale de l'épaule gauche, bras tendu. */
const getUp = () => {
  const up = [180, 0, 180, 0, ...OVER];
  const foot = feet(15, 44, 12);
  const long = [-13, 8, 84, 180, 6, 172, 12];
  const kneel = [-11, 7.5, -36, 60, 0, -78, 0];
  return [
    {
      p: [0, 12.5, 0],
      r: [0, -90, 0],
      c: [-90, 0, 0],
      h: [-82, 0],
      A: [-68, 5, -30, -90, 6, 90, 40],
      L: long,
    },
    {
      p: [0, 13, 0],
      r: [0, -62, -8],
      c: [-44, -26, 16],
      h: [-20, 30],
      A: [-50, 3.6, -22, -60, 30, 90, 30],
      L: long,
    },
    {
      p: [0, 14, 0],
      r: [0, -20, -4],
      c: [-20, -16, 10],
      h: [0, 30],
      A: [-46, 4.6, -26, -60, 30, 90, 30],
      L: long,
    },
    {
      p: [-4, 38, 2],
      r: [0, -10, -22],
      c: [10, -46, 8],
      h: [10, 40],
      A: [-48, 4.5, -20, -60, 30, 90, 30],
      L: [-17, 16, 40, 100, 20, 120, 12],
    },
    {
      p: [-6, 46, -6],
      r: [0, 24, -16],
      c: [25, -55, 6],
      h: [14, 34],
      A: [-45, 4.4, -6, -60, 30, 90, 20],
      L: kneel,
    },
    { p: [0, 50.5, 2], ...lean(2, 0), A: [-24, 50, 4, -80, 10, ...AHEAD], L: kneel },
    { p: [0, 91.6, 34], ...lean(0, 0), A: [-24, 82, 38, -80, 10, ...AHEAD], L: feet(-12, 38, 8) },
  ].map((k) => ({ ...k, a: up, l: foot, e: [0, 0, 0, BACKHAND] }));
};

/** Une main lance la charge, l'autre bras équilibre. */
const single = (key, a, A = [-6, 14, 6, 10, ...AHEAD]) => ({ ...key, a, A });

export const POWER = {
  powerclean: {
    k: [
      ...pull(25),
      { ...reach(13), e: [6, 0, 0, 0], a: [25, 112, 15, 40, 80, ...OVER] },
      { ...squatted(85, 4), e: [2, 0, -45, 0], a: [24, 127, 14, 44, 58, ...OVER] },
      racked(squatted(74, 12)),
      racked(tall(18)),
    ],
    ...OLYMPIC,
  },
  clean_jerk: {
    k: [
      ...pull(25),
      { ...reach(13), e: [6, 0, 0, 0], a: [25, 112, 15, 40, 80, ...OVER] },
      { ...squatted(74, 9), e: [2, 0, -45, 0], a: [24, 118, 17, 44, 58, ...OVER] },
      racked(squatted(48, 20)),
      racked(tall(18)),
      racked(squatted(80, 3)),
      brow(tall(18), 26),
      overhead(tall(18), 27),
    ],
    ...OLYMPIC,
  },
  snatch: {
    k: [
      ...pull(46, 62),
      { ...reach(13), e: [6, 0, 0, 0], a: [46, 124, 17, 40, 80, ...OVER] },
      { ...squatted(76, 10, 19), e: [2, 0, 0, 0], a: [46, 150, 20, 40, 76, ...OVER] },
      overhead(squatted(46, 32, 20, 24, [0, 28, 0]), 46),
      overhead(tall(20), 46),
    ],
    ...OLYMPIC,
  },
  pushpress: {
    k: [
      rack(tall(16)),
      rack(squatted(78, 3, 16)),
      inChest(brow(tall(16))),
      inChest(overhead(tall(16), 25)),
    ],
    f: 1,
    ...OLYMPIC,
    s: [5, 6],
    v: 142,
  },
  thruster_bb: {
    k: [
      rack(tall(18)),
      rack(squatted(46, 20)),
      rack(tall(18)),
      inChest(brow(tall(18))),
      inChest(overhead(tall(18), 25)),
    ],
    f: 1,
    ...OLYMPIC,
    s: [8, 7],
  },
  log_press: {
    k: [
      { ...tall(16), a: [15, 25, 25, 20, 12, ...THUMBS_UP] },
      { ...squatted(79, -4, 16, 18, [0, 24, 10]), a: [15, 25, 25, 20, 12, ...THUMBS_UP] },
      { ...tall(16), ...lean(-8, -14), a: [15, 58, 31, 30, 24, ...THUMBS_UP] },
      inChest(overhead(tall(16), 15, AHEAD)),
    ],
    f: 1,
    g: [
      tube(PLATE, HANDS, [-9, 0, 0], [9, 0, 0], 13),
      ...[1, -1].flatMap((s) => [
        tube(PLATE, HANDS, [s * 21, 0, 0], [s * 45, 0, 0], 13),
        pad(PLATE, HANDS, [s * 15, 0, 9], [7, 9, 3.4], 2),
        tube(METAL, s > 0 ? LEFT : RIGHT, [0, 0, -7], [0, 0, 8], 1.7),
        tube(METAL, HANDS, [s * 44, 0, 0], [s * 66, 0, 0], 2.4),
      ]),
      ...[1, -1].map((s) => tube(METAL, HANDS, [s * 50, 0, 0], [s * 56, 0, 0], 20)),
    ],
    s: [6, 7],
    v: 142,
  },
  kb_thruster: {
    k: [tall(18), squatted(44, 18), tall(18), tall(18)].map((k, i) => ({
      ...(i === 3
        ? inChest(overhead(k, 20, FORWARD))
        : { ...k, a: [15, 33, 15, 30, 16, ...INWARD] }),
      e: [0, 0, 0, BACKHAND],
    })),
    f: 1,
    g: [...kettlebell(LEFT), ...kettlebell(RIGHT)],
    v: 50,
    s: [8, 7],
  },
  kb_press: {
    o: 1,
    k: [
      atChest(tall(15), [15, 33, 15], [30, 16], INWARD),
      atChest(tall(15), [28, 50, 8], [30, 60], [-90, -50]),
      overhead(tall(15), 19, FORWARD),
    ].map((k, i) => ({
      ...k,
      A: [-23, 82, 4, -80, 10, ...AHEAD],
      c: [0, -2.5 * i, 0],
      e: [0, 0, 0, BACKHAND],
    })),
    g: kettlebell(LEFT),
    s: [6, 7],
    v: 142,
  },
  kb_snatch: {
    k: [
      { ...hinge({}, 62, { x: 18, out: 16, over: -4, slack: 9 }), e: [0, 0, 0, 0] },
      { ...hinge({}, 12, { x: 18, out: 16, over: 4, slack: 2 }), e: [0, 0, 0, 0] },
      { ...tall(18), e: [2, 0, 0, -60] },
      { ...tall(18), e: [0, 0, 0, BACKHAND] },
    ].map((k, i) => ({
      ...k,
      a: [
        [-34, -14, -32, -14, ...OVER],
        [40, -13, 52, -12, 90, -60],
        [120, 24, 158, 0, 60, -50],
        [180, 4, 180, 2, ...OVER],
      ][i],
      A: [
        [-40, 12, -30, 10, ...AHEAD],
        [10, 18, 24, 12, ...AHEAD],
        [-6, 16, 10, 12, ...AHEAD],
        [-4, 16, 10, 12, ...AHEAD],
      ][i],
    })),
    g: kettlebell(LEFT),
    v: 62,
    s: [4, 4.5],
  },
  tgu: { k: getUp(), g: kettlebell(LEFT), v: 40, s: [9, 7] },
  db_snatch: {
    k: [
      { ...hinge({}, 56, { x: 17, out: 14, over: 8, y: 14 }), a: [2, -14, 2, -14, 90, -8] },
      { ...hinge({}, 14, { x: 17, out: 14, over: 8, slack: 2 }), a: [22, -14, 28, -14, 90, -20] },
      { ...reach(17, 58, 4), a: [40, 74, 118, 0, 90, -80], e: [4, 0, 0, 0] },
      { ...tall(17), a: [180, 4, 180, 2, 90, -90], e: [0, 0, 0, 0] },
    ].map((k, i) => ({ ...k, A: [i ? -8 : 6, 16, i ? 6 : 20, 10, ...AHEAD] })),
    g: dumbbell(LEFT, 7.2),
    v: 58,
    s: [4.5, 5],
  },
  wallball: {
    k: [
      { ...squatted(42, 22, 19), a: [15, 19, 28, 10, 34, ...THUMBS_UP] },
      { ...tall(19), a: [15, 24, 28, 30, 24, ...THUMBS_UP] },
      inChest({ ...reach(18, 64, 4), a: [14, 206, 24, 90, 20, 200, 0] }),
    ],
    f: 1,
    m: 1,
    g: [
      ball(PAD, HANDS, [0, 1, 2], 16.5),
      pad(METAL, FLOOR, [0, 226, 60], [30, 26, 2], 1.4),
      tube(METAL, FLOOR, [0, 0, 63], [0, 226, 63], 2.6),
      pad(METAL, FLOOR, [0, 1.5, 63], [20, 1.5, 12], 1),
      hoop(PLATE, FLOOR, [0, 228, 57.6], [0, 0, 1], 15, 1.4),
    ],
    v: 116,
    s: [7, 9],
  },
  med_slam: {
    k: [
      { ...reach(15, 56, 2), a: [13, 208, 2, 110, 30, 200, 0] },
      { ...reach(15, 40, 2), ...lean(8, 4), a: [14, 178, 44, 60, 30, 150, 0] },
      { ...hinge({}, 30, { x: 16, over: 14, slack: 6 }), a: [14, 118, 46, 10, 40, 120, 0] },
      { ...hinge({}, 66, { x: 17, over: 26, slack: 18 }), a: [14, 31, 36, -10, 50, 90, 0] },
    ],
    m: 1,
    g: [ball(PAD, HANDS, [0, -2, 1], 15)],
    v: 66,
    s: [3.5, 6],
  },
  tire_flip: {
    k: [
      [hinge({}, 58, { x: 22, out: 14, over: 4, y: 12.6 }), 24, 13, 5, 0],
      [{ ...hinge({}, 30, { x: 20, over: 12, slack: 8 }), p: [0, 74, -2] }, 24, 62, 26, 32],
      [
        { ...tall(12), p: [0, 84, 34], ...lean(18, 8), l: feet(14, 50, 8), L: tiptoe(-12, 8, 52) },
        ...[24, 104, 66, 60],
      ],
      [
        {
          ...tall(12),
          p: [0, 80, 66],
          ...lean(34, 14),
          l: feet(13, 86, 8),
          L: tiptoe(-12, 26, 44),
        },
        ...[24, 119, 120, 90],
      ],
    ].map(([k, x, y, z, turn], i) => ({
      ...k,
      a: [x, y, z, i > 1 ? 0 : -30, 40, ...(i > 1 ? THUMBS_UP : UNDERSIDE)],
      e: [0, 0, 0, turn],
      ...(k.L ? {} : { L: [-k.l[0], ...k.l.slice(1)] }),
    })),
    m: 1,
    g: [
      hoop(PAD, HANDS, [0, 0, 59], [0, 1, 0], 45, 13.5),
      hoop(PLATE, HANDS, [0, 0, 59], [0, 1, 0], 34, 11),
    ],
    v: 64,
    s: [7, 7],
  },
  yoke_walk: {
    k: gait({ a: [42, 29, -13.4, -20, 20, ...OVER] }, { up: 4 }),
    c: 2,
    f: 1,
    g: [
      tube(METAL, CHEST, [-58, 29, -13.4], [58, 29, -13.4], 3),
      ...[1, -1].flatMap((s) => [
        tube(METAL, CHEST, [s * 58, 40, -13.4], [s * 58, -104, -13.4], 3),
        tube(METAL, CHEST, [s * 58, -104, -44], [s * 58, -104, 17], 2.6),
        tube(METAL, CHEST, [s * 58, 29, -13.4], [s * 58, -104, 14], 1.6),
        tube(PLATE, CHEST, [s * 61, -84, 4], [s * 67, -84, 4], 18),
        tube(PLATE, CHEST, [s * 61, -84, -32], [s * 67, -84, -32], 18),
      ]),
    ],
    v: 34,
    s: [5, 5],
  },
  sandbag: {
    k: gait({ a: [5, 9, 37, 10, 60, 180, -40] }, { up: -4 }),
    c: 2,
    f: 1,
    g: [pad(PAD, CHEST, [0, 13, 23], [20, 13, 11], 10.5)],
    v: 48,
    s: [5, 5],
  },
  farmerswalk: {
    k: gait({ a: [2, 8, 4, 6, ...AHEAD] }),
    c: 2,
    g: dumbbells(8),
    v: 48,
    s: [5, 5],
  },
  sled: {
    k: [
      {
        p: [0, 78, -8],
        l: tiptoe(10, -46, 40),
        L: feet(-10, 20, 4),
      },
      {
        p: [0, 80, -8],
        l: [10, 34, -8, 90, 4, 74, 4],
        L: tiptoe(-10, -8, 74),
      },
    ].map((k) => ({
      ...k,
      ...lean(48, 30),
      a: [17, 96, 68, -20, 40, ...THUMBS_UP],
    })),
    c: 2,
    g: [
      pad(METAL, FLOOR, [0, 4, 92], [30, 2, 34], 1.4),
      ...[1, -1].flatMap((s) => [
        tube(METAL, FLOOR, [s * 17, 5, 68], [s * 17, 108, 68], 2.2),
        tube(METAL, FLOOR, [s * 26, 2.4, 52], [s * 26, 2.4, 132], 2.4),
      ]),
      tube(METAL, FLOOR, [0, 5, 100], [0, 44, 100], 2.4),
      tube(PLATE, FLOOR, [0, 6, 100], [0, 12, 100], 22),
      tube(PLATE, FLOOR, [0, 12.6, 100], [0, 18.6, 100], 22),
      tube(PLATE, FLOOR, [0, 19.2, 100], [0, 25, 100], 22),
    ],
    v: 72,
    s: [4, 4],
  },
  battlerope: {
    k: [0, 1].map((i) => ({
      ...squatted(70, 20, 21, 20, [0, 20, 0]),
      a: i ? [58, 6, 112, 0, 90, -60] : [18, 10, 62, 2, 90, -60],
      A: i ? [18, 10, 62, 2, 90, -60] : [58, 6, 112, 0, 90, -60],
    })),
    c: 1,
    g: [
      rod(PAD, FLOOR, [5, 3, 150], LEFT, [0, 0, 0], 1.8),
      rod(PAD, FLOOR, [-5, 3, 150], RIGHT, [0, 0, 0], 1.8),
      tube(METAL, FLOOR, [-9, 6, 150], [9, 6, 150], 4),
    ],
    w: [
      [2, 3, 9],
      [7, 13, 14],
    ],
    v: 60,
    s: [2.4, 2.4],
  },
  landmine_p: {
    o: 1,
    k: [
      single({ ...tall(14), ...lean(8, 4) }, [18, 12, 152, -8, 90, -80]),
      single({ ...tall(14), ...lean(12, 6) }, [138, -8, 140, -10, 90, -80]),
    ].map((k, i) => ({ ...k, c: [k.c[0], 0, i ? -10 : 8] })),
    g: [
      rod(METAL, FLOOR, [0, 4, 118], LEFT, [0, 2, 0], 1.5),
      tube(PLATE, FLOOR, [0, 0, 118], [0, 6, 118], 9),
      ball(PLATE, LEFT, [0, 0, 0], 2.6),
    ],
    v: 56,
    s: [11, 14],
  },
};
