/** Épaules en isolation, biceps, triceps et avant-bras. */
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
  UNDER,
  cable,
  crate,
  dumbbell,
  dumbbells,
  feet,
  flat,
  lean,
  lie,
  onBench,
  onLegs,
  pad,
  rod,
  seat,
  shortBar,
  sit,
  stand,
  stick,
  tiptoe,
  tower,
  tube,
  upright,
} from '../kit.mjs';

const D = Math.PI / 180;
const RAISE = { s: [10, 13] };
const CURL = { v: 42, s: [10, 14] };
const EXTEND = { v: 122, s: [10, 13] };
const FACING = [-90, 0];
/** Barre EZ : coudée aux prises. */
const ez = (on = HANDS) => [
  tube(METAL, on, [-34, 0, 0], [-15, 0, 0], 1.3),
  tube(METAL, on, [34, 0, 0], [15, 0, 0], 1.3),
  tube(METAL, on, [-15, 0, 0], [-7, 1.8, 0], 1.3),
  tube(METAL, on, [15, 0, 0], [7, 1.8, 0], 1.3),
  tube(METAL, on, [-7, 1.8, 0], [7, 1.8, 0], 1.3),
  ...[1, -1].flatMap((s) => [
    tube(PLATE, on, [s * 33, 0, 0], [s * 37, 0, 0], 10.5),
    tube(METAL, on, [s * 32, 0, 0], [s * 46, 0, 0], 2),
  ]),
];

/** Curl : le bras reste le long du corps, seul l'avant-bras tourne. */
const curl = (x, thumb, { top = 148, arm = 3, base = stand(), wide = 0, up = thumb } = {}) => {
  const b = (Math.asin((x - 18.8) / 63) / D) * 1;
  return [
    { ...base, a: [arm + 1, 7, arm + 20, b - 3 + wide, ...thumb] },
    { ...base, a: [arm + 7, 5, top, b - 6 + wide, ...up] },
  ];
};
/** Extension des coudes, bras fixe : `arm` puis avant-bras de `from` à `to`. */
const extend = (base, arm, [from, to], { b = -3, thumb = OVER, c = b } = {}) =>
  [from, to].map((f) => ({ ...base, a: [arm, b, f, c, ...thumb] }));
const braced = (deg = 6) =>
  onLegs({
    ...stand(),
    p: [0, 91, 0],
    ...lean(deg, deg * 0.4),
    l: feet(11, 9, 6),
    L: tiptoe(-11, -8, 66),
  });
const rope = [
  tube(PAD, LEFT, [0, 0, -6], [0, 0, 8], 1.8),
  tube(PAD, RIGHT, [0, 0, -6], [0, 0, 8], 1.8),
];
const seated = (deg = 6) => sit({ ...lean(-deg, 0) }, { top: 44, back: deg });

/** Pupitre : bras posés sur un plan incliné, assis derrière. */
const preacherBase = sit({ ...lean(16, 14) }, { top: 44, back: -16, foot: 24, x: 22 });
const preacher = (x, thumb, top = 158) =>
  [
    [44, 52],
    [44, top],
  ].map(([a, f]) => ({ ...preacherBase, a: [a, (x - 18.8) / 2, f, (x - 18.8) / 1.4, ...thumb] }));
const desk = [
  pad(PAD, FLOOR, [0, 40.6, -2], [16, 3.4, 15], 2.6),
  pad(METAL, FLOOR, [0, 19, -2], [3, 19, 3], 1),
  pad(PAD, FLOOR, [0, 84, 33.5], [25, 15.5, 3.2], 2.6, -43),
  tube(METAL, FLOOR, [0, 3, 42], [0, 82, 38], 3),
  pad(METAL, FLOOR, [0, 2, 20], [3, 2, 40], 1),
  ...[-16, 56].map((z) => pad(METAL, FLOOR, [0, 2, z], [22, 2, 3], 1)),
];

