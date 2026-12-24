/**
 * Mannequin 3D : d'une pose (quelques nombres) aux positions de toutes les articulations.
 *
 * Centimètres et degrés ; x vers sa gauche, y vers le haut, z devant lui. Une direction se donne
 * par deux angles : `a` dans le plan de profil (0 vers le bas, 90 devant, 180 vers le haut) et `b`
 * vers l'extérieur du corps. Un membre se pose de deux façons : par ses angles (il est libre) ou
 * par le point que touche sa main ou son pied (il s'appuie) ; dans ce second cas la longueur des
 * os reste exacte et l'appui ne glisse pas, à tout instant du mouvement.
 */
export type Vec = readonly [number, number, number];
/** Repère : trois axes puis l'origine (12 nombres). */
export type Frame = readonly [Vec, Vec, Vec, Vec];

/** Mesures du squelette, lues en tête de body.bin (scripts/mannequin/skeleton.mjs). */
export interface Skeleton {
  hip: number;
  thigh: number;
  shank: number;
  ankle: number;
  ball: number;
  ballY: number;
  waist: Vec;
  chest: Vec;
  neck: Vec;
  head: Vec;
  clavicle: Vec;
  shoulder: Vec;
  upperArm: number;
  forearm: number;
  grip: number;
}

/** Membre : `f` libre (4 angles) ou `t` appuyé (point x, y, z puis direction du coude ou du genou). */
export interface Limb {
  /** true : `v` = [x, y, z, a, b] ; false : `v` = [a, b, a, b] (haut puis bas du membre). */
  reach: boolean;
  v: readonly number[];
  /** Direction du pouce (main), des doigts (main à plat au sol) ou des orteils (pied). */
  end: readonly [number, number];
}

export interface Pose {
  /** Milieu du bassin. */
  at: Vec;
  /** Tout le corps tourné autour de la verticale. */
  yaw: number;
  /** Bassin : penché en avant, penché vers sa gauche. */
  lean: number;
  roll: number;
  /** Buste : penché en avant, vers sa gauche, tourné vers sa gauche. */
  chestLean: number;
  chestRoll: number;
  twist: number;
  /** Tête : penchée en avant, tournée. */
  headLean: number;
  headYaw: number;
  /** Épaules haussées (cm) et avancées (cm). */
  shrug: number;
  reach: number;
  /** Poignets fléchis vers la paume. */
  wrist: number;
  /** Gauche puis droite. */
  arms: readonly [Limb, Limb];
  legs: readonly [Limb, Limb];
  /** Mains ouvertes posées à plat (vrai) ou dans l'axe de l'avant-bras (faux). */
  palms: boolean;
  /** Appui des mains donné dans le repère du buste (barre sur le dos, mains derrière la tête). */
  onChest: boolean;
}

export const RAD = Math.PI / 180;
export const add = (a: Vec, b: Vec, k = 1): Vec => [
  a[0] + b[0] * k,
  a[1] + b[1] * k,
  a[2] + b[2] * k,
];
export const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
export const size = (a: Vec): number => Math.hypot(...a);
export const unit = (a: Vec): Vec => scale(a, 1 / (size(a) || 1));
/** Partie de `a` perpendiculaire à l'axe unitaire `n`. */
const across = (a: Vec, n: Vec): Vec => add(a, n, -dot(a, n));

/** Direction de deux angles, `side` = 1 à gauche, −1 à droite. */
export function toward(a: number, b: number, side: number): Vec {
  const c = Math.cos(b * RAD);
  return [side * Math.sin(b * RAD), -Math.cos(a * RAD) * c, Math.sin(a * RAD) * c];
}

/** Repère d'un os qui part de `o` dans la direction `axis`, son avant tourné vers `front`. */
export function bone(o: Vec, axis: Vec, front: Vec): Frame {
  const y = unit(scale(axis, -1));
  const x = unit(cross(y, front));
  return [x, y, cross(x, y), o];
}

/** Point du repère `f` vers l'espace. */
export const place = ([x, y, z, o]: Frame, p: Vec): Vec =>
  add(add(add(o, x, p[0]), y, p[1]), z, p[2]);

