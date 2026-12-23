/**
 * Schémas du catalogue v3 (10.6.0) : variantes à la barre, à la poulie, à la machine et au
 * poids du corps. Mêmes règles que strength.mjs, dont ce fichier reprend les poses.
 */
import {
  FLOOR,
  add,
  angTo,
  bench,
  circle,
  dumbbell,
  dumbbellEnd,
  joints,
  line,
  plateSide,
  poly,
  rect,
  sceneFrames,
  wall,
} from './kit.mjs';

const both = (v) => [v, v];

export function defineMore(S) {
  const { def, front, stand, up, feetOf, pulley, cable, box, kettle, ball, walk, kneel } = S;
  const { SQ, SQ_UP, LUN, RDL, HANG, DEC, ROW, DOWN, SIT, RACK, OVER, LIE, FLEX, THRU, TRAP } = S;
  const { chair, flat, SEATED, seatBack, pads, CSR, PLANK_UP, pressLegs } = S;
  const { LEGS, HAMS, BACK, PRESS, CHEST, TRI, BI, ABS, LOWABS, CALF, PUSHUP, RUNM, TALL } = S;
  const { inHand, barOnBack, first, strideA, strideB } = S;
  const plates = (r) => (j) => plateSide(j.arm.H, r);
  const db = (deg) => (j) => dumbbell(j.arm.H, deg);

  // ─── Jambes ───────────────────────────────────────────────────────────────
  const DSQ = { ...SQ, ua: 10, fa: 2, torso: 156 };
  def('dumbbell-squat', 'Squat avec haltères', up(DSQ, { ua: 4, fa: 0 }), DSQ, LEGS, inHand);
  const BSQ = { ...SQ, torso: 164, head: 170, ua: 84, fa: 92 };
  def('belt-squat', 'Squat à la ceinture', up(BSQ, { ua: 70, fa: 88 }), BSQ, LEGS, {
    bg: `${line([112, 60], [112, FLOOR], 5, 'g')}${line([104, 60], [112, 60], 4, 'g')}`,
    front: (j) => `${line(j.P, [j.P[0] + 8, 134], 2.4, 'g')}${plateSide([j.P[0] + 8, 134], 10)}`,
  });
  def(
    'barbell-lunge',
    'Fentes à la barre',
    feetOf(LUN, [72, 99], { ft2: 60, ...SQ_UP }),
    { ...LUN, ...SQ_UP },
    LEGS,
    barOnBack,
  );
  const SIS = {
    hip: [70, 92],
    torso: 196,
    head: 194,
    foot: [66, 141],
    ft: 62,
    ua: 60,
    fa: 88,
    ground: false,
  };
  def(
    'sissy-squat',
    'Sissy squat',
    stand(66, { ua: 60, fa: 88 }),
    { ...SIS, hip: [78, 100], torso: 214, head: 206 },
    [['th', -1, 0.55]],
    {
      bg: `${line([112, 66], [112, FLOOR], 5, 'g')}`,
    },
  );
  def(
    'wall-sit',
    'Chaise contre le mur',
    null,
    { hip: [50, 114], torso: 180, head: 180, ua: 24, fa: 60, th: 88, sh: 0, ground: false },
    [['th', -1, 0.55]],
    { bg: wall(38) },
  );
  const side = (hipY, l, r) => ({
    arms: both({ hand: [-9, 26] }),
    hipY,
    sY: hipY - 35,
    legs: [l, r],
    hi: ['thighIn'],
  });
  front(
    'side-lunge',
    'Fentes latérales',
    side(89, 4, 4),
    side(104, { knee: [27, 12], ankle: [22, 38] }, [44, 44]),
  );
  const LCS = { hip: [54, 104], torso: 184, head: 180, ua: 16, fa: 30, th: 88, ground: false };
  def(
    'seated-leg-curl',
    'Leg curl assis',
    { ...LCS, sh: 80, ft: 165 },
    { ...LCS, sh: -6, ft: 80 },
    [['th', 1, 0.55]],
    {
      bg: `${rect(32, 111, 44, 7, 3.5, 'g')}${line([38, 110], [34, 62], 6, 'g')}${line([54, 116], [54, FLOOR], 4, 'g')}`,
      front: (j) => circle(add(j.leg.A, angTo(j.leg.K, j.leg.A) - 90, 7), 5.5, 'p'),
    },
  );
  const LCD = {
    hip: [70, 88],
    torso: 172,
    head: 174,
    hand: [100, 66],
    eb: 1,
    th2: 0,
    sh2: 0,
    ft2: 90,
    th: 0,
    ground: false,
  };
  def(
    'standing-leg-curl',
    'Leg curl debout',
    { ...LCD, sh: -4 },
    { ...LCD, sh: -96, ft: 0 },
    [['th', 1, 0.55]],
    {
      bg: `${line([104, 44], [104, FLOOR], 5, 'g')}`,
      front: (j) => circle(add(j.leg.A, angTo(j.leg.K, j.leg.A) - 90, 7), 5.5, 'p'),
    },
  );
  def('dumbbell-rdl', 'Soulevé de terre roumain haltères', up(RDL, HANG), RDL, HAMS, inHand);
  const ankleCable = (j) => cable([18, 138], j.feet[1].ankle);
  const ABD = { arms: [{ to: [46, 78] }, [10, -30]], hi: ['hip'], gear: ankleCable };
  front(
    'cable-hip-abduction',
    'Abduction de hanche à la poulie',
    { ...ABD, legs: [2, 2] },
    { ...ABD, legs: [2, 34] },
    `${pulley(14, 138)}${line([46, 78], [46, FLOOR], 4, 'g')}`,
  );
  const sledPlate = (j) => {
    const c = add(j.leg.A, 135, 9);
    return `${line(add(c, 45, 20), add(c, 45, -20), 6, 'g')}`;
  };
  def(
    'leg-press-calf',
    'Mollets à la presse',
    { ...pressLegs([85.5, 78.5]), ft: -166 },
    { ...pressLegs([85.5, 78.5]), ft: 156 },
    CALF,
    {
      bg: `${line([12, 84], [56, 128], 7, 'g')}${line([38, 128], [68, 128], 7, 'g')}${line([54, 130], [54, FLOOR], 4, 'g')}`,
      back: (j) => sledPlate({ leg: { A: j.leg.T } }),
    },
  );
  const TIB = { ...stand(60), hip: [52, 90], torso: 180, ua: 2, fa: 0, foot: [66, 142] };
  def('tibialis-raise', 'Relevés de pointes', TIB, { ...TIB, ft: 128 }, [['sh', -1, 0.4, 1.1]], {
    bg: wall(40),
  });

  // ─── Poussées ─────────────────────────────────────────────────────────────
  def(
    'decline-dumbbell',
    'Développé décliné haltères',
    { ...DEC, ua: 84, fa: 196 },
    { ...DEC, ua: 178, fa: 180 },
    CHEST,
    {
      bg: `${line([106, 97], [44, 117], 7, 'g')}${line([56, 116], [56, FLOOR], 4, 'g')}${line([100, 100], [100, FLOOR], 4, 'g')}${line([100, 104], [130, 114], 4, 'g')}`,
      front: (j) => `${dumbbell(j.arm.H, 0)}${circle(add(j.leg.A, -70, 7), 5, 'g')}`,
    },
  );
  def(
    'seated-press',
    'Développé militaire assis',
    { ...SIT, ...RACK },
    { ...SIT, ...OVER },
    PRESS,
    { bg: chair, front: plates(11) },
  );
  def(
    'machine-dip',
    'Dips à la machine',
    { ...SIT, ua: -30, fa: 62 },
    { ...SIT, ua: 6, fa: 10 },
    TRI,
    {
      bg: `${chair}${line([36, 40], [36, FLOOR], 5, 'g')}`,
      back: (j) => line([36, 92], j.arm.H, 4, 'g'),
      front: (j) => line(add(j.arm.H, 90, -6), add(j.arm.H, 90, 8), 5, 'p'),
    },
  );
  const BD = { hand: [56, 106], eb: 1, th: 74, sh: 74, ft: 150, ground: false };
  def(
    'bench-dip',
    'Dips entre deux bancs',
    { ...BD, hip: [68, 104], torso: 186, head: 182 },
    { ...BD, hip: [70, 124], torso: 184, head: 180, th: 100, sh: 78 },
    TRI,
    { bg: bench(16, 60, 108) },
  );
  const lift = (p, dy) => ({ ...p, shoulder: [p.shoulder[0], p.shoulder[1] + dy] });
  const INC_UP = { ...lift(PLANK_UP, -26), hip: [76, 100], hand: [108, 113] };
  def(
    'incline-push-up',
    'Pompes inclinées',
    INC_UP,
    { ...INC_UP, hip: [82, 112], shoulder: [115, 98] },
    PUSHUP,
    { bg: bench(94, 146, 115) },
  );
  const DCL = {
    hip: [80, 98],
    shoulder: [114, 102],
    head: 96,
    hand: [116, 142],
    foot: [28, 97],
    kb: -1,
    ft: 150,
    ground: false,
  };
  def(
    'decline-push-up',
    'Pompes déclinées',
    DCL,
    { ...DCL, hip: [80, 108], shoulder: [113, 122], head: 90 },
    PUSHUP,
    { bg: bench(8, 46, 103) },
  );
  def(
    'cable-front-raise',
    'Élévations frontales à la poulie',
    stand(76, { ua: 2, fa: 0 }),
    stand(76, { ua: 88, fa: 90 }),
    [['delt', 0]],
    {
      bg: pulley(26, 136),
      front: (j) => cable([26, 136], j.arm.H),
    },
  );
  const bar = (j) =>
    `${line(add(j.arms[0].H, -90, 20), add(j.arms[1].H, 90, 20), 3.4, 'g')}${[-1, 1].map((s) => rect(80 + s * 34 - 3.5, j.arms[0].H[1] - 13, 7, 26, 3, 'p')).join('')}`;
  front(
    'barbell-upright-row',
    'Tirage menton à la barre',
    { arms: both([4, -6]), hi: ['delt'], legs: both(12), gear: bar },
    { arms: both([108, -40]), hi: ['delt'], legs: both(12), gear: bar },
  );

  // ─── Tirages ──────────────────────────────────────────────────────────────
  def('dumbbell-row', 'Rowing haltères', { ...ROW, ...DOWN }, ROW, BACK, inHand);
  def(
    'machine-pullover',
    'Pull-over à la machine',
    { ...SIT, ua: 160, fa: 172 },
    { ...SIT, ua: 34, fa: 78 },
    [['torso', -1, 0.62]],
    {
      bg: `${chair}${line([40, 40], [40, FLOOR], 5, 'g')}`,
      back: (j) => line([66, 70], j.arm.H, 4, 'g'),
      front: (j) => line(add(j.arm.H, 90, -6), add(j.arm.H, 90, 6), 5, 'p'),
    },
  );
  front(
    'reverse-pec-deck',
    'Pec deck inversé, vu de dos',
    { ...SEATED, arms: both({ elbow: [-1, 5], hand: [-1, -15] }), hi: ['delt'], gear: pads },
    {
      ...SEATED,
      arms: both([88, 92]),
      hi: ['delt'],
      gear: (j) => j.arms.map(({ H }) => circle(H, 5, 'p')).join(''),
    },
    seatBack,
  );
  const cross = (j) => `${cable([12, 50], j.arms[1].H)}${cable([148, 50], j.arms[0].H)}`;
  front(
    'cable-rear-fly',
    'Oiseau à la poulie',
    { arms: both({ hand: [-6, 6] }), hi: ['delt'], gear: cross },
    { arms: both([90, 92]), hi: ['delt'], gear: cross },
    `${pulley(12, 50)}${pulley(148, 50)}`,
  );

  // ─── Bras ─────────────────────────────────────────────────────────────────
  def('barbell-curl', 'Curl à la barre', stand(72, { ua: 4, fa: 8 }), stand(72, FLEX), BI, {
    front: plates(11),
  });
  const CURL_BENCH = `${line([72, 116], [104, 85], 7, 'g')}${line([80, 112], [80, FLOOR], 4, 'g')}${line([100, 92], [116, FLOOR], 4, 'g')}`;
  def('spider-curl', 'Curl araignée', { ...CSR, ua: 4, fa: 8 }, { ...CSR, ua: 8, fa: 142 }, BI, {
    bg: CURL_BENCH,
    front: db(0),
  });
  def(
    'bayesian-curl',
    'Curl dos à la poulie',
    stand(82, { ua: -34, fa: -24 }),
    stand(82, { ua: -24, fa: 118 }),
    BI,
    {
      bg: pulley(24, 126),
      front: (j) => `${cable([24, 126], j.arm.H)}${circle(j.arm.H, 4, 'g')}`,
    },
  );
  const WR = {
    hip: [54, 108],
    torso: 156,
    head: 148,
    ua: 24,
    fa: 86,
    th: 90,
    sh: 2,
    ground: false,
  };
  const wrist = (name, title, a, b) =>
    def(name, title, WR, WR, [['fa', a > b ? -1 : 1, 0.45, 1.2]], {
      bg: bench(26, 72, 114),
      front: (j, k) => {
        const c = add(j.arm.H, k === 'A' ? a : b, 8);
        return `${line(j.arm.H, c, 7, 'b')}${plateSide(c, 9)}`;
      },
    });
  wrist('wrist-curl', 'Flexion des poignets', 40, 140);
  wrist('wrist-extension', 'Extension des poignets', 45, 135);
  def(
    'cable-overhead-triceps',
    'Extension triceps au-dessus de la tête, poulie',
    stand(88, { torso: 170, ua: 160, fa: -60 }),
    stand(88, { torso: 170, ua: 156, fa: 150 }),
    BI,
    {
      bg: pulley(24, 60),
      front: (j) => cable([24, 60], j.arm.H),
    },
  );
  def(
    'machine-triceps',
    'Extension triceps à la machine',
    { ...SIT, ua: 56, fa: 160 },
    { ...SIT, ua: 56, fa: 60 },
    TRI,
    {
      bg: `${chair}${line([84, 84], [112, 78], 6, 'g')}${line([108, 80], [108, FLOOR], 4, 'g')}`,
      front: (j) => line(add(j.arm.H, 0, -6), add(j.arm.H, 0, 6), 5, 'p'),
    },
  );
  def(
    'dumbbell-skull-crusher',
    'Haltères au front',
    { ...LIE, ua: 178, fa: 180 },
    { ...LIE, ua: 170, fa: -56 },
    BI,
    { ...flat, front: (j) => dumbbellEnd(j.arm.H) },
  );

  // ─── Abdominaux ───────────────────────────────────────────────────────────
  const FL = { hip: [84, 136], th: 132, sh: 24, ground: false };
  const HANDS = { ua: -150, fa: 40 };
  def(
    'crunch',
    'Crunch',
    { ...FL, torso: -90, head: -94, ...HANDS },
    { ...FL, torso: -112, head: -146, bend: 4, ...HANDS },
    ABS,
  );
  def(
    'sit-up',
    'Relevé de buste',
    { ...FL, torso: -90, head: -94, ...HANDS },
    { ...FL, torso: -166, head: -176, ua: 100, fa: 150 },
    ABS,
  );
  def(
    'decline-crunch',
    'Crunch sur banc décliné',
    { ...DEC, head: -74, ua: -140, fa: 50 },
    { ...DEC, torso: -108, head: -140, bend: 4, ua: -170, fa: 20 },
    ABS,
    {
      bg: `${line([106, 97], [44, 117], 7, 'g')}${line([56, 116], [56, FLOOR], 4, 'g')}${line([100, 100], [100, FLOOR], 4, 'g')}${line([100, 104], [130, 114], 4, 'g')}`,
      front: (j) => circle(add(j.leg.A, -70, 7), 5, 'g'),
    },
  );
  def(
    'machine-crunch',
    'Crunch à la machine',
    { ...SIT, torso: 184, ua: 118, fa: -160 },
    { ...SIT, torso: 146, head: 116, bend: 5, ua: 84, fa: -178 },
    ABS,
    {
      bg: `${chair}${line([36, 30], [36, FLOOR], 5, 'g')}`,
      back: (j) => line([36, 56], j.arm.H, 4, 'g'),
      front: (j) => line(add(j.arm.H, 90, -6), add(j.arm.H, 90, 6), 5, 'p'),
    },
  );
  const BACKLIE = { hip: [82, 136], torso: -90, head: -94, ua: 82, fa: 88, ground: false };
  def(
    'reverse-crunch',
    'Crunch inversé',
    { ...BACKLIE, th: 176, sh: 90, ft: 180 },
    { ...BACKLIE, hip: [78, 126], torso: -76, head: -98, bend: 3, th: -140, sh: 130, ft: 200 },
    LOWABS,
  );
  def(
    'bicycle-crunch',
    'Crunch bicyclette',
    {
      ...FL,
      torso: -114,
      head: -146,
      bend: 4,
      ...HANDS,
      th: -156,
      sh: 88,
      ft: 170,
      th2: 112,
      sh2: 108,
    },
    {
      ...FL,
      torso: -114,
      head: -146,
      bend: 4,
      ...HANDS,
      th: 112,
      sh: 108,
      ft: 170,
      th2: -156,
      sh2: 88,
    },
    ABS,
  );
  def(
    'lying-leg-raise',
    'Relevé de jambes au sol',
    { ...BACKLIE, th: 94, sh: 94, ft: 170 },
    { ...BACKLIE, th: 172, sh: 176, ft: 200 },
    LOWABS,
  );
  const VKR = { hip: [74, 84], torso: 182, head: 178, ua: 10, fa: 92, ground: false };
  def(
    'captain-knee-raise',
    'Relevé de genoux, appui avant-bras',
    { ...VKR, th: 2, sh: -6, ft: 60 },
    { ...VKR, th: 100, sh: 6, ft: 80 },
    LOWABS,
    {
      bg: `${line([56, 40], [56, FLOOR], 6, 'g')}${line([60, 76], [104, 76], 6, 'g')}`,
    },
  );
  def(
    'hollow-hold',
    'Gainage creux',
    null,
    {
      hip: [82, 134],
      torso: -102,
      head: -110,
      bend: -3,
      ua: -108,
      fa: -108,
      th: 104,
      sh: 104,
      ft: 130,
      ground: false,
    },
    ABS,
  );
  const MC = { ...PLANK_UP, foot: undefined, kb: undefined };
  const near = { th: 62, sh: -64, ft: 30 };
  const far = joints(PLANK_UP).leg.A;
  def(
    'mountain-climber',
    'Mountain climbers',
    { ...MC, ...near, foot2: far, kb2: -1, ft2: 150 },
    { ...MC, foot: far, kb: -1, ft: 150, th2: near.th, sh2: near.sh, ft2: 40 },
    ABS,
  );
  const twist = (dx) => ({
    ...SEATED,
    arms: [{ to: [80 + dx - 7, 88] }, { to: [80 + dx + 7, 88] }],
    hi: ['abs'],
    gear: () => rect(80 + dx - 14, 84, 28, 9, 4, 'p'),
  });
  front('machine-twist', 'Rotation du buste à la machine', twist(-24), twist(24), seatBack);
  // De face, buste incliné d'un côté : la silhouette de face du kit reste droite.
  const bend = (deg) => {
    const P = [80, 92];
    const N = add(P, 180 - deg, 36);
    const [a, b] = [add(N, 90 - deg, 12), add(N, -90 - deg, 12)];
    const legs = [-1, 1]
      .map(
        (s) =>
          `${line([80 + s * 6, 92], [80 + s * 10, 143], 9.5, 'b')}${line([80 + s * 10, 143], [80 + s * 17, 143], 6, 'b')}`,
      )
      .join('');
    const hand = add(a, 6, 42);
    return `${line(P, add(N, -deg, 2), 21, 'b')}${line(a, b, 11, 'b')}${legs}${circle(add(N, 180 - deg, 14), 8, 'b')}${line(add(P, 100, 7), add(N, 96, 6), 7, 'm')}${line(a, hand, 8.4, 'b')}${dumbbellEnd(add(hand, 0, 3))}${poly([b, add(b, -70, 18), add(N, -150, 15)], 8.4, 'b')}`;
  };
  S.EX['side-bend'] = () => sceneFrames('Flexion latérale haltère', bend(20), bend(-6));

  const PRO = { hip: [78, 138], head: 94, ground: false };
  def(
    'superman',
    'Superman',
    { ...PRO, torso: 90, ua: 92, fa: 92, th: -88, sh: -88, ft: -80 },
    { ...PRO, torso: 108, bend: 3, ua: 106, fa: 106, th: -106, sh: -108, ft: -100 },
    [
      ['torso', -1, 0.4],
      ['glute', -1],
    ],
  );
  const QUAD = kneel([66, 142], 178, {
    torso: 105,
    head: 98,
    hand: [105, 143],
    hand2: [105, 143],
    eb: 1,
  });
  def(
    'bird-dog',
    'Bird dog',
    QUAD,
    {
      ...QUAD,
      hand: undefined,
      ua: 98,
      fa: 98,
      th2: 0,
      sh2: -90,
      ft2: -90,
      th: -92,
      sh: -92,
      ft: -60,
    },
    [
      ['torso', -1, 0.45],
      ['glute', -1],
    ],
  );

  // ─── Cardio et corps entier ───────────────────────────────────────────────
  def(
    'walk',
    'Marche',
    walk({ ua: -20, fa: 6, ua2: 22, fa2: 46 }),
    walk({ ua: 22, fa: 46, ua2: -20, fa2: 6 }, true),
    RUNM,
  );
  const wave = `<path class="g" d="M10 92Q22 86 34 92T58 92T82 92T106 92T130 92T154 92" stroke="#69728C" stroke-width="2.4"/>`;
  const SWIM = { hip: [72, 92], torso: 92, head: 94, ground: false };
  S.EX.swim = () =>
    sceneFrames(
      'Natation',
      S.pose(
        {
          ...SWIM,
          ua: 96,
          fa: 96,
          ua2: -60,
          fa2: -80,
          th: -84,
          sh: -96,
          th2: -98,
          sh2: -92,
          ft: -90,
        },
        BACK,
      ),
      S.pose(
        {
          ...SWIM,
          ua: -20,
          fa: -60,
          ua2: 100,
          fa2: 98,
          th: -98,
          sh: -92,
          th2: -84,
          sh2: -96,
          ft: -90,
        },
        BACK,
      ),
      wave,
      { ground: false },
    );
  const steps = [0, 1, 2, 3].map((i) => box(66 + i * 20, 136 - i * 14, 20)).join('');
  def(
    'stair-climber',
    'Montée d’escaliers',
    {
      hip: [62, 84],
      torso: 168,
      head: 172,
      foot: [92, 119],
      foot2: [54, 143],
      kb2: 1,
      ua: -20,
      fa: 50,
      ua2: 40,
      fa2: 110,
      ground: false,
    },
    {
      hip: [84, 68],
      torso: 168,
      head: 172,
      foot: [92, 119],
      foot2: [110, 105],
      ua: 40,
      fa: 110,
      ua2: -20,
      fa2: 50,
      ground: false,
    },
    LEGS,
    { bg: steps, zoom: TALL },
  );
  front(
    'jumping-jack',
    'Jumping jack',
    { arms: both([10, 4]), legs: both(3), hi: ['delt'] },
    { arms: both([150, 172]), legs: both(24), hi: ['delt'] },
  );
  const HK = { hip: [72, 87], torso: 178, head: 178, ground: false };
  const [u, d] = [
    { th: 96, sh: 6, ft: 80 },
    { th: -4, sh: -6, ft: 60 },
  ];
  const arms = (s) => ({
    ua: s ? strideA.ua : strideB.ua,
    fa: s ? strideA.fa : strideB.fa,
    ua2: s ? strideA.ua2 : strideB.ua2,
    fa2: s ? strideA.fa2 : strideB.fa2,
  });
  def(
    'high-knees',
    'Montées de genoux',
    { ...HK, ...u, ...arms(1), th2: d.th, sh2: d.sh, ft2: d.ft },
    { ...HK, ...d, ...arms(0), th2: u.th, sh2: u.sh, ft2: u.ft },
    RUNM,
  );
  def(
    'kettlebell-deadlift',
    'Soulevé de terre kettlebell',
    up(TRAP, { ua: 0, fa: 0 }),
    TRAP,
    HAMS,
    { front: (j) => kettle(j.arm.H, 0) },
  );
  def(
    'barbell-thruster',
    'Thruster à la barre',
    first(THRU),
    up(THRU, OVER),
    [...LEGS, ['delt', 0]],
    { front: plates(12), zoom: TALL },
  );
  const WB = up(THRU, { ua: 160, fa: 172 });
  def('wall-ball', 'Lancer de ballon au mur', { ...first(THRU) }, WB, [...LEGS, ['delt', 0]], {
    bg: wall(130),
    front: (j, k) => (k === 'A' ? ball(add(j.arm.H, 90, 6), 9) : ball([116, 14], 9)),
    zoom: TALL,
  });
}
