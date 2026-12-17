#!/usr/bin/env node
/**
 * Génère les schémas d'exercices (apps/web/public/exercises/*.svg).
 *
 *   node scripts/generate-exercise-illustrations.mjs
 *
 * Un seul style pour tous : silhouette stylisée en traits épais arrondis, vue
 * de profil (ou de face pour les élévations latérales), matériel en gris plus
 * sombre, muscle principal en accent (« ventre » du muscle sur le segment).
 * Les couleurs sont portées par des classes (b : corps, f : membres éloignés,
 * g : matériel, gr : cerclage des disques, p : disques, m : muscle, s : sol) ; les attributs de couleur
 * ne servent que si le SVG est ouvert seul. Dans l'app, le SVG est inséré
 * dans la page (x-svg) et apps/web/src/lib/exercise-illustrations.css (.k-ill)
 * applique la palette du thème.
 *
 * Les poses sont décrites par des angles absolus (degrés) : 0 = vers le bas,
 * 90 = vers l'avant (+x), 180 = vers le haut, -90 = vers l'arrière.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../apps/web/public/exercises');

// ─── Proportions et épaisseurs ──────────────────────────────────────────────
const L = { torso: 36, neck: 12, ua: 22, fa: 20, th: 28, sh: 27, foot: 9 };
const W = { torso: 15.5, ua: 8.4, fa: 7, th: 10.5, sh: 8, foot: 6 };
const HEAD_R = 8;
const FLOOR = 146;

const COLORS = {
  b: '#9AA3BD',
  f: '#9AA3BD',
  g: '#69728C',
  p: '#4E5670',
  m: '#FF7A66',
  s: '#69728C',
};

const r2 = (n) => Math.round(n * 10) / 10;
const rad = (deg) => (deg * Math.PI) / 180;
const dir = (deg) => [Math.sin(rad(deg)), Math.cos(rad(deg))];
const add = (p, deg, len) => {
  const [dx, dy] = dir(deg);
  return [p[0] + dx * len, p[1] + dy * len];
};

/**
 * Pose → articulations. `hip` : position de la hanche. Angles : torso (hanche →
 * épaules), head (défaut : torse), ua/fa (bras proche), ua2/fa2 (bras éloigné),
 * th/sh/ft (jambe proche), th2/sh2/ft2 (jambe éloignée).
 */
function joints(pose) {
  const j = rawJoints(pose);
  if (pose.ground === false) return j;
  // Pieds au sol : décale la silhouette pour que le point le plus bas touche le sol.
  const low = Math.max(j.leg.A[1], j.leg.T[1], j.leg2.A[1], j.leg2.T[1]) + W.foot / 2;
  return rawJoints({ ...pose, hip: [pose.hip[0], pose.hip[1] + FLOOR - low] });
}

/** Angle absolu (convention des poses) du segment a → b. */
const angTo = (a, b) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;

/**
 * Cinématique inverse à deux segments : angles [premier, second] pour que le bout
 * du membre parti de `base` atteigne `target` (`sign` : sens de flexion, +1 ou -1).
 */
function ik(base, target, l1, l2, sign = 1) {
  const d = Math.min(Math.hypot(target[0] - base[0], target[1] - base[1]), l1 + l2 - 0.001);
  const a0 = angTo(base, target);
  const cos = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const first = a0 + (sign * Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
  return [first, angTo(add(base, first, l1), target)];
}

function rawJoints(pose) {
  const P = pose.hip;
  const torso = pose.shoulder ? angTo(P, pose.shoulder) : pose.torso;
  const S = add(P, torso, L.torso);
  const Hd = add(S, pose.head ?? torso, L.neck);
  // Mains et pieds posés (hand, hand2, foot, foot2) : angles calculés, flexion eb / kb.
  const [ua, fa] = pose.hand ? ik(S, pose.hand, L.ua, L.fa, pose.eb ?? -1) : [pose.ua, pose.fa];
  const [ua2, fa2] = pose.hand2
    ? ik(S, pose.hand2, L.ua, L.fa, pose.eb2 ?? pose.eb ?? -1)
    : [pose.ua2 ?? ua, pose.fa2 ?? fa];
  const [th, sh] = pose.foot ? ik(P, pose.foot, L.th, L.sh, pose.kb ?? 1) : [pose.th, pose.sh];
  const [th2, sh2] = pose.foot2
    ? ik(P, pose.foot2, L.th, L.sh, pose.kb2 ?? pose.kb ?? 1)
    : [pose.th2 ?? th, pose.sh2 ?? sh];
  const arm = (ua, fa) => {
    const E = add(S, ua, L.ua);
    return { E, H: add(E, fa, L.fa) };
  };
  const leg = (th, sh, ft) => {
    const K = add(P, th, L.th);
    const A = add(K, sh, L.sh);
    return { K, A, T: add(A, ft ?? 90, L.foot) };
  };
  return {
    P,
    S,
    Hd,
    torso,
    arm: arm(ua, fa),
    arm2: arm(ua2, fa2),
    leg: leg(th, sh, pose.ft),
    leg2: leg(th2, sh2, pose.ft2 ?? pose.ft),
  };
}

const line = (a, b, w, cls) =>
  `<path class="${cls}" d="M${r2(a[0])} ${r2(a[1])}L${r2(b[0])} ${r2(b[1])}" stroke="${COLORS[cls]}" stroke-width="${w}" stroke-linecap="round" fill="none"/>`;
const poly = (pts, w, cls) =>
  `<path class="${cls}" d="M${pts.map((p) => `${r2(p[0])} ${r2(p[1])}`).join('L')}" stroke="${COLORS[cls]}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
const circle = (c, r, cls) =>
  `<circle class="${cls}" cx="${r2(c[0])}" cy="${r2(c[1])}" r="${r}" fill="${COLORS[cls]}"/>`;
const rect = (x, y, w, h, rx, cls) =>
  `<rect class="${cls}" x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" rx="${rx}" fill="${COLORS[cls]}"/>`;

/** « Ventre » du muscle : ellipse d'accent sur le segment a→b, décalée d'un côté. */
function belly(a, b, width, side = 0, t = 0.5, scale = 1) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const off = side * width * 0.2;
  const cx = a[0] + dx * t + nx * off;
  const cy = a[1] + dy * t + ny * off;
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  const rx = len * 0.34 * scale;
  const ry = width * 0.36 * scale;
  return `<ellipse class="m" cx="${r2(cx)}" cy="${r2(cy)}" rx="${r2(rx)}" ry="${r2(ry)}" transform="rotate(${r2(ang)} ${r2(cx)} ${r2(cy)})" fill="${COLORS.m}"/>`;
}

