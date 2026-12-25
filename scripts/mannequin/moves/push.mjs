/** Développés, écartés, pompes et dips. */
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
  atChest,
  barbell,
  bench,
  board,
  chestAt,
  crate,
  declined,
  dipBars,
  dumbbell,
  dumbbells,
  feet,
  flat,
  fix,
  joints,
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
  tiptoe,
  tube,
  wall,
} from '../kit.mjs';

const D = Math.PI / 180;
const PRESS = { v: 132, u: 24, s: [12, 11] };
/** Haltères tenus tête-pieds (paumes face à face) ou en travers (paumes vers les pieds). */
const NEUTRAL = [-90, 0];

/**
 * Développé, buste incliné de `tilt` degrés (−90 à plat, −55 incliné, −108 décliné). `from` et
 * `to` : mains dans le repère du buste (écart, hauteur vers la tête, distance devant).
 */
function presses(base, from, to, { pole = [30, 55], thumb = OVER } = {}) {
  const tilt = base.c[0];
  const turn = ([a, b]) => [a - tilt - 90, b];
  return [to, from].map((v) => atChest(base, v, turn(pole), thumb));
}
const onBench = lie();
const inclined = (deg = -56) =>
  sit({ ...lean(deg, deg + 6), l: feet(24, 40, 16) }, { top: 42, back: -deg });
const incline = (deg = -56) => seat(-deg, { top: 42, long: 40, from: -4 });
const headDown = {
  p: [0, 67.4, 13.2],
  ...lean(-108, -104),
  l: [13, 40, 62, 150, 8, 60, 6],
};
const bar = barbell(HANDS, 20);
const small = barbell(HANDS, 17);

/** Assis contre un dossier, pour les machines et les développés au-dessus de la tête. */
const chair = (deg = 8) => sit({ ...lean(-deg, 0) }, { top: 46, back: deg });
/** Bras de machine : une poignée par main, reliée à un axe fixe. */
const levers = (pivot, grip = [0, 0, -8], bar = [0, 0, 8]) =>
  [
    [1, LEFT],
    [-1, RIGHT],
  ].flatMap(([s, on]) => [
    tube(METAL, on, grip, bar, 1.7),
    rod(METAL, FLOOR, [s * pivot[0], pivot[1], pivot[2]], on, bar, 2.2),
  ]);

/** Pompe : mains à plat sous les épaules ; l'angle du corps met les épaules à la bonne hauteur. */
function pushUp(x, { hand = 3.4, toe = 0, pole = [-84, 48], low = 21, fingers = [90, 4] } = {}) {
  const at = (height) => board(height, { toe });
  const tops = at(hand + (x > 30 ? 48 : 54));
  const z = joints({ ...tops, a: [0, 0, 0, 0, 0, 0] })[0].bones[7][3][2];
  const a = [x, hand, +(z + (x < 10 ? -8 : 0)).toFixed(1), ...pole, ...fingers];
  return [
    { ...tops, a },
    { ...at(hand + low), a },
  ];
}
const FLOORED = { m: 2, v: 32, s: [12, 11] };

/** Dips : bras tendus puis épaules à hauteur des coudes, buste penché. */
const dips = (x, y, { legs = [-6, 4, -80, 2, 10, 2], thumb = AHEAD, tilt = 26, low = 32 } = {}) =>
  [
    [8, 61.6],
    [tilt, low],
  ].map(([deg, h]) => {
    const key = { ...stand(), ...lean(deg, deg * 0.6), r: [0, deg * 0.8, 0], l: legs };
    return {
      ...chestAt(key, [0, 27.5, -1.5], [0, y + h, deg === 8 ? 0 : 7]),
      a: [x, y, 0, -90, 18, ...thumb],
    };
  });
const DIP = { v: 58, s: [12, 11] };