/** Avant-bras posés sur un banc devant soi, seules les mains bougent. */
const wrists = (thumb, bends) =>
  bends.map((w) => ({
    p: [0, 27, -34],
    ...lean(38, 34),
    r: [0, 20, 0],
    a: [44, -4, 87, -5, ...thumb],
    e: [0, 4, w, 0],
    l: [12, 7.5, -39, 90, 10, -78, 6],
  }));
const wristBench = [
  pad(PAD, FLOOR, [0, 41, 13], [40, 3.4, 15], 2.6),
  ...[1, -1].map((s) => tube(METAL, FLOOR, [s * 30, 0, 13], [s * 30, 38, 13], 2.6)),
];

const DESK = () => ({ v: 62, s: [10, 14] });
/** Fente légère vers l'avant, dos à la poulie. */
const forward = () =>
  onLegs({
    ...stand(),
    p: [0, 88, 8],
    ...lean(24, 14),
    l: feet(11, 32, 6),
    L: tiptoe(-11, -16, 54),
  });
/** Élévation latérale à la poulie basse : le câble passe devant le corps. */
function cableRaise(tilt) {
  return {
    o: 1,
    k: [
      [22, -14, 28, -16],
      [12, 84, 24, 80],
    ].map((a) => ({
      ...stand({ a: [...a, ...AHEAD], A: [-44, 108, tilt / 3, -60, 30, ...THUMBS_UP] }),
    })),
    g: [
      ...tower(12, 30, -62),
      tube(METAL, FLOOR, [-46, 100, tilt / 3], [-46, 118, tilt / 3], 1.7),
      tube(METAL, FLOOR, [-46, 109, tilt / 3], [-62, 109, 34], 1.7),
      rod(METAL, FLOOR, [-60, 12, 30], LEFT, [0, 0, 0]),
      tube(METAL, LEFT, [0, 0, -7], [0, 0, 7], 1.6),
    ],
    v: 18,
    ...RAISE,
  };
}
/** Allongé sur le côté droit, coude gauche contre la hanche : l'avant-bras monte. */
const sideLying = (angles) =>
  angles.map((f) => ({
    p: [0, 22, 0],
    r: [0, 0, -90],
    c: [0, -86, 0],
    h: [0, 0],
    a: [0, 92, f, 0, ...OVER],
    A: [90, 80, 100, -10, 180, 0],
    l: [90, 54, -90, 66, 60, 70],
    L: [90, -52, -90, -66, 60, -70],
  }));
/** Banc incliné vu de derrière, pour le curl araignée. */
const spiderPad = () => {
  const c = [0, 74 + 42 * Math.cos(50 * D) - 16.4 * Math.sin(50 * D)];
  const z = -34 + 42 * Math.sin(50 * D) + 16.4 * Math.cos(50 * D);
  return [
    pad(PAD, FLOOR, [0, c[1], z], [13, 32, 3.2], 2.6, 50),
    tube(METAL, FLOOR, [0, 3, z + 6], [0, c[1] - 4, z + 3], 3),
    ...[-22, 24].map((d) => pad(METAL, FLOOR, [0, 2, z + 4 + d], [22, 2, 3], 1)),
    tube(METAL, FLOOR, [0, 2, z - 18], [0, 2, z + 28], 2.4),
  ];
};
/** Barre au front : bras fixes, légèrement vers l'arrière. */
function skulls(load, x, thumb = OVER) {
  const b = (Math.asin((x - 18.8) / 63) / D) * 1;
  return {
    k: extend(lie(), 192, [190, 292], { b, thumb }),
    g: [...flat(), ...load],
    v: 54,
    u: 20,
    s: [12, 10],
  };
}