/** Corps complet + muscles. `hi` : liste de [segment, côté, t?, échelle?]. */
function figure(pose, hi = [], opts = {}) {
  const j = joints(pose);
  const far = [];
  if (!opts.noFarArm) {
    far.push(poly([j.S, j.arm2.E, j.arm2.H], W.ua, 'f'));
  }
  if (!opts.noFarLeg) {
    far.push(poly([j.P, j.leg2.K, j.leg2.A], W.th - 1, 'f'));
    far.push(line(j.leg2.A, j.leg2.T, W.foot, 'f'));
  }
  // Dos rond (bend < 0 : bosse vers le haut du dessin) ou creusé : courbe du torse.
  const bend = pose.bend ?? 0;
  const tn = [-(j.S[1] - j.P[1]) / L.torso, (j.S[0] - j.P[0]) / L.torso];
  const mid = [(j.P[0] + j.S[0]) / 2 + tn[0] * bend * 2, (j.P[1] + j.S[1]) / 2 + tn[1] * bend * 2];
  const body = [
    bend
      ? `<path class="b" d="M${r2(j.P[0])} ${r2(j.P[1])}Q${r2(mid[0])} ${r2(mid[1])} ${r2(j.S[0])} ${r2(j.S[1])}" stroke="${COLORS.b}" stroke-width="${W.torso}" stroke-linecap="round" fill="none"/>`
      : line(j.P, j.S, W.torso, 'b'),
    line(j.P, j.leg.K, W.th, 'b'),
    line(j.leg.K, j.leg.A, W.sh, 'b'),
    line(j.leg.A, j.leg.T, W.foot, 'b'),
  ];
  const arm = [line(j.S, j.arm.E, W.ua, 'b'), line(j.arm.E, j.arm.H, W.fa, 'b')];
  const seg = {
    torso: [j.P, j.S, W.torso],
    chest: [j.P, j.S, W.torso],
    th: [j.P, j.leg.K, W.th],
    sh: [j.leg.K, j.leg.A, W.sh],
    ua: [j.S, j.arm.E, W.ua],
    fa: [j.arm.E, j.arm.H, W.fa],
    th2: [j.P, j.leg2.K, W.th],
  };
  const muscles = hi.map(([name, side, t, scale]) => {
    if (name === 'delt') return circle(j.S, 5.6, 'm');
    if (name === 'delt2') return circle(add(j.S, pose.ua2 ?? pose.ua, 2), 5.2, 'm');
    if (name === 'glute')
      return circle(add(j.P, (j.torso ?? 180) - 180 - 70 * (side || 1), 3), 6.4, 'm');
    if (name === 'calf2') return belly(j.leg2.K, j.leg2.A, W.sh, side, t, scale);
    const [a, b, w] = seg[name];
    // Torse courbé : le ventre du muscle suit la courbe (milieu de la courbe = bend).
    if (bend && (name === 'torso' || name === 'chest')) {
      const sh = [tn[0] * bend, tn[1] * bend];
      return belly([a[0] + sh[0], a[1] + sh[1]], [b[0] + sh[0], b[1] + sh[1]], w, side, t, scale);
    }
    return belly(a, b, w, side, t, scale);
  });
  return {
    j,
    far: `<g opacity="0.45">${far.join('')}</g>`,
    body: body.join(''),
    head: circle(j.Hd, HEAD_R, 'b'),
    arm: arm.join(''),
    muscles: muscles.join(''),
  };
}

// ─── Matériel ───────────────────────────────────────────────────────────────
/** Barre vue de profil (disque de face) centrée en c. */
const plateSide = (c, r = 15) =>
  `${circle(c, r, 'p')}<circle class="gr" cx="${r2(c[0])}" cy="${r2(c[1])}" r="${r - 3}" fill="none" stroke="${COLORS.g}" stroke-width="2"/>${circle(c, 3, 'g')}`;
/** Haltère vu de profil, centré sur la main. */
const dumbbell = (c, ang = 0) => {
  const [dx, dy] = dir(ang + 90);
  const a = [c[0] - dx * 8, c[1] - dy * 8];
  const b = [c[0] + dx * 8, c[1] + dy * 8];
  return `${line(a, b, 3.4, 'g')}${line([a[0] - dx * 1.5, a[1] - dy * 1.5], [a[0] + dx * 2.5, a[1] + dy * 2.5], 9, 'p')}${line([b[0] - dx * 2.5, b[1] - dy * 2.5], [b[0] + dx * 1.5, b[1] + dy * 1.5], 9, 'p')}`;
};
/** Haltère vu de bout (disque rond). */
const dumbbellEnd = (c) => `${circle(c, 7.5, 'p')}${circle(c, 3, 'g')}`;
const floor = (x1 = 14, x2 = 146) => line([x1, FLOOR + 2], [x2, FLOOR + 2], 2.5, 's');
/** Banc plat : plateau à la hauteur y, de x1 à x2. */
const bench = (x1, x2, y) =>
  `${rect(x1, y, x2 - x1, 7, 3.5, 'g')}${line([x1 + 8, y + 6], [x1 + 8, FLOOR], 4, 'g')}${line([x2 - 8, y + 6], [x2 - 8, FLOOR], 4, 'g')}`;

// ─── Assemblage ─────────────────────────────────────────────────────────────
function svg(title, parts) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" role="img" aria-label="${title}"><title>${title}</title>${parts.join('')}</svg>\n`;
}

/**
 * Ordre de dessin : sol, matériel arrière, membres éloignés, corps, bras,
 * muscles, matériel avant (la tête passe devant la barre si `headOnTop`).
 */
function scene(title, pose, hi, { back = '', front = '', opts = {}, headOnTop = false } = {}) {
  const f = figure(pose, hi, opts);
  const b = typeof back === 'function' ? back(f.j) : back;
  const fr = typeof front === 'function' ? front(f.j) : front;
  return svg(title, [
    floor(),
    b,
    f.far,
    f.body,
    headOnTop ? '' : f.head,
    opts.noArm ? '' : f.arm,
    f.muscles,
    fr,
    headOnTop ? f.head : '',
  ]);
}

const EX = {};

// ─── Jambes ─────────────────────────────────────────────────────────────────
// Squat (barre sur le dos), position basse.
EX['squat'] = () =>
  scene(
    'Squat',
    { hip: [62, 100], torso: 150, head: 166, ua: -70, fa: 40, th: 78, sh: -20 },
    [
      ['th', -1, 0.55],
      ['glute', 1],
    ],
    { front: (j) => plateSide(add(j.S, -120, 3), 13), headOnTop: true },
  );

EX['front-squat'] = () =>
  scene(
    'Squat avant',
    { hip: [60, 100], torso: 166, head: 172, ua: 108, fa: -100, th: 80, sh: -18 },
    [
      ['th', -1, 0.55],
      ['glute', 1],
    ],
    { front: (j) => plateSide(add(j.S, 100, 6), 13), headOnTop: true },
  );

EX['goblet-squat'] = () =>
  scene(
    'Squat gobelet',
    { hip: [60, 100], torso: 162, head: 170, ua: 40, fa: 172, th: 80, sh: -18 },
    [
      ['th', -1, 0.55],
      ['glute', 1],
    ],
    {
      front: (j) =>
        `${line(add(j.arm.H, 0, -4), add(j.arm.H, 0, 8), 5, 'g')}${rect(j.arm.H[0] - 7, j.arm.H[1] + 5, 14, 10, 4, 'p')}`,
    },
  );

