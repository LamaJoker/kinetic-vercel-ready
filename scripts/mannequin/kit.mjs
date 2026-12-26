/**
 * Vocabulaire des mouvements : matériel, prises, poses de base. Centimètres et degrés, repères
 * décrits dans apps/web/src/lib/mannequin/pose.ts.
 */
import { buildTrack, toPose } from '../../apps/web/src/lib/mannequin/move.ts';
import { add, dot, place, solve, toward } from '../../apps/web/src/lib/mannequin/pose.ts';
import { SKELETON as S } from './skeleton.mjs';

/** Matériaux (Palette.colors, apps/web/src/lib/mannequin/stage.ts). */
export const [METAL, PLATE, PAD, TAPE] = [1, 2, 3, 4];
/** Repères porteurs (ANCHORS, apps/web/src/lib/mannequin/gear.ts). */
export const [FLOOR, LEFT, RIGHT, HANDS, CHEST, PELVIS] = [0, 1, 2, 3, 4, 5];
export const [LFOOT, RFOOT, FEET, HEAD, LTHIGH, RTHIGH] = [6, 7, 8, 9, 10, 11];

// ─── Formes ─────────────────────────────────────────────────────────────────
export const tube = (mat, on, a, b, r) => ['t', mat, on, ...a, ...b, r];
export const pad = (mat, on, c, half, r = 2, lean = 0) => ['b', mat, on, ...c, ...half, r, lean];
export const ball = (mat, on, c, r) => ['b', mat, on, ...c, r, r, r, r, 0];
export const hoop = (mat, on, c, axis, r, thick) => ['o', mat, on, ...c, ...axis, r, thick];
export const rod = (mat, on, a, to, b, r = 0.45) => ['r', mat, on, ...a, to, ...b, r];
const both = (f) => [...f(1), ...f(-1)];

// ─── Prises : direction du pouce ────────────────────────────────────────────
/** Barre tenue paumes vers l'avant ou le bas (pouces vers l'intérieur). */
export const OVER = [0, -90];
/** Barre tenue paumes vers soi (pouces vers l'extérieur). */
export const UNDER = [0, 90];
/** Prises parallèles : pouces devant. */
export const AHEAD = [90, 0];
/** Poignées verticales : pouces en haut. */
export const THUMBS_UP = [180, 0];

// ─── Charges libres ─────────────────────────────────────────────────────────
/** Barre portée par `on`, centrée en `c` : disques de rayon `r` à partir de `inner`. */
export const barbell = (on = HANDS, r = 22.5, c = [0, 0, 0], { half = 68, inner = 50 } = {}) => {
  const at = (x) => [c[0] + x, c[1], c[2]];
  return [
    tube(METAL, on, at(-inner), at(inner), 1.4),
    ...both((s) => [
      tube(PLATE, on, at(s * inner), at(s * (inner + 5)), r),
      tube(PLATE, on, at(s * (inner + 5.4)), at(s * (inner + 9)), r * 0.8),
      tube(METAL, on, at(s * (inner - 2)), at(s * half), 2.5),
    ]),
  ];
};
/** Petite barre à disques légers (curls, triceps). */
export const shortBar = (on = HANDS, c = [0, 0, 0], r = 11) =>
  barbell(on, r, c, { half: 50, inner: 37 });
