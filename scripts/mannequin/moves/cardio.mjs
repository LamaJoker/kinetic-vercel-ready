/** Cardio et sauts : des boucles, sans début ni fin. */
import {
  AHEAD,
  FLOOR,
  HANDS,
  HEAD,
  LEFT,
  LFOOT,
  METAL,
  OVER,
  PAD,
  PELVIS,
  PLATE,
  RFOOT,
  RIGHT,
  THUMBS_UP,
  atChest,
  board,
  crate,
  feet,
  fix,
  gait,
  hoop,
  lean,
  onLegs,
  pad,
  rod,
  stand,
  stick,
  tiptoe,
  tube,
} from '../kit.mjs';

const D = Math.PI / 180;
const both = (f) => [...f(1, LEFT, LFOOT), ...f(-1, RIGHT, RFOOT)];
const base = (z, half = 22) => pad(METAL, FLOOR, [0, 2, z], [half, 2, 3], 1);

/** Muscles sollicités (numéros : MUSCLES, scripts/mannequin/sculpt.mjs), aides ensuite. */
const LEGS = [
  [17, 14],
  [18, 19],
];

// ─── Courir ─────────────────────────────────────────────────────────────────
/** Bras fléchis qui s'opposent aux jambes, à l'instant `t` d'une foulée (0 à 1). */
const swing = (t, { wide = 30, back = -8, elbow = 90 } = {}) => {
  const arm = (u) => {
    const a = back - wide * Math.cos(2 * Math.PI * u);
    const front = (a - back) / wide;
    return [
      a,
      9 - 3 * front,
      a + elbow + 8 * front,
      -8 - 10 * Math.max(0, front),
      ...THUMBS_UP,
    ].map((v) => +v.toFixed(1));
  };
  return { a: arm(t), A: arm(t + 0.5), c: +(7 * Math.cos(2 * Math.PI * t)).toFixed(1) };
};
/**
 * Foulée : huit places de la cheville (hauteur, avancée, orientation du pied) depuis l'appui ;
 * la jambe droite a une demi-foulée d'avance. `hips` : hauteur du bassin aux quatre premières.
 */
function run(foot, hips, { deg = 5, lift = 0, x = 7, ...arms } = {}) {
  const at = (i, s) => {
    const [y, z, a] = foot[i % 8];
    return [s * x, y + lift, z, 96, 3, a, 3];
  };
  return hips.map((y, i) => {
    const { a, A, c } = swing(i / 8, arms);
    return {
      p: [0, y + lift, 0],
      r: [0, deg, 0],
      c: [deg, 0, c],
      h: [2, -c * 0.8],
      ...{ a, A, l: at(i, 1), L: at(i + 4, -1) },
    };
  });
}
const JOG = [
  [9.5, 16, 98],
  [8.5, -6, 90],
  [14.9, -27.3, 55],
  [34, -43, 22],
  [43, -26, 28],
  [35, 6, 62],
  [24, 31, 90],
  [15, 29, 101],
];
const JOG_HIPS = [89.6, 86.8, 91.6, 93.4];
const DASH = [
  [14.5, 9, 78],
  [13, -17, 68],
  [17.5, -41, 40],
  [46, -46, 12],
  [56, -14, 34],
  [55, 16, 78],
  [47, 38, 92],
  [24, 36, 96],
];
const MARCH = [
  [10.5, 0, 82],
  [13.5, -1, 70],
  [22, -5, 52],
  [36, 4, 62],
  [50, 27, 78],
  [38, 22, 74],
  [20, 8, 66],
  [12.5, 1, 72],
];

