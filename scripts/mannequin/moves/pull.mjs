/** Tractions, tirages, rowings et arrière d'épaule. */
import {
  AHEAD,
  FLOOR,
  HANDS,
  LEFT,
  LTHIGH,
  METAL,
  OVER,
  PAD,
  PLATE,
  RIGHT,
  THUMBS_UP,
  UNDER,
  atChest,
  barbell,
  cable,
  chestAt,
  dumbbell,
  dumbbells,
  feet,
  fix,
  flat,
  hang,
  highBar,
  hinge,
  kettlebell,
  lean,
  lie,
  onLegs,
  pad,
  rails,
  rings,
  rod,
  seat,
  sit,
  stand,
  stick,
  tiptoe,
  tower,
  tube,
  upright,
} from '../kit.mjs';

const D = Math.PI / 180;
/** Pouces vers le visage : prise neutre, bras levés. */
const FACING = [-90, 0];

// ─── Suspendu ───────────────────────────────────────────────────────────────
const BAR = 226;
/** Corps placé pour que l'épaule soit `drop` cm sous la barre et `back` cm derrière. */
const under = (deg, drop, back, o = {}) =>
  chestAt(
    { ...stand(), ...lean(deg, 0), l: [14, 5, -62, 3, 24, 4], ...o },
    [0, 27.5, -1.5],
    [0, BAR - drop, -back],
  );
/** Traction : épaules basses et actives au départ, menton ou poitrine à la barre à l'arrivée. */
function pullUp(x, { thumb = OVER, top = 15, back = 12, deg = -14, pole = [-34, 52] } = {}) {
  const a = [x, BAR, 0, ...pole, ...thumb];
  return [
    under(-2, 66, 0, { a }),
    under(deg, top, back, { a, h: [-10, 0], l: [4, 5, -76, 3, 10, 4] }),
  ];
}
const HANGING = { v: 146, s: [12, 14] };
const neutralBars = [1, -1].map((s) =>
  tube(METAL, FLOOR, [s * 21, BAR, -17], [s * 21, BAR, 17], 1.7),
);

// ─── Assis à la poulie ──────────────────────────────────────────────────────
/** Tirage vertical : bras tendus vers la poulie, puis barre en haut de la poitrine. */
function pulldown(x, thumb = OVER, { end = x, z = 15, y = 27, pole = [-22, 24] } = {}) {
  const base = (deg) => sit({ ...lean(-deg, -4), l: feet(16, 26, 10) }, { top: 46, back: deg });
  const high = base(6);
  return [
    { ...high, a: [x, 172, 9, ...pole, ...thumb] },
    { ...atChest(base(16), [end, y, z], pole, thumb) },
  ];
}
const station = [
  pad(PAD, FLOOR, [0, 42.6, 3], [17, 3.4, 16], 2.6),
  pad(METAL, FLOOR, [0, 20, 5], [3, 20, 3], 1),
  pad(METAL, FLOOR, [0, 2, 24], [14, 2, 40], 1),
  tube(PAD, FLOOR, [-24, 72, 24], [24, 72, 24], 5),
  tube(METAL, FLOOR, [0, 2, 56], [0, 72, 56], 2.6),
  tube(METAL, FLOOR, [0, 72, 56], [0, 72, 24], 2.2),
  pad(METAL, FLOOR, [0, 111, 62], [4, 111, 4], 1),
  tube(METAL, FLOOR, [0, 220, 62], [0, 220, 12], 3),
  tube(PLATE, FLOOR, [-1.4, 214, 14], [1.4, 214, 14], 5),
];
const vCable = cable([0, 214, 14]);
/** Poignées parallèles rapprochées. */
const vGrip = (x) => [
  ...[1, -1].map((s) => tube(METAL, HANDS, [s * x, 0, -7], [s * x, 0, 7], 1.6)),
  tube(METAL, HANDS, [-x, 0, 6], [x, 0, 6], 1.4),
];
const DOWN = { v: 144, s: [12, 14] };