/** Smith inclinée : la barre coulisse à la verticale, au-dessus du haut de la poitrine. */
function smithIncline() {
  const [top, low] = presses(inclined(), [36, 22, 13.5], [34, 48, 50]);
  top.a[2] = low.a[2] = -32;
  return [top, low];
}
/** Écartés : bras presque tendus, ouverts jusqu'à la hauteur des épaules. */
const fly = (base, up = 0) =>
  [
    [6, -4],
    [80, 70],
  ].map(([b, c]) => ({ ...base, a: [180 - up, b, 184 - up, c, ...NEUTRAL] }));
/** Développé assis à la machine : coudes un peu sous les épaules. */
const machinePress = (from, to) =>
  presses(chair(), from, to, { pole: [43, 50], thumb: OVER }).reverse();
/** Montants d'une machine et leur traverse. */
const frame = (y, z, x) => [
  tube(METAL, FLOOR, [-x, y, z], [x, y, z], 2.4),
  ...[1, -1].map((s) => tube(METAL, FLOOR, [s * x, 0, z], [s * x, y, z], 2.6)),
  tube(METAL, FLOOR, [-x, 3, z], [x, 3, z], 2.4),
];
/** Vis-à-vis à la poulie, pieds décalés. */
const cableFly = (from, to, deg) =>
  [from, to].map((v) => ({
    ...stand({ a: [...v, ...THUMBS_UP] }),
    ...onLegs({
      p: [0, 90, 4],
      l: feet(10, 20, 6),
      L: tiptoe(-10, -12, 60),
    }),
    ...lean(deg, deg * 0.5),
  }));
const crossover = (y) => [
  ...[1, -1].flatMap((s) => [
    pad(METAL, FLOOR, [s * 111, 110, -14], [3.4, 110, 3.4], 1),
    pad(METAL, FLOOR, [s * 111, 2, -14], [9, 2, 22], 1),
    tube(PLATE, FLOOR, [s * 105, y, -15.4], [s * 105, y, -12.6], 5),
    rod(METAL, FLOOR, [s * 105, y, -14], s > 0 ? LEFT : RIGHT, [0, 0, 0]),
    tube(METAL, s > 0 ? LEFT : RIGHT, [0, 0, -7], [0, 0, 7], 1.6),
  ]),
  tube(METAL, FLOOR, [-111, 219, -14], [111, 219, -14], 2.6),
];
const CABLE = { v: 24, s: [12, 15] };
/** Développé vertical : barre au menton, puis bras tendus. `x` : écart des mains en bas. */
const tall = () => onLegs(stand({}, 15), 0.3);
const up = (key, x, thumb = OVER) => {
  const b = 180 - Math.asin((x - 18.8) / 62.4) / D;
  return fix({ ...key, a: [0, b, 0, b, ...thumb] }, [60, 60], thumb);
};
function vertical(key, x, thumb = OVER, end = x, z = 11) {
  const low = atChest(key, [x, 33, z], [z ? 20 : 0, z ? 24 : 60], thumb);
  const high = up(key, end, thumb);
  const mid = high.a.map((v, i) => (i < 3 ? (v + low.a[i]) / 2 : i < 5 ? [16, 58][i - 3] : v));
  if (thumb === OVER) mid[0] += 4;
  if (z) mid[2] += 2.5;
  return [low, { ...key, a: mid }, high];
}
const SHOULDER = { v: 142, s: [5.5, 7] };

