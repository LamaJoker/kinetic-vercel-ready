/**
 * Schémas des exercices de musculation et de cardio : deux poses, départ (k-fa) et arrivée
 * (k-fb), en fondu alterné dans la fiche « Comment exécuter ». Une position tenue (gainage)
 * n'a qu'une pose. La vignette et le mode « mouvement réduit » montrent la seconde.
 *
 * Après un changement : regarder le rendu de CHAQUE pose modifiée (articulations plausibles,
 * mains sur le matériel, pieds fixes), les tests ne jugent pas le dessin.
 */
import {
  COLORS,
  FLOOR,
  L,
  add,
  angTo,
  bench,
  circle,
  dumbbell,
  dumbbellEnd,
  frame,
  frontFrame,
  joints,
  line,
  plateSide,
  poly,
  r2,
  rect,
  roll,
  sceneFrames,
  wall,
} from './kit.mjs';
import { defineMore } from './strength-more.mjs';

export const EX = {};

/** Bras chargés au-dessus de la tête : dessin réduit pour tenir dans le cadre. */
const TALL = 0.9;

const call = (v, ...a) => (typeof v === 'function' ? v(...a) : (v ?? ''));

/**
 * Deux poses de profil. `A` null : position tenue. `bg` : décor fixe, `back` / `front` :
 * matériel qui suit la pose (reçoit les articulations et 'A' ou 'B').
 */
function two(title, A, B, hi, o = {}) {
  const one = (pose, k) =>
    pose &&
    frame({
      pose,
      hi,
      back: (j) => call(o.back, j, k),
      front: (j) => call(o.front, j, k),
      opts: o.opts,
      headOnTop: o.headOnTop,
    });
  return sceneFrames(title, one(A, 'A'), one(B, 'B'), call(o.bg, A && joints(A), joints(B)), {
    zoom: o.zoom,
    ground: o.ground,
  });
}
const def = (name, ...args) => (EX[name] = () => two(...args));
/** Deux poses de face (ou vues du dessus). */
const front = (name, title, A, B, bg = '') =>
  (EX[name] = () => sceneFrames(title, A && frontFrame(A), frontFrame(B), bg));

// ─── Poses communes ─────────────────────────────────────────────────────────
const STAND = {
  ...{ hip: [72, 88], torso: 180, head: 178, ua: 4, fa: 0 },
  ...{ th: 0, sh: 0, ground: false },
};
const stand = (x, o) => ({ ...STAND, hip: [x, 88], ...o });
/** Pose debout, pieds là où ils sont dans `B`. */
function up(B, o, dx = 0) {
  const { A } = joints(B).leg;
  return {
    hip: [A[0] + dx, A[1] - 54.6],
    torso: 178,
    head: 178,
    foot: A,
    ground: false,
    ...o,
  };
}
/** Même appuis que `B` (les deux pieds), hanche ailleurs. */
function feetOf(B, hip, o) {
  const j = joints(B);
  return { ...B, hip, foot: j.leg.A, foot2: j.leg2.A, ground: false, ...o };
}
const LEGS = [
  ['th', -1, 0.55],
  ['glute', 1],
];
const HAMS = [
  ['th', 1, 0.5],
  ['glute', 1],
];
const BACK = [
  ['torso', -1, 0.6],
  ['ua', 1, 0.5],
];
const PRESS = [
  ['delt', 0],
  ['ua', -1, 0.5],
];
const CHEST = [['chest', 1, 0.75, 0.9]];
const TRI = [['ua', -1, 0.5, 1.05]];
const BI = [['ua', 1, 0.5, 1.05]];

// ─── Matériel ───────────────────────────────────────────────────────────────
/** Poulie sur colonne : `x`, hauteur `y`. */
const pulley = (x, y) => `${line([x, 14], [x, FLOOR], 5, 'g')}${circle([x, y], 4.5, 'g')}`;
const cable = (a, b) => line(a, b, 1.6, 'g');
/** Kettlebell : poignée dans la main, boule du côté `deg`. */
const kettle = (h, deg = 0) =>
  `${line(h, add(h, deg, 6), 5, 'g')}${circle(add(h, deg, 11), 7, 'p')}`;
const ball = (c, r = 9) => circle(c, r, 'p');
const seat = (x1, x2, y) =>
  `${rect(x1, y, x2 - x1, 7, 3.5, 'g')}${line([(x1 + x2) / 2, y + 6], [(x1 + x2) / 2, FLOOR], 4, 'g')}`;
const box = (x, y, w) => rect(x, y, w, FLOOR - y, 3, 'g');
/** Barre vue de face : disques aux deux bouts. */
const barFront = (y, h = 34) =>
  `${line([18, y], [142, y], 3.4, 'g')}${rect(22, y - h / 2, 8, h, 3, 'p')}${rect(130, y - h / 2, 8, h, 3, 'p')}`;
/** Barre fixe (tractions). */
const highBar = (y, x1 = 40, x2 = 128) =>
  `${line([x1, y], [x2, y], 4, 'g')}${line([x1 + 4, y], [x1 + 4, y - 16], 4, 'g')}${line([x2 - 4, y], [x2 - 4, y - 16], 4, 'g')}`;
const ring = (h) =>
  `${line([h[0], 4], [h[0], h[1] - 6], 1.6, 'g')}<circle class="gr" cx="${r2(h[0])}" cy="${r2(h[1])}" r="5.5" fill="none" stroke="${COLORS.g}" stroke-width="2.4"/>`;
/** Courbe (corde) : trait fin sans remplissage. */
const rope = (d) => `<path class="g" d="${d}" stroke="${COLORS.g}" stroke-width="2.4"/>`;

// ─── Squats et jambes ───────────────────────────────────────────────────────
const SQ = { hip: [62, 100], torso: 150, head: 166, ua: -70, fa: 40, th: 78, sh: -20 };
const barOnBack = { front: (j) => plateSide(add(j.S, -120, 3), 13), headOnTop: true };
const SQ_UP = { ua: -44, fa: 66 };
def('squat', 'Squat', up(SQ, SQ_UP), SQ, LEGS, barOnBack);

const BOX = { ...SQ, hip: [58, 104], th: 86, sh: -14 };
def('box-squat', 'Squat sur box', up(BOX, SQ_UP), BOX, LEGS, {
  ...barOnBack,
  bg: (_a, b) => box(b.P[0] - 26, b.P[1] + 7, 34),
});

const FSQ = { hip: [60, 100], torso: 166, head: 172, ua: 108, fa: -100, th: 80, sh: -18 };
def('front-squat', 'Squat avant', up(FSQ, { ua: 100, fa: -110 }), FSQ, LEGS, {
  front: (j) => plateSide(add(j.S, 100, 6), 13),
  headOnTop: true,
});

const ZER = { ...FSQ, torso: 160, head: 168, ua: 26, fa: 128 };
def('zercher-squat', 'Squat Zercher', up(ZER, { ua: 16, fa: 122 }), ZER, LEGS, {
  front: (j) => plateSide(add(j.arm.E, 90, 5), 12),
});

const GOB = { hip: [60, 100], torso: 162, head: 170, ua: 40, fa: 172, th: 80, sh: -18 };
def('goblet-squat', 'Squat gobelet', up(GOB, { ua: 30, fa: 166 }), GOB, LEGS, {
  front: (j) =>
    `${line(add(j.arm.H, 0, -4), add(j.arm.H, 0, 8), 5, 'g')}${rect(j.arm.H[0] - 7, j.arm.H[1] + 5, 14, 10, 4, 'p')}`,
});

// Hack squat : dos plaqué au dossier incliné, qui glisse avec le corps.
const hack = (hip) => ({
  ...{ hip, torso: 200, head: 196, ua: 30, fa: 160 },
  ...{ foot: [92, 131], ft: 70, ground: false },
});
def('hack-squat', 'Hack squat à la machine', hack([70, 82]), hack([79, 107]), LEGS, {
  bg: `${line([38, 30], [80, 142], 4, 'g')}${line([84, 139], [110, 130], 6, 'g')}${line([97, 136], [97, FLOOR], 4, 'g')}`,
  back: (j) => line(add(j.P, j.torso + 90, 11), add(j.S, j.torso + 90, 11), 6, 'g'),
  front: (j) => plateSide(add(j.S, j.torso + 90, 14), 10),
});