export const ARMS = {
  latraise: {
    k: [stand({ a: [4, 9, 10, 8, ...AHEAD] }), stand({ a: [10, 84, 24, 82, ...AHEAD] })],
    g: dumbbells(5.8),
    v: 22,
    ...RAISE,
  },
  latraise_m: {
    k: [
      [0, 12, 88, 6],
      [0, 88, 88, 14],
    ].map((a) => ({ ...sit({ ...lean(-4, 0) }, { top: 46, back: 4 }), a: [...a, ...THUMBS_UP] })),
    g: [
      ...seat(4, { top: 46 }),
      ...[
        [1, LEFT],
        [-1, RIGHT],
      ].flatMap(([s, on]) => [
        // Coussin derrière le coude (à 34 cm du creux de la main), porté par un bras d'axe horizontal.
        tube(PAD, on, [0, 40.5, -7], [0, 40.5, 7], 4.2),
        rod(METAL, FLOOR, [s * 19, 109, -26], on, [0, 46, 0], 2),
      ]),
      tube(METAL, FLOOR, [-19, 109, -26], [19, 109, -26], 2.4),
      tube(METAL, FLOOR, [0, 3, -26], [0, 112, -26], 2.6),
    ],
    v: 26,
    ...RAISE,
  },
  cableleraise: cableRaise(18),
  latraise_cab1: cableRaise(30),
  frontraise: {
    k: [stand({ a: [12, 4, 24, 2, ...OVER] }), stand({ a: [90, 3, 92, 1, ...OVER] })],
    g: dumbbells(5.8),
    v: 58,
    ...RAISE,
  },
  frontraise_d: {
    k: [
      { ...stand({ a: [13, -1, 18, -2, ...THUMBS_UP] }), e: [0, 0, 0, -14] },
      { ...stand({ a: [84, -1, 90, -2, ...THUMBS_UP] }), e: [0, 0, 0, -86] },
    ],
    g: [
      tube(PLATE, HANDS, [0, 0, -2.4], [0, 0, 2.4], 17),
      tube(METAL, HANDS, [0, 0, -3], [0, 0, 3], 4),
    ],
    v: 58,
    ...RAISE,
  },
  frontraise_c: {
    o: 1,
    k: [
      { ...braced(8), a: [14, 3, 24, 1, ...OVER] },
      { ...braced(6), a: [88, 4, 92, 2, ...OVER] },
    ].map((k) => ({ ...k, A: [-23, 82, 4, -80, 10, ...AHEAD] })),
    g: [
      ...tower(12, -72, 16),
      rod(METAL, FLOOR, [16, 12, -70], LEFT, [0, 0, 0]),
      tube(METAL, LEFT, [0, 0, -7], [0, 0, 7], 1.6),
    ],
    v: 62,
    ...RAISE,
  },
  db_ext_rot: { o: 1, k: sideLying([50, 152]), g: dumbbell(LEFT, 5.4), ...RAISE, v: 150, u: 26 },
  cable_ext: {
    o: 1,
    k: [-54, 52].map((b) => ({
      ...stand({ a: [10, 6, 88, b, ...THUMBS_UP], A: [-23, 82, 4, -80, 10, ...AHEAD] }),
    })),
    g: [
      ...tower(116, 30, -78).slice(0, 2),
      tube(PLATE, FLOOR, [-72, 116, 28.6], [-72, 116, 31.4], 5),
      rod(METAL, FLOOR, [-72, 116, 30], LEFT, [0, 0, 0]),
      tube(METAL, LEFT, [0, 0, -7], [0, 0, 7], 1.6),
      pad(PAD, CHEST, [15, 2, 0], [3, 6, 5], 2.4),
    ],
    v: 148,
    ...RAISE,
  },
  curl: { k: curl(25, UNDER), g: dumbbells(), ...CURL },
  curl_alt: {
    k: [
      [AHEAD, UNDER, 0],
      [UNDER, AHEAD, 1],
    ].map((_, i) => ({
      ...stand(),
      a: i ? [3, 8, 11, 6, ...AHEAD] : [10, 5, 148, -2, ...UNDER],
      A: i ? [10, 5, 148, -2, ...UNDER] : [3, 8, 11, 6, ...AHEAD],
    })),
    c: 1,
    g: dumbbells(),
    ...CURL,
    s: [13, 13],
  },
  zottman: {
    k: [
      { a: [4, 9, 23, 6, ...UNDER] },
      { a: [10, 5, 148, -2, ...UNDER] },
      { a: [10, 5, 146, -2, 0, -90] },
      { a: [4, 9, 23, 6, 0, -90] },
    ].map((k) => stand(k)),
    c: 1,
    g: dumbbells(),
    ...CURL,
    s: [9, 9],
  },
  rev_curl: { k: curl(25, OVER, { top: 138 }), g: dumbbells(), ...CURL },
  hammercurl: { k: curl(24, AHEAD, { up: [180, 0] }), g: dumbbells(), ...CURL },
  curl_bb: { k: curl(24, UNDER), g: shortBar(), ...CURL },
  curl_ez: { k: curl(18, UNDER, { wide: -3 }), g: ez(), ...CURL },
  curl_rev_bb: { k: curl(23, OVER, { top: 138 }), g: shortBar(), ...CURL },
  inclinecurl: {
    k: curl(29, UNDER, {
      arm: -2,
      top: 142,
      base: sit({ ...lean(-42, -34), l: feet(19, 44, 12) }, { top: 42, back: 42 }),
    }),
    g: [...seat(42, { top: 42, long: 38 }), ...dumbbells()],
    ...CURL,
    v: 58,
  },
  conccurl: {
    o: 1,
    k: [
      [22, -16, 10, -18],
      [22, -16, 142, -30],
    ].map((a) => ({
      p: [0, 55, 0],
      ...lean(48, 40),
      r: [0, 24, 0],
      c: [48, 6, -10],
      a: [...a, ...UNDER],
      A: [-26, 58, 34, 40, 50, ...AHEAD],
      l: feet(27, 34, 30),
      L: feet(-27, 34, 30),
    })),
    g: [...crate(-4, 17, 44, 22), ...dumbbell(LEFT)],
    ...CURL,
    v: 34,
  },
  curl_spider: {
    k: [
      [2, 0, 8, 0],
      [4, 0, 142, 0],
    ].map((a) => ({
      ...stand(),
      p: [0, 74, -34],
      ...lean(50, 40),
      a: [...a, ...UNDER],
      l: tiptoe(17, -80, 48, { out: 10, pole: [70, 10] }),
    })),
    g: [...spiderPad(), ...dumbbells()],
    ...CURL,
    v: 72,
  },
  preachercurl: {
    k: preacher(22, UNDER),
    g: [...desk, ...shortBar(HANDS, [0, 0, 0], 9)],
    ...DESK(),
  },
  curl_ez_pre: { k: preacher(17, UNDER), g: [...desk, ...ez()], ...DESK() },
  curl_db_pre: {
    o: 1,
    k: preacher(16, UNDER).map((k) => ({ ...k, A: [-18, 88, 26, 20, 60, ...OVER] })),
    g: [...desk, ...dumbbell(LEFT)],
    ...DESK(),
  },
  curl_mach: {
    k: preacher(20, UNDER, 150),
    g: [
      ...desk,
      ...stick(26),
      ...[1, -1].flatMap((s) => [
        rod(METAL, FLOOR, [s * 33, 90, 30], HANDS, [s * 26, 0, 0], 2.2),
        tube(METAL, FLOOR, [s * 33, 0, 33], [s * 33, 90, 30], 2.4),
        tube(PLATE, FLOOR, [s * 35, 90, 30], [s * 39, 90, 30], 8),
      ]),
    ],
    ...DESK(),
  },
  cablebicurl: {
    k: curl(22, UNDER, { base: stand({}, 15), top: 146 }),
    g: [...tower(12, 52), ...cable([0, 12, 50]), ...stick(26)],
    ...CURL,
    v: 58,
  },
  curl_rope: {
    k: curl(17, AHEAD, { base: stand({}, 15), up: [180, 0], wide: -2 }),
    g: [...tower(12, 52), ...cable([0, 12, 50], LEFT), ...cable([0, 12, 50], RIGHT), ...rope],
    ...CURL,
    v: 58,
  },
  curl_bayes: {
    o: 1,
    k: [
      [-38, 6, -34, 4],
      [-26, 6, 104, 0],
    ].map((a) => ({
      ...braced(10),
      a: [...a, ...UNDER],
      A: [-23, 82, 8, -80, 10, ...AHEAD],
    })),
    g: [
      ...tower(14, -84, 20),
      rod(METAL, FLOOR, [20, 14, -82], LEFT, [0, 0, 0]),
      tube(METAL, LEFT, [0, 0, -7], [0, 0, 7], 1.6),
    ],
    ...CURL,
    v: 40,
  },
  triext: {
    k: extend(braced(12), 4, [118, 12], { b: 0, thumb: OVER }),
    g: [...tower(204, 48), ...cable([0, 204, 46]), ...stick(24)],
    ...EXTEND,
  },
  tri_bar: {
    k: extend(braced(12), 4, [118, 12], { b: -3, thumb: OVER }),
    g: [...tower(204, 48), ...cable([0, 204, 46]), ...stick(20)],
    ...EXTEND,
  },
  tri_rope: {
    k: [
      { ...braced(14), a: [4, -1, 116, -14, ...THUMBS_UP] },
      { ...braced(14), a: [2, 2, 8, 7, 70, 0] },
    ],
    g: [...tower(204, 48), ...cable([0, 204, 46], LEFT), ...cable([0, 204, 46], RIGHT), ...rope],
    ...EXTEND,
  },
  tri_1: {
    o: 1,
    k: extend(braced(10), 4, [116, 12], { b: 2, thumb: AHEAD }).map((k) => ({
      ...k,
      A: [-19, 101, 14, -60, 60, ...AHEAD],
    })),
    g: [
      ...tower(204, 48, 18),
      rod(METAL, FLOOR, [18, 204, 46], LEFT, [0, 0, 0]),
      tube(METAL, LEFT, [0, 0, -7], [0, 0, 7], 1.6),
    ],
    ...EXTEND,
  },
  tri_oh_cable: {
    k: [
      { ...forward(), a: [146, 4, 250, -14, ...FACING] },
      { ...forward(), a: [138, 2, 132, -4, ...FACING] },
    ],
    g: [...tower(176, -70), ...cable([0, 176, -68], LEFT), ...cable([0, 176, -68], RIGHT), ...rope],
    v: 74,
    s: [10, 13],
  },
  ohtriext: {
    k: [
      { ...seated(4), a: [176, -10, 184, -14, 180, 0] },
      { ...seated(4), a: [172, -2, 298, -28, 180, 0] },
    ],
    g: [...seat(4, { top: 44, long: 26 }), ...upright(HANDS, [0, -13, 0], 7.2)],
    s: [12, 10],
    v: 34,
  },
  kickback: {
    o: 1,
    k: extend(onBench(), -78, [4, -86], { b: 5, thumb: AHEAD }),
    g: [...flat(), ...dumbbell(LEFT, 5.6)],
    v: 66,
    s: [10, 13],
  },
  skull: skulls(shortBar(HANDS, [0, 0, 0], 13), 20),
  skull_ez: skulls(ez(), 13),
  skull_db: skulls(dumbbells(5.8), 17, FACING),
  tri_mach: {
    k: [
      [48, 0, 152, -4],
      [48, 0, 56, -2],
    ].map((a) => ({ ...preacherBase, a: [...a, ...THUMBS_UP] })),
    g: [
      ...desk,
      ...[
        [1, LEFT],
        [-1, RIGHT],
      ].flatMap(([s, on]) => [
        tube(METAL, on, [0, 0, -7], [0, 0, 7], 1.7),
        rod(METAL, FLOOR, [s * 33, 90, 30], on, [s * 8, 0, 0], 2.2),
        tube(METAL, on, [0, 0, 0], [s * 8, 0, 0], 1.6),
        tube(METAL, FLOOR, [s * 33, 0, 33], [s * 33, 90, 30], 2.4),
      ]),
    ],
    ...DESK(),
    v: 142,
  },
  curl_wrist: {
    k: wrists(UNDER, [-46, 52]),
    g: [...wristBench, ...shortBar(HANDS, [0, 0, 0], 9)],
    v: 52,
    u: 20,
    s: [9, 11],
  },
  ext_wrist: {
    k: wrists(OVER, [50, -52]),
    g: [...wristBench, ...shortBar(HANDS, [0, 0, 0], 8)],
    v: 52,
    u: 20,
    s: [9, 11],
  },
};