// ─── Pédaler ────────────────────────────────────────────────────────────────
const CRANK = 17;
/** Avant du pied sur la pédale, `phi` degrés après le haut du tour. */
const onPedal = (phi, x, [y, z]) => {
  const [c, s] = [Math.cos(phi * D), Math.sin(phi * D)];
  return tiptoe(x, +(z + CRANK * s).toFixed(2), +(75.5 + 4 * c + 13 * s).toFixed(1), {
    y: +(y + CRANK * c + 1.2).toFixed(2),
    out: 3,
    pole: [95, 3],
  });
};
const pedalling = (hub, pose) =>
  [0, 45, 90, 135].map((phi) => ({
    ...pose(phi),
    l: onPedal(phi, 10, hub),
    L: onPedal(phi + 180, -10, hub),
  }));
const cranks = ([y, z], r = 11) => [
  tube(PLATE, FLOOR, [-2, y, z], [2, y, z], r),
  tube(METAL, FLOOR, [-4, y, z], [4, y, z], 2.2),
  ...both((s, _, foot) => [
    pad(PLATE, foot, [0, -9.7, 13], [5, 1.2, 4.5], 0.8),
    rod(METAL, FLOOR, [s * 5, y, z], foot, [-s * 5, -9.7, 13], 1.4),
  ]),
];
const saddle = ([, y, z]) => pad(PAD, FLOOR, [0, y - 13.4, z - 1], [8.5, 2.6, 13], 2.5);

/** Pédale d'elliptique : une barre portée par une roue à l'arrière et un rail à l'avant. */
const GLIDE = { y: 30, z: -60, r: 20, long: 112, rail: 22, at: 66 };
function glide(phi, x) {
  const { y, z, r, long, rail, at } = GLIDE;
  const wheel = [y + r * Math.cos(phi * D), z + r * Math.sin(phi * D)];
  const dy = (rail - wheel[0]) / long;
  const dz = Math.sqrt(1 - dy * dy);
  const point = [wheel[0] + at * dy, wheel[1] + at * dz];
  const a = Math.atan2(dz, -dy) / D;
  // De la barre à la cheville : 11,4 cm au-dessus, 4 cm en arrière.
  return [x, point[0] + 11.4 * dz - 4 * dy, point[1] - 11.4 * dy - 4 * dz, 94, 3, a, 3].map(
    (v) => +v.toFixed(2),
  );
}

// ─── Sauter ─────────────────────────────────────────────────────────────────
const crouch = (y, deg, a, o = {}) => ({
  ...stand(),
  p: [0, y, -(92 - y) * 0.42],
  ...lean(deg, deg * 0.2),
  l: feet(12, 0, 10),
  a: [a, 10, a + 14, 6, ...AHEAD],
  ...o,
});
/** Pieds en l'air ou sur la pointe : `y` = hauteur du bout des pieds. */
const airborne = (y, a, o = {}) => {
  const key = { ...stand(), l: tiptoe(12, 13, 46, { y }), a: [a, 10, a + 8, 6, ...AHEAD], ...o };
  return onLegs({ ...key, p: [0, 90, 2] }, 0.6);
};
const shifted = (key, dy, dz) => ({
  ...key,
  p: [key.p[0], key.p[1] + dy, key.p[2] + dz],
  ...Object.fromEntries(
    ['l', 'L']
      .filter((f) => key[f])
      .map((f) => [f, key[f].map((v, i) => v + [0, dy, dz, 0, 0, 0, 0][i])]),
  ),
});

/** Corde : demi-boucle qui part des mains et passe sous les pieds. */
const ROPE = [
  [28, 0],
  [37, -20],
  [41, -42],
  [38, -63],
  [29, -80],
  [15, -90],
  [0, -93],
];
const skipping = (turn, y, { knees = 0, tip = 0, hand = 96 } = {}) => ({
  ...onLegs({ ...stand(), p: [0, 90, 3], l: tiptoe(6, 13, 62 - tip, { y }) }, 0.5 + knees),
  a: [28, hand, 11, -70, 24, 60, 70],
  e: [0, 0, 0, turn],
});