const LUN = {
  ...{ hip: [74, 100], torso: 180, head: 178, ua: 6, fa: 0 },
  ...{ th: 84, sh: 2, th2: -18, sh2: -92, ft2: 25 },
};
const inHand = { front: (j) => dumbbellEnd(add(j.arm.H, 0, 3)) };
def('lunge', 'Fentes', feetOf(LUN, [72, 99], { ft2: 60 }), LUN, LEGS, inHand);

const BSS = {
  ...{ hip: [84, 115], torso: 172, head: 174, ua: 6, fa: 0 },
  ...{ foot: [106, 143], foot2: [44, 104], kb2: 1, ft2: -120, ground: false },
};
def('bulgarian-split-squat', 'Squat bulgare', { ...BSS, hip: [92, 90] }, BSS, LEGS, {
  ...inHand,
  bg: bench(16, 52, 110),
});

const PIS = {
  ...{ hip: [56, 119], torso: 148, head: 160, ua: 84, fa: 88 },
  ...{ foot: [66, 143], th2: 82, sh2: 84, ft2: 170, ground: false },
};
def(
  'pistol-squat',
  'Squat sur une jambe',
  { ...PIS, hip: [66, 88.5], torso: 178, head: 178, th2: 24, sh2: 24, ft2: 110 },
  PIS,
  LEGS,
);

const STEP = {
  ...{ hip: [84, 74], torso: 176, head: 176, ua: 4, fa: 0 },
  ...{ foot: [92, 127], foot2: [76, 127], ground: false },
};
def(
  'step-up',
  'Step-up',
  { ...STEP, hip: [66, 90], torso: 168, foot2: [54, 143], kb2: 1 },
  STEP,
  LEGS,
  { ...inHand, bg: box(80, 130, 46) },
);

def('leg-press', 'Presse à cuisses', { ...pressLegs([81, 75]) }, { ...pressLegs([69, 87]) }, LEGS, {
  bg: `${line([12, 84], [56, 128], 7, 'g')}${line([38, 128], [68, 128], 7, 'g')}${line([54, 130], [54, FLOOR], 4, 'g')}${line([72, 110], [122, 60], 4, 'g')}${line([118, 64], [118, FLOOR], 4, 'g')}`,
  back: (j) => {
    const c = add(j.leg.A, 135, 5);
    return `${line(add(c, 45, 20), add(c, 45, -20), 6, 'g')}${plateSide(add(add(c, 135, 8), 45, 10), 10)}`;
  },
});
function pressLegs(foot) {
  return {
    ...{ hip: [48, 118], torso: -132, head: -140, ua: 70, fa: 110 },
    ...{ foot, ft: -140, ground: false },
  };
}

const LCURL = {
  ...{ hip: [80, 98], torso: -92, head: -96, ua: -30, fa: 4 },
  ...{ th: 92, sh: 165, ft: 75, ground: false },
};
def('leg-curl', 'Leg curl allongé', { ...LCURL, sh: 96, ft: 10 }, LCURL, [['th', -1, 0.55]], {
  bg: `${rect(18, 104, 100, 7, 3.5, 'g')}${line([28, 110], [28, FLOOR], 4, 'g')}${line([106, 110], [106, FLOOR], 4, 'g')}`,
  front: (j) => circle(add(j.leg.A, angTo(j.leg.K, j.leg.A) + 90, 7), 5.5, 'p'),
  opts: { noFarArm: true, noArm: true },
});

const LEXT = {
  ...{ hip: [62, 104], torso: 176, head: 176, ua: 14, fa: 30 },
  ...{ th: 88, sh: 84, ft: 170, ground: false },
};
def('leg-extension', 'Leg extension', { ...LEXT, sh: 2, ft: 90 }, LEXT, [['th', -1, 0.55]], {
  bg: `${rect(40, 111, 44, 7, 3.5, 'g')}${line([46, 110], [42, 62], 6, 'g')}${line([62, 116], [62, FLOOR], 4, 'g')}`,
  front: (j) => circle(add(j.leg.A, angTo(j.leg.K, j.leg.A) + 90, 7), 5.5, 'p'),
});

const CALF = [['sh', 1, 0.4, 1.1]];
def(
  'calf-raise',
  'Mollets debout',
  stand(70.5, { hip: [70.5, 82.4], ft: 112 }),
  stand(72, { hip: [72, 73], ft: 48 }),
  CALF,
  { bg: rect(74, 137, 34, 9, 2, 'g') },
);

const seatedCalf = (ankle, ft) => ({
  ...{ hip: [58, 104], torso: 180, head: 178, ua: 34, fa: 70 },
  ...{ foot: ankle, ft, ground: false },
});
def('seated-calf', 'Mollets assis', seatedCalf([85, 133], 112), seatedCalf([86, 124], 45), CALF, {
  bg: `${seat(38, 74, 111)}${rect(89, 134, 26, 12, 2, 'g')}`,
  front: (j) =>
    `${line(add(j.leg.K, 180, 9), add(add(j.leg.K, 180, 9), 90, 26), 4, 'g')}${rect(j.leg.K[0] - 11, j.leg.K[1] - 13, 20, 7, 3.5, 'g')}${plateSide(add(add(j.leg.K, 180, 9), 90, 30), 9)}`,
});

const HT = {
  ...{ hip: [84, 94], torso: -90, head: -100, ua: 80, fa: 96 },
  ...{ th: 98, sh: 4, ground: false },
};
def(
  'hip-thrust',
  'Hip thrust',
  { ...HT, hip: [79, 116], shoulder: [48, 97], head: -120, ua: 62, fa: 74, foot: joints(HT).leg.A },
  HT,
  [
    ['glute', -1],
    ['th', 1, 0.45, 0.8],
  ],
  { bg: bench(14, 52, 100), front: (j) => plateSide(add(j.P, 180, 12), 14) },
);

// ─── Développés ─────────────────────────────────────────────────────────────
const LIE = { hip: [98, 100], torso: -90, head: -96, th: 80, sh: 18, ground: false };
const TOP = { ua: 180, fa: 180 };
const LOW = { ua: 74, fa: 192 };
const plates = (r) => (j) => plateSide(j.arm.H, r);
const db = (deg) => (j) => dumbbell(j.arm.H, deg);
const flat = { bg: bench(40, 114, 104) };
def('bench-press', 'Développé couché', { ...LIE, ...LOW }, { ...LIE, ...TOP }, CHEST, {
  ...flat,
  front: plates(14),
});
def('dumbbell-bench', 'Développé couché haltères', { ...LIE, ...LOW }, { ...LIE, ...TOP }, CHEST, {
  ...flat,
  front: db(0),
});
def('jm-press', 'JM press', { ...LIE, ...TOP }, { ...LIE, ua: 128, fa: -96 }, BI, {
  ...flat,
  front: plates(12),
});

const DEC = { ...LIE, hip: [92, 92], torso: -72, head: -72, th: 96, sh: 20 };
def(
  'decline-press',
  'Développé décliné',
  { ...DEC, ua: 84, fa: 196 },
  { ...DEC, ua: 178, fa: 180 },
  CHEST,
  {
    bg: `${line([106, 97], [44, 117], 7, 'g')}${line([56, 116], [56, FLOOR], 4, 'g')}${line([100, 100], [100, FLOOR], 4, 'g')}${line([100, 104], [130, 114], 4, 'g')}`,
    front: (j) => `${plateSide(j.arm.H, 13)}${circle(add(j.leg.A, -70, 7), 5, 'g')}`,
  },
);

const FLO = {
  ...{ hip: [98, 138], torso: -90, head: -94, foot: [126, 142] },
  ground: false,
};
def('floor-press', 'Développé au sol', { ...FLO, ua: 80, fa: 184 }, { ...FLO, ...TOP }, CHEST, {
  front: plates(13),
});

const INC = { hip: [92, 106], torso: -128, head: -132, th: 92, sh: 8, ground: false };
const incline = {
  bg: `${line([98, 114], [56, 64], 7, 'g')}${rect(80, 112, 32, 7, 3.5, 'g')}${line([94, 116], [94, FLOOR], 4, 'g')}${line([64, 78], [64, FLOOR], 4, 'g')}`,
};
const INC_LOW = { ...INC, ua: 54, fa: 188 };
const INC_TOP = { ...INC, ua: 172, fa: 176 };
def('incline-press', 'Développé incliné', INC_LOW, INC_TOP, CHEST, {
  ...incline,
  front: plates(13),
});
def('incline-dumbbell', 'Développé incliné haltères', INC_LOW, INC_TOP, CHEST, {
  ...incline,
  front: db(0),
});