EX['lunge'] = () =>
  scene(
    'Fentes',
    {
      hip: [74, 100],
      torso: 180,
      head: 178,
      ua: 6,
      fa: 0,
      th: 84,
      sh: 2,
      th2: -18,
      sh2: -92,
      ft2: 25,
    },
    [
      ['th', -1, 0.55],
      ['glute', 1],
    ],
    { front: (j) => dumbbellEnd(add(j.arm.H, 0, 3)) },
  );

EX['bulgarian-split-squat'] = () =>
  scene(
    'Squat bulgare',
    {
      hip: [86, 98],
      torso: 174,
      head: 174,
      ua: 6,
      fa: 0,
      th: 84,
      sh: 6,
      th2: -28,
      sh2: -112,
      ft2: -160,
    },
    [
      ['th', -1, 0.55],
      ['glute', 1],
    ],
    { back: bench(16, 50, 108), front: (j) => dumbbellEnd(add(j.arm.H, 0, 3)) },
  );

EX['leg-press'] = () =>
  scene(
    'Presse à cuisses',
    {
      hip: [48, 118],
      torso: -132,
      head: -140,
      ua: 70,
      fa: 110,
      th: 165,
      sh: 120,
      ft: -140,
      ground: false,
    },
    [
      ['th', -1, 0.55],
      ['glute', 1],
    ],
    {
      back: (j) => {
        const c = add(j.leg.A, 135, 4);
        const rail = add(c, 45, 16);
        return `${line([12, 84], [56, 128], 7, 'g')}${line([38, 128], [68, 128], 7, 'g')}${line([54, 130], [54, FLOOR], 4, 'g')}${line(add(rail, 135, 26), add(rail, 135, -42), 4.5, 'g')}${line(add(c, 45, 20), add(c, 45, -22), 6, 'g')}`;
      },
    },
  );

EX['leg-curl'] = () =>
  scene(
    'Leg curl',
    {
      hip: [80, 98],
      torso: -92,
      head: -96,
      ua: -30,
      fa: 4,
      th: 92,
      sh: 165,
      ft: 75,
      ground: false,
    },
    [['th', -1, 0.55]],
    {
      back: (j) =>
        `${rect(18, 104, 100, 7, 3.5, 'g')}${line([28, 110], [28, FLOOR], 4, 'g')}${line([106, 110], [106, FLOOR], 4, 'g')}${circle(add(j.leg.A, 100, 4), 6, 'p')}`,
      opts: { noFarArm: true, noArm: true },
    },
  );

EX['leg-extension'] = () =>
  scene(
    'Leg extension',
    {
      hip: [62, 104],
      torso: 172,
      head: 172,
      ua: 14,
      fa: 50,
      th: 88,
      sh: 80,
      ft: 170,
      ground: false,
    },
    [['th', -1, 0.55]],
    {
      back: (j) =>
        `${rect(40, 108, 40, 7, 3.5, 'g')}${line([46, 106], [40, 62], 6, 'g')}${line([62, 114], [62, FLOOR], 4, 'g')}${circle(add(j.leg.A, 0, 5), 6, 'p')}`,
    },
  );

EX['calf-raise'] = () =>
  scene(
    'Mollets debout',
    { hip: [72, 73], torso: 180, head: 178, ua: 4, fa: 0, th: 0, sh: 0, ft: 50, ground: false },
    [['sh', 1, 0.4, 1.1]],
    { back: rect(60, 137, 34, 9, 2, 'g') },
  );

EX['hip-thrust'] = () =>
  scene(
    'Hip thrust',
    { hip: [84, 94], torso: -90, head: -100, ua: 80, fa: 96, th: 98, sh: 4, ground: false },
    [
      ['glute', -1],
      ['th', 1, 0.45, 0.8],
    ],
    {
      back: bench(14, 52, 100),
      front: (j) => plateSide(add(j.P, 180, 12), 14),
    },
  );

// ─── Poussée ────────────────────────────────────────────────────────────────
EX['bench-press'] = () =>
  scene(
    'Développé couché',
    { hip: [98, 100], torso: -90, head: -96, ua: 180, fa: 180, th: 80, sh: 18, ground: false },
    [['chest', 1, 0.75, 0.9]],
    { back: bench(40, 114, 104), front: (j) => plateSide(j.arm.H, 14) },
  );

EX['incline-press'] = () =>
  scene(
    'Développé incliné',
    { hip: [92, 106], torso: -128, head: -132, ua: 160, fa: 170, th: 92, sh: 8, ground: false },
    [['chest', 1, 0.75, 0.9]],
    {
      back: `${line([96, 112], [58, 66], 7, 'g')}${rect(80, 110, 30, 7, 3.5, 'g')}${line([92, 116], [92, FLOOR], 4, 'g')}${line([64, 80], [64, FLOOR], 4, 'g')}`,
      front: (j) => plateSide(j.arm.H, 14),
    },
  );

EX['dumbbell-bench'] = () =>
  scene(
    'Développé couché haltères',
    { hip: [98, 100], torso: -90, head: -96, ua: 180, fa: 180, th: 80, sh: 18, ground: false },
    [['chest', 1, 0.75, 0.9]],
    { back: bench(40, 114, 104), front: (j) => dumbbell(j.arm.H, 0) },
  );

EX['overhead-press'] = () =>
  scene(
    'Développé militaire',
    { hip: [76, 90], torso: 182, head: 176, ua: 172, fa: 180, th: 1, sh: -1 },
    [
      ['delt', 0],
      ['ua', -1, 0.5],
    ],
    { front: (j) => plateSide(j.arm.H, 11) },
  );

EX['dumbbell-press'] = () =>
  scene(
    'Développé haltères assis',
    { hip: [72, 108], torso: 182, head: 178, ua: 172, fa: 180, th: 90, sh: 2, ground: false },
    [
      ['delt', 0],
      ['ua', -1, 0.5],
    ],
    {
      back: `${rect(48, 112, 36, 7, 3.5, 'g')}${line([52, 118], [52, FLOOR], 4, 'g')}${line([78, 118], [78, FLOOR], 4, 'g')}${line([62, 112], [58, 64], 6, 'g')}`,
      front: (j) => dumbbell(j.arm.H, 0),
    },
  );

EX['dips'] = () =>
  scene(
    'Dips',
    {
      hip: [70, 74],
      torso: 160,
      head: 166,
      ua: -54,
      fa: 6,
      th: -2,
      sh: -44,
      ft: 20,
      th2: 6,
      sh2: -36,
      ground: false,
    },
    [['ua', -1, 0.5, 1.05]],
    {
      back: (j) => {
        const h = j.arm.H;
        const y = h[1] + 3;
        return `${line([h[0] - 14, y], [h[0] + 26, y], 4.5, 'g')}${line([h[0] + 24, y], [h[0] + 24, FLOOR], 4, 'g')}`;
      },
    },
  );

EX['push-up'] = () =>
  scene(
    'Pompes',
    { hip: [80, 112], torso: -104, head: -108, ua: 0, fa: 0, th: 76, sh: 76, ft: 0, ground: false },
    [
      ['chest', 1, 0.78, 0.9],
      ['ua', 1, 0.5],
    ],
    {},
  );