/** Barre nue. */
export const stick = (half = 26, on = HANDS, c = [0, 0, 0], r = 1.4) => [
  tube(METAL, on, [c[0] - half, c[1], c[2]], [c[0] + half, c[1], c[2]], r),
];
const dumb = (on, r) => [
  tube(METAL, on, [0, 0, -8], [0, 0, 8], 1.5),
  tube(PLATE, on, [0, 0, 6.6], [0, 0, 14.5], r),
  tube(PLATE, on, [0, 0, -6.6], [0, 0, -14.5], r),
];
export const dumbbells = (r = 6.6) => [...dumb(LEFT, r), ...dumb(RIGHT, r)];
export const dumbbell = (on = LEFT, r = 6.6) => dumb(on, r);
/** Haltère debout, tenu par le haut (goblet, extension à deux mains). */
export const upright = (on, c, r = 7.5) => [
  tube(METAL, on, [c[0], c[1] - 11, c[2]], [c[0], c[1] + 11, c[2]], 1.7),
  tube(PLATE, on, [c[0], c[1] + 8, c[2]], [c[0], c[1] + 17, c[2]], r),
  tube(PLATE, on, [c[0], c[1] - 8, c[2]], [c[0], c[1] - 17, c[2]], r),
];
/** Kettlebell suspendue à la main `on` ; `BACKHAND` la pose sur le dos de l'avant-bras. */
export const BACKHAND = -126;
export const kettlebell = (on = LEFT, [x, y, z] = [0, 0, 0], across = false) => {
  const at = (h, w) => (across ? [x + w, y + h, z] : [x, y + h, z + w]);
  return [
    tube(METAL, on, at(0, -6), at(0, 6), 1.6),
    tube(METAL, on, at(0.4, -6), at(-9, -5), 1.5),
    tube(METAL, on, at(0.4, 6), at(-9, 5), 1.5),
    ball(PLATE, on, at(-16, 0), 9.4),
  ];
};

// ─── Bancs et sièges ────────────────────────────────────────────────────────
const leg = (x, z, top, w = 2.6) => pad(METAL, FLOOR, [x, top / 2, z], [w, top / 2, w], 1);
const foot = (z, half = 20) => pad(METAL, FLOOR, [0, 2, z], [half, 2, 3], 1);
/** Banc plat : dessus à 44 cm, tête vers −z. */
export const flat = () => [
  pad(PAD, FLOOR, [0, 41, -22], [14, 3.4, 60], 2.6),
  pad(METAL, FLOOR, [0, 34.5, -21], [3, 3, 50], 1),
  ...[leg(0, 26, 36), leg(0, -68, 36), foot(26), foot(-68)],
];
/** Banc décliné : genoux sur le rouleau, tête en bas. */
export const declined = () => [
  pad(PAD, FLOOR, [0, 44, -20], [14, 3.4, 58], 2.6, -18),
  tube(METAL, FLOOR, [0, 3, 40], [0, 58, 40], 3),
  tube(METAL, FLOOR, [0, 3, -64], [0, 24, -64], 3),
  tube(METAL, FLOOR, [0, 3, -64], [0, 3, 64], 2.4),
  ...[foot(40, 22), foot(-64, 22)],
  tube(METAL, FLOOR, [0, 58, 40], [0, 70, 50], 2.4),
  tube(PAD, FLOOR, [-19, 69, 47], [19, 69, 47], 4.6),
  tube(PAD, FLOOR, [-19, 47, 66], [19, 47, 66], 4.6),
  tube(METAL, FLOOR, [0, 47, 66], [0, 62, 44], 2),
];
/** Banc bas de travers ou support : dessus à `top`, centré en z. */
export const bench = (z, half = 14, top = 42, wide = 50, x = 0) => [
  pad(PAD, FLOOR, [x, top - 3.4, z], [wide, 3.4, half], 2.6),
  ...both((s) => [leg(x + s * (wide - 9), z, top - 6)]),
];
/**
 * Siège à dossier : assise à `top`, dossier penché de `lean` degrés vers l'arrière, au contact du
 * dos d'un corps assis en (0, top + 11, z) ; `long` : demi-longueur du dossier.
 */
export const seat = (
  lean = 6,
  { z = 0, top = 44, long = 38, deep = 18, wide = 15, from = -6 } = {},
) => {
  const a = (lean * Math.PI) / 180;
  const at = (s, gap = 16.8) => [
    0,
    top + 11 + s * Math.cos(a) - gap * Math.sin(a),
    z - s * Math.sin(a) - gap * Math.cos(a),
  ];
  return [
    pad(PAD, FLOOR, [0, top - 3.4, z + deep - 13], [wide, 3.4, deep], 2.6),
    pad(PAD, FLOOR, at(from + long), [wide, long, 3.2], 2.6, -lean),
    pad(METAL, FLOOR, [0, 2, z + 2], [18, 2, 26], 1),
    leg(0, z + 2, top - 6, 3.4),
    tube(METAL, FLOOR, [0, 3, z - 20 - lean * 0.3], at(from + long, 21), 2.4),
  ];
};
/** Mur devant ou derrière (`z`), ou à côté (`x`) : toujours la dernière pièce d'un mouvement. */
export const wall = (z, { x = 0, top = 176, wide = 44 } = {}) => [
  'w',
  ...[PLATE, FLOOR, x, top / 2, z],
  ...(x ? [2.4, top / 2, wide] : [wide, top / 2, 2.4]),
  1.4,
];
/** Plaque d'acier sous une machine : assez mince pour que les pieds s'y posent sans s'y enfoncer. */
export const plate = (z, wide, long) => pad(METAL, FLOOR, [0, 0.4, z], [wide, 0.4, long], 0.4);
/** Caisse posée au sol. */
export const crate = (z, half, top, wide = 30, x = 0) => [
  pad(PAD, FLOOR, [x, top / 2, z], [wide, top / 2, half], 2),
];