/** Burpee : mains toujours données par leur place, au sol comme en l'air. */
const down = (height) => board(height, { x: 10, z: -100, look: 16 });
const planted = [21, 3.2, 32, -80, 40, 90, 6];
const tucked = {
  p: [0, 50, -20],
  ...lean(83, 52),
  l: tiptoe(15, 2, 62, { out: 16, pole: [92, 24] }),
  a: planted,
};

/** Crawl : huit places du bras (haut, puis avant-bras) depuis l'allonge vers l'avant. */
const STROKE = [
  [94, 4, 90, 2],
  [66, 12, 34, -4],
  [22, 22, 8, -10],
  [-44, 14, -28, -4],
  [-90, 6, -84, 2],
  [-140, 34, -58, 14],
  [-196, 40, -276, 22],
  [-248, 20, -288, 8],
];
const WATER = 72;
const crawl = [0, 1, 2, 3].map((i) => {
  const roll = [30, 26, 6, -20][i];
  const kick = [12, -10, 12, -10][i];
  return {
    p: [0, WATER, 0],
    r: [0, 90, roll * 0.6],
    c: [90, 0, roll],
    h: [84, -roll * 0.9 + (i === 3 ? 26 : 0)],
    a: [...STROKE[i], ...OVER],
    A: [...STROKE[i + 4], ...OVER],
    l: [-90 - kick * 0.7, 3, -90 + kick, 2, -62 + kick, 4],
    L: [-90 + kick * 0.7, 3, -90 - kick * 0.4, 2, -62 - kick, 4],
  };
});

/** Rameur : jambes, buste, puis bras ; le retour se fait dans l'ordre inverse. */
function rowing() {
  const seated = (z, c, h) => ({
    p: [0, 47, z],
    r: [0, 4, 0],
    c: [c, 0, 0],
    h: [h, 0],
    l: [10, 30, 66, 150, 10, 132, 4],
  });
  const straight = (key, a) => fix({ ...key, a: [a, -1, a, -2, ...OVER] }, [-60, 40], OVER);
  return [
    { ...straight(seated(24, 32, 14), 82), e: [0, 3, 0, 0] },
    { ...straight(seated(4, 26, 10), 76), e: [0, 2, 0, 0] },
    { ...straight(seated(-13, 6, 2), 72), e: [0, 1, 0, 0] },
    { ...atChest(seated(-14, -16, -6), [19, 5, 17], [-70, 24]), e: [0, -1, 0, 0] },
  ];
}

/** Saut sur la caisse, redressement, puis descente en marchant : un pied après l'autre. */
function boxJump() {
  const [TOP, START, ON] = [46, -34, 18];
  const floor = (key) => shifted(key, 0, START);
  const onBox = (key) => shifted(key, TOP, ON);
  const step = feet(12, ON - 4, 10, TOP);
  return [
    { ...floor(onLegs(stand(), 0.5)), a: [2, 9, 10, 6, ...AHEAD] },
    floor(crouch(66, 34, -46)),
    floor(airborne(0, 70)),
    {
      ...onBox({ ...crouch(66, 30, 100), l: [12, 32, -21, 110, 10, 74, 8] }),
      p: [0, 126, -10],
    },
    onBox(crouch(66, 34, 60)),
    { ...onBox(onLegs(stand(), 0.5)), a: [2, 9, 10, 6, ...AHEAD] },
    {
      ...{ p: [3, 118, 2], ...lean(18, 14), a: [10, 14, 34, 4, ...AHEAD] },
      ...{ l: step, L: [-12, 68, -22, 70, 6, 50, 6] },
    },
    {
      ...{ p: [0, 92, -20], ...lean(22, 14), a: [14, 14, 40, 4, ...AHEAD] },
      ...{ l: step, L: feet(-12, START, 10) },
    },
    {
      ...{ p: [-3, 91.4, START + 2], ...lean(6, 4), a: [6, 10, 18, 5, ...AHEAD] },
      ...{ l: [12, 66, -22, 80, 6, 56, 6], L: feet(-12, START, 10) },
    },
  ].map((k) => ({ L: [-k.l[0], ...k.l.slice(1)], ...k }));
}