EX['lateral-raise'] = () => {
  const cx = 80;
  const sY = 54;
  const hip = [cx, 89];
  const shL = [cx - 12, sY];
  const shR = [cx + 12, sY];
  return svg('Élévations latérales', [
    floor(),
    line([cx, hip[1]], [cx, sY + 2], 21, 'b'),
    line(shL, shR, 11, 'b'),
    circle([cx, sY - 14], HEAD_R, 'b'),
    poly(
      [
        [cx - 6, hip[1]],
        [cx - 7, 116],
        [cx - 7, 143],
      ],
      9.5,
      'b',
    ),
    poly(
      [
        [cx + 6, hip[1]],
        [cx + 7, 116],
        [cx + 7, 143],
      ],
      9.5,
      'b',
    ),
    line([cx - 7, 144], [cx - 14, 144], W.foot, 'b'),
    line([cx + 7, 144], [cx + 14, 144], W.foot, 'b'),
    poly([shL, [cx - 34, sY + 3], [cx - 53, sY + 5]], W.ua, 'b'),
    poly([shR, [cx + 34, sY + 3], [cx + 53, sY + 5]], W.ua, 'b'),
    circle(shL, 6, 'm'),
    circle(shR, 6, 'm'),
    dumbbell([cx - 55, sY + 5], 0),
    dumbbell([cx + 55, sY + 5], 0),
  ]);
};

// ─── Tirage ─────────────────────────────────────────────────────────────────
EX['deadlift'] = () =>
  scene(
    'Soulevé de terre',
    { hip: [58, 92], torso: 120, head: 112, ua: 2, fa: 0, th: 56, sh: -10 },
    [
      ['torso', -1, 0.35],
      ['th', 1, 0.55],
    ],
    { front: (j) => plateSide([j.arm.H[0] + 1, FLOOR - 14], 14) },
  );

EX['romanian-deadlift'] = () =>
  scene(
    'Soulevé de terre jambes tendues',
    { hip: [60, 80], torso: 110, head: 102, ua: 2, fa: 0, th: 12, sh: -6 },
    [
      ['th', 1, 0.5],
      ['glute', 1],
    ],
    { front: (j) => plateSide([j.arm.H[0], j.arm.H[1] + 3], 13) },
  );

EX['pull-up'] = () =>
  scene(
    'Tractions',
    {
      hip: [78, 98],
      torso: 184,
      head: 176,
      ua: 140,
      fa: 196,
      th: 14,
      sh: -26,
      ft: 70,
      ground: false,
    },
    [
      ['torso', -1, 0.55, 1],
      ['ua', 1, 0.5],
    ],
    {
      back: `${line([40, 34], [128, 34], 4, 'g')}${line([44, 34], [44, 12], 4, 'g')}${line([124, 34], [124, 12], 4, 'g')}`,
    },
  );

EX['lat-pulldown'] = () =>
  scene(
    'Tirage vertical',
    { hip: [70, 108], torso: 190, head: 184, ua: 150, fa: 196, th: 88, sh: 2, ground: false },
    [
      ['torso', -1, 0.55, 1],
      ['ua', 1, 0.5],
    ],
    {
      back: (j) => {
        const h = j.arm.H;
        return `${line([118, 14], [118, FLOOR], 5, 'g')}${line([118, 18], [h[0], 18], 4, 'g')}${circle([h[0], 18], 4, 'g')}${line([h[0], 18], h, 1.6, 'g')}${line([h[0] - 20, h[1] - 2], [h[0] + 20, h[1] - 2], 3.4, 'g')}${rect(52, 112, 36, 7, 3.5, 'g')}${line([70, 118], [70, FLOOR], 4, 'g')}${rect(80, 96, 12, 6, 3, 'g')}`;
      },
    },
  );

EX['barbell-row'] = () =>
  scene(
    'Rowing barre',
    { hip: [56, 84], torso: 112, head: 104, ua: -36, fa: 8, th: 26, sh: -14 },
    [
      ['torso', -1, 0.6],
      ['ua', 1, 0.5],
    ],
    { front: (j) => plateSide(add(j.arm.H, 0, 3), 13) },
  );

EX['one-arm-row'] = () =>
  scene(
    'Rowing un bras',
    { hip: [54, 84], torso: 100, head: 94, ua: -40, fa: 6, th: -10, sh: -14, th2: 30, sh2: 0 },
    [
      ['torso', -1, 0.6],
      ['ua', 1, 0.5],
    ],
    { front: (j) => dumbbellEnd(add(j.arm.H, 0, 2)), opts: { noFarArm: true } },
  );

EX['seated-row'] = () =>
  scene(
    'Tirage horizontal',
    {
      hip: [56, 120],
      torso: 174,
      head: 172,
      ua: -30,
      fa: 82,
      th: 82,
      sh: 104,
      ft: 172,
      ground: false,
    },
    [
      ['torso', -1, 0.6],
      ['ua', 1, 0.5],
    ],
    {
      back: (j) =>
        `${rect(28, 124, 46, 7, 3.5, 'g')}${line([40, 130], [40, FLOOR], 4, 'g')}${line([134, 20], [134, FLOOR], 5, 'g')}${circle([134, 104], 4.5, 'g')}${line([134, 104], j.arm.H, 1.6, 'g')}${rect(j.leg.A[0] + 4, 116, 7, 28, 3, 'g')}`,
    },
  );

EX['face-pull'] = () =>
  scene(
    'Face pull',
    { hip: [58, 84], torso: 176, head: 176, ua: 104, fa: -150, th: 4, sh: -2 },
    [
      ['delt', 0],
      ['torso', -1, 0.82, 0.6],
    ],
    {
      back: (j) =>
        `${line([134, 16], [134, FLOOR], 5, 'g')}${circle([134, 40], 4.5, 'g')}${line([134, 40], j.arm.H, 1.6, 'g')}`,
    },
  );

EX['pullover'] = () =>
  scene(
    'Pull-over haltère',
    { hip: [102, 100], torso: -90, head: -96, ua: -112, fa: -102, th: 80, sh: 18, ground: false },
    [['torso', -1, 0.62]],
    { back: bench(44, 118, 104), front: (j) => dumbbellEnd(add(j.arm.H, -102, 3)) },
  );

// ─── Bras ───────────────────────────────────────────────────────────────────
EX['curl'] = () =>
  scene(
    'Curl biceps',
    { hip: [72, 84], torso: 180, head: 178, ua: 6, fa: 150, th: 1, sh: -1 },
    [['ua', 1, 0.5, 1.05]],
    { front: (j) => dumbbell(j.arm.H, 0) },
  );

EX['triceps-pushdown'] = () =>
  scene(
    'Extension triceps à la poulie',
    { hip: [62, 84], torso: 172, head: 168, ua: 6, fa: 70, th: 3, sh: -1 },
    [['ua', -1, 0.5, 1.05]],
    {
      back: (j) =>
        `${line([112, 16], [112, FLOOR], 5, 'g')}${circle([104, 22], 4.5, 'g')}${line([104, 22], j.arm.H, 1.6, 'g')}${line(add(j.arm.H, -40, 1), add(j.arm.H, 20, 7), 3.4, 'g')}`,
    },
  );