/** Repère d'un étage du tronc. */
function trunk(o: Vec, yaw: number, lean: number, roll: number, twist: number): Frame {
  const turn = (v: Vec, i: 0 | 1 | 2, j: 0 | 1 | 2, deg: number): Vec => {
    const c = Math.cos(deg * RAD);
    const s = Math.sin(deg * RAD);
    const r: [number, number, number] = [...v];
    r[i] = v[i] * c - v[j] * s;
    r[j] = v[i] * s + v[j] * c;
    return r;
  };
  const axis = (v: Vec): Vec =>
    turn(turn(turn(turn(v, 2, 0, twist), 0, 1, -roll), 1, 2, lean), 2, 0, yaw);
  return [axis([1, 0, 0]), axis([0, 1, 0]), axis([0, 0, 1]), o];
}

/** Coude ou genou d'un membre qui part de `from`, et ses deux directions. */
function bend(
  from: Vec,
  to: Vec | null,
  v: readonly number[],
  pole0: Vec,
  l1: number,
  l2: number,
  side: number,
): [Vec, Vec] {
  if (!to) return [toward(v[0]!, v[1]!, side), toward(v[2]!, v[3]!, side)];
  const gap = add(to, from, -1);
  // Trop loin : le membre se tend sans s'allonger.
  const far = Math.max(Math.abs(l1 - l2) + 0.1, Math.min(size(gap), (l1 + l2) * 0.9995));
  const n = unit(gap);
  const pole = unit(across(pole0, n));
  const c = (l1 * l1 + far * far - l2 * l2) / (2 * l1 * far);
  const up = add(scale(n, c), pole, Math.sqrt(Math.max(0, 1 - c * c)));
  return [up, unit(add(scale(n, far), up, -l1))];
}

/** Direction donnée dans un repère, vers l'espace. */
const turnBy = ([x, y, z]: Frame, v: Vec): Vec => add(add(scale(x, v[0]), y, v[1]), z, v[2]);

/** Os d'un côté, dans l'ordre des numéros de body.bin (les 5 premiers sont communs). */
export const BONES = [
  ...['pelvis', 'waist', 'chest', 'neck', 'head'],
  ...['clavicle', 'shoulder', 'upperArm', 'elbow', 'forearm'],
  ...['hip', 'thigh', 'knee', 'shank', 'foot', 'toes'],
] as const;

export interface Side {
  bones: Frame[];
  hand: Frame;
  /** Creux de la main : là où passe une barre. */
  grip: Vec;
}

