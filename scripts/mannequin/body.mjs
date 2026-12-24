/**
 * Corps du mannequin → body.bin : maillage allégé, attaché aux os, muscles repérés.
 *
 * Fichier (petit-boutiste) : 27 entiers de 16 bits (squelette, en dixièmes de millimètre), puis
 * trois maillages (demi-corps, main fermée, main à plat). Un maillage : nombre de points et de
 * triangles (16 bits), boîte (6 × 16 bits, centièmes), 12 octets par point, puis les triangles.
 */
import { V, blend, gradient } from './sdf.mjs';
import { settle, simplify, surface } from './mesh.mjs';
import { JOINTS as J, MUSCLES, SKELETON, bodyParts, field, handParts } from './sculpt.mjs';

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Numéros des os (même ordre que BONES dans apps/web/src/lib/mannequin/pose.ts). */
const B = Object.fromEntries(
  ['pelvis', 'waist', 'chest', 'neck', 'head', 'clavicle', 'shoulder', 'upperArm', 'elbow']
    .concat(['forearm', 'hip', 'thigh', 'knee', 'shank', 'foot', 'toes'])
    .map((n, i) => [n, i]),
);

/** Os qui portent un point de la peau, et leur part (somme 1, trois au plus). */
export function weights(p) {
  const w = new Float64Array(16);
  const rel = (from, dir) => {
    const d = V.sub(p, from);
    const s = V.dot(d, dir);
    return [s, V.len(V.add(d, dir, -s))];
  };
  const chain = (share, s, half, reach, [up, mid, low]) => {
    const a = 1 - smooth(-reach, -half, s);
    const b = smooth(half, reach, s);
    w[up] += share * a;
    w[mid] += share * (1 - a - b);
    w[low] += share * b;
  };

  // Bras : tout ce qui entoure l'axe de l'os, au-delà de l'épaule.
  const [s, off] = rel(J.shoulder, J.armDir);
  const arm = smooth(-7, 5, s) * (1 - smooth(7.4 + 0.02 * s, 10.6, off));
  if (arm > 0) {
    const elbow = s - SKELETON.upperArm;
    if (elbow < -9) {
      const b = smooth(-3, 5.5, s);
      w[B.shoulder] += arm * (1 - b);
      w[B.upperArm] += arm * b;
    } else chain(arm, elbow, 0.4, 6, [B.upperArm, B.elbow, B.forearm]);
  }

  // Jambe : au-delà d'un plan qui suit le pli de l'aine, du bassin vers l'entrejambe.
  const hip = V.dot(V.sub(p, J.hip), V.norm([0.5, -0.87, 0]));
  const [t] = rel(J.hip, J.legDir);
  const leg = p[1] < 106 ? smooth(-9, 1, hip) * smooth(0.2, 4.5, p[0]) * (1 - arm) : 0;
  if (leg > 0) {
    const knee = t - SKELETON.thigh;
    if (knee < -9) {
      const b = smooth(-2, 11, hip);
      w[B.hip] += leg * (1 - b);
      w[B.thigh] += leg * b;
    } else if (knee < 18) chain(leg, knee, 0.6, 7, [B.thigh, B.knee, B.shank]);
    else {
      const foot = smooth(-2.5, 3, knee - SKELETON.shank);
      const toes = foot * smooth(-1.4, 1.4, p[2] - J.ankle[2] - SKELETON.ball);
      w[B.shank] += leg * (1 - foot);
      w[B.foot] += leg * (foot - toes);
      w[B.toes] += leg * toes;
    }
  }

  // Tronc, cou et tête ; le haut du dos et de la poitrine suivent en partie la clavicule,
  // et ce qui borde l'aisselle est tiré par le bras.
  const pull = (1 - smooth(7, 20, V.len(V.sub(p, J.shoulder)))) * smooth(8.5, 16, p[0]) * 0.6;
  w[B.shoulder] += Math.max(0, 1 - arm - leg) * pull;
  const trunk = Math.max(0, 1 - arm - leg) * (1 - pull);
  if (trunk > 0) {
    const y = p[1];
    const around = smooth(6.5, 9.5, Math.hypot(p[0], p[2] + 1.5)) * (1 - smooth(153, 157, y));
    const neck = smooth(146, 152, y) * (1 - around);
    const head = smooth(155, 160.5, y + 0.35 * p[2]) * neck;
    const chest = smooth(108, 122, y);
    const pelvis = 1 - smooth(95, 108, y);
    const collar = smooth(5, 15, p[0]) * smooth(126, 141, y) * (1 - neck) * 0.75;
    w[B.head] += trunk * head;
    w[B.neck] += trunk * (neck - head);
    w[B.clavicle] += trunk * collar;
    w[B.chest] += trunk * Math.max(0, chest - neck - collar);
    w[B.pelvis] += trunk * pelvis;
    w[B.waist] += trunk * Math.max(0, 1 - Math.max(chest, neck + collar) - pelvis);
  }
  const top = [...w.keys()].sort((a, b) => w[b] - w[a]).slice(0, 3);
  const sum = top.reduce((n, i) => n + w[i], 0);
  return top.map((i) => [i, w[i] / sum]);
}