EX['skull-crusher'] = () =>
  scene(
    'Barre au front',
    { hip: [98, 100], torso: -90, head: -96, ua: 166, fa: -48, th: 80, sh: 18, ground: false },
    [['ua', 1, 0.5, 1.05]],
    { back: bench(40, 114, 104), front: (j) => plateSide(add(j.arm.H, -48, 2), 12) },
  );

EX['overhead-triceps'] = () =>
  scene(
    'Extension triceps au-dessus de la tête',
    { hip: [72, 86], torso: 180, head: 176, ua: 166, fa: -36, th: 1, sh: -1 },
    [['ua', 1, 0.5, 1.05]],
    { front: (j) => dumbbell(add(j.arm.H, -36, 2), 54) },
  );

// ─── Gainage ────────────────────────────────────────────────────────────────
// ─── Ajouts (v9.49) ─────────────────────────────────────────────────────────
// Haussement d'épaules : debout, haltères le long du corps, trapèzes en accent.
EX['shrug'] = () =>
  scene(
    'Haussement d’épaules',
    { hip: [72, 84], torso: 180, head: 178, ua: 2, fa: 0, th: 1, sh: -1 },
    [['torso', -1, 0.92, 0.55]],
    { front: (j) => dumbbellEnd(add(j.arm.H, 0, 3)) },
  );

// Step-up : pied avant sur une box, on pousse avec la jambe avant.
EX['step-up'] = () =>
  scene(
    'Step-up',
    { hip: [70, 92], torso: 176, head: 176, ua: 4, fa: 0, th: 70, sh: -6, th2: -6, sh2: -4 },
    [
      ['th', -1, 0.55],
      ['glute', 1],
    ],
    {
      back: (j) => rect(j.leg.A[0] - 14, j.leg.A[1] + 3, 40, FLOOR - j.leg.A[1] - 3, 3, 'g'),
      front: (j) => dumbbellEnd(add(j.arm.H, 0, 3)),
    },
  );

// Swing kettlebell : haut du mouvement, hanches verrouillées, bras à l'horizontale.
EX['kettlebell-swing'] = () =>
  scene(
    'Swing kettlebell',
    { hip: [62, 88], torso: 184, head: 180, ua: 88, fa: 90, th: 2, sh: -2 },
    [
      ['glute', 1],
      ['th', 1, 0.45, 0.85],
    ],
    {
      front: (j) =>
        `${circle(add(j.arm.H, 90, 7), 7.5, 'p')}${line(add(j.arm.H, 90, -1), add(j.arm.H, 90, 4), 3.4, 'g')}`,
    },
  );

// Extension lombaire sur banc à 45° : dos en accent, chevilles calées.
EX['back-extension'] = () =>
  scene(
    'Extension lombaire',
    {
      hip: [88, 92],
      torso: 132,
      head: 128,
      ua: 70,
      fa: 160,
      th: -48,
      sh: -48,
      ft: 40,
      ground: false,
    },
    [
      ['torso', -1, 0.4],
      ['glute', -1],
    ],
    {
      back: `${line([94, 104], [56, 140], 6, 'g')}${line([66, 132], [66, FLOOR], 4, 'g')}${line([88, 110], [88, FLOOR], 4, 'g')}`,
    },
  );

EX['plank'] = () =>
  scene(
    'Gainage',
    {
      hip: [88, 118],
      torso: -101,
      head: -104,
      ua: 0,
      fa: -88,
      th: 79,
      sh: 79,
      ft: 0,
      ground: false,
    },
    [['torso', 1, 0.42]],
    {},
  );

EX['hanging-leg-raise'] = () =>
  scene(
    'Relevé de jambes suspendu',
    {
      hip: [76, 96],
      torso: 180,
      head: 180,
      ua: 172,
      fa: 180,
      th: 92,
      sh: 94,
      ft: 180,
      ground: false,
    },
    [['torso', 1, 0.3]],
    {
      back: `${line([40, 20], [128, 20], 4, 'g')}${line([44, 20], [44, 6], 4, 'g')}${line([124, 20], [124, 6], 4, 'g')}`,
    },
  );

// ─── Mobilité : schémas à deux poses ────────────────────────────────────────
/*
 * public/exercises/mob-<id du mouvement>.svg : sol et décor communs, puis la pose de
 * départ (<g class="k-fa">) et la pose d'arrivée (<g class="k-fb">). Le fondu alterné
 * est en CSS (exercise-illustrations.css, .k-ill-anim) : la directive x-svg n'accepte
 * ni <animate> ni style. Mouvement réduit : seule la pose d'arrivée reste.
 * Une seule pose (frameA null) : la position tenue.
 */

/** Une pose dessinée : corps, muscles en accent, matériel derrière et devant. */
function frame({ pose, hi = [], back = '', front = '', opts = {} }) {
  const f = figure(pose, hi, opts);
  const b = typeof back === 'function' ? back(f.j) : back;
  const fr = typeof front === 'function' ? front(f.j) : front;
  return [b, f.far, f.body, f.head, opts.noArm ? '' : f.arm, f.muscles, fr].join('');
}

function sceneFrames(title, frameA, frameB, bg = '') {
  return svg(title, [
    floor(),
    bg,
    frameA ? `<g class="k-fa">${frameA}</g>` : '',
    `<g class="k-fb">${frameB}</g>`,
  ]);
}

/**
 * Silhouette de face (mouvements latéraux) : centre x = 80. Bras : [bras, avant-bras]
 * en degrés depuis le bas, vers l'extérieur ; jambes : angle depuis le bas, vers
 * l'extérieur. `hi` : 'delt' (épaules), 'back' (haut du dos), 'glute' (fessiers).
 */
function frontFrame({ arms, legs = [4, 4], hi = [], gear = () => '' }) {
  const cx = 80;
  const hipY = 89;
  const sY = 54;
  const shoulders = [
    [cx - 12, sY],
    [cx + 12, sY],
  ];
  const sides = [-1, 1];
  const j = { arms: [], feet: [] };
  const parts = [
    line([cx, hipY], [cx, sY + 2], 21, 'b'),
    line(shoulders[0], shoulders[1], 11, 'b'),
  ];
  parts.push(circle([cx, sY - 14], HEAD_R, 'b'));
  sides.forEach((sd, i) => {
    const hip = [cx + sd * 6, hipY];
    const [lx, ly] = dir(legs[i]);
    const knee = [hip[0] + sd * lx * 27, hip[1] + ly * 27];
    const ankle = [hip[0] + sd * lx * 54, hip[1] + ly * 54];
    parts.push(poly([hip, knee, ankle], 9.5, 'b'));
    parts.push(line(ankle, [ankle[0] + sd * 7, ankle[1]], W.foot, 'b'));
    j.feet.push({ knee, ankle });
  });
  sides.forEach((sd, i) => {
    const S = shoulders[i];
    const a = arms[i];
    // { hand: [dx, dy] } : bras tendu vers toi (raccourci), main relative à l'épaule.
    if (a.hand) {
      const H = [S[0] + sd * a.hand[0], S[1] + a.hand[1]];
      parts.push(line(S, H, W.ua, 'b'));
      j.arms.push({ S, H });
      return;
    }
    const [ux, uy] = dir(a[0]);
    const E = [S[0] + sd * ux * L.ua, S[1] + uy * L.ua];
    const [fx, fy] = dir(a[1]);
    const H = [E[0] + sd * fx * L.fa, E[1] + fy * L.fa];
    parts.push(poly([S, E, H], W.ua, 'b'));
    j.arms.push({ S, E, H });
  });
  for (const h of hi) {
    if (h === 'delt') shoulders.forEach((S) => parts.push(circle(S, 6, 'm')));
    if (h === 'hip') sides.forEach((sd) => parts.push(circle([cx + sd * 10, hipY - 2], 5.5, 'm')));
  }
  parts.push(gear(j));
  return parts.join('');
}

