/**
 * Matériel du mannequin, construit à partir de quatre formes : tube (barres, disques, poulies),
 * pavé arrondi (bancs, dossiers, ballons), anneau et tige tendue entre deux points (câbles, bras de
 * machine). Chaque pièce suit un repère : le sol, une main, les deux mains, le buste, le bassin…
 */
import type { Mesh } from './body';
import { TAPE_TURNS, through } from './move';
import {
  RAD,
  add,
  bone,
  cross,
  dot,
  scale,
  size,
  unit,
  type Frame,
  type Side,
  type Vec,
} from './pose';

/** Repères qui portent le matériel, dans l'ordre de leurs numéros. */
export const ANCHORS = [
  ...['floor', 'left', 'right', 'hands', 'chest', 'pelvis', 'leftFoot', 'rightFoot', 'feet'],
  ...['head', 'leftThigh', 'rightThigh'],
] as const;
const RODS = ANCHORS.length;

/**
 * Pièce : [forme, matériau, repère, …mesures].
 * - tube `t` : départ (3), arrivée (3), rayon ;
 * - pavé `b` : centre (3), demi-côtés (3), arrondi, inclinaison en avant (degrés) ;
 * - mur `w` : un pavé, toujours en dernier ; vu de derrière, il s'efface ;
 * - anneau `o` : centre (3), axe (3), rayon, épaisseur ;
 * - mètre ruban `m` : centre (3), axe (3), départ (degrés), demi-hauteur, puis ses rayons ;
 * - tige `r` : départ (3), repère d'arrivée, arrivée (3), rayon.
 */
export type Piece = [shape: string, material: number, anchor: number, ...measures: number[]];

const TAU = Math.PI * 2;

class Builder {
  shape: number[] = [];
  skin: number[] = [];
  index: number[] = [];
  private slot = 0;
  private material = 0;
  use(slot: number, material: number): void {
    this.slot = slot;
    this.material = material;
  }
  point(p: Vec, n: Vec): void {
    this.shape.push(...p, ...n);
    this.skin.push(this.slot, 0, 0, 255, 255, 0, 0, this.material);
  }
  /** Relie `rows` rangées de `cols` points déjà posées, la première au numéro `from`. */
  weave(from: number, rows: number, cols: number): void {
    for (let r = 0; r + 1 < rows; r++)
      for (let c = 0; c + 1 < cols; c++) {
        const i = from + r * cols + c;
        this.index.push(i, i + cols, i + 1, i + 1, i + cols, i + cols + 1);
      }
  }
  get next(): number {
    return this.shape.length / 6;
  }
}

function tube(m: Builder, a: Vec, b: Vec, r: number, bevel = 0.9): void {
  const axis = add(b, a, -1);
  const long = size(axis);
  const [x, , z] = bone(a, axis, Math.abs(axis[2]) > 0.9 * long ? [0, 1, 0] : [0, 0, 1]);
  const y = unit(axis);
  const edge = Math.min(r * 0.35, long * 0.25, bevel);
  const cols = (r > 6 ? 32 : r > 2 ? 18 : 10) + 1;
  const profile = [
    [0, 0, r - edge, 0],
    [r - edge, 0, r, edge],
    [r, edge, r, long - edge],
    [r, long - edge, r - edge, long],
    [r - edge, long, 0, long],
  ] as const;
  for (const [r0, h0, r1, h1] of profile) {
    const from = m.next;
    const n = unit([h1 - h0, r0 - r1, 0]);
    for (const [q, h] of [
      [r0, h0],
      [r1, h1],
    ] as const)
      for (let i = 0; i < cols; i++) {
        const t = (-i / (cols - 1)) * TAU;
        const out = add(scale(x, Math.cos(t)), z, Math.sin(t));
        m.point(add(add(a, out, q), y, h), add(scale(out, n[0]), y, n[1]));
      }
    m.weave(from, 2, cols);
  }
}