// ─── Structures ─────────────────────────────────────────────────────────────
/** Barre fixe et ses montants. */
export const highBar = (y, half = 62, z = 0) => [
  tube(METAL, FLOOR, [-half, y, z], [half, y, z], 1.7),
  ...both((s) => [
    tube(METAL, FLOOR, [s * half, 0, z], [s * half, y + 2, z], 2.6),
    pad(METAL, FLOOR, [s * half, 2, z], [3, 2, 26], 1),
  ]),
];
/** Colonne à poulie en (x, z), roue à la hauteur `y`. */
export const tower = (y, z, x = 0) => [
  pad(METAL, FLOOR, [x, 108, z + 5 * Math.sign(z || 0)], [3.4, 108, 3.4], 1),
  pad(METAL, FLOOR, [x, 2, z + 5 * Math.sign(z || 0)], [22, 2, 9], 1),
  ...wheel(y, z, x),
];
const wheel = (y, z, x = 0) => [tube(PLATE, FLOOR, [x - 1.4, y, z], [x + 1.4, y, z], 5)];
/** Colonnes de chaque côté (vis-à-vis). */
export const towers = (y, x = 105, z = 0) =>
  both((s) => [
    pad(METAL, FLOOR, [s * (x + 6), 108, z], [3.4, 108, 3.4], 1),
    pad(METAL, FLOOR, [s * (x + 6), 2, z], [9, 2, 22], 1),
    tube(PLATE, FLOOR, [s * x, y, z - 1.4], [s * x, y, z + 1.4], 5),
  ]);
export const cable = (from, to = HANDS, at = [0, 0, 0]) => [rod(METAL, FLOOR, from, to, at)];
/** Rails d'une Smith machine : la barre y coulisse à la verticale. */
export const rails = (z = 0, x = 58) =>
  both((s) => [
    tube(METAL, FLOOR, [s * x, 0, z], [s * x, 214, z], 2),
    pad(METAL, FLOOR, [s * x, 2, z], [4, 2, 34], 1),
  ]).concat([tube(METAL, FLOOR, [-x, 213, z], [x, 213, z], 2)]);
/** Barres parallèles le long de z. */
export const dipBars = (y, x = 28, half = 34) =>
  both((s) => [
    tube(METAL, FLOOR, [s * x, y, -half], [s * x, y, half], 1.9),
    tube(METAL, FLOOR, [s * x, 0, half - 4], [s * x, y, half - 4], 2.4),
    tube(METAL, FLOOR, [s * x, 0, 4 - half], [s * x, y, 4 - half], 2.4),
  ]);
/** Anneaux et leurs sangles, un par main. */
export const rings = (y = 235, x = 24, z = 0) => [
  hoop(METAL, LEFT, [0, -9, 0], [1, 0, 0], 9, 1.4),
  hoop(METAL, RIGHT, [0, -9, 0], [1, 0, 0], 9, 1.4),
  rod(PAD, FLOOR, [x, y, z], LEFT, [0, 0, 0], 0.7),
  rod(PAD, FLOOR, [-x, y, z], RIGHT, [0, 0, 0], 0.7),
];