export const CARDIO = {
  walk: {
    k: gait({}, { up: 2, stride: 30 }).map((k, i) => {
      const s = i ? 2 : 24;
      return {
        ...k,
        a: [-s, 8, 8 - s, 4, ...AHEAD],
        A: [s, 8, s + 14, 2, ...AHEAD],
        c: [2, 0, i ? 0 : 6],
        h: [0, i ? 0 : -5],
      };
    }),
    c: 2,
    v: 62,
    s: [3, 3],
    w: [
      [19, 14],
      [17, 18],
    ],
  },
  run_out: {
    k: run(JOG, JOG_HIPS),
    c: 2,
    v: 64,
    s: [1.1, 1.1],
    w: [
      [17, 18, 19],
      [14, 21],
    ],
  },
  sprint: {
    k: run(DASH, [92, 89.4, 91.4, 95], { deg: 10, wide: 50, back: -4 }),
    c: 2,
    v: 66,
    s: [0.9, 0.9],
    w: [
      [18, 14, 17],
      [19, 21],
    ],
  },
  highknees: {
    k: run(MARCH, [90.4, 91.4, 95, 94], { deg: 0, wide: 36, back: -4 }),
    c: 2,
    v: 54,
    s: [1, 1],
    w: [
      [21, 17],
      [19, 9],
    ],
  },
  treadmill: {
    k: run(JOG, JOG_HIPS, { lift: 17.6 }),
    c: 2,
    g: [
      pad(METAL, FLOOR, [0, 7.5, 2], [35, 5.5, 84], 2),
      pad(PLATE, FLOOR, [0, 14.6, 0], [24, 2.4, 78], 1),
      ...[1, -1].flatMap((s) => [
        tube(METAL, FLOOR, [s * 33, 10, 62], [s * 33, 122, 72], 2.8),
        tube(METAL, FLOOR, [s * 33, 104, 70], [s * 33, 104, 28], 2),
        tube(METAL, FLOOR, [s * 33, 104, 28], [s * 33, 10, 44], 2),
      ]),
      pad(PLATE, FLOOR, [0, 124, 74], [35, 10, 3], 2, -26),
    ],
    v: 56,
    s: [1.1, 1.1],
    w: [
      [17, 18, 19],
      [14, 21],
    ],
  },
  stairs: {
    k: [
      [13, 45],
      [29, 29],
    ].map(([y, Y], i) => {
      const s = i ? 0 : 16;
      return {
        p: [i ? 0 : 2.5, 104.4, 2],
        ...lean(9, 4),
        a: [s - 4, 10, s + 74, -6, ...THUMBS_UP],
        A: [-s - 4, 10, 74 - s, -6, ...THUMBS_UP],
        l: feet(12, 8, 4, y),
        L: feet(-12, 8, 4, Y),
      };
    }),
    c: 2,
    g: [
      ...both((s, _, foot) => [
        pad(PLATE, foot, [0, -10, 5], [8, 1.5, 17], 1),
        rod(METAL, FLOOR, [s * 12, 24, 74], foot, [0, -11, 14], 2.2),
        tube(METAL, FLOOR, [s * 30, 4, 62], [s * 30, 108, 62], 2.4),
        tube(METAL, FLOOR, [s * 30, 108, 62], [s * 30, 112, 8], 2),
        tube(METAL, FLOOR, [s * 30, 112, 8], [s * 30, 4, -14], 2),
        pad(METAL, FLOOR, [s * 30, 2, 24], [3, 2, 46], 1),
      ]),
      base(68, 32),
      pad(METAL, FLOOR, [0, 20, 74], [16, 18, 8], 3),
      tube(METAL, FLOOR, [0, 30, 74], [0, 130, 66], 3),
      pad(PLATE, FLOOR, [0, 134, 64], [17, 11, 2.6], 2, -20),
      tube(METAL, FLOOR, [-30, 108, 62], [30, 108, 62], 2),
    ],
    v: 58,
    s: [5, 5],
    w: [
      [14, 17],
      [18, 19],
    ],
  },
  bike: {
    k: pedalling([34, 0], () => ({
      p: [0, 110.6, -24],
      ...lean(26, 12),
      a: [21, 121, 42, -24, 34, ...OVER],
    })),
    c: 2,
    g: [
      ...cranks([34, 0]),
      saddle([0, 110.6, -24]),
      tube(METAL, FLOOR, [0, 8, -8], [0, 96, -24], 3),
      tube(METAL, FLOOR, [0, 6, -44], [0, 6, 58], 3),
      ...[base(-44), base(58)],
      tube(METAL, FLOOR, [0, 6, 44], [0, 116, 40], 3),
      tube(PLATE, FLOOR, [-2.4, 32, 46], [2.4, 32, 46], 24),
      tube(METAL, FLOOR, [-30, 121, 42], [30, 121, 42], 1.7),
      pad(PLATE, FLOOR, [0, 130, 46], [10, 7, 2], 1.6, -30),
    ],
    v: 62,
    s: [1.4, 1.4],
    w: LEGS,
  },
  assault_bike: {
    k: pedalling([34, 0], (phi) => {
      const lever = (s) => {
        const t = (4 - s * 10 * Math.sin(phi * D)) * D;
        return [40 + 82 * Math.cos(t), 14 + 82 * Math.sin(t)].map((v) => +v.toFixed(2));
      };
      return {
        p: [0, 110.6, -24],
        ...lean(18, 8),
        c: [18, 0, +(9 * Math.sin(phi * D)).toFixed(1)],
        h: [4, -(6 * Math.sin(phi * D)).toFixed(1)],
        a: [22, ...lever(1), -40, 26, ...THUMBS_UP],
        A: [-22, ...lever(-1), -40, 26, ...THUMBS_UP],
      };
    }),
    c: 2,
    g: [
      ...cranks([34, 0]),
      saddle([0, 110.6, -24]),
      tube(METAL, FLOOR, [0, 8, -8], [0, 96, -24], 3),
      tube(METAL, FLOOR, [0, 6, -44], [0, 6, 78], 3),
      ...[base(-44), base(78)],
      hoop(METAL, FLOOR, [0, 46, 56], [1, 0, 0], 33, 1.6),
      ...[0, 45, 90, 135].map((a) => {
        const [c, s] = [31 * Math.cos(a * D), 31 * Math.sin(a * D)];
        return tube(PLATE, FLOOR, [0, 46 - c, 56 - s], [0, 46 + c, 56 + s], 2.2);
      }),
      ...both((s) => [tube(METAL, FLOOR, [s * 19, 40, 14], [s * 26, 40, 14], 2)]),
      ...both((s, hand) => [
        rod(METAL, FLOOR, [s * 24, 40, 14], hand, [0, 0, -6], 1.9),
        tube(PAD, hand, [0, 0, -7], [0, 0, 8], 2),
      ]),
    ],
    v: 58,
    s: [1.4, 1.4],
    w: [
      [17, 14],
      [18, 2, 12, 6],
    ],
  },
  bike_out: {
    k: pedalling([28, 0], () => ({
      p: [0, 104.6, -24],
      ...lean(43, 22),
      a: [21, 101, 46, -20, 30, ...OVER],
    })),
    c: 2,
    g: [
      ...cranks([28, 0], 9),
      saddle([0, 104.6, -24]),
      hoop(PLATE, FLOOR, [0, 34, -43], [1, 0, 0], 32.4, 1.5),
      hoop(PLATE, FLOOR, [0, 34, 60], [1, 0, 0], 32.4, 1.5),
      ...[
        [28, 0, 91, -22, 1.6],
        [80, -18, 84, 38, 1.6],
        [28, 0, 76, 41, 1.9],
        [28, 0, 34, -43, 1.1],
        [80, -18, 34, -43, 1.1],
        [92, 36, 74, 42, 2],
        [74, 42, 34, 60, 1.4],
        [92, 36, 101, 46, 1.4],
      ].map(([y, z, Y, Z, r]) => tube(METAL, FLOOR, [0, y, z], [0, Y, Z], r)),
      ...[-43, 60].map((z) => tube(METAL, FLOOR, [-4, 34, z], [4, 34, z], 2)),
      tube(METAL, FLOOR, [-27, 101, 46], [27, 101, 46], 1.5),
      pad(PLATE, HEAD, [0, 15.4, -1], [9, 6.8, 12], 6.7, 8),
    ],
    v: 72,
    s: [1.4, 1.4],
    w: LEGS,
  },
  elliptical: {
    k: [0, 45, 90, 135].map((phi) => {
      const s = Math.sin(phi * D);
      const lever = (side) => {
        const t = (-9 - side * 11 * s) * D;
        return [66 + 74 * Math.cos(t), 50 + 74 * Math.sin(t)].map((v) => +v.toFixed(2));
      };
      return {
        p: [0, 110.4, 0],
        ...lean(5, 2),
        c: [5, 0, +(8 * s).toFixed(1)],
        h: [2, +(-6 * s).toFixed(1)],
        a: [25, ...lever(1), -40, 28, ...THUMBS_UP],
        A: [-25, ...lever(-1), -40, 28, ...THUMBS_UP],
        l: glide(phi, 11),
        L: glide(phi + 180, -11),
      };
    }),
    c: 2,
    g: [
      ...both((s, hand, foot) => [
        pad(PLATE, foot, [0, -9.7, 4], [7, 1.2, 17], 0.9),
        tube(METAL, foot, [0, -11.4, 4 - GLIDE.at], [0, -11.4, 48], 1.8),
        rod(METAL, FLOOR, [s * 5, GLIDE.y, GLIDE.z], foot, [-s * 6, -11.4, 4 - GLIDE.at], 1.8),
        rod(METAL, FLOOR, [s * 26, 66, 50], hand, [0, 0, -6], 1.9),
        tube(PAD, hand, [0, 0, -7], [0, 0, 9], 2),
        tube(METAL, FLOOR, [s * 26, 66, 50], [0, 66, 56], 2),
        tube(METAL, FLOOR, [s * 11, 17, -4], [s * 11, 17, 62], 1.6),
      ]),
      tube(PLATE, FLOOR, [-4, GLIDE.y, GLIDE.z], [4, GLIDE.y, GLIDE.z], 25),
      tube(METAL, FLOOR, [0, 5, -84], [0, 5, 66], 3),
      ...[base(-84), base(64, 26)],
      tube(METAL, FLOOR, [0, 5, 60], [0, 132, 54], 3),
      pad(PLATE, FLOOR, [0, 138, 52], [14, 9, 2.4], 2, -24),
      tube(METAL, FLOOR, [-11, 14, 62], [11, 14, 62], 2),
    ],
    v: 58,
    s: [1.7, 1.7],
    w: [
      [17, 14],
      [18, 2, 12, 6],
    ],
  },
  rower: {
    k: rowing(),
    g: [
      pad(PAD, PELVIS, [0, -13.4, -1], [13, 2.4, 11], 2),
      pad(METAL, FLOOR, [0, 27, 2], [3.4, 2.6, 82], 1),
      tube(METAL, FLOOR, [0, 26, -72], [0, 2, -72], 2.4),
      base(-72, 18),
      tube(METAL, FLOOR, [0, 26, 80], [0, 2, 98], 2.6),
      base(100, 22),
      tube(PLATE, FLOOR, [-6, 34, 100], [6, 34, 100], 25),
      ...[1, -1].map((s) => pad(PLATE, FLOOR, [s * 10, 26, 76.4], [5.6, 13, 1.4], 1, 48)),
      ...stick(22),
      rod(METAL, FLOOR, [0, 52, 88], HANDS, [0, 0, 0]),
    ],
    v: 72,
    s: [9, 14],
    w: [
      [17, 7, 6],
      [14, 18, 8, 11],
    ],
  },
  jumprope: {
    k: [
      skipping(0, 9, { tip: 14, hand: 99.4 }),
      skipping(90, 0),
      skipping(180, 0, { knees: 2.6, tip: -6 }),
      skipping(270, 0, { knees: 1 }),
    ],
    c: 1,
    g: [
      ...[1, -1].flatMap((s) =>
        ROPE.slice(1).map(([x, y], i) =>
          tube(PAD, HANDS, [s * ROPE[i][0], ROPE[i][1], 0], [s * x, y, 0], 0.7),
        ),
      ),
      ...both((s, hand) => [tube(PLATE, hand, [0, 0, -5], [0, 0, 9], 1.6)]),
    ],
    s: [1.6, 1.6],
    w: [[19], [17, 13]],
    v: 146,
  },
  jacks: {
    k: [
      { ...onLegs({ ...stand(), l: feet(6, 0, 6) }, 0.5), a: [2, 9, 4, 8, ...AHEAD] },
      {
        ...onLegs({ ...stand(), l: tiptoe(20, 13, 52, { y: 5 }) }, 0.8),
        a: [2, 86, 4, 88, ...OVER],
      },
      { ...onLegs({ ...stand(), l: feet(36, 0, 16) }, 3), a: [2, 158, 4, 172, 180, -60] },
      {
        ...onLegs({ ...stand(), l: tiptoe(20, 13, 52, { y: 5 }) }, 0.8),
        a: [2, 86, 4, 88, ...OVER],
      },
    ],
    c: 1,
    m: 1,
    v: 20,
    s: [2.4, 2.4],
    w: [
      [19, 3],
      [15, 16, 17],
    ],
  },
  jump_squat: {
    k: [
      { ...onLegs(stand(), 0.5), a: [2, 9, 10, 6, ...AHEAD] },
      crouch(78, 22, -30),
      crouch(62, 36, -46),
      airborne(0, 60),
      airborne(30, 150),
      airborne(0, 60),
      crouch(70, 28, 10),
    ],
    c: 1,
    v: 56,
    s: [2.4, 2.4],
  },
  box_jump: {
    k: boxJump(),
    c: 1,
    g: crate(22, 26, 46, 30),
    v: 62,
    s: [2.8, 2.8],
  },
  burpee: {
    k: [
      { ...onLegs(stand(), 0.5), a: [22, 90.6, 5, -80, 10, 16, 4] },
      tucked,
      { ...down(57), a: planted },
      { ...down(26), a: planted },
      { ...down(57), a: planted },
      tucked,
      {
        ...onLegs({ ...stand(), p: [0, 90, 0], l: tiptoe(14, 9, 44, { out: 12 }) }, 0.5),
        a: [21, 160, 24, 40, 40, 140, 4],
      },
      { ...airborne(22, 0), a: [17, 224, 14, 90, 40, 164, 4] },
    ],
    c: 1,
    m: 2,
    v: 62,
    u: 12,
    s: [3.4, 3.4],
    w: [
      [17, 1],
      [2, 12, 14, 9],
    ],
  },
  swim: {
    k: crawl,
    c: 2,
    m: 1,
    g: [1, -1].flatMap((s) => [
      tube(METAL, FLOOR, [s * 62, WATER, -98], [s * 62, WATER, 98], 0.6),
      ...[-84, -56, -28, 0, 28, 56, 84].map((z) =>
        tube(z % 56 ? PLATE : PAD, FLOOR, [s * 62, WATER, z - 9], [s * 62, WATER, z + 9], 4),
      ),
    ]),
    v: 56,
    u: 20,
    s: [2.6, 2.6],
    w: [
      [7, 2],
      [12, 6, 9, 14],
    ],
  },
};