/** Rowing assis : jambes calées devant, poignée au ventre. */
function seatedRow(x, thumb = THUMBS_UP, { end = x, z = 17 } = {}) {
  const base = (deg) => ({
    p: [0, 47, 0],
    ...lean(deg, deg * 0.4),
    l: [12, 31, 74, 150, 14, 140, 0],
  });
  return [
    { ...base(16), a: [x, 84, 76, -40, 20, ...thumb] },
    atChest(base(-6), [end, 5, z], [-64, 16], thumb),
  ];
}
const lowBench = [
  pad(PAD, FLOOR, [0, 31.6, -4], [16, 3.4, 26], 2.6),
  pad(METAL, FLOOR, [0, 15, -14], [3, 14, 3], 1),
  pad(METAL, FLOOR, [0, 20, 42], [3, 2.4, 58], 1),
  pad(METAL, FLOOR, [0, 2, -14], [20, 2, 4], 1),
  ...[1, -1].map((s) => pad(METAL, FLOOR, [s * 12, 27.5, 84.5], [8, 15, 1.8], 1.2, 40)),
  pad(METAL, FLOOR, [0, 70, 108], [4, 70, 4], 1),
  pad(METAL, FLOOR, [0, 2, 104], [22, 2, 9], 1),
  tube(PLATE, FLOOR, [-1.4, 64, 100], [1.4, 64, 100], 5),
];
const ROW = { v: 122, s: [11, 14] };

// ─── Buste penché ───────────────────────────────────────────────────────────
/** Rowing penché : la charge monte des tibias au ventre, le buste ne bouge pas. */
function bentRow(
  deg,
  x,
  { thumb = OVER, end = [x, 2, 15], pole = [-70, 34], over = 9, y = null } = {},
) {
  const key = hinge({ a: hang(x, thumb) }, deg, { over, y, slack: 5 });
  return [fix(key, pole, thumb), atChest(key, end, pole, thumb)];
}
const BENT = { v: 118, s: [9, 12] };
/** Un genou et une main sur le banc, l'autre bras tire. */
const oneArm = (thumb = AHEAD) =>
  [0, 1].map((i) => ({
    p: [0, 82, -22],
    ...lean(68, 50),
    c: [68, i ? 0 : -4, i ? 6 : -6],
    a: i ? [-72, 12, 2, 4, ...thumb] : [4, 2, 2, 0, ...thumb],
    A: [-14, 48, 33, -70, 40, ...AHEAD],
    l: feet(15, -40, 10),
    L: [-10, 51, -38, 90, 4, -80, 2],
  }));
/** À plat ventre sur un banc incliné. */
const prone = (deg, o) => ({
  ...stand(o),
  p: [0, 74, -34],
  ...lean(deg, deg - 14),
  l: tiptoe(17, -80, 48, { out: 10, pole: [70, 10] }),
});
const inclinePad = (deg, { p = [0, 74, -34], from = 8, long = 34 } = {}) => {
  const a = deg * D;
  const at = (s, gap) => [
    0,
    p[1] + s * Math.cos(a) - gap * Math.sin(a),
    p[2] + s * Math.sin(a) + gap * Math.cos(a),
  ];
  const c = at(from + long, 16.4);
  return [
    pad(PAD, FLOOR, c, [13, long, 3.2], 2.6, deg),
    tube(METAL, FLOOR, [c[0], 3, c[2] + 4], at(from + long, 20), 3),
    ...[-22, 24].map((z) => pad(METAL, FLOOR, [0, 2, c[2] + 4 + z], [22, 2, 3], 1)),
    tube(METAL, FLOOR, [0, 2, c[2] - 18], [0, 2, c[2] + 28], 2.4),
  ];
};

/** Corps droit, talons au sol, dos vers le bas : épaules à `h` cm du sol. */
function reclined(h, { heel = 60 } = {}) {
  const phi = Math.asin((h - 7) / 137) / D;
  const [u, w] = [Math.sin(phi * D), Math.cos(phi * D)];
  const ankle = [9, 11.5, heel];
  return {
    p: [0, +(ankle[1] + 83.6 * u).toFixed(2), +(heel - 83.6 * w).toFixed(2)],
    ...lean(phi - 90, phi - 82),
    l: [...ankle, 180, 4, 172, 6],
  };
}