const RACK = { ua: 38, fa: 168 };
const OVER = { ua: 174, fa: 180 };
def('overhead-press', 'Développé militaire', stand(76, RACK), stand(76, OVER), PRESS, {
  front: plates(11),
  zoom: TALL,
});
const DIP = { ...stand(72, RACK), hip: [68, 97], torso: 178, foot: [74, 143] };
const PUSHP = [...PRESS, ['th', -1, 0.55, 0.8]];
def('push-press', 'Développé avec élan des jambes', DIP, stand(74, OVER), PUSHP, {
  front: plates(11),
  zoom: TALL,
});
def('log-press', 'Développé au rondin', DIP, stand(74, OVER), PUSHP, {
  front: (j) => `${roll(add(j.arm.H, 90, 3), 11)}`,
  zoom: TALL,
});
def('kettlebell-press', 'Développé kettlebell', stand(76, RACK), stand(76, OVER), PRESS, {
  front: (j, k) => kettle(j.arm.H, k === 'A' ? 60 : -60),
  opts: { noFarArm: true },
});

const SIT = { hip: [72, 108], torso: 182, head: 178, th: 90, sh: 2, ground: false };
const chair = `${rect(48, 114, 38, 7, 3.5, 'g')}${line([54, 120], [54, FLOOR], 4, 'g')}${line([80, 120], [80, FLOOR], 4, 'g')}${line([60, 114], [57, 66], 6, 'g')}`;
def('dumbbell-press', 'Développé haltères assis', { ...SIT, ...RACK }, { ...SIT, ...OVER }, PRESS, {
  bg: chair,
  front: db(0),
});
def(
  'machine-shoulder-press',
  'Développé épaules à la machine',
  { ...SIT, ...RACK },
  { ...SIT, ...OVER },
  PRESS,
  {
    bg: `${chair}${line([38, 22], [38, FLOOR], 5, 'g')}`,
    back: (j) => line([38, 62], j.arm.H, 4, 'g'),
    front: (j) => line(add(j.arm.H, 90, -5), add(j.arm.H, 90, 9), 5, 'p'),
  },
);
def(
  'machine-chest-press',
  'Développé poitrine à la machine',
  { ...SIT, ua: -14, fa: 96 },
  { ...SIT, ua: 84, fa: 90 },
  CHEST,
  {
    bg: `${chair}${line([134, 22], [134, FLOOR], 5, 'g')}${line([60, 24], [134, 24], 4, 'g')}`,
    back: (j) => line([96, 24], j.arm.H, 4, 'g'),
    front: (j) => line(add(j.arm.H, 0, -8), add(j.arm.H, 0, 8), 5, 'p'),
  },
);

const DIPS = {
  ...{ hip: [70, 74], torso: 160, head: 166, ua: -54, fa: 6 },
  ...{ th: -2, sh: -44, ft: 20, th2: 6, sh2: -36, ground: false },
};
const DIPS_UP = { ...DIPS, hip: [63, 67], torso: 172, head: 174, hand: joints(DIPS).arm.H };
def('dips', 'Dips', DIPS_UP, DIPS, TRI, {
  bg: (_a, { arm: { H } }) =>
    `${line([H[0] - 14, H[1] + 3], [H[0] + 30, H[1] + 3], 4.5, 'g')}${line([H[0] + 28, H[1] + 3], [H[0] + 28, FLOOR], 4, 'g')}`,
});
def('ring-dip', 'Dips aux anneaux', DIPS_UP, DIPS, TRI, { front: (j) => ring(j.arm.H) });

const PLANK_UP = {
  ...{ hip: [80, 116], shoulder: [114, 100], head: 104, hand: [114, 142] },
  ...{ foot: [28, 139], kb: -1, ft: 150, ground: false },
};
const PLANK_LOW = { ...PLANK_UP, hip: [82, 128], shoulder: [117, 122], head: 98 };
const PUSHUP = [
  ['chest', 1, 0.75, 0.9],
  ['ua', 1, 0.5],
];
def('push-up', 'Pompes', PLANK_UP, PLANK_LOW, PUSHUP);

const HS = { hip: [78, 66], torso: 0, head: 8, th: 180, sh: 178, ft: 178, ground: false };
def(
  'handstand-push-up',
  'Pompes en équilibre',
  { ...HS, hand: [80, 143] },
  { ...HS, hip: [78, 84], hand: [80, 143], eb: 1 },
  PRESS,
  { bg: wall(60), zoom: TALL },
);

def(
  'landmine-press',
  'Développé landmine',
  stand(58, { torso: 174, ua: 30, fa: 160 }),
  stand(58, { torso: 168, ua: 128, fa: 130 }),
  [
    ['delt', 0],
    ['chest', 1, 0.8, 0.7],
  ],
  {
    front: (j) => {
      const base = [150, 143];
      const back = angTo(j.arm.H, base);
      return `${line(base, add(j.arm.H, back, -5), 3.4, 'g')}${plateSide(add(j.arm.H, back, 16), 10)}`;
    },
    opts: { noFarArm: true },
  },
);

// ─── Épaules et poitrine, de face ───────────────────────────────────────────
const both = (a) => [a, a];
const dbHands = (deg) => (j) => j.arms.map(({ H }) => dumbbell(H, deg)).join('');
const wide = { arms: both([86, 88]), hi: ['delt'] };
front(
  'lateral-raise',
  'Élévations latérales',
  { arms: both([8, 2]), hi: ['delt'], gear: dbHands(90) },
  { ...wide, gear: dbHands(0) },
);
const oneCable = (j) => cable([34, 138], j.arms[1].H);
front(
  'cable-lateral-raise',
  'Élévation latérale à la poulie',
  { arms: [[8, 2], { hand: [-10, 38] }], hi: ['delt'], gear: oneCable },
  {
    arms: [
      [8, 2],
      [86, 88],
    ],
    hi: ['delt'],
    gear: oneCable,
  },
  `${line([30, 30], [30, FLOOR], 5, 'g')}${circle([34, 138], 4.5, 'g')}`,
);
// Buste penché vers toi : tête devant la poitrine.
const BENT = { sY: 72, headY: 70, headOnTop: true, hi: ['delt'] };
front(
  'rear-delt-fly',
  'Oiseau, buste penché',
  { ...BENT, arms: both([2, 0]), gear: dbHands(90) },
  { ...BENT, arms: both([92, 94]), gear: dbHands(0) },
);
def(
  'front-raise',
  'Élévations frontales',
  stand(70),
  stand(70, { ua: 88, fa: 90 }),
  [['delt', 0]],
  {
    front: (j, k) => dumbbellEnd(add(j.arm.H, k === 'A' ? 0 : 90, 3)),
  },
);
const short = (j) => line(j.arms[0].H, j.arms[1].H, 4, 'g');
const upright = (j) => `${cable([80, 140], [80, j.arms[0].H[1]])}${short(j)}`;
front(
  'upright-row',
  'Tirage menton',
  { arms: both([6, -12]), hi: ['delt'], legs: both(12), gear: upright },
  { arms: both([108, -58]), hi: ['delt'], legs: both(12), gear: upright },
);
front(
  'external-rotation',
  'Rotation externe haltères',
  { arms: both([88, 20, 9]), hi: ['delt'], gear: dbHands(0) },
  { arms: both([88, 178]), hi: ['delt'], gear: dbHands(0) },
);
const elbowCable = (j) => cable([20, 77], j.arms[1].H);
front(
  'cable-external-rotation',
  'Rotation externe à la poulie',
  {
    arms: [
      [8, 2],
      [4, -84],
    ],
    hi: ['delt'],
    gear: elbowCable,
  },
  {
    arms: [
      [8, 2],
      [4, 84],
    ],
    hi: ['delt'],
    gear: elbowCable,
  },
  pulley(16, 77),
);