/** Mur vertical (décor). */
const wall = (x) => line([x, 18], [x, FLOOR], 5, 'g');
/** Rouleau ou bâton vu de bout. */
const roll = (c, r = 7) => `${circle(c, r, 'p')}${circle(c, r * 0.4, 'g')}`;
/** Élastique ou sangle (trait fin). */
const band = (a, b) => line(a, b, 2, 'g');

const MOB = {};

// Debout : hanche à 87 environ (jambes tendues).
const STAND = { hip: [72, 88], torso: 180, head: 178, ua: 6, fa: 0, th: 0, sh: 0, ground: false };

MOB['dyn-balancier-avant'] = () =>
  sceneFrames(
    'Balancement de jambe avant-arrière',
    frame({
      pose: {
        ...STAND,
        hip: [70, 88],
        ua: 30,
        fa: 40,
        hand2: [98, 70],
        th2: 0,
        sh2: 0,
        th: 62,
        sh: 72,
      },
      hi: [['th', 1, 0.5]],
    }),
    frame({
      pose: {
        ...STAND,
        hip: [70, 88],
        ua: -20,
        fa: -10,
        hand2: [98, 70],
        th2: 0,
        sh2: 0,
        th: -32,
        sh: -38,
      },
      hi: [['th', -1, 0.5]],
    }),
    `${line([104, 50], [104, FLOOR], 5, 'g')}`,
  );

// Au sol sur le dos (tête à gauche) : épaules en S_SUP, hanche à 36 à droite.
const S_SUP = [40, 138];
const SUP = { hip: [76, 138], shoulder: S_SUP, head: -92, ua: 88, fa: 90, ground: false };
/** Pieds à plat, genoux pliés (dos). */
const KNEES_UP = { foot: [110, 142], foot2: [110, 142], kb: 1 };
/** Hanche à `len` de l'épaule, à la hauteur y (pont, bascule). */
const hipFrom = (S, y, len = L.torso) => [S[0] + Math.sqrt(len * len - (S[1] - y) ** 2), y];

const PLANK = {
  hip: [80, 116],
  shoulder: [114, 100],
  head: 104,
  hand: [114, 142],
  foot: [28, 139],
  kb: -1,
  ft: 150,
  ground: false,
};

MOB['gen-sans-materiel'] = () =>
  sceneFrames(
    'Montées de genoux et sauts légers',
    frame({
      pose: {
        ...STAND,
        hip: [74, 86],
        ua: -34,
        fa: 0,
        ua2: 40,
        fa2: 120,
        th: 92,
        sh: 0,
        ft: 60,
        th2: 0,
        sh2: 0,
      },
      hi: [['th', -1, 0.5]],
    }),
    frame({
      pose: {
        ...STAND,
        hip: [74, 86],
        ua: 40,
        fa: 120,
        ua2: -34,
        fa2: 0,
        th: 0,
        th2: 92,
        sh2: 0,
        ft2: 60,
      },
      hi: [['sh', 1, 0.4]],
    }),
  );

MOB['dyn-fente-araignee'] = () =>
  sceneFrames(
    'Fente basse, coude vers la cheville',
    frame({ pose: { ...PLANK, bend: 0 }, hi: [['torso', 1, 0.45]] }),
    frame({
      pose: {
        hip: [64, 124],
        shoulder: [96, 112],
        head: 76,
        ua: angTo([96, 112], [101, 136]),
        fa: 92,
        hand2: [114, 142],
        foot: [104, 142],
        foot2: [12, 140],
        kb: 1,
        kb2: -1,
        ft2: 150,
        ground: false,
      },
      hi: [
        ['glute', 1],
        ['th', 1, 0.5],
      ],
    }),
  );

MOB['dyn-squat-lent'] = () =>
  sceneFrames(
    'Squat au poids du corps, descente lente',
    frame({
      pose: { hip: [64, 88], torso: 180, head: 178, ua: 90, fa: 90, th: 0, sh: 0 },
      hi: [['th', -1, 0.55]],
    }),
    frame({
      pose: { hip: [46, 100], torso: 152, head: 166, ua: 96, fa: 92, th: 78, sh: -20 },
      hi: [
        ['th', -1, 0.55],
        ['glute', 1],
      ],
    }),
  );

/** Bâton le long du dos (tête, haut et bas du dos). */
const stick = (j) => {
  const back = j.torso + 90;
  const base = add(j.P, back, 10);
  return line(add(base, j.torso, -10), add(base, j.torso, 62), 3.4, 'g');
};
const hingeHands = (P, torso) => {
  const base = add(P, torso + 90, 10);
  return { hand: add(base, torso, 4), hand2: add(base, torso, 46), eb: 1, eb2: 1 };
};
MOB['dyn-charniere-baton'] = () =>
  sceneFrames(
    'Charnière de hanche avec bâton',
    frame({
      pose: {
        hip: [66, 88],
        torso: 180,
        head: 180,
        ...hingeHands([66, 88], 180),
        foot: [70, 142],
        foot2: [70, 142],
        ground: false,
      },
      hi: [['glute', 1]],
      front: stick,
    }),
    frame({
      pose: {
        hip: [54, 92],
        torso: 116,
        head: 116,
        ...hingeHands([54, 92], 116),
        foot: [70, 142],
        foot2: [70, 142],
        kb: 1,
        ground: false,
      },
      hi: [
        ['th', 1, 0.5],
        ['glute', 1],
      ],
      front: stick,
    }),
  );

MOB['dyn-chenille'] = () =>
  sceneFrames(
    'Marche des mains jusqu’à la planche',
    frame({
      pose: {
        hip: [38, 89],
        torso: 58,
        head: 30,
        hand: [84, 142],
        hand2: [84, 142],
        foot: [36, 142],
        kb: 1,
        ft: 90,
        ground: false,
      },
      hi: [['th', 1, 0.5]],
    }),
    frame({
      pose: {
        hip: [88, 116],
        shoulder: [124, 100],
        head: 104,
        hand: [124, 142],
        foot: [34, 139],
        kb: -1,
        ft: 150,
        ground: false,
      },
      hi: [['torso', 1, 0.45]],
    }),
  );