function block(m: Builder, c: Vec, h: Vec, r: number, lean: number): void {
  const frame = bone(
    c,
    [0, -Math.cos((lean * Math.PI) / 180), -Math.sin((lean * Math.PI) / 180)],
    [0, 0, 1],
  );
  const [x, y] = frame;
  const z = cross(x, y);
  const e = 0.002;
  const quarter = [e, TAU / 12, TAU / 6, TAU / 4 - e];
  const turns = [0, 1, 2, 3].flatMap((q) => quarter.map((a) => a + (q * TAU) / 4));
  turns.push(TAU + e);
  const heights = [...quarter.map((a) => -a).reverse(), ...quarter];
  const from = m.next;
  for (const v of heights)
    for (const t of turns) {
      const n: Vec = [Math.cos(v) * Math.cos(t), Math.sin(v), Math.cos(v) * -Math.sin(t)];
      const p = n.map((k, i) => k * r + Math.sign(k) * (h[i as 0 | 1 | 2] - r)) as unknown as Vec;
      const turn = (q: Vec) => add(add(scale(x, q[0]), y, q[1]), z, q[2]);
      m.point(add(c, turn(p)), turn(n));
    }
  const cols = turns.length;
  m.weave(from, heights.length, cols);
  // Dessus et dessous : quatre coins de la dernière rangée.
  for (const [row, flip] of [
    [0, true],
    [heights.length - 1, false],
  ] as const) {
    const i = from + row * cols;
    const corners = [i, i + 4, i + 8, i + 12];
    if (flip) corners.reverse();
    const [a, b, d, f] = corners as [number, number, number, number];
    m.index.push(a, b, d, a, d, f);
  }
}

function ring(m: Builder, c: Vec, axis: Vec, r: number, thick: number): void {
  const [x, , z] = bone(c, axis, Math.abs(axis[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1]);
  const y = unit(axis);
  const from = m.next;
  for (let i = 0; i <= 28; i++) {
    const t = (i / 28) * TAU;
    const out = add(scale(x, Math.cos(t)), z, Math.sin(t));
    for (let j = 0; j <= 8; j++) {
      const v = (j / 8) * TAU;
      const n = add(scale(out, Math.cos(v)), y, Math.sin(v));
      m.point(add(add(c, out, r), n, thick), n);
    }
  }
  m.weave(from, 29, 9);
}

/**
 * Mètre ruban tendu autour du corps (scripts/mannequin/moves/tapes.mjs) : il descend d'une hauteur
 * par tour. Gradué, une rangée après l'autre : on peut n'en dessiner que le début (stage.ts).
 */
function tape(m: Builder, slot: number, c: Vec, axis: Vec, v: number[]): void {
  const [start, half, ...radii] = v as [number, number, ...number[]];
  const [x, y, z] = bone(c, axis, [0, 0, 1]);
  const radius = through(radii);
  const at = (a: number): Vec => {
    const t = start * RAD + a;
    const out = add(scale(x, Math.sin(t)), z, Math.cos(t));
    return add(add(c, out, radius((a / TAU) * radii.length)), y, half * (1 - a / Math.PI));
  };
  const from = m.next;
  let rows = 0;
  for (let a = 0; a < TAU * TAPE_TURNS; rows++) {
    const p = at(a);
    const along = add(at(a + 0.01), p, -1);
    const out = unit(cross(along, y));
    // Un trait par centimètre, plus long tous les cinq.
    const [ink, mark] = [rows % 4 < 2 ? 5 : 4, rows % 20 < 4 ? 0.5 : -0.2];
    for (const [h, d, n, material] of [
      [1, 0, y, 4],
      [1, 0.25, y, 4],
      [1, 0.25, out, 4],
      [mark, 0.25, out, 4],
      [mark, 0.25, out, ink],
      [-1, 0.25, out, ink],
      [-1, 0.25, y, 4],
      [-1, 0, y, 4],
    ] as const) {
      m.use(slot, material);
      m.point(add(add(p, y, h * half), out, d), n);
    }
    a += [0.0018, 0, 0.0082, 0][rows % 4]! / size(along);
  }
  m.weave(from, rows, 8);
}

/** Tige tendue : la même forme unité pour toutes, étirée à chaque image. */
type Rod = [from: number, a: Vec, to: number, b: Vec, r: number];

export interface Gear {
  mesh: Mesh;
  rods: Rod[];
  /** Direction du mur vu du mannequin, et numéro où il commence dans `mesh.index`. */
  wall: Vec | null;
  solid: number;
  /** Un mètre ruban : il se déroule avec le mouvement. */
  tape: boolean;
}

export function buildGear(pieces: readonly Piece[]): Gear {
  const m = new Builder();
  const rods: Rod[] = [];
  let wall: Vec | null = null;
  let solid = 0;
  const vec = (v: number[], i: number): Vec => [v[i]!, v[i + 1]!, v[i + 2]!];
  for (const [kind, material, anchor, ...v] of pieces) {
    m.use(anchor, material);
    if (kind === 'w') {
      solid = m.index.length;
      wall = v[3]! < v[5]! ? [Math.sign(v[0]!), 0, 0] : [0, 0, Math.sign(v[2]!)];
    }
    if (kind === 't') tube(m, vec(v, 0), vec(v, 3), v[6]!);
    else if (kind === 'b' || kind === 'w') block(m, vec(v, 0), vec(v, 3), v[6]!, v[7] ?? 0);
    else if (kind === 'o') ring(m, vec(v, 0), vec(v, 3), v[6]!, v[7]!);
    else if (kind === 'm') tape(m, anchor, vec(v, 0), vec(v, 3), v.slice(6));
    else {
      m.use(RODS + rods.length, material);
      rods.push([anchor, vec(v, 0), v[3]!, vec(v, 4), v[7]!]);
      // Bouts nets : un arrondi s'étirerait avec la tige.
      tube(m, [0, 0, 0], [0, 1, 0], 1, 0.001);
    }
  }
  return {
    mesh: {
      shape: new Float32Array(m.shape),
      skin: new Uint8Array(m.skin),
      index: new Uint16Array(m.index),
      muscles: [],
    },
    rods,
    wall,
    solid,
    tape: pieces[0]?.[0] === 'm',
  };
}

const FLOOR: Frame = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [0, 0, 0],
];