const pulleys = (y) => `${pulley(12, y)}${pulley(148, y)}`;
const flyCables = (y) => (j) => `${cable([12, y], j.arms[0].H)}${cable([148, y], j.arms[1].H)}`;
const flys = [
  ['cable-fly', 'Écarté à la poulie', 50, [84, 96], [-9, 8]],
  ['low-cable-fly', 'Écarté à la poulie basse', 136, [38, 44], [-9, -6]],
  ['high-cable-fly', 'Écarté à la poulie haute', 20, [122, 128], [-9, 34]],
];
for (const [name, title, y, open, hand] of flys) {
  const gear = flyCables(y);
  front(
    name,
    title,
    { arms: both(open), hi: ['chest'], gear },
    { arms: both({ hand }), hi: ['chest'], gear },
    pulleys(y),
  );
}
// Allongé, vu du dessus : le banc dépasse derrière la tête et le bassin.
const TOPVIEW = { hi: ['chest'], legs: both(16) };
EX['dumbbell-fly'] = () =>
  sceneFrames(
    'Écarté couché haltères, vu du dessus',
    frontFrame({ ...TOPVIEW, arms: both({ hand: [-6, 8] }), gear: dbHands(90) }),
    frontFrame({ ...TOPVIEW, arms: both([82, 94]), gear: dbHands(90) }),
    rect(64, 24, 32, 78, 6, 'g'),
    { ground: false },
  );
const pads = (j) =>
  j.arms
    .map(({ E, H }, i) => line(add(E, i ? 90 : -90, 7), add(H, i ? 90 : -90, 7), 6, 'p'))
    .join('');
const SEATED = {
  ...{ hipY: 102, sY: 67, legs: both({ knee: [10, 14], ankle: [10, 41] }) },
};
const seatBack = `${rect(62, 44, 36, 66, 6, 'g')}${rect(54, 104, 52, 9, 4, 'g')}`;
front(
  'pec-deck',
  'Pec deck',
  { ...SEATED, arms: both([88, 178]), hi: ['chest'], gear: pads },
  { ...SEATED, arms: both({ elbow: [-1, 5], hand: [-1, -15] }), hi: ['chest'], gear: pads },
  seatBack,
);
const kneePads = (side) => (j) =>
  j.feet
    .map(({ knee }, i) =>
      rect(knee[0] + (i ? 1 : -1) * side * 9 - 3.5, knee[1] - 9, 7, 18, 3.5, 'p'),
    )
    .join('');
const legsOpen = both({ knee: [30, 9], ankle: [31, 40] });
const legsShut = both({ knee: [5, 13], ankle: [6, 41] });
const grips = both([14, 12, 14]);
for (const [name, title, from, to, hi, side] of [
  ['hip-abductor', 'Abducteurs à la machine', legsShut, legsOpen, 'thighOut', 1],
  ['hip-adductor', 'Adducteurs à la machine', legsOpen, legsShut, 'thighIn', -1],
]) {
  const base = { ...SEATED, arms: grips, hi: [hi], gear: kneePads(side) };
  front(name, title, { ...base, legs: from }, { ...base, legs: to }, seatBack);
}

// ─── Charnière de hanche ────────────────────────────────────────────────────
const DL = { hip: [58, 92], torso: 120, head: 112, ua: 2, fa: 0, th: 56, sh: -10 };
const DLM = [
  ['torso', -1, 0.35],
  ['th', 1, 0.55],
];
const HANG = { ua: 8, fa: 6 };
/** Barre dans les mains ; au sol, elle repose sur ses disques. */
const pulled = (j, k, r = 14) =>
  plateSide([j.arm.H[0] + 1, k === 'B' ? FLOOR - r : j.arm.H[1] + 2], r);
def('deadlift', 'Soulevé de terre', up(DL, HANG), DL, DLM, { front: pulled });
const TRAP = { hip: [58, 100], torso: 142, head: 146, ua: 2, fa: 0, th: 66, sh: -16 };
def('trap-bar-deadlift', 'Soulevé de terre à la trap bar', up(TRAP, { ua: 0, fa: 0 }), TRAP, LEGS, {
  front: (j) => {
    const { H } = j.arm;
    return `${line([H[0] - 24, H[1] + 6], [H[0] + 24, H[1] + 6], 3.4, 'g')}${line(H, add(H, 0, 6), 4, 'g')}${plateSide([H[0], H[1] + 8], 11)}`;
  },
});
const RDL = { hip: [60, 80], torso: 110, head: 102, ua: 2, fa: 0, th: 12, sh: -6 };
const lowBar = { front: (j) => plateSide([j.arm.H[0], j.arm.H[1] + 3], 13) };
def('romanian-deadlift', 'Soulevé de terre roumain', up(RDL, HANG), RDL, HAMS, lowBar);
const RACKP = { hip: [58, 84], torso: 136, head: 130, ua: 0, fa: 0, th: 34, sh: -12 };
def('rack-pull', 'Soulevé partiel sur supports', up(RACKP, HANG), RACKP, DLM, {
  bg: (_a, { arm: { H } }) =>
    `${line([H[0] - 14, H[1] + 18], [H[0] + 20, H[1] + 18], 4, 'g')}${line([H[0] + 18, H[1] + 18], [H[0] + 18, FLOOR], 4, 'g')}`,
  ...lowBar,
});
const GM = { hip: [58, 80], torso: 104, head: 104, ua: -110, fa: 0, th: 14, sh: -8 };
def('good-morning', 'Good morning', up(GM, SQ_UP), GM, HAMS, {
  front: (j) => plateSide(add(j.S, j.torso + 60, 4), 13),
  headOnTop: true,
});
const SL = {
  ...{ hip: [66, 90], torso: 96, head: 92, ua: 0, fa: 0 },
  ...{ foot: [70, 143], th2: -84, sh2: -84, ft2: -10, ground: false },
};
def(
  'single-leg-rdl',
  'Soulevé roumain sur une jambe',
  { ...SL, hip: [70, 88.5], torso: 178, head: 178, th2: -8, sh2: -30, ft2: 60 },
  SL,
  HAMS,
  inHand,
);
// Sumo : de face, pieds larges, buste raccourci en bas.
const sumoArms = both([-2, -2]);
front(
  'sumo-deadlift',
  'Soulevé de terre sumo',
  {
    arms: sumoArms,
    hipY: 96,
    sY: 61,
    legs: both(29),
    hi: ['thighIn'],
    gear: (j) => barFront(j.arms[0].H[1], 40),
  },
  {
    arms: sumoArms,
    hipY: 106,
    sY: 84,
    legs: both([68, 4]),
    hi: ['thighIn'],
    gear: (j) => barFront(j.arms[0].H[1], 40),
  },
);

const CLEAN = [...DLM, ['delt', 0]];
const first = (B) => ({ ...B, hip: joints(B).P, foot: joints(B).leg.A, ground: false });
def(
  'power-clean',
  'Épaulé',
  first(DL),
  { ...up(DL, { ua: 96, fa: -112 }), hip: [joints(DL).leg.A[0] - 6, 95], torso: 172 },
  CLEAN,
  { front: (j, k) => (k === 'A' ? pulled(j, 'B') : plateSide(add(j.S, 100, 6), 13)) },
);
def('snatch', 'Arraché', first(DL), up(DL, { ua: 184, fa: 180 }), CLEAN, {
  front: (j, k) => (k === 'A' ? pulled(j, 'B') : plateSide(j.arm.H, 13)),
  zoom: TALL,
});
const oneArmLow = { ...TRAP, hip: [54, 100], torso: 126, head: 122, ua: 0, fa: 0 };
const overhead = up(oneArmLow, { ua: 176, fa: 180 });
const solo = { opts: { noFarArm: true } };
def('dumbbell-snatch', 'Arraché haltère à un bras', first(oneArmLow), overhead, CLEAN, {
  ...solo,
  front: (j) => dumbbell(add(j.arm.H, 0, 2), 0),
});
def('kettlebell-snatch', 'Arraché kettlebell', first(oneArmLow), overhead, CLEAN, {
  ...solo,
  front: (j, k) => kettle(j.arm.H, k === 'A' ? 0 : -70),
});