MOB['dyn-passage-baton'] = () =>
  sceneFrames(
    'Passages d’épaules au bâton',
    frame({
      pose: { ...STAND, ua: 178, fa: 178 },
      hi: [['delt', 0]],
      front: (j) => roll(j.arm.H, 4),
    }),
    frame({
      pose: { ...STAND, ua: -36, fa: -36 },
      hi: [
        ['delt', 0],
        ['chest', 1, 0.75, 0.8],
      ],
      front: (j) => roll(j.arm.H, 4),
    }),
  );

const QUAD = {
  hip: [52, 114],
  torso: 112,
  hand: [86, 142],
  hand2: [86, 142],
  th: 0,
  sh: -90,
  ft: -96,
  ground: false,
};
MOB['dyn-chat-vache'] = () =>
  sceneFrames(
    'Dos rond, dos creux',
    frame({ pose: { ...QUAD, bend: -6, head: 30 }, hi: [['torso', -1, 0.5, 0.9]] }),
    frame({ pose: { ...QUAD, bend: 4, head: 128 }, hi: [['torso', 1, 0.4, 0.8]] }),
  );

MOB['mob-rock-back'] = () =>
  sceneFrames(
    'Bascule arrière à quatre pattes',
    frame({ pose: { ...QUAD, head: 100 }, hi: [['glute', 1]] }),
    frame({
      pose: {
        ...QUAD,
        hip: [52 - 28 * Math.sin(rad(50)), 142 - 28 * Math.cos(rad(50))],
        th: 50,
        torso: 104,
        head: 96,
        eb: 1,
      },
      hi: [
        ['glute', 1],
        ['th', 1, 0.5],
      ],
    }),
  );

MOB['act-pompe-scapulaire'] = () =>
  sceneFrames(
    'Pompe des omoplates',
    frame({ pose: { ...PLANK, bend: 3 }, hi: [['torso', -1, 0.8, 0.8]] }),
    frame({ pose: { ...PLANK, bend: -4 }, hi: [['torso', -1, 0.8, 0.8]] }),
  );

MOB['act-pont-fessier'] = () =>
  sceneFrames(
    'Pont fessier',
    frame({ pose: { ...SUP, ...KNEES_UP }, hi: [['glute', 1]] }),
    frame({
      pose: { ...SUP, ...KNEES_UP, hip: hipFrom(S_SUP, 118) },
      hi: [
        ['glute', 1],
        ['th', 1, 0.5],
      ],
    }),
  );

const DB = { hip: [90, 138], shoulder: [54, 138] };
MOB['act-dead-bug'] = () =>
  sceneFrames(
    'Dead bug',
    frame({
      pose: { ...SUP, ...DB, ua: 180, fa: 180, th: 180, sh: 90, ft: 170 },
      hi: [['torso', 1, 0.5]],
    }),
    frame({
      pose: {
        ...SUP,
        ...DB,
        ua: -98,
        fa: -96,
        ua2: 180,
        fa2: 180,
        th: 180,
        sh: 90,
        ft: 170,
        th2: 97,
        sh2: 95,
        ft2: 160,
      },
      hi: [['torso', 1, 0.5]],
    }),
  );

MOB['st-genoux-poitrine'] = () =>
  sceneFrames(
    'Genoux à la poitrine',
    frame({ pose: { ...SUP, ...KNEES_UP }, hi: [['glute', 1]] }),
    frame({
      pose: { ...SUP, th: -150, sh: 100, ft: 170, hand: [62, 114], eb: 1 },
      hi: [
        ['glute', 1],
        ['torso', -1, 0.2, 0.8],
      ],
    }),
  );

const fig4 = (th2, sh2, hand) => {
  const P = SUP.hip;
  const K2 = add(P, th2, L.th);
  return { ...SUP, th2, sh2, ft2: 170, foot: [K2[0] + 3, K2[1] - 7], kb: -1, ft: 170, hand, eb: 1 };
};
// Une seule pose : de profil, la position de départ (cheville sur le genou) se lit mal.
MOB['st-figure4'] = () =>
  sceneFrames(
    'Fessier en « 4 », allongé',
    null,
    frame({ pose: fig4(-172, 92, [70, 110]), hi: [['glute', 1]] }),
  );

MOB['pnf-ischios'] = () => {
  const legUp = (a) => ({
    ...SUP,
    th: a,
    sh: a,
    ft: a + 80,
    th2: 92,
    sh2: 90,
    ft2: 170,
    hand: [62, 112],
    eb: 1,
  });
  const strap = (j) => band(j.arm.H, j.leg.T);
  return sceneFrames(
    'Ischio-jambiers, contracté-relâché',
    frame({ pose: legUp(140), hi: [['th', 1, 0.5]], front: strap }),
    frame({ pose: legUp(162), hi: [['th', 1, 0.5]], front: strap }),
  );
};

MOB['mob-extension-rouleau'] = () => {
  const base = { hip: [98, 138], ground: false, foot: [130, 142], foot2: [130, 142], kb: 1, eb: 1 };
  const R = () => roll([72, 140], 6);
  return sceneFrames(
    'Extension du haut du dos sur rouleau',
    frame({
      pose: { ...base, shoulder: [64, 120], head: -112, hand: [50, 116], hand2: [50, 116] },
      hi: [['torso', -1, 0.8, 0.8]],
      front: R,
    }),
    frame({
      pose: {
        ...base,
        shoulder: [63, 132],
        bend: -6,
        head: -74,
        hand: [48, 136],
        hand2: [48, 136],
      },
      hi: [['torso', -1, 0.8, 0.8]],
      front: R,
    }),
  );
};

MOB['mob-genou-mur'] = () =>
  sceneFrames(
    'Genou vers le mur',
    frame({
      pose: {
        hip: [76, 90],
        torso: 176,
        head: 176,
        hand: [112, 70],
        hand2: [112, 74],
        foot: [96, 142],
        foot2: [50, 142],
        kb: 1,
        kb2: 1,
        ground: false,
      },
      hi: [['sh', 1, 0.4]],
    }),
    frame({
      pose: {
        hip: [84, 98],
        torso: 172,
        head: 174,
        hand: [112, 72],
        hand2: [112, 76],
        foot: [96, 142],
        foot2: [50, 142],
        kb: 1,
        kb2: 1,
        ground: false,
      },
      hi: [['sh', 1, 0.4, 1.1]],
    }),
    wall(118),
  );

MOB['st-mollet-tendu'] = () =>
  sceneFrames(
    'Mollet, genou tendu',
    frame({
      pose: {
        hip: [92, 88],
        torso: 178,
        head: 178,
        hand: [118, 70],
        hand2: [118, 74],
        foot: [82, 142],
        foot2: [100, 142],
        kb: 1,
        kb2: 1,
        ground: false,
      },
      hi: [['sh', 1, 0.4]],
    }),
    frame({
      pose: {
        hip: [86, 94],
        torso: 160,
        head: 162,
        hand: [118, 66],
        hand2: [118, 70],
        foot: [42, 142],
        foot2: [102, 142],
        kb: 1,
        kb2: 1,
        ft: 90,
        ground: false,
      },
      hi: [['sh', 1, 0.4, 1.1]],
    }),
    wall(124),
  );