/** Toutes les articulations d'une pose, côté gauche puis côté droit. */
export function solve(p: Pose, S: Skeleton): readonly [Side, Side] {
  const mid = (a: number, b: number) => (a + b) / 2;
  const P = trunk(p.at, p.yaw, p.lean, p.roll, 0);
  const W = trunk(
    place(P, S.waist),
    p.yaw,
    mid(p.lean, p.chestLean),
    mid(p.roll, p.chestRoll),
    p.twist / 2,
  );
  const C = trunk(place(W, S.chest), p.yaw, p.chestLean, p.chestRoll, p.twist);
  const N = trunk(
    place(C, S.neck),
    p.yaw,
    mid(p.chestLean, p.headLean),
    p.chestRoll,
    p.twist + p.headYaw / 2,
  );
  const H = trunk(place(N, S.head), p.yaw, p.headLean, p.chestRoll / 2, p.twist + p.headYaw);

  const one = (i: 0 | 1): Side => {
    const side = i ? -1 : 1;
    const at = (f: Frame, [x, y, z]: Vec) => place(f, [x * side, y, z]);

    // Épaule : la clavicle suit le bras (elle monte quand il se lève, avance quand il s'étire).
    const arm = p.arms[i];
    const root = at(C, S.clavicle);
    const still = at(C, S.shoulder);
    const own = (v: Vec): Vec => (p.onChest ? turnBy(C, v) : v);
    const [a0, a1, a2, a3, a4] = arm.v as [number, number, number, number, number];
    const touch: Vec | null = arm.reach
      ? p.onChest
        ? place(C, [a0, a1, a2])
        : [a0, a1, a2]
      : null;
    const elbowTo = own(toward(a3, a4, side));
    const aim = touch ? unit(add(touch, still, -1)) : toward(a0, a1, side);
    const rest = add(still, root, -1);
    const lifted = add(rest, C[1], p.shrug + 5 * Math.max(0, dot(aim, C[1]) + 0.3));
    const collar = unit(add(lifted, C[2], p.reach + 4 * dot(aim, C[2])));
    const shoulder = add(root, collar, size(rest));
    const end = own(toward(arm.end[0], arm.end[1], side));
    const flatThumb = scale(cross([0, 1, 0], end), -side);
    const thumbTo = p.palms ? flatThumb : end;
    // Poignet cassé : la main n'est plus dans l'axe, l'avant-bras s'écarte de la ligne coude → prise.
    const fold = p.wrist * RAD;
    const [ahead1, aside] = p.palms ? [0, 0] : [S.grip * Math.cos(fold), S.grip * Math.sin(fold)];
    const hold = Math.hypot(S.forearm + ahead1, aside);
    const [u, line] = bend(shoulder, touch, arm.v, elbowTo, S.upperArm, hold, side);
    const off = touch ? aside / hold : 0;
    const f = unit(
      add(
        scale(line, Math.sqrt(1 - off * off)),
        cross(line, unit(across(thumbTo, line))),
        -off * side,
      ),
    );
    const elbow = add(shoulder, u, S.upperArm);
    const wrist = add(elbow, f, S.forearm);
    // Bras presque tendu : le biceps suit le bras de profil ; écarté, il regarde devant le buste.
    const a = a0 * RAD;
    const aside2 = Math.sin(a1 * RAD) ** 2;
    const straight: Vec = touch
      ? scale(elbowTo, -1)
      : add([-0.3 * side, Math.sin(a) * (1 - aside2), Math.cos(a) * (1 - aside2)], C[2], aside2);
    const biceps = unit(add(across(f, u), across(straight, u), 0.15));
    const inner = unit(add(across(scale(u, -1), f), across(biceps, f), 0.15));
    const thumb = unit(across(thumbTo, f));
    const palm = scale(cross(f, thumb), side);
    const hand = p.palms
      ? bone(wrist, end, flatThumb)
      : bone(wrist, add(scale(f, Math.cos(fold)), palm, Math.sin(fold)), thumb);
    // Bras au repos de la sculpture (45°), porté par le buste : base du demi-tour de l'épaule.
    const idle = add(scale(C[0], side), C[1], -1);

    // Jambe.
    const leg = p.legs[i];
    const hip = at(P, [S.hip, 0, 0]);
    const [l0, l1, l2, l3, l4] = leg.v as [number, number, number, number, number];
    const toe = toward(leg.end[0], leg.end[1], side);
    // Pied vers l'avant : ni le talon ni l'avant ne passent sous le sol, même entre deux poses clés.
    const sole = Math.hypot(toe[0], toe[2]);
    const clear =
      Math.sin(leg.end[0] * RAD) > 0
        ? Math.max(
            S.ankle * sole + 5 * toe[1],
            S.ballY + (S.ankle - S.ballY) * sole - S.ball * toe[1],
          )
        : 0;
    const step: Vec | null = leg.reach ? [l0, Math.max(l1, clear), l2] : null;
    const kneeTo = toward(l3, l4, side);
    const [t, s] = bend(hip, step, leg.v, kneeTo, S.thigh, S.shank, side);
    const knee = add(hip, t, S.thigh);
    const ankle = add(knee, s, S.shank);
    const ahead: Vec = step ? kneeTo : [toe[0], Math.sin(l0 * RAD), Math.cos(l0 * RAD)];
    const kneecap = unit(add(across(scale(s, -1), t), across(ahead, t), 0.15));
    const shin = unit(add(across(t, s), across(kneecap, s), 0.15));
    const foot = bone(ankle, add(across(s, toe), across(shin, toe), 0.1), toe);
    const ball = at(foot, [0.5, S.ballY - S.ankle, S.ball]);
    // Talon levé, orteils au sol : ils restent à plat.
    const down = Math.min(1, Math.max(0, 2 - ball[1] / 4)) * (toe[1] < 0 ? 1 : 0);
    const flat = unit(add(add(toe, [0, -toe[1] * down, 0]), foot[1], 0.02));
    const rise = across(add(foot[1], [0, 4 * down, 0]), flat);

    return {
      bones: [
        ...[P, W, C, N, H],
        bone(root, collar, C[2]),
        bone(shoulder, add(unit(idle), u), add(add(C[2], biceps), C[1], 0.4)),
        bone(shoulder, u, biceps),
        bone(elbow, add(u, f), add(biceps, inner)),
        bone(elbow, f, add(inner, thumb)),
        bone(hip, add(scale(P[1], -1), t), add(P[2], kneecap)),
        bone(hip, t, kneecap),
        bone(knee, add(t, s), add(kneecap, shin)),
        bone(knee, s, shin),
        foot,
        bone(ball, scale(rise, -1), flat),
      ],
      hand,
      grip: place(hand, [-2.2 * side, -S.grip, 0]),
    };
  };
  return [one(0), one(1)];
}