const SWING = { ua: 88, fa: 90 };
const HINGE = {
  hip: [54, 92],
  torso: 116,
  head: 124,
  ua: -20,
  fa: -26,
  foot: [68, 143],
  ground: false,
};
def('kettlebell-swing', 'Swing kettlebell', HINGE, stand(68, { torso: 183, ...SWING }), HAMS, {
  front: (j, k) => kettle(j.arm.H, k === 'A' ? -40 : 90),
});
const THRU = { ...GOB, ua: 44, fa: 170 };
def(
  'kettlebell-thruster',
  'Thruster kettlebell',
  first(THRU),
  up(THRU, OVER),
  [...LEGS, ['delt', 0]],
  {
    front: (j, k) => kettle(j.arm.H, k === 'A' ? 60 : -60),
  },
);
const PULLT = { ...HINGE, hip: [58, 92], foot: [72, 143] };
def(
  'cable-pull-through',
  'Tirage poulie entre les jambes',
  PULLT,
  stand(72, { ua: 14, fa: 20 }),
  HAMS,
  {
    bg: pulley(16, 122),
    front: (j) => cable([16, 122], j.arm.H),
  },
);
const BE = {
  ...{ hip: [88, 92], torso: 132, head: 128, ua: 70, fa: 160 },
  ...{ th: -48, sh: -48, ft: 40, ground: false },
};
def(
  'back-extension',
  'Extension lombaire',
  { ...BE, torso: 40, head: 34, ua: -20, fa: 70 },
  BE,
  [
    ['torso', -1, 0.4],
    ['glute', -1],
  ],
  {
    bg: `${line([94, 104], [56, 140], 6, 'g')}${line([66, 132], [66, FLOOR], 4, 'g')}${line([88, 110], [88, FLOOR], 4, 'g')}`,
  },
);
const KICK = {
  ...{ hip: [70, 89], torso: 150, head: 146, hand: [102, 72], eb: 1 },
  ...{ foot2: [74, 143], ft2: 90, ground: false },
};
const kickback = (name, title, gear) =>
  def(
    name,
    title,
    { ...KICK, th: 16, sh: -10 },
    { ...KICK, th: -38, sh: -46, ft: 30 },
    [
      ['glute', 1],
      ['th', 1, 0.45, 0.85],
    ],
    gear,
  );
kickback('cable-glute-kickback', 'Extension de hanche à la poulie', {
  bg: `${pulley(124, 136)}${line([102, 72], [124, 72], 4, 'g')}`,
  front: (j) => cable([124, 136], j.leg.A),
});
kickback('glute-kickback', 'Extension de hanche à la machine', {
  bg: `${line([104, 40], [104, FLOOR], 5, 'g')}${line([100, 72], [108, 72], 6, 'g')}`,
  back: (j) => line([104, 60], add(j.leg.A, 0, -2), 3.4, 'g'),
  front: (j) => circle(add(j.leg.A, -110, 7), 5.5, 'p'),
});

// ─── Tirages ────────────────────────────────────────────────────────────────
const ROW = { hip: [56, 84], torso: 112, head: 104, ua: -36, fa: 8, th: 26, sh: -14 };
const DOWN = { ua: 0, fa: 0 };
def('barbell-row', 'Rowing barre', { ...ROW, ...DOWN }, ROW, BACK, {
  front: (j) => plateSide(add(j.arm.H, 0, 3), 13),
});
const tbar = (j) => {
  const base = [12, 144];
  const to = angTo(base, j.arm.H);
  return `${line(base, add(j.arm.H, to, 16), 3.4, 'g')}${plateSide(add(j.arm.H, to, 15), 11)}`;
};
// Pendlay : la barre repart du sol à chaque répétition.
const PEN = { ...ROW, hip: [56, 92], torso: 104, head: 98, th: 48, sh: -14 };
def('pendlay-row', 'Rowing Pendlay', { ...PEN, ...DOWN }, { ...PEN, ua: -44 }, BACK, {
  front: (j, k) => (k === 'A' ? pulled(j, 'B') : plateSide(add(j.arm.H, 0, 3), 14)),
});
def('t-bar-row', 'Rowing T-bar', { ...ROW, ...DOWN }, ROW, BACK, { front: tbar });
const ONE = {
  ...{ hip: [54, 88], torso: 102, head: 98, ua: -48, fa: 4 },
  ...{ foot: [50, 143], foot2: [78, 143], hand2: [94, 112], eb2: 1, ground: false },
};
def('one-arm-row', 'Rowing un bras', { ...ONE, ua: 0, fa: 0 }, ONE, BACK, {
  bg: bench(84, 142, 114),
  front: (j) => dumbbellEnd(add(j.arm.H, 0, 2)),
});
const SR = {
  ...{ hip: [56, 120], torso: 176, head: 174, ua: -30, fa: 82 },
  ...{ th: 82, sh: 104, ft: 172, ground: false },
};
def('seated-row', 'Tirage horizontal', { ...SR, torso: 164, ua: 72, fa: 80 }, SR, BACK, {
  bg: `${rect(28, 126, 46, 7, 3.5, 'g')}${line([40, 132], [40, FLOOR], 4, 'g')}${pulley(138, 104)}${rect(113, 108, 7, 32, 3, 'g')}`,
  front: (j) =>
    `${cable([138, 104], j.arm.H)}${line(add(j.arm.H, 0, -5), add(j.arm.H, 0, 5), 4, 'g')}`,
});
const CSR = {
  hip: [62, 106],
  torso: 134,
  head: 126,
  foot: [44, 143],
  kb: 1,
  ft: 60,
  ground: false,
};
def(
  'chest-supported-row',
  'Rowing buste appuyé',
  { ...CSR, ...DOWN },
  { ...CSR, ua: -52, fa: 4 },
  BACK,
  {
    bg: `${line([72, 116], [104, 85], 7, 'g')}${line([80, 112], [80, FLOOR], 4, 'g')}${line([100, 92], [116, FLOOR], 4, 'g')}`,
    front: (j) => dumbbell(add(j.arm.H, 0, 2), 0),
  },
);
const FP = { ua: 98, fa: -164 };
def(
  'face-pull',
  'Face pull',
  stand(56, { ua: 96, fa: 100 }),
  stand(56, FP),
  [
    ['delt', 0],
    ['torso', -1, 0.82, 0.6],
  ],
  { bg: pulley(138, 38), front: (j) => cable([138, 38], j.arm.H) },
);
const PU = {
  ...{ hip: [76, 96], torso: 184, head: 178, th: 40, sh: -50 },
  ...{ ft: 0, hand: [82, 34], eb: -1, ground: false },
};
const PU_LOW = { ...PU, hip: [80, 111], torso: 180, head: 176, th: 48, sh: -84, ft: -60 };
const LAT = [
  ['torso', -1, 0.55, 1],
  ['ua', 1, 0.5],
];
def('pull-up', 'Tractions', PU_LOW, PU, LAT, { bg: highBar(34) });
const LP = { hip: [70, 108], torso: 186, head: 182, th: 88, sh: 2, ground: false };
def(
  'lat-pulldown',
  'Tirage vertical',
  { ...LP, ua: 168, fa: 174 },
  { ...LP, ua: 118, fa: 196 },
  LAT,
  {
    bg: `${line([122, 12], [122, FLOOR], 5, 'g')}${line([122, 14], [76, 14], 4, 'g')}${circle([76, 14], 4, 'g')}${seat(52, 88, 114)}${rect(82, 95, 14, 6, 3, 'g')}`,
    front: ({ arm: { H } }) =>
      `${cable([76, 14], [H[0], H[1] - 2])}${line([H[0] - 20, H[1] - 2], [H[0] + 20, H[1] - 2], 3.4, 'g')}`,
  },
);
def(
  'straight-arm-pulldown',
  'Tirage bras tendus',
  stand(56, { torso: 166, ua: 118, fa: 118 }),
  stand(56, { torso: 172, ua: 18, fa: 16 }),
  [
    ['torso', -1, 0.6],
    ['ua', 1, 0.5, 0.8],
  ],
  { bg: pulley(136, 20), front: (j) => cable([136, 20], j.arm.H) },
);
def(
  'pullover',
  'Pull-over haltère',
  { ...LIE, ...TOP },
  { ...LIE, ua: -118, fa: -100 },
  [['torso', -1, 0.62]],
  {
    ...flat,
    front: (j, k) => dumbbellEnd(add(j.arm.H, k === 'A' ? 180 : -100, 3)),
  },
);

// Tirages inversés : talons fixes, corps droit.
const HEEL = [136, 141];
const plankUnder = (y) => {
  const S = [HEEL[0] - Math.sqrt(90.5 ** 2 - (HEEL[1] - y) ** 2), y];
  const to = angTo(S, HEEL);
  return {
    ...{ hip: add(S, to, L.torso), torso: to - 180, head: to - 180 },
    ...{ th: to, sh: to, ft: 170, hand: [68, 72], eb: -1, ground: false },
  };
};
const INV = [plankUnder(112), plankUnder(91), BACK];
def('inverted-row', 'Rowing inversé à la barre', ...INV, {
  bg: `${line([34, 72], [34, FLOOR], 4, 'g')}${line([34, 72], [68, 72], 4, 'g')}`,
  front: circle([68, 72], 4.5, 'g'),
});
def('ring-row', 'Rowing aux anneaux', ...INV, { front: (j) => ring(j.arm.H) });