MOB['st-soleaire'] = () =>
  sceneFrames(
    'Mollet, genou plié',
    frame({
      pose: {
        hip: [92, 88],
        torso: 178,
        head: 178,
        hand: [118, 70],
        hand2: [118, 74],
        foot: [82, 142],
        foot2: [100, 142],
        kb: 1,
        kb2: 1,
        ground: false,
      },
      hi: [['sh', 1, 0.6]],
    }),
    frame({
      pose: {
        hip: [84, 100],
        torso: 170,
        head: 172,
        hand: [118, 76],
        hand2: [118, 80],
        foot: [66, 142],
        foot2: [100, 142],
        kb: 1,
        kb2: 1,
        ground: false,
      },
      hi: [['sh', 1, 0.65, 1.1]],
    }),
    wall(124),
  );

MOB['st-ischios'] = () =>
  sceneFrames(
    'Ischio-jambiers, talon sur banc',
    frame({
      pose: {
        hip: [62, 88],
        torso: 178,
        head: 178,
        ua: 10,
        fa: 20,
        foot: [116, 108],
        foot2: [60, 142],
        ft: 170,
        ground: false,
      },
      hi: [['th', 1, 0.5]],
    }),
    frame({
      pose: {
        hip: [58, 88],
        torso: 126,
        head: 116,
        hand: [100, 106],
        hand2: [100, 106],
        foot: [116, 108],
        foot2: [60, 142],
        ft: 170,
        ground: false,
      },
      hi: [['th', 1, 0.5]],
    }),
    bench(100, 146, 112),
  );

const kneelHip = (knee, th) => [
  knee[0] - L.th * Math.sin(rad(th)),
  knee[1] - L.th * Math.cos(rad(th)),
];
MOB['st-flechisseurs'] = () =>
  sceneFrames(
    'Fléchisseurs de hanche à genou',
    frame({
      pose: {
        hip: kneelHip([60, 142], 0),
        torso: 180,
        head: 178,
        ua: 8,
        fa: 16,
        th: 0,
        sh: -90,
        ft: -96,
        foot2: [98, 142],
        kb2: 1,
        ground: false,
      },
      hi: [['th', -1, 0.3]],
    }),
    frame({
      pose: {
        hip: kneelHip([60, 142], -26),
        torso: 182,
        head: 180,
        ua: 8,
        fa: 16,
        th: -26,
        sh: -90,
        ft: -96,
        foot2: [98, 142],
        kb2: 1,
        ground: false,
      },
      hi: [['th', -1, 0.3, 1.1]],
    }),
  );

MOB['st-couch'] = () =>
  sceneFrames(
    'Avant de cuisse, genou au mur',
    frame({
      pose: {
        hip: kneelHip([34, 142], -40),
        torso: 128,
        head: 110,
        hand: [94, 142],
        hand2: [94, 142],
        th: -40,
        sh: 180,
        ft: 200,
        foot2: [78, 142],
        kb2: 1,
        ground: false,
      },
      hi: [['th', -1, 0.5]],
    }),
    frame({
      pose: {
        hip: kneelHip([34, 142], -14),
        torso: 178,
        head: 176,
        ua: 8,
        fa: 20,
        th: -14,
        sh: 180,
        ft: 200,
        foot2: [78, 142],
        kb2: 1,
        ground: false,
      },
      hi: [['th', -1, 0.5, 1.1]],
    }),
    wall(24),
  );

MOB['st-dorsal-priere'] = () => {
  const E = [96, 106];
  const pose = (th) => {
    const hip = kneelHip([60, 142], th);
    const [torso, ua] = ik(hip, E, L.torso, L.ua, -1);
    return { hip, torso, head: torso - 6, ua, fa: 186, th, sh: -90, ft: -96, ground: false };
  };
  return sceneFrames(
    'Grand dorsal en position de prière',
    frame({ pose: pose(0), hi: [['torso', -1, 0.6]] }),
    frame({
      pose: pose(40),
      hi: [
        ['torso', -1, 0.6],
        ['ua', 1, 0.5],
      ],
    }),
    bench(84, 136, 110),
  );
};

MOB['st-triceps-dorsal'] = () =>
  sceneFrames(
    'Triceps et dorsal, bras en l’air',
    frame({ pose: { ...STAND, ua: 178, fa: 178 }, hi: [['ua', 1, 0.5]] }),
    frame({
      pose: {
        ...STAND,
        torso: 178,
        ua: 190,
        fa: -14,
        hand2: add(add([72, 88], 178, L.torso), 190, L.ua),
        eb2: 1,
      },
      hi: [
        ['ua', -1, 0.5],
        ['torso', -1, 0.7, 0.8],
      ],
    }),
  );

MOB['ch-suspension'] = () =>
  sceneFrames(
    'Suspension passive à la barre',
    null,
    frame({
      pose: {
        hip: [78, 92],
        torso: 180,
        head: 176,
        ua: 180,
        fa: 180,
        th: 14,
        sh: -56,
        ft: 40,
        th2: 22,
        sh2: -48,
        ground: false,
      },
      hi: [
        ['torso', -1, 0.55],
        ['fa', 1, 0.5],
      ],
    }),
    `${line([40, 14], [128, 14], 4, 'g')}${line([44, 14], [44, FLOOR], 4, 'g')}${line([124, 14], [124, FLOOR], 4, 'g')}`,
  );

// De face.
MOB['dyn-glissement-mur'] = () =>
  sceneFrames(
    'Glissements de bras au mur',
    frontFrame({
      arms: [
        [86, 180],
        [86, 180],
      ],
      hi: ['delt'],
    }),
    frontFrame({
      arms: [
        [150, 160],
        [150, 160],
      ],
      hi: ['delt'],
    }),
  );

MOB['act-pull-apart'] = () => {
  const bandOf = (j) => band(j.arms[0].H, j.arms[1].H);
  return sceneFrames(
    'Écarté d’élastique bras tendus',
    frontFrame({ arms: [{ hand: [-7, 4] }, { hand: [-7, 4] }], hi: ['delt'], gear: bandOf }),
    frontFrame({
      arms: [
        [90, 90],
        [90, 90],
      ],
      hi: ['delt'],
      gear: bandOf,
    }),
  );
};

MOB['act-marche-laterale'] = () => {
  const bandOf = (j) => band(j.feet[0].knee, j.feet[1].knee);
  return sceneFrames(
    'Marche latérale avec élastique',
    frontFrame({
      arms: [
        [12, 20],
        [12, 20],
      ],
      legs: [5, 5],
      hi: ['hip'],
      gear: bandOf,
    }),
    frontFrame({
      arms: [
        [12, 20],
        [12, 20],
      ],
      legs: [16, 16],
      hi: ['hip'],
      gear: bandOf,
    }),
  );
};

mkdirSync(OUT, { recursive: true });
for (const [id, make] of Object.entries(MOB)) {
  writeFileSync(resolve(OUT, `mob-${id}.svg`), make());
}

for (const [name, make] of Object.entries(EX)) {
  writeFileSync(resolve(OUT, `${name}.svg`), make());
}
console.log(
  `${Object.keys(EX).length} schémas d’exercices et ${Object.keys(MOB).length} de mobilité écrits dans ${OUT}`,
);