/** Repères du matériel pour une pose résolue ; `turn` : objet tourné dans la main ou basculé. */
export function anchorFrames(
  [l, r]: readonly [Side, Side],
  rods: readonly Rod[],
  turn = 0,
): Frame[] {
  const c = Math.cos((turn * Math.PI) / 180);
  const s = Math.sin((turn * Math.PI) / 180);
  const held = ({ hand: [x, y, z], grip }: Side, k: number): Frame => [
    add(scale(x, c), y, -s * k),
    add(scale(y, c), x, s * k),
    z,
    grip,
  ];
  /** Entre deux points, à l'aplomb du monde, basculé de `tip` autour de la ligne qui les joint. */
  const between = (a: Vec, b: Vec, tip = false): Frame => {
    const x = unit(add(a, b, -1));
    const y = unit(add([0, 1, 0], x, -x[1]));
    const z = cross(x, y);
    const o = scale(add(a, b), 0.5);
    return tip ? [x, add(scale(y, c), z, s), add(scale(z, c), y, -s), o] : [x, y, z, o];
  };
  const [, , chest, , head] = l.bones as [Frame, Frame, Frame, Frame, Frame];
  const feet = [l.bones[14]!, r.bones[14]!] as const;
  const frames: Frame[] = [
    ...[FLOOR, held(l, 1), held(r, -1), between(l.grip, r.grip, true), chest, l.bones[0]!],
    ...feet,
    between(feet[0][3], feet[1][3]),
    ...[head, l.bones[11]!, r.bones[11]!],
  ];
  for (const [from, a, to, b, thick] of rods) {
    const at = (f: Frame, p: Vec) => add(add(add(f[3], f[0], p[0]), f[1], p[1]), f[2], p[2]);
    const p = at(frames[from]!, a);
    const along = add(at(frames[to]!, b), p, -1);
    const n = unit(along);
    const x = unit(cross(n, Math.abs(dot(n, [0, 0, 1])) > 0.9 ? [0, 1, 0] : [0, 0, 1]));
    frames.push([scale(x, thick), along, scale(cross(x, n), thick), p]);
  }
  return frames;
}