// Muscle-up : sous la barre, puis en appui au-dessus (dessin réduit pour tout montrer).
def(
  'muscle-up',
  'Muscle-up',
  { ...PU_LOW, hip: [84, 143], hand: [84, 66] },
  { ...DIPS_UP, hip: [78, 60], torso: 172, hand: [86, 66] },
  [...LAT, ['chest', 1, 0.75, 0.7]],
  {
    bg: `${line([30, 66], [138, 66], 4, 'g')}${line([134, 66], [134, 190], 4, 'g')}`,
    zoom: 0.8,
    ground: false,
  },
);

// ─── Bras ───────────────────────────────────────────────────────────────────
const FLEX = { ua: 8, fa: 152 };
def('curl', 'Curl biceps', stand(72, { ua: 4, fa: 8 }), stand(72, FLEX), BI, { front: db(0) });
def('hammer-curl', 'Curl marteau', stand(72, { ua: 4, fa: 8 }), stand(72, FLEX), BI, {
  front: (j) => dumbbellEnd(add(j.arm.H, 90, 1)),
});
def('cable-curl', 'Curl à la poulie', stand(62, { ua: 4, fa: 30 }), stand(62, FLEX), BI, {
  bg: pulley(126, 136),
  front: (j) => `${cable([126, 136], j.arm.H)}${circle(j.arm.H, 4, 'g')}`,
});
const ICURL = { hip: [84, 108], torso: -146, head: -150, th: 92, sh: 6, ground: false };
def('incline-curl', 'Curl incliné', { ...ICURL, ua: 0, fa: 4 }, { ...ICURL, ua: 0, fa: 142 }, BI, {
  bg: `${line([92, 114], [54, 60], 7, 'g')}${rect(72, 114, 34, 7, 3.5, 'g')}${line([88, 118], [88, FLOOR], 4, 'g')}${line([62, 74], [62, FLOOR], 4, 'g')}`,
  front: db(0),
});
const CONC = { hip: [58, 108], torso: 142, head: 132, ua: 12, th: 88, sh: 4, ground: false };
def('concentration-curl', 'Curl concentré', { ...CONC, fa: 8 }, { ...CONC, fa: 158 }, BI, {
  bg: bench(26, 74, 114),
  front: db(0),
  ...solo,
});
const PREA = { hip: [50, 108], torso: 168, head: 162, ua: 52, th: 88, sh: 2, ground: false };
def('preacher-curl', 'Curl au pupitre', { ...PREA, fa: 56 }, { ...PREA, fa: 164 }, BI, {
  bg: `${seat(32, 66, 114)}${line([64, 86], [96, 111], 8, 'g')}${line([90, 108], [90, FLOOR], 4, 'g')}`,
  front: plates(8),
});
def(
  'triceps-pushdown',
  'Extension triceps à la poulie',
  stand(60, { torso: 172, ua: 4, fa: 112 }),
  stand(60, { torso: 172, ua: 4, fa: 14 }),
  TRI,
  {
    bg: pulley(112, 20),
    front: (j) =>
      `${cable([112, 20], j.arm.H)}${line(add(j.arm.H, 90, -5), add(j.arm.H, 90, 5), 4, 'g')}`,
  },
);
def(
  'skull-crusher',
  'Barre au front',
  { ...LIE, ua: 178, fa: 180 },
  { ...LIE, ua: 170, fa: -56 },
  BI,
  {
    ...flat,
    front: plates(11),
  },
);
def(
  'overhead-triceps',
  'Extension triceps au-dessus de la tête',
  stand(72, { ua: 172, fa: 178 }),
  stand(72, { ua: 168, fa: -36 }),
  BI,
  {
    front: (j, k) => dumbbell(add(j.arm.H, k === 'A' ? 180 : -36, 2), k === 'A' ? 0 : 54),
  },
);
def(
  'triceps-kickback',
  'Extension triceps buste penché',
  { ...ROW, ua: -72, fa: 4 },
  { ...ROW, ua: -72, fa: -74 },
  TRI,
  {
    ...solo,
    front: (j, k) => dumbbell(j.arm.H, k === 'A' ? 0 : -74),
  },
);
def(
  'shrug',
  'Haussement d’épaules',
  stand(72, { ua: 2 }),
  stand(72, { ua: 2, rise: 6 }),
  [['torso', -1, 0.92, 0.55]],
  inHand,
);

// ─── Gainage et abdominaux ──────────────────────────────────────────────────
const ABS = [['torso', 1, 0.45]];
def(
  'plank',
  'Gainage',
  null,
  { ...PLANK_UP, hip: [78, 122], shoulder: [113.5, 119], head: 98, hand: undefined, ua: 2, fa: 90 },
  ABS,
);
EX['side-plank'] = () => {
  // De face, sur un avant-bras : corps droit de l'épaule aux pieds.
  const S = [112, 112];
  const to = angTo(S, [24, 140]);
  const P = add(S, to, 38);
  return sceneFrames(
    'Gainage latéral',
    '',
    [
      line(S, [112, 142], 8.4, 'b'),
      line([112, 143], [130, 143], 7, 'b'),
      line(P, S, 17, 'b'),
      line(P, add(P, to, 55), 11.5, 'b'),
      line(add(P, to, 55), add(add(P, to, 55), 180, 8), 6, 'b'),
      poly([add(S, 200, 4), add(S, 200, 24), add(S, 184, 42)], 7, 'b'),
      circle(add(S, to + 180, 15), 8, 'b'),
      `<ellipse class="m" cx="${r2(add(P, to, -13)[0])}" cy="${r2(add(P, to, -13)[1] + 2)}" rx="12" ry="5.4" transform="rotate(-18 ${r2(add(P, to, -13)[0])} ${r2(add(P, to, -13)[1] + 2)})" fill="${COLORS.m}"/>`,
    ].join(''),
  );
};
const HLR = { hip: [80, 96], torso: 180, head: 180, ua: 174, fa: 180, ground: false };
const hang = { bg: highBar(20) };
const LOWABS = [['torso', 1, 0.3]];
def(
  'hanging-leg-raise',
  'Relevé de jambes suspendu',
  { ...HLR, th: 6, sh: -62, ft: -10 },
  { ...HLR, th: 92, sh: 94, ft: 180 },
  LOWABS,
  hang,
);
def(
  'toes-to-bar',
  'Pieds à la barre',
  { ...HLR, th: 6, sh: -62, ft: -10 },
  {
    hip: [94, 84],
    shoulder: [70, 60],
    head: 196,
    hand: [80, 20],
    eb: 1,
    th: 176,
    sh: 182,
    ft: 200,
    ground: false,
  },
  LOWABS,
  hang,
);
def(
  'l-sit',
  'L-sit',
  null,
  { hip: [66, 108], torso: 178, head: 178, ua: 2, fa: 0, th: 92, sh: 92, ft: 150, ground: false },
  [...LOWABS, ['th', -1, 0.45, 0.9]],
  {
    bg: (_a, { arm: { H } }) =>
      `${line([H[0] - 14, H[1] + 4], [H[0] + 14, H[1] + 4], 4.5, 'g')}${line([H[0], H[1] + 4], [H[0], FLOOR], 4, 'g')}`,
  },
);
const kneel = (knee, deg, o) => ({
  ...{ hip: add(knee, deg, L.th), th: deg - 180, sh: -90, ft: -90 },
  ground: false,
  ...o,
});
const K = [70, 142];
def(
  'cable-crunch',
  'Crunch à la poulie',
  kneel(K, 178, { torso: 172, head: 170, ua: 140, fa: -150 }),
  kneel(K, 186, { torso: 104, head: 60, bend: 5, ua: 82, fa: -170 }),
  ABS,
  {
    bg: pulley(136, 18),
    front: (j) => cable([136, 18], j.arm.H),
  },
);
def(
  'ab-wheel',
  'Roue abdominale',
  kneel([40, 142], 172, { torso: 108, head: 96, bend: 3, hand: [84, 137], eb: 1 }),
  kneel([40, 142], 122, { torso: 98, head: 92, hand: [138, 137], eb: 1 }),
  ABS,
  {
    front: (j) => roll(j.arm.H, 9),
  },
);
const flag = (deg) => {
  const S = [52, 100];
  return {
    hip: add(S, deg, L.torso),
    torso: deg - 180,
    head: -92,
    th: deg,
    sh: deg,
    ft: deg + 40,
    ua: -80,
    fa: -86,
    ground: false,
  };
};
def('dragon-flag', 'Dragon flag', flag(150), flag(104), ABS, { bg: bench(8, 74, 106) });
const TWIST = { hip: [62, 134], torso: 206, head: 200, th: 132, sh: 74, ft: 160, ground: false };
def(
  'russian-twist',
  'Rotation russe',
  { ...TWIST, ua: 66, fa: 96 },
  { ...TWIST, ua: 18, fa: 24 },
  ABS,
  {
    front: (j) => ball(add(j.arm.H, 60, 5), 8),
  },
);
const GHD = { hip: [84, 84], th: -92, sh: -92, ft: 180, ground: false };
def(
  'ghd-sit-up',
  'Relevé de buste au GHD',
  { ...GHD, torso: 76, head: 80, ua: 128, fa: -100 },
  { ...GHD, torso: 194, head: 200, ua: -70, fa: -74 },
  [
    ['torso', -1, 0.45],
    ['th', 1, 0.4, 0.8],
  ],
  {
    bg: `${rect(64, 92, 30, 9, 4.5, 'g')}${line([78, 100], [78, FLOOR], 4, 'g')}${line([28, 98], [28, FLOOR], 4, 'g')}${line([28, 128], [78, 128], 4, 'g')}${circle([32, 95], 5.5, 'p')}`,
    front: circle([34, 75], 5.5, 'p'),
  },
);
def(
  'nordic-curl',
  'Nordic curl',
  kneel([58, 140], 180, { torso: 180, head: 180, ua: 30, fa: 140 }),
  kneel([58, 140], 128, { torso: 128, head: 128, ua: 50, fa: 120 }),
  HAMS,
  {
    bg: rect(14, 144, 60, 4, 2, 'g'),
    front: `${circle([33, 131], 5.5, 'p')}${line([33, 131], [22, 131], 4, 'g')}${line([22, 131], [22, FLOOR], 4, 'g')}`,
  },
);
// De face : mains jointes, de la poulie haute vers la hanche opposée.
const chop = (j) => cable([16, 22], j.arms[0].H);
front(
  'wood-chop',
  'Bûcheron à la poulie',
  { arms: both({ to: [54, 32] }), hi: ['abs'], legs: both(14), gear: chop },
  { arms: both({ to: [102, 88] }), hi: ['abs'], legs: both(14), gear: chop },
  pulley(14, 22),
);
// Vu du dessus : la poulie tire de côté, le buste ne tourne pas.
const pallof = (hand, elbow) =>
  [
    line([64, 104], [96, 104], 19, 'b'),
    `<ellipse class="m" cx="80" cy="110" rx="13" ry="4.6" fill="${COLORS.m}"/>`,
    poly([[64, 102], [80 - elbow[0], elbow[1]], hand], 8.4, 'b'),
    poly([[96, 102], [80 + elbow[0], elbow[1]], hand], 8.4, 'b'),
    circle([80, 101], 9, 'b'),
    cable([140, hand[1]], hand),
    circle(hand, 5, 'g'),
  ].join('');