/** Deux muscles les plus proches et l'écart entre eux (cm) : la frontière passe où il est nul. */
function muscles(parts, p) {
  const best = new Map();
  for (const { f, m } of parts) best.set(m, Math.min(best.get(m) ?? 1e3, f(p)));
  const [a, b] = [...best].sort((x, y) => x[1] - y[1]);
  return b ? [a[0], b[0], b[1] - a[1]] : [0, 0, 9];
}

/** Creux entre deux muscles : 1 en plein jour, moins au fond d'un pli. */
function light(f, p, n) {
  let dark = 0;
  for (const [h, k] of [
    [0.7, 0.55],
    [1.6, 0.3],
    [3.2, 0.14],
  ])
    dark += Math.max(0, h - f(V.add(p, n, h))) * k;
  return Math.max(0, 1 - dark);
}

/** Triangles dans un ordre où chacun touche les précédents : leurs numéros s'écrivent en peu d'octets. */
function reorder({ pts, tris }) {
  const around = pts.map(() => []);
  tris.forEach((t, i) => t.forEach((v) => around[v].push(i)));
  const done = new Uint8Array(tris.length);
  const id = new Int32Array(pts.length).fill(-1);
  const order = [];
  const out = [];
  const recent = [];
  const emit = (i) => {
    done[i] = 1;
    for (const v of tris[i]) {
      if (id[v] < 0) id[v] = order.push(v) - 1;
      recent.unshift(v);
    }
    recent.length = Math.min(recent.length, 60);
    out.push(tris[i].map((v) => id[v]));
  };
  for (let from = 0; from < tris.length; ) {
    let best = -1;
    let score = -1;
    for (const v of recent)
      for (const i of around[v]) {
        if (done[i]) continue;
        const known = tris[i].filter((u) => id[u] >= 0).length;
        const alone = tris[i].reduce((n, u) => n + around[u].filter((k) => !done[k]).length, 0);
        const s = known * 100 - alone;
        if (s > score) [best, score] = [i, s];
      }
    if (best < 0) {
      while (from < tris.length && done[from]) from++;
      if (from >= tris.length) break;
      best = from;
    }
    emit(best);
  }
  return { pts: order.map((v) => pts[v]), tris: out };
}

class Bytes {
  out = [];
  u8(v) {
    this.out.push(v & 255);
  }
  u16(v) {
    this.u8(v);
    this.u8(v >> 8);
  }
  u32(v) {
    this.u16(v & 65535);
    this.u16(v >>> 16);
  }
}

/** Direction unitaire sur deux octets (octaèdre déplié). */
function octahedron(n) {
  const l = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]);
  let [x, y] = [n[0] / l, n[1] / l];
  if (n[2] < 0)
    [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
  return [x, y].map((v) => Math.round((v * 0.5 + 0.5) * 254));
}