// ─── Calculs de pose ────────────────────────────────────────────────────────
/** Articulations d'une pose clé seule. */
export function joints(key, opts = {}) {
  const track = buildTrack({ ...opts, k: [{ a: HANG, l: feet(13), ...key }] });
  return solve(toPose(track.keys[0], track), S);
}
/** Déplace le corps du trajet `from` → `to` (null : coordonnée inchangée). */
export const shift = (key, from, to) => ({
  ...key,
  p: key.p.map((v, i) => +(v + (to[i] == null ? 0 : to[i] - from[i])).toFixed(2)),
});
/** Point donné dans le repère du buste ou du bassin d'une pose clé. */
export const chestPoint = (key, v) => place(joints(key)[0].bones[2], v);
export const headPoint = (key, v) => place(joints(key)[0].bones[4], v);
export const pelvisPoint = (key, v) => place(joints(key)[0].bones[0], v);
/** Mains données dans l'espace, réécrites dans le repère du buste (mouvements `f: 1`). */
export function inChest(key, opts = {}) {
  const [x, y, z, o] = joints(key, opts)[0].bones[2];
  const along = (v) => [x, y, z].map((axis) => dot(v, axis));
  const aim = (a, b, side) => {
    const [vx, vy, vz] = along(toward(a, b, side));
    const deg = 180 / Math.PI;
    return [Math.atan2(vz, -vy) * deg, Math.asin(Math.max(-1, Math.min(1, side * vx))) * deg];
  };
  const turn = (a, side) => {
    const end = aim(...a.slice(-2), side);
    if (a.length === 6) return [...a.slice(0, 4), ...end];
    return [...along(add(a.slice(0, 3), o, -1)), ...aim(a[3], a[4], side), ...end];
  };
  const round = (a) => a.map((v) => +v.toFixed(2));
  // La main droite est le reflet de la gauche : l'écart se compte toujours vers sa gauche.
  return { ...key, a: round(turn(key.a, 1)), ...(key.A && { A: round(turn(key.A, -1)) }) };
}
/** Déplace le corps pour que ce point du buste arrive en `to` (null : coordonnée inchangée). */
export const chestAt = (key, v, to) => shift(key, chestPoint(key, v), to);
export const pelvisAt = (key, v, to) => shift(key, pelvisPoint(key, v), to);
/** Angles (a, b) d'une direction de l'espace, pour un membre du côté `side`. */
export const aim = ([x, y, z], side = 1) => {
  const long = Math.hypot(x, y, z);
  return [Math.atan2(z, -y), Math.asin((side * x) / long)].map(
    (v) => +((v * 180) / Math.PI).toFixed(1),
  );
};
/** Réglage entre `from` et `to` qui annule `gap` (dichotomie). */
export function fit(gap, from, to) {
  const rising = gap(to) > gap(from);
  let [a, b] = [from, to];
  for (let i = 0; i < 30; i++) {
    const mid = (a + b) / 2;
    if (gap(mid) > 0 === rising) b = mid;
    else a = mid;
  }
  return +((a + b) / 2).toFixed(2);
}
/**
 * Mouvement qui se déplace de `far` cm par boucle, filmé en le suivant : un appui posé recule
 * régulièrement dans l'image, et la boucle se referme. `axis` : 0 vers sa gauche, 2 vers l'avant.
 */
export const travelling = (keys, far, axis = 2) =>
  keys.map((key, i) => {
    const back = (far * i) / keys.length;
    const moved = Object.entries(key).map(([f, v]) => [
      f,
      f === 'p' || (/^[aAlL]$/.test(f) && v.length === 7)
        ? v.map((n, j) => (j === axis ? +(n - back).toFixed(2) : n))
        : v,
    ]);
    return Object.fromEntries(moved);
  });
/** Hauteur du bassin telle que la jambe d'appui la plus sollicitée soit tendue, à `slack` cm près. */
export function onLegs(key, slack = 0.5) {
  const long = (S.thigh + S.shank) * 0.9985;
  const reach = (l, side) =>
    l?.length === 7
      ? l[1] + Math.sqrt(long ** 2 - (l[0] - key.p[0] - side * S.hip) ** 2 - (l[2] - key.p[2]) ** 2)
      : 1e3;
  const right = key.L ?? (key.l.length === 7 ? [-key.l[0], ...key.l.slice(1)] : key.l);
  const y = Math.min(reach(key.l, 1), reach(right, -1)) - slack;
  return { ...key, p: [key.p[0], +y.toFixed(2), key.p[2]] };
}
/** Déplace le corps pour que l'épaule soit au-dessus d'une charge tenue bras tendus. */
export function hangOver(key, [x, y, z], dz = 0) {
  const from = joints(key)[0].bones[7][3];
  const long = S.upperArm + S.forearm + S.grip - 0.8;
  return shift(key, from, [null, y + Math.sqrt(long ** 2 - (x - from[0]) ** 2 - dz * dz), z + dz]);
}