EX['pallof-press'] = () =>
  sceneFrames(
    'Pallof press, vu du dessus',
    pallof([80, 80], [27, 92]),
    pallof([80, 46], [14, 74]),
    rect(136, 30, 9, 92, 4, 'g'),
    { ground: false },
  );

// ─── Complet et cardio ──────────────────────────────────────────────────────
const lying = { hip: [84, 138], torso: -90, head: -94, ground: false };
def(
  'turkish-get-up',
  'Relevé turc',
  { ...lying, ua: 180, fa: 180, foot: [110, 142], th2: 90, sh2: 90, ft2: 170, ua2: 74, fa2: 90 },
  {
    hip: [66, 114],
    torso: 180,
    head: 184,
    ua: 178,
    fa: 180,
    ua2: 30,
    fa2: 20,
    foot: [94, 143],
    th2: 0,
    sh2: -90,
    ft2: -90,
    ground: false,
  },
  [
    ['delt', 0],
    ['torso', 1, 0.45],
  ],
  { front: (j) => kettle(j.arm.H, -60) },
);
const JUMP = {
  hip: [56, 106],
  torso: 138,
  head: 150,
  ua: -40,
  fa: -30,
  foot: [66, 143],
  ground: false,
};
def(
  'box-jump',
  'Saut sur box',
  { ...JUMP, hip: [40, 108], foot: [50, 143] },
  { hip: [94, 72], torso: 146, head: 156, ua: 44, fa: 104, foot: [104, 107], ground: false },
  LEGS,
  { bg: box(84, 110, 48) },
);
def(
  'jump-squat',
  'Squat sauté',
  JUMP,
  stand(66, { hip: [66, 72], ua: -24, fa: -14, ft: 24 }),
  LEGS,
);
def(
  'burpee',
  'Burpee',
  PLANK_UP,
  stand(80, { hip: [80, 82], ua: 172, fa: 178, ft: 24 }),
  [
    ['chest', 1, 0.7, 0.9],
    ['th', -1, 0.55],
  ],
  { zoom: TALL },
);
const run = (o) => ({ torso: 170, head: 174, ground: false, ...o });
const strideA = {
  th: 74,
  sh: -14,
  ft: 80,
  th2: -24,
  sh2: -62,
  ft2: 10,
  ua: -46,
  fa: 44,
  ua2: 44,
  fa2: 128,
};
const strideB = {
  th: -24,
  sh: -62,
  ft: 10,
  th2: 74,
  sh2: -14,
  ft2: 80,
  ua: 44,
  fa: 128,
  ua2: -46,
  fa2: 44,
};
const RUNM = [
  ['th', -1, 0.5],
  ['sh', 1, 0.4],
];
def(
  'sprint',
  'Sprint',
  run({ ...strideA, hip: [74, 90], torso: 160 }),
  run({ ...strideB, hip: [74, 90], torso: 160 }),
  RUNM,
);
def(
  'treadmill',
  'Course sur tapis',
  run({ ...strideA, hip: [68, 82] }),
  run({ ...strideB, hip: [68, 82] }),
  RUNM,
  {
    bg: `${rect(18, 138, 112, 8, 4, 'g')}${line([124, 138], [132, 64], 5, 'g')}${line([132, 66], [114, 72], 5, 'g')}`,
  },
);
const walk = (o, swap) => ({
  ...{ hip: [72, 89], torso: 180, head: 180, ground: false },
  ...(swap
    ? { th: -16, sh: -30, ft: 60, th2: 22, sh2: 4 }
    : { th: 22, sh: 4, th2: -16, sh2: -30, ft2: 60 }),
  ...o,
});
const CARRY = [
  ['torso', -1, 0.8, 0.8],
  ['fa', 0, 0.5],
];
def('farmers-walk', 'Marche du fermier', walk(HANG0()), walk(HANG0(), true), CARRY, {
  front: ({ arm: { H } }) =>
    `${rect(H[0] - 14, H[1] + 1, 28, 13, 5, 'p')}${line([H[0] - 7, H[1] + 1], [H[0] + 7, H[1] + 1], 3.4, 'g')}`,
});
function HANG0() {
  return { ua: 0, fa: 0 };
}
const yoke = ({ S }) => {
  const y = S[1] - 3;
  return (
    [-30, 30]
      .map(
        (d) =>
          `${line([S[0] + d, y - 14], [S[0] + d, 134], 4.5, 'g')}${plateSide([S[0] + d, 122], 10)}`,
      )
      .join('') + line([S[0] - 30, y], [S[0] + 30, y], 5, 'g')
  );
};
def(
  'yoke-walk',
  'Marche au joug',
  walk({ ua: 40, fa: 150 }),
  walk({ ua: 40, fa: 150 }, true),
  [...LEGS, ['torso', -1, 0.5]],
  { back: yoke },
);
def(
  'sandbag-carry',
  'Port de sac de sable',
  walk({ ua: 24, fa: 104 }),
  walk({ ua: 24, fa: 104 }, true),
  [...LEGS, ['torso', -1, 0.5]],
  {
    back: ({ S }) => rect(S[0] + 5, S[1] + 2, 25, 32, 11, 'p'),
  },
);
const PUSHS = { torso: 118, head: 112, ground: false };
const sled = ({ arm: { H } }) =>
  `${line([H[0], H[1] - 14], [H[0], 138], 5, 'g')}${line([H[0] - 6, 142], [H[0] + 32, 142], 6, 'g')}${rect(H[0] + 10, 118, 9, 22, 3, 'p')}${rect(H[0] + 20, 118, 9, 22, 3, 'p')}`;