export const PUSH = {
  bp: { k: presses(onBench, [36, 14, 13.5], [34, 27, 60]), g: [...flat(), ...bar], ...PRESS },
  cgbp: {
    k: presses(onBench, [19, 11, 14], [19, 26, 62], { pole: [40, 22] }),
    g: [...flat(), ...bar],
    ...PRESS,
  },
  smith_bp: {
    k: presses(onBench, [36, 17, 13.5], [34, 17, 60]),
    g: [...flat(), ...rails(-28, 58), ...bar],
    ...PRESS,
  },
  ibp: {
    k: presses(inclined(), [36, 19, 13.5], [33, 48, 52]),
    g: [...incline(), ...bar],
    ...PRESS,
    v: 46,
    u: 20,
  },
  smith_ibp: {
    k: smithIncline(),
    g: [...incline(), ...rails(-32, 58), ...bar],
    ...PRESS,
    v: 46,
    u: 20,
  },
  declinebp: {
    k: presses(headDown, [36, 12, 13.5], [34, 14, 60]),
    g: [...declined(), ...bar],
    ...PRESS,
    v: 118,
  },
  floor_press: {
    k: presses(
      { ...onBench, p: [0, 13, 20], l: [16, 8.5, 62, 150, 14, 90, 12] },
      [36, 14, 28],
      [34, 26, 60],
      {
        pole: [30, 60],
      },
    ),
    g: bar,
    ...PRESS,
    v: 118,
  },
  jm_press: {
    k: presses(onBench, [19, 26, 24], [19, 28, 62], { pole: [112, 14] }),
    g: [...flat(), ...small],
    ...PRESS,
    v: 44,
    u: 20,
  },
  dbbp: {
    k: presses(onBench, [42, 17, 14], [20, 27, 61]),
    g: [...flat(), ...dumbbells(7.4)],
    ...PRESS,
  },
  dbibp: {
    k: presses(inclined(), [42, 21, 14], [20, 48, 52]),
    g: [...incline(), ...dumbbells(7.4)],
    ...PRESS,
    v: 46,
    u: 20,
  },
  db_dbp: {
    k: presses(headDown, [42, 14, 14], [20, 14, 60]),
    g: [...declined(), ...dumbbells(7.4)],
    ...PRESS,
    v: 118,
  },
  db_fly: { k: fly(onBench), g: [...flat(), ...dumbbells(6.4)], ...PRESS },
  idb_fly: { k: fly(inclined(), 26), g: [...incline(), ...dumbbells(6.4)], ...PRESS, v: 46, u: 20 },
  chest_mach: {
    k: machinePress([35, 16, 13], [24, 18, 56]),
    g: [...seat(8, { top: 46 }), ...levers([44, 178, -26]), ...frame(178, -26, 44)],
    ...PRESS,
    v: 56,
    u: 9,
  },
  ibp_mach: {
    k: machinePress([32, 22, 15], [22, 52, 52]),
    g: [...seat(8, { top: 46 }), ...levers([48, 178, -30]), ...frame(178, -30, 48)],
    ...PRESS,
    v: 56,
    u: 9,
  },
  dbp_mach: {
    k: machinePress([35, 10, 12], [24, -12, 50]),
    g: [...seat(8, { top: 46 }), ...levers([49, 178, -30]), ...frame(178, -30, 49)],
    ...PRESS,
    u: 9,
    v: 40,
  },
  pecdeck: {
    k: [
      [90, 84, 90, 74],
      [90, 10, 90, -14],
    ].map((v) => ({ ...chair(), a: [...v, ...THUMBS_UP] })),
    g: [
      ...seat(8, { top: 46 }),
      ...[
        [1, LEFT],
        [-1, RIGHT],
      ].flatMap(([s, on]) => [
        tube(METAL, on, [0, 0, -9], [0, 0, 9], 1.7),
        rod(METAL, FLOOR, [s * 19, 178, -4], on, [0, 0, 9], 2.2),
      ]),
      ...frame(178, -24, 19),
      tube(METAL, FLOOR, [19, 178, -24], [19, 178, -4], 2.4),
      tube(METAL, FLOOR, [-19, 178, -24], [-19, 178, -4], 2.4),
    ],
    v: 40,
    s: [12, 15],
  },
  fly: { k: cableFly([90, 82, 92, 70], [84, 8, 86, -16], 12), g: crossover(150), ...CABLE },
  lowfly: { k: cableFly([-14, 42, -6, 36], [92, 6, 104, -14], 6), g: crossover(12), ...CABLE },
  highfly: { k: cableFly([120, 74, 100, 62], [36, 6, 46, -18], 14), g: crossover(206), ...CABLE },
  pushup: { k: pushUp(23), ...FLOORED },
  pushup_wide: { k: pushUp(42, { pole: [-84, 76] }), ...FLOORED },
  pushup_dia: { k: pushUp(5, { pole: [-84, 26], fingers: [90, -34], low: 24 }), ...FLOORED },
  pushup_inc: { k: pushUp(23, { hand: 45.4, low: 20 }), g: bench(58, 15, 42, 40), ...FLOORED },
  pushup_dec: { k: pushUp(23, { toe: 44 }), g: crate(-88, 18, 42, 26), ...FLOORED },
  hspu: {
    k: [63, 34].map((y) => ({
      p: [0, y + 52.5, -4],
      ...lean(182, 172),
      a: [25, 3.4, -4, -60, 52, 90, 6],
      l: [184, 5, 181, 3, 182, 3],
    })),
    m: 2,
    g: [wall(-26, { top: 208 })],
    v: 48,
    s: [13, 12],
  },
  dip: { k: dips(27, 108), g: dipBars(106, 27), ...DIP },
  dip_assist: {
    k: dips(27, 122, { legs: [8, 6, -88, 4, 0, 4], tilt: 16 }),
    g: [
      ...dipBars(120, 27),
      pad(PAD, LTHIGH, [-9, -48.5, 0], [20, 3.4, 12], 2.4),
      rod(METAL, FLOOR, [0, 16, 38], LTHIGH, [-9, -52, 6], 2.4),
      tube(METAL, FLOOR, [0, 0, 38], [0, 178, 38], 3.4),
    ],
    ...DIP,
  },
  ring_dip: { k: dips(29, 108, { thumb: [90, 14] }), g: rings(262, 44), ...DIP },
  dip_bench: {
    k: [
      [49.2, 6],
      [23, 9],
    ].map(([y, z]) => ({
      p: [0, y, z],
      ...lean(-4, 2),
      a: [21, 47.4, -12, -90, 10, 90, 0],
      l: [9, 50, 84, 130, 4, 152, 6],
    })),
    m: 2,
    g: [...bench(-25, 15, 44, 44), ...bench(88, 14, 42, 36)],
    s: [12, 11],
    v: 138,
  },
  dip_mach: {
    k: [
      [24, 92, 8],
      [22, 57, 8],
    ].map(([x, y, z]) => ({ ...chair(4), a: [x, y, z, -90, 22, ...AHEAD] })),
    g: [
      ...seat(4, { top: 46 }),
      ...levers([34, 46, 66]),
      ...frame(46, 66, 34),
      tube(PAD, FLOOR, [-20, 69, 26], [20, 69, 26], 4.4),
    ],
    s: [11, 13],
    v: 140,
  },
  ohp: { k: vertical(tall(), 25), g: bar, ...SHOULDER },
  ohp_seat: {
    k: vertical(chair(2), 26),
    g: [...seat(4, { top: 46, long: 24 }), ...bar],
    ...SHOULDER,
  },
  smith_ohp: {
    k: vertical(chair(4), 28),
    g: [...seat(4, { top: 46, long: 34 }), ...rails(10, 58), ...bar],
    ...SHOULDER,
  },
  machohp: {
    k: vertical(chair(6), 32, AHEAD, 24),
    g: [...seat(6, { top: 46 }), ...levers([46, 152, -44]), ...frame(152, -44, 46)],
    ...SHOULDER,
  },
  db_ohp: {
    k: vertical(chair(4), 38, OVER, 19, 0),
    g: [...seat(4, { top: 46, long: 34 }), ...dumbbells()],
    ...SHOULDER,
  },
  arnold: {
    k: [
      atChest(chair(4), [15, 28, 22], [30, 8], [-90, 90]),
      atChest(chair(4), [36, 42, 6], [10, 74], [-90, -20]),
      up(chair(4), 19, [-90, -90]),
    ],
    g: [...seat(4, { top: 46, long: 34 }), ...dumbbells()],
    ...SHOULDER,
    s: [7, 8],
    v: 40,
  },
  db_ohp_1: {
    o: 1,
    k: vertical(tall(), 36, OVER, 19, 0).map((k, i) => ({
      ...k,
      A: [-23, 82, 4, -80, 10, ...AHEAD],
      c: [0, i === 2 ? -4 : 0, 0],
    })),
    g: dumbbell(LEFT),
    ...SHOULDER,
  },
};