// ─── Poses ──────────────────────────────────────────────────────────────────
/** Pieds à plat, écart `x`, avancée `z`, pointes ouvertes de `out` degrés ; genoux dans l'axe. */
export const feet = (x = 13, z = 0, out = 12, y = 0) => [x, S.ankle + y, z, 90, out, 90, out];
/** Pied sur la pointe : l'avant du pied reste posé en (x, y, z), le pied penche à `a` degrés. */
export function tiptoe(x, z, a = 40, { y = 0, out = 8, pole = [90, out] } = {}) {
  const t = (a * Math.PI) / 180;
  const [up, ahead] = [S.ankle - S.ballY, S.ball];
  // Repère du pied : avant (sin, −cos), dessus perpendiculaire.
  const dy = -ahead * Math.cos(t) - up * Math.sin(t);
  const dz = ahead * Math.sin(t) - up * Math.cos(t);
  return [x, +(y + S.ballY - dy).toFixed(2), +(z - dz).toFixed(2), ...pole, a, out];
}
/** Talon posé en (x, z), pointe relevée à `a` degrés. */
export function onHeel(x, z, a = 115, { y = 0, out = 8 } = {}) {
  const t = ((a - 90) * Math.PI) / 180;
  const [up, back] = [S.ankle, 5];
  return [
    x,
    +(y + up * Math.cos(t) + back * Math.sin(t)).toFixed(2),
    +(z + back * Math.cos(t) - up * Math.sin(t)).toFixed(2),
    ...[90, out, a, out],
  ];
}
/** Hauteur du bassin, jambes tendues, pieds écartés de `x`. */
export const hipY = (x = 13, dz = 0, y = 0) =>
  +(y + S.ankle + Math.sqrt(83.7 ** 2 - (x - S.hip) ** 2 - dz * dz)).toFixed(2);