function write(out, mesh, f, parts, bones) {
  const { pts, tris } = reorder(mesh);
  const min = [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i])));
  const max = [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i])));
  out.u16(pts.length);
  out.u16(tris.length);
  for (const v of [...min, ...max.map((m, i) => m - min[i])]) out.u16(Math.round(v * 100));
  const bits = [1023, 4095, 1023];
  for (const p of pts) {
    const q = p.map((v, i) => Math.round(((v - min[i]) / (max[i] - min[i])) * bits[i]));
    out.u32((q[0] | (q[1] << 10) | (q[2] << 22)) >>> 0);
    const n = V.norm(gradient(f, p));
    if (bones && p[0] === 0) n[0] = 0;
    octahedron(V.norm(n)).forEach((v) => out.u8(v));
    const w = bones
      ? weights(p)
      : [
          [0, 1],
          [0, 0],
          [0, 0],
        ];
    const share = [Math.round(w[0][1] * 63), Math.round(w[1][1] * 63)];
    const pack = w[0][0] | (w[1][0] << 4) | (w[2][0] << 8) | (share[0] << 12) | (share[1] << 18);
    out.u8(pack);
    out.u16(pack >>> 8);
    const [a, b, gap] = muscles(parts, p);
    out.u16(a | (b << 5) | (Math.min(63, Math.round(gap * 25)) << 10));
    out.u8(Math.round(light(f, p, n) * 255));
  }
  // Un numéro = écart au plus grand déjà vu ; 0 : le suivant, jamais vu.
  let high = 0;
  for (const v of tris.flat()) {
    const d = high - v;
    if (d === 0) high++;
    if (d < 254) out.u8(d);
    else {
      out.u8(255);
      out.u16(d);
    }
  }
  return { points: pts.length, triangles: tris.length };
}

/** Contenu de body.bin et taille de chaque maillage. */
export function buildBody({ step = 0.6, points = 2000, hands = 150 } = {}) {
  const out = new Bytes();
  const S = SKELETON;
  const trunk = [S.waist, S.chest, S.neck, S.head, S.clavicle, S.shoulder].flat();
  const size = [S.hip, S.thigh, S.shank, S.ankle, S.ball, S.ballY, ...trunk];
  for (const v of [...size, S.upperArm, S.forearm, S.grip]) out.u16(Math.round(v * 100));

  const parts = bodyParts();
  const f = field(parts);
  const fine = surface(f, [0, 0, -18], [62, 181, 22], step, true);
  const near = (p, q) => V.len(V.sub(p, q));
  const body = simplify(fine, points, {
    half: true,
    // Plus de points où l'œil se pose (visage) et où la peau se plie.
    weight: (p) =>
      1 +
      5 * (p[1] > 156 && p[2] > 3 ? 1 : 0) +
      1.5 * Math.max(0, 1 - near(p, J.elbow) / 9) +
      1.5 * Math.max(0, 1 - near(p, J.knee) / 11) +
      1.5 * Math.max(0, 1 - near(p, J.shoulder) / 13) +
      1.5 * Math.max(0, 1 - near(p, J.hip) / 15),
    longest: (p) => {
      const joint = Math.min(near(p, J.elbow) - 4, near(p, J.knee) - 6, near(p, J.shoulder) - 5);
      return 3.4 + Math.max(0, Math.min(4, joint * 0.4));
    },
  });
  for (let i = 0; i < 2; i++) for (const p of body.pts) settle(f, p, true);
  const info = { body: write(out, body, f, parts, true) };
  for (const flat of [false, true]) {
    const hp = handParts(flat);
    const hf = (p) => hp.reduce((d, { f: g, k }) => blend(d, g(p), k), 1e3);
    const hand = simplify(surface(hf, [-8, -22, -7], [5, 5, 9], 0.4), hands, { longest: () => 4 });
    for (const p of hand.pts) settle(hf, p);
    info[flat ? 'flat' : 'fist'] = write(out, hand, hf, hp, false);
  }
  return { bytes: Uint8Array.from(out.out), info };
}

export { MUSCLES };