const SLED = { hip: [50, 98], ...PUSHS, ua: 84, fa: 88 };
def(
  'sled-push',
  'Poussée de traîneau',
  { ...SLED, foot: [62, 143], foot2: [16, 137], ft2: 50 },
  { ...SLED, foot: [16, 137], ft: 50, foot2: [62, 143], ft2: 90 },
  LEGS,
  { back: sled },
);
const TIRE = {
  hip: [44, 110],
  torso: 112,
  head: 118,
  hand: [92, 131],
  eb: 1,
  foot: [38, 143],
  ground: false,
};
def(
  'tire-flip',
  'Retournement de pneu',
  TIRE,
  {
    hip: [58, 92],
    torso: 150,
    head: 150,
    hand: [111, 78],
    eb: 1,
    foot: [70, 143],
    foot2: [34, 141],
    ft2: 60,
    ground: false,
  },
  [...DLM, ['delt', 0]],
  {
    back: (_j, k) =>
      k === 'A'
        ? `${rect(92, 120, 56, 27, 9, 'p')}${line([100, 133], [140, 133], 3, 'g')}`
        : `${line([112, 128], [122, 76], 24, 'p')}${line([112, 126], [122, 78], 3, 'g')}`,
  },
);
def(
  'medicine-ball-slam',
  'Lancer de ballon au sol',
  stand(66, { ua: 172, fa: 176 }),
  { ...HINGE, torso: 120, ua: 24, fa: 20 },
  [...ABS, ['delt', 0]],
  {
    front: (j, k) =>
      k === 'A' ? ball(add(j.arm.H, 180, 8), 10) : ball([j.arm.H[0] + 5, FLOOR - 10], 10),
    zoom: TALL,
  },
);
const wave = (h, up1) =>
  rope(
    `M${r2(h[0])} ${r2(h[1])}q12 ${up1 ? -20 : 16} 22 ${up1 ? 6 : 4}t20 ${up1 ? 14 : 6}T150 144`,
  );
const ROPES = { hip: [52, 104], torso: 154, head: 162, foot: [62, 143], ground: false };
def(
  'battle-rope',
  'Corde ondulatoire',
  { ...ROPES, ua: 74, fa: 112, ua2: 30, fa2: 66 },
  { ...ROPES, ua: 30, fa: 66, ua2: 74, fa2: 112 },
  [
    ['delt', 0],
    ['torso', 1, 0.45],
  ],
  {
    back: (j, k) => wave(j.arm2.H, k === 'B'),
    front: (j, k) => wave(j.arm.H, k === 'A'),
  },
);
const skip = (over) => (j) => {
  const [a, b] = j.arms.map((x) => x.H);
  const y = over ? 4 : 158;
  return rope(
    `M${r2(a[0])} ${r2(a[1])}C${r2(a[0] - 26)} ${y} ${r2(b[0] + 26)} ${y} ${r2(b[0])} ${r2(b[1])}`,
  );
};
front(
  'jump-rope',
  'Corde à sauter',
  { arms: both([24, 66]), hi: ['thighOut'], legs: both(2), gear: skip(true) },
  { arms: both([24, 66]), hi: ['thighOut'], legs: both(2), hipY: 80, sY: 45, gear: skip(false) },
);

// Vélos : hanche fixe, pieds opposés sur la manivelle.
const CRANK = [80, 122];
const cycle = (deg, o) => ({
  ...{ hip: [58, 80], torso: 148, head: 156, kb: 1, kb2: 1, ground: false },
  ...{ foot: add(CRANK, deg, 10), foot2: add(CRANK, deg + 180, 10) },
  ...o,
});
const wheel = (c, r) =>
  `<circle class="gr" cx="${c[0]}" cy="${c[1]}" r="${r}" fill="none" stroke="${COLORS.g}" stroke-width="4"/>${circle(c, 3.5, 'g')}`;
const frameBike = `${line([56, 90], [66, 128], 5, 'g')}${rect(44, 87, 24, 6, 3, 'g')}${line([66, 128], [122, 122], 5, 'g')}${line([30, 144], [140, 144], 5, 'g')}${line([66, 128], [66, 144], 5, 'g')}`;
const crank = (deg) =>
  `${line(add(CRANK, deg, 10), add(CRANK, deg + 180, 10), 3.4, 'g')}${circle(CRANK, 4, 'g')}`;
def(
  'stationary-bike',
  'Vélo',
  cycle(90, { hand: [108, 68], eb: -1 }),
  cycle(-90, { hand: [108, 68], eb: -1 }),
  RUNM,
  {
    bg: `${frameBike}${wheel([122, 122], 18)}${line([122, 122], [110, 66], 5, 'g')}${line([110, 66], [102, 68], 5, 'g')}`,
    back: (_j, k) => crank(k === 'A' ? 90 : -90),
  },
);
const lever = ({ arm: { H }, arm2: { H: H2 } }) =>
  `${line([112, 126], H2, 3.4, 'g')}${line([112, 126], H, 4, 'g')}`;
def(
  'assault-bike',
  'Vélo à air',
  cycle(90, { torso: 158, hand: [104, 64], hand2: [92, 68], eb: -1 }),
  cycle(-90, { torso: 158, hand: [92, 68], hand2: [104, 64], eb: -1 }),
  [...RUNM, ['delt', 0]],
  {
    bg: `${frameBike}${wheel([122, 118], 24)}`,
    back: (j, k) => `${lever(j)}${crank(k === 'A' ? 90 : -90)}`,
  },
);
const glide = (swap) => {
  const p = [
    { foot: [92, 134], hand: [92, 74] },
    { foot: [58, 128], hand: [108, 70] },
  ];
  const [n, f] = swap ? [p[1], p[0]] : p;
  return {
    hip: [72, 82],
    torso: 176,
    head: 176,
    foot: n.foot,
    foot2: f.foot,
    hand: n.hand,
    hand2: f.hand,
    eb: -1,
    ground: false,
  };
};
def('elliptical', 'Vélo elliptique', glide(false), glide(true), RUNM, {
  bg: `${line([24, 144], [140, 144], 5, 'g')}${wheel([30, 126], 16)}${line([124, 144], [124, 52], 5, 'g')}`,
  back: (j) =>
    [j.leg2, j.leg]
      .map(
        (l) => line([30, 130], add(l.T, 0, 4), 4, 'g') + line(add(l.T, 0, 4), [122, 134], 3.4, 'g'),
      )
      .join('') + [j.arm2, j.arm].map((a) => line(a.H, [122, 122], 3.4, 'g')).join(''),
});
const ROWER = { foot: [106, 124], ft: 150, ground: false };
def(
  'rower',
  'Rameur',
  { ...ROWER, hip: [76, 118], torso: 162, head: 164, hand: [116, 92], eb: 1 },
  { ...ROWER, hip: [52, 118], torso: 198, head: 190, ua: -34, fa: 84 },
  [...BACK, ['th', -1, 0.5]],
  {
    bg: `${line([18, 130], [134, 130], 5, 'g')}${line([24, 130], [24, FLOOR], 4, 'g')}${line([134, 130], [134, FLOOR], 4, 'g')}${wheel([134, 108], 16)}${line([112, 134], [118, 116], 5, 'g')}`,
    back: (j) => rect(j.P[0] - 12, 124, 24, 5, 2.5, 'g'),
    front: (j) =>
      `${cable([130, 100], j.arm.H)}${line(add(j.arm.H, 0, -5), add(j.arm.H, 0, 5), 4, 'g')}`,
  },
);

// ─── Catalogue v3 ───────────────────────────────────────────────────────────
const pose = (p, hi) => frame({ pose: p, hi });
defineMore({
  ...{ EX, def, front, pose, stand, up, feetOf, pulley, cable, box, kettle, ball, walk, kneel },
  ...{ SQ, SQ_UP, LUN, RDL, HANG, DEC, ROW, DOWN, SIT, RACK, OVER, LIE, FLEX, THRU, TRAP },
  ...{ chair, flat, SEATED, seatBack, pads, CSR, PLANK_UP, pressLegs },
  ...{ LEGS, HAMS, BACK, PRESS, CHEST, TRI, BI, ABS, LOWABS, CALF, PUSHUP, RUNM, TALL },
  ...{ inHand, barOnBack, first, strideA, strideB },
});