/** Barre en V tenue pouces en haut : ses poignées sont verticales. */
const uprightGrip = ([shape, mat, on, ...m]) => {
  const turn = ([x, , z]) => [x, z, -2];
  return [shape, mat, on, ...turn(m.slice(0, 3)), ...turn(m.slice(3, 6)), m[6]];
};
/** Debout, bassin reculé, buste penché de `deg`. */
const bend = (deg) => hinge({}, deg, { over: 8, slack: 2.4 });
/** Tirage menton : les coudes mènent, jusqu'à la hauteur des épaules. */
const upRow = () => [
  fix(stand({ a: hang(21, OVER, 16) }), [100, 74], OVER),
  { ...stand({ a: [21, 131, 15, 150, 72, ...OVER] }), e: [2, 0, 0, 0] },
];
/** Smith machine : la barre reste sur ses rails, à z = 12. */
function smithRow() {
  const keys = bentRow(46, 27, { over: 12 });
  keys[1].a[2] = keys[0].a[2] = 12;
  return keys;
}

export const PULL = {
  pullup: { k: pullUp(31), g: highBar(BAR), ...HANGING },
  ctb: { k: pullUp(31, { top: 3, back: 18, deg: -30 }), g: highBar(BAR), ...HANGING },
  chinup: {
    k: pullUp(18, { thumb: UNDER, pole: [40, 16], back: 14, deg: -10 }),
    g: highBar(BAR),
    ...HANGING,
  },
  pullup_neutral: {
    k: pullUp(21, { thumb: FACING, pole: [30, 26], back: 8 }),
    g: [
      ...highBar(BAR, 62, -22),
      tube(METAL, FLOOR, [-62, BAR, 22], [62, BAR, 22], 1.7),
      ...neutralBars,
    ],
    ...HANGING,
  },
  pullup_assist: {
    k: pullUp(31).map((k, i) => ({ ...k, l: [i ? 6 : 10, 6, -88, 4, 0, 4] })),
    g: [
      ...highBar(BAR),
      pad(PAD, LTHIGH, [-9, -48.5, 0], [20, 3.4, 12], 2.4),
      rod(METAL, FLOOR, [0, 24, 34], LTHIGH, [-9, -52, 6], 2.4),
      tube(METAL, FLOOR, [0, 0, 34], [0, 214, 34], 3.4),
    ],
    ...HANGING,
  },
  muscleup: {
    k: [
      { ...under(-2, 66, 0), a: [28, BAR, 0, 10, 52, ...OVER], l: [16, 5, -20, 3, 60, 4] },
      { ...under(-30, 4, 26), a: [28, BAR, 0, -30, 50, ...OVER], l: [40, 5, 10, 3, 80, 4] },
      { ...under(38, -24, 0), a: [28, BAR, 0, -100, 34, ...OVER], l: [30, 5, -14, 3, 60, 4] },
      { ...under(8, -62, 4), a: [28, BAR, 0, -90, 24, ...OVER], l: [0, 5, -14, 3, 60, 4] },
    ],
    g: highBar(BAR),
    v: 122,
    s: [6, 7],
  },
  invrow: {
    k: [34, 78].map((h, i) => ({
      ...reclined(h),
      a: [30, 93, i ? -56 : -56, i ? -20 : 0, 56, ...OVER],
    })),
    g: highBar(93, 58, -56),
    v: 122,
    s: [10, 13],
  },
  ring_row: {
    k: [
      { ...reclined(62), a: [18, 118, -42, 0, 40, ...FACING] },
      { ...reclined(104), a: [20, 118, -30, -20, 26, ...FACING] },
    ],
    g: rings(236, 20, -40),
    v: 118,
    s: [10, 13],
  },
  lat: { k: pulldown(38), g: [...station, ...vCable, ...stick(48)], ...DOWN },
  lat_close: {
    k: pulldown(6, FACING, { pole: [30, 30], z: 22, y: 16 }),
    g: [...station, ...vCable, ...vGrip(6)],
    ...DOWN,
  },
  lat_neutral: {
    k: pulldown(22, FACING, { pole: [20, 40], z: 15, y: 20 }),
    g: [
      ...station,
      ...vCable,
      ...stick(24, HANDS, [0, 1, 8]),
      ...[1, -1].map((s) => tube(METAL, HANDS, [s * 22, 0, -7], [s * 22, 0, 8], 1.6)),
    ],
    ...DOWN,
  },
  lat_sup: {
    k: pulldown(18, UNDER, { pole: [40, 14], z: 16, y: 16 }),
    g: [...station, ...vCable, ...stick(30)],
    ...DOWN,
  },
  lat_mach: {
    k: pulldown(34, FACING, { end: 32, z: 13, y: 24, pole: [-20, 60] }),
    g: [
      ...station.slice(0, 6),
      pad(METAL, FLOOR, [0, 111, 62], [4, 111, 4], 1),
      ...[
        [1, LEFT],
        [-1, RIGHT],
      ].flatMap(([s, on]) => [
        tube(METAL, on, [0, 0, -7], [0, 0, 8], 1.7),
        rod(METAL, FLOOR, [s * 20, 190, 62], on, [0, 0, 8], 2.2),
      ]),
      tube(METAL, FLOOR, [-20, 190, 62], [20, 190, 62], 2.6),
    ],
    ...DOWN,
  },
  cableRow: {
    k: seatedRow(4),
    g: [...lowBench, ...cable([0, 64, 100]), ...vGrip(4).map(uprightGrip)],
    ...ROW,
  },
  row_cable_1: {
    k: seatedRow(6).map((k, i) => ({
      ...k,
      a: i ? [21, k.a[1] - 2, k.a[2] - 2, -64, 14, ...THUMBS_UP] : k.a,
      A: [-22, 47, 12, -60, 20, ...AHEAD],
      c: [k.c[0], 0, i ? 10 : -12],
    })),
    g: [
      ...lowBench,
      rod(METAL, FLOOR, [0, 64, 100], LEFT, [0, 0, 0]),
      tube(METAL, LEFT, [0, 0, -7], [0, 0, 7], 1.6),
    ],
    ...ROW,
  },
  row_mach: {
    k: [
      [18, 92, 68, 6],
      [26, 90, 22, 0],
    ].map(([x, y, z, reach]) => ({
      ...sit({ ...lean(2, 0) }, { top: 46, back: 0, foot: 34 }),
      a: [x, y, z, -60, 24, ...THUMBS_UP],
      e: [0, reach, 0, 0],
    })),
    g: [
      pad(PAD, FLOOR, [0, 42.6, 0], [17, 3.4, 17], 2.6),
      pad(METAL, FLOOR, [0, 20, 0], [3, 20, 3], 1),
      pad(PAD, FLOOR, [0, 92, 18.5], [13, 15, 3.2], 2.6, 2),
      tube(METAL, FLOOR, [0, 92, 22], [0, 92, 60], 2.6),
      pad(METAL, FLOOR, [0, 74, 62], [4, 74, 4], 1),
      pad(METAL, FLOOR, [0, 2, 30], [20, 2, 44], 1),
      ...[
        [1, LEFT],
        [-1, RIGHT],
      ].flatMap(([s, on]) => [
        tube(METAL, on, [0, 0, -7], [0, 0, 8], 1.7),
        rod(METAL, FLOOR, [s * 24, 146, 58], on, [0, 0, 8], 2.2),
      ]),
      tube(METAL, FLOOR, [-24, 146, 60], [24, 146, 60], 2.6),
    ],
    ...ROW,
  },
  strpulldown: {
    k: [
      { ...bend(26), a: [128, 4, 134, 2, ...OVER] },
      { ...bend(14), a: [12, 4, 16, 2, ...OVER] },
    ],
    g: [...tower(204, 82), ...cable([0, 204, 80]), ...stick(24)],
    v: 118,
    s: [11, 14],
  },
  facepull: {
    k: [
      { ...stand({ a: [9, 154, 51, 0, 50, ...FACING] }), ...lean(-3, 0) },
      { ...stand({ a: [23, 160, 12, 90, 88, ...FACING] }), ...lean(-7, 0) },
    ].map((k) => ({
      ...k,
      ...onLegs({ p: [0, 91, -4], l: feet(12, 8, 8), L: feet(-12, -16, 8) }),
    })),
    g: [
      ...tower(160, 92),
      ...cable([0, 160, 90], LEFT),
      ...cable([0, 160, 90], RIGHT),
      tube(PAD, LEFT, [0, 0, -5], [0, 0, 8], 1.8),
      tube(PAD, RIGHT, [0, 0, -5], [0, 0, 8], 1.8),
    ],
    v: 146,
    s: [10, 13],
  },
  upright: {
    k: upRow(),
    g: [...tower(12, 48), ...cable([0, 12, 46]), ...stick(26)],
    v: 40,
    s: [10, 13],
  },
  uprow_bb: { k: upRow(), g: barbell(HANDS, 15), v: 40, s: [10, 13] },
  row: { k: bentRow(52, 27), g: barbell(HANDS, 20), ...BENT },
  row_yates: {
    k: bentRow(34, 21, { thumb: UNDER, end: [21, -2, 15], pole: [-60, 14] }),
    g: barbell(HANDS, 20),
    ...BENT,
  },
  row_smith: {
    k: smithRow(),
    g: [...rails(12, 58), ...barbell(HANDS, 20)],
    ...BENT,
  },
  pendlay: {
    k: bentRow(76, 28, { end: [28, 8, 15], pole: [-80, 44], y: 22.5, over: 8 }),
    g: barbell(HANDS, 22.5),
    ...BENT,
  },
  row_db: {
    k: bentRow(50, 25, { thumb: AHEAD, end: [26, 0, 7], pole: [-70, 16] }),
    g: dumbbells(),
    ...BENT,
  },
  tbrow: {
    k: bentRow(50, 4, { thumb: AHEAD, end: [4, 4, 17], pole: [-60, 24], over: 10 }),
    g: [
      rod(METAL, FLOOR, [0, 5, -128], HANDS, [0, -3, -6], 1.6),
      tube(METAL, HANDS, [0, -3, -8], [0, -3, 34], 1.6),
      tube(PLATE, HANDS, [0, -3, 14], [0, -3, 19], 18),
      tube(PLATE, HANDS, [0, -3, 19.4], [0, -3, 24.4], 18),
      ...vGrip(4),
    ],
    ...BENT,
  },
  landmine_r: {
    k: bentRow(56, 4, { thumb: [90, -70], end: [3, 6, 16], pole: [-60, 30], over: 12 }),
    g: [
      rod(METAL, FLOOR, [0, 5, -128], HANDS, [0, 0, -4], 1.5),
      tube(METAL, HANDS, [0, 0, -6], [0, 0, 26], 2.4),
      tube(PLATE, HANDS, [0, 0, 11], [0, 0, 16], 20),
    ],
    ...BENT,
  },
  sarow: { k: oneArm(), g: [...flat(), ...dumbbell(LEFT, 7)], v: 58, s: [9, 12] },
  kettle_row: { k: oneArm(), g: [...flat(), ...kettlebell(LEFT)], v: 58, s: [9, 12] },
  chestRow: {
    k: [
      { ...prone(48, { a: [14, 2, 14, 2, ...THUMBS_UP] }) },
      { ...prone(48, { a: [-56, 26, 26, 0, ...THUMBS_UP] }) },
    ].map((k, i) => ({ ...k, e: [0, i ? -2 : 5, 0, 0] })),
    g: [
      ...inclinePad(48),
      ...[
        [1, LEFT],
        [-1, RIGHT],
      ].flatMap(([s, on]) => [
        tube(METAL, on, [0, 0, -7], [0, 0, 8], 1.7),
        rod(METAL, FLOOR, [s * 30, 26, 74], on, [0, 0, 8], 2.2),
        tube(METAL, FLOOR, [s * 30, 0, 74], [s * 30, 28, 74], 2.6),
        tube(PLATE, FLOOR, [s * 34, 26, 74], [s * 41, 26, 74], 17),
      ]),
      tube(METAL, FLOOR, [-41, 26, 74], [41, 26, 74], 2),
      tube(METAL, FLOOR, [0, 2, 20], [0, 2, 74], 2.4),
      tube(METAL, FLOOR, [-30, 3, 74], [30, 3, 74], 2.4),
    ],
    ...BENT,
  },
  row_inc: {
    k: [
      { ...prone(52, { a: [2, 4, 2, 4, ...AHEAD] }) },
      { ...prone(52, { a: [-62, 32, 6, 4, ...AHEAD] }) },
    ].map((k, i) => ({ ...k, e: [0, i ? -2 : 5, 0, 0] })),
    g: [...inclinePad(52), ...dumbbells()],
    ...BENT,
  },
  pullover: {
    k: [
      [182, 0],
      [252, 58],
    ].map(([a, turn]) => ({ ...lie(), a: [a, -13, a + 10, -16, ...FACING], e: [0, 0, 0, -turn] })),
    m: 1,
    g: [...flat(), ...upright(HANDS, [0, -9, 0], 7.4)],
    v: 118,
    u: 14,
    s: [13, 12],
  },
  pullover_mach: {
    k: [
      [168, 172],
      [34, 40],
    ].map(([a, b]) => ({
      ...sit({ ...lean(-8, 0) }, { top: 50, back: 8, foot: 36 }),
      a: [a, 0, b, -6, ...OVER],
    })),
    g: [
      ...seat(8, { top: 50 }),
      ...stick(24),
      ...[1, -1].flatMap((s) => [
        rod(METAL, FLOOR, [s * 34, 113, -9], HANDS, [s * 24, 0, 0], 2.2),
        tube(METAL, FLOOR, [s * 34, 0, -30], [s * 34, 113, -9], 2.6),
        tube(PLATE, FLOOR, [s * 36, 113, -9], [s * 40, 113, -9], 9),
      ]),
    ],
    v: 118,
    s: [12, 14],
  },
  rearraise: {
    k: [
      { ...hinge({}, 74, { over: 10, slack: 4 }), a: [4, 0, 6, -6, ...AHEAD] },
      { ...hinge({}, 74, { over: 10, slack: 4 }), a: [8, 78, 26, 72, ...AHEAD] },
    ],
    g: dumbbells(5.4),
    v: 146,
    s: [10, 13],
  },
  rear_mach: {
    k: [
      [90, 4, 90, -4],
      [90, 84, 90, 80],
    ].map((v) => ({
      ...sit({ ...lean(4, 0) }, { top: 46, back: -4, foot: 30 }),
      a: [...v, ...THUMBS_UP],
    })),
    g: [
      pad(PAD, FLOOR, [0, 42.6, 0], [17, 3.4, 17], 2.6),
      pad(METAL, FLOOR, [0, 20, 0], [3, 20, 3], 1),
      pad(PAD, FLOOR, [0, 88, 19], [13, 22, 3.2], 2.6, 4),
      pad(METAL, FLOOR, [0, 92, 30], [4, 92, 4], 1),
      pad(METAL, FLOOR, [0, 2, 12], [20, 2, 32], 1),
      ...[
        [1, LEFT],
        [-1, RIGHT],
      ].flatMap(([s, on]) => [
        tube(METAL, on, [0, 0, -8], [0, 0, 8], 1.7),
        rod(METAL, FLOOR, [s * 14, 178, 4], on, [0, 0, 8], 2.2),
        tube(METAL, FLOOR, [s * 14, 178, 4], [0, 178, 30], 2.4),
      ]),
    ],
    v: 146,
    s: [10, 13],
  },
  rear_cable: {
    k: [
      { ...stand({ a: [96, -18, 98, -24, ...THUMBS_UP] }), ...lean(4, 0) },
      { ...stand({ a: [94, 82, 96, 74, ...THUMBS_UP] }), ...lean(0, 0) },
    ],
    g: [
      ...[1, -1].flatMap((s) => [
        pad(METAL, FLOOR, [s * 111, 110, 44], [3.4, 110, 3.4], 1),
        pad(METAL, FLOOR, [s * 111, 2, 44], [9, 2, 22], 1),
        tube(PLATE, FLOOR, [s * 105, 158, 42.6], [s * 105, 158, 45.4], 5),
        rod(METAL, FLOOR, [s * 105, 158, 44], s > 0 ? RIGHT : LEFT, [0, 0, 0]),
      ]),
      tube(METAL, FLOOR, [-111, 219, 44], [111, 219, 44], 2.6),
    ],
    v: 156,
    s: [10, 13],
  },
  band_pull: {
    k: [
      { ...stand({ a: [90, -5, 90, -7, ...THUMBS_UP] }) },
      { ...stand({ a: [90, 76, 90, 72, ...THUMBS_UP] }), c: [-3, 0, 0] },
    ],
    g: [rod(PAD, LEFT, [0, 0, 0], RIGHT, [0, 0, 0], 1.3)],
    v: 128,
    u: 26,
    s: [10, 13],
  },
};