/** Buste et bassin penchés ensemble : `lean` pour les deux, tête à `head`. */
export const lean = (deg, head = deg / 2, pelvis = deg) => ({
  r: [0, pelvis, 0],
  c: [deg, 0, 0],
  h: [head, 0],
});
const HANG = [3, 8, 6, 5, ...AHEAD];
/** Debout, bras le long du corps. */
export const stand = (o = {}, x = 13) => ({
  p: [0, hipY(x), 0],
  ...lean(0),
  a: HANG,
  l: feet(x),
  ...o,
});
/** Assis, assise à `top` : cuisses à l'horizontale, pieds au sol. */
export const sit = (o = {}, { top = 44, back = 6, x = 15, foot: z = 42 } = {}) => ({
  p: [0, top + 11, 0],
  ...lean(-back, 0),
  a: HANG,
  l: feet(x, z, 10),
  ...o,
});
/** Allongé sur le dos, tête vers −z ; `top` = hauteur du support. */
export const lie = (o = {}, { top = 44, z = 20, foot: fz = 52, x = 24 } = {}) => ({
  p: [0, top + 13, z],
  ...lean(-90, -88),
  a: HANG,
  l: [x, S.ankle, fz, 130, 20, 90, 18],
  ...o,
});
/** Corps gainé face au sol, de la pointe des pieds aux épaules (à `height` cm du sol). */
export function board(height, { toe = 0, x = 9, z = -92, look = 11 } = {}) {
  const ankle = [x, 16 + toe, z];
  const phi = Math.asin((height - ankle[1]) / 137);
  const deg = 90 - (phi * 180) / Math.PI;
  return {
    p: [0, +(ankle[1] + 83.8 * Math.sin(phi)).toFixed(2), +(z + 83.8 * Math.cos(phi)).toFixed(2)],
    ...lean(deg, deg - look),
    l: [...ankle, 0, 0, 4, 0],
  };
}
/** À genoux : genoux posés en z = 0, chevilles derrière. */
export const kneel = (x = 10, y = 7.5) => [x, y, -41.3, 90, 4, -78, 2];
/** Bassin d'un corps à genoux dont les cuisses penchent de `deg` vers l'avant. */
export const onKnees = (deg) => {
  const t = (deg * Math.PI) / 180;
  return [0, +(5.4 + 42.3 * Math.cos(t)).toFixed(2), +(42.3 * Math.sin(t)).toFixed(2)];
};
/** Tenue immobile : le mannequin respire, il ne se fige pas. */
export const hold = (key) => [
  key,
  { ...key, c: [(key.c ?? [0])[0] + 1.2, ...(key.c ?? [0, 0, 0]).slice(1)] },
];
/** Charnière de hanche partagée : voir moves/hinge.mjs. */
export function hinge(
  o,
  deg,
  { x = 13, out = 10, over = 6, y = null, slack = 1.6, step = 0 } = {},
) {
  // Nuque presque dans l'axe du dos.
  const key = { ...stand(o), ...lean(deg, deg * 0.7), l: feet(x, 0, out, step) };
  const [, sy, sz] = joints(key)[0].bones[7][3];
  key.p = [
    0,
    y == null ? key.p[1] : +(key.p[1] + y + 62.8 - sy).toFixed(2),
    +(over - sz).toFixed(2),
  ];
  return y == null ? onLegs(key, slack) : key;
}
/** Marche sur place, buste gainé : un pas, la moitié de boucle reflétée donne l'autre. */
export function gait(o, { up = 0, stride = 26 } = {}) {
  return [
    { p: [0, 89.4, 0], l: onHeel(8, stride, 108, { out: 4 }), L: tiptoe(-8, 14 - stride, 58) },
    { p: [0, 91.6, 0], l: feet(8, 1, 4), L: [-8, 19, -8, 90, 2, 72, 2] },
  ].map((k) => onLegs({ ...lean(up, up * 0.4), ...o, ...k }, 0.4));
}
/** Déplace le corps pour que les bras soient tendus vers les mains, inclinés de `deg` vers l'avant. */
export function hangFrom(key, deg = 0, slack = 0.5) {
  const long = S.upperArm + S.forearm + S.grip - slack;
  let out = key;
  // L'épaule suit le bras : quelques passes suffisent pour tomber juste.
  for (let i = 0; i < 5; i++) {
    const from = joints(out)[0].bones[7][3];
    const flat = Math.sqrt(long ** 2 - (key.a[0] - from[0]) ** 2);
    const t = (deg * Math.PI) / 180;
    out = shift(out, from, [null, key.a[1] - flat * Math.cos(t), key.a[2] - flat * Math.sin(t)]);
  }
  return out;
}
/** Penché, main et genou droits sur le banc plat : le bras gauche travaille. */
export const onBench = (c = [68, 0, 0]) => ({
  p: [0, 82, -22],
  ...lean(68, 50),
  c,
  A: [-14, 48, 33, -70, 40, ...AHEAD],
  l: feet(15, -40, 10),
  L: [-10, 51, -38, 90, 4, -80, 2],
});
/** Bras tendus qui pendent, mains écartées de `x`. */
export const hang = (x, thumb = OVER, a = 0) => {
  const b = +((Math.asin((x - 18.8) / 63) * 180) / Math.PI).toFixed(1);
  return [a, b, a, b, ...thumb];
};
/** Mêmes mains au même endroit, mais données par leur position : pour les mouvements qui mêlent
 * bras tendus et mains guidées. `pole` : direction des coudes. */
export function fix(key, pole = [-60, 30], thumb = OVER, opts = {}) {
  const sides = joints(key, opts);
  const at = (i) => place(sides[i].hand, [0, -S.grip, 0]).map((v) => +v.toFixed(2));
  const out = { ...key, a: [...at(0), ...pole, ...thumb] };
  if (key.A) out.A = [...at(1), ...pole, ...thumb];
  return out;
}
/** Mains en un point du buste. */
export const atChest = (key, v, pole, thumb = OVER) => ({
  ...key,
  a: [...chestPoint(key, v).map((n) => +n.toFixed(2)), ...pole, ...thumb],
});
