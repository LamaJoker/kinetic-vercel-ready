/**
 * Mètre ruban, là où se prend chaque tour de corps (page Mensurations). Rien n'est placé au jugé : la
 * peau de body.bin est coupée à cet endroit, et le ruban en est le plus court tour, comme un vrai
 * ruban tendu.
 */
import { readBody } from '../../../apps/web/src/lib/mannequin/body.ts';
import { TAPE_TURNS, through } from '../../../apps/web/src/lib/mannequin/move.ts';
import * as P from '../../../apps/web/src/lib/mannequin/pose.ts';
import { CHEST, FLOOR, PELVIS, TAPE, feet, hipY, joints } from '../kit.mjs';
import { REST, SKELETON } from '../skeleton.mjs';

const { BONES, RAD, add, bone, dot, place, scale } = P;
/** Rayons donnés par tour : un tous les 10°. */
const RADII = 36;
/** Jour entre la peau et le ruban, en centimètres ; la moitié au moins : il respire. */
const GAP = 0.45;

/** Point `p` lu dans un repère. */
const read = ([x, y, z, o], p) => {
  const d = add(p, o, -1);
  return [dot(x, d), dot(y, d), dot(z, d)];
};

/** Le plus court tour qui entoure ces points, dans l'ordre (enveloppe convexe). */
function around(points) {
  const sorted = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      for (;;) {
        const [a, b] = out.slice(-2);
        if (!b || (b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0])) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.toReversed())];
}

/** Du centre à ce tour, dans la direction `t` (0 devant, un quart de tour à sa gauche). */
function reach(loop, t) {
  const [dx, dz] = [Math.sin(t), Math.cos(t)];
  return loop.reduce((far, [ax, az], i) => {
    const [bx, bz] = loop[(i + 1) % loop.length];
    const [ex, ez] = [bx - ax, bz - az];
    const turn = dx * ez - dz * ex;
    const along = (ax * dz - az * dx) / turn;
    return along >= -1e-6 && along <= 1 + 1e-6 ? Math.max(far, (ax * ez - az * ex) / turn) : far;
  }, 0);
}

/** Debout, bras écartés de `arms` degrés, pieds à `x` centimètres du milieu. */
const upright = (arms, x = 13) => ({
  p: [0, hipY(x), 0],
  a: [0, arms, 4, arms - 2, 60, 0],
  l: feet(x, 0, x < 9 ? 4 : 12),
});

const TRUNK = ['pelvis', 'waist', 'chest', 'clavicle', 'shoulder', 'hip'];
const arm = {
  ...{ key: upright(14), on: CHEST, skin: ['shoulder', 'upperArm', 'elbow'] },
  ...{ at: ['upperArm', -16.5], frame: [20, 3] },
};
const thigh = {
  ...{ key: upright(20, 15), on: PELVIS, skin: ['hip', 'thigh', 'knee'] },
  ...{ at: ['thigh', -13], frame: [28, 0] },
};
const calf = {
  ...{ key: upright(14), on: FLOOR, skin: ['knee', 'shank', 'foot'] },
  ...{ at: ['shank', -11], frame: [24, -4] },
};
/**
 * Pour chaque tour : la pose ; le repère qui porte le ruban ; les os dont la peau est mesurée, et le
 * côté si c'est un membre ; l'os suivi, à combien de centimètres au-dessus de son départ, et de
 * combien de degrés le ruban baisse vers l'avant ; la vue ; le cadre (demi-hauteur, décalage).
 */
const MEASURES = {
  'tape-neck': {
    ...{ key: upright(14), on: CHEST, skin: ['chest', 'neck', 'head', 'clavicle'] },
    ...{ at: ['neck', 9.5, 25], v: 28, frame: [20, 3] },
  },
  'tape-shoulders': {
    ...{ key: upright(6), on: CHEST, skin: [...TRUNK, 'upperArm'] },
    ...{ at: ['chest', 22], v: 18, frame: [32, 2] },
  },
  'tape-chest': {
    ...{ key: upright(20), on: CHEST, skin: TRUNK },
    ...{ at: ['chest', 14], v: 24, frame: [30, 2] },
  },
  // Au nombril ; au plus étroit pour les femmes.
  'tape-waist': {
    ...{ key: upright(20), on: PELVIS, skin: TRUNK },
    ...{ at: ['waist', 2], v: 24, frame: [30, 2] },
  },
  'tape-waist-narrow': {
    ...{ key: upright(20), on: PELVIS, skin: TRUNK },
    ...{ at: ['waist', 5.5], v: 24, frame: [30, 1] },
  },
  'tape-hips': {
    ...{ key: upright(20, 6), on: PELVIS, skin: [...TRUNK, 'thigh'] },
    ...{ at: ['pelvis', -0.5], v: 128, frame: [30, 2] },
  },
  'tape-leftBicep': { ...arm, side: 0, v: 40 },
  'tape-rightBicep': { ...arm, side: 1, v: -40 },
  'tape-leftThigh': { ...thigh, side: 0, v: 155 },
  'tape-rightThigh': { ...thigh, side: 1, v: -155 },
  'tape-leftCalf': { ...calf, side: 0, v: 140 },
  'tape-rightCalf': { ...calf, side: 1, v: -140 },
};

/** Mouvement de chaque tour : le ruban en fait le tour. `bytes` : body.bin. */
export function tapes(bytes) {
  const { shape, skin, index } = readBody(Uint8Array.from(bytes).buffer).half;
  const [arms, legs] = [REST.arm, REST.leg].map((b) => [0, b, 0, b, 90, 0]);
  const hip = REST.hipY * Math.cos(REST.leg * RAD) + SKELETON.ankle;
  const rest = joints({ p: [0, hip, 0], a: arms, l: legs });
  /** Peau d'un côté, là où ses os la portent ; null : celle d'un autre endroit du corps. */
  const posed = (sides, side, kept) =>
    Array.from({ length: shape.length / 6 }, (_, i) => {
      const parts = [0, 1, 2].map((k) => [skin[i * 8 + k], skin[i * 8 + 4 + k] / 255]);
      if (parts.reduce((sum, [b, part]) => sum + (kept.has(b) ? part : 0), 0) < 0.5) return null;
      const p = [shape[i * 6] * (side ? -1 : 1), shape[i * 6 + 1], shape[i * 6 + 2]];
      const moved = (b) => place(sides[side].bones[b], read(rest[side].bones[b], p));
      return parts.reduce((sum, [b, part]) => add(sum, moved(b), part), [0, 0, 0]);
    });

  const measure = ({ key, on, skin: names, side, at: [name, up, tilt = 0], v, frame }) => {
    const sides = joints(key);
    const kept = new Set(names.map((n) => BONES.indexOf(n)));
    const lists = [0, 1].filter((i) => i === (side ?? i)).map((i) => posed(sides, i, kept));
    const [, y, z, from] = sides[side ?? 0].bones[BONES.indexOf(name)];
    const axis = add(scale(y, -Math.cos(tilt * RAD)), z, -Math.sin(tilt * RAD));
    /** Tours de la peau, à ces hauteurs dans le repère du ruban. */
    const cuts = (tape, heights) => {
      const out = heights.map(() => []);
      for (const list of lists) {
        const own = list.map((p) => p && read(tape, p));
        for (let t = 0; t < index.length; t++) {
          const [a, b] = [own[index[t]], own[index[t % 3 === 2 ? t - 2 : t + 1]]];
          if (!a || !b) continue;
          heights.forEach((h, j) => {
            if (a[1] < h === b[1] < h) return;
            const u = (h - a[1]) / (b[1] - a[1]);
            out[j].push([a[0] + (b[0] - a[0]) * u, a[2] + (b[2] - a[2]) * u]);
          });
        }
      }
      return out.map(around);
    };
    // Centré sur la coupe.
    const first = bone(add(from, y, up), axis, [0, 0, 1]);
    const [cut] = cuts(first, [0]);
    const middle = [0, 1].map((k) => {
      const all = cut.map((p) => p[k]);
      return (Math.min(...all) + Math.max(...all)) / 2;
    });
    const centre = place(first, [middle[0], 0, middle[1]]);

    const [half, rise] = frame;
    /** Demi-hauteur du ruban : aussi visible sur une cuisse que sur un bras. */
    const tall = half / 24;
    const heights = Array.from({ length: 17 }, (_, i) => ((i - 8) / 4) * tall);
    const loops = cuts(bone(centre, axis, [0, 0, 1]), heights);
    // Il se ferme face à l'œil.
    const start = v - (TAPE_TURNS - 1) * 180;
    /** Du centre à la peau, à `a` degrés du départ, sur toute la hauteur du ruban (gear.ts). */
    const need = (a) => {
      const h = tall * (1 - a / 180);
      const crossed = loops.filter((_, i) => Math.abs(heights[i] - h) < tall * 1.05);
      return Math.max(...crossed.map((loop) => reach(loop, (start + a) * RAD)));
    };
    const radii = Array.from({ length: RADII }, (_, i) => need((i * 360) / RADII) + GAP);
    // Entre deux rayons, la courbe pourrait toucher la peau : on les pousse un peu à cet endroit.
    const spots = Array.from({ length: 180 * TAPE_TURNS }, (_, i) => [i / 5, need(i * 2)]);
    for (let pass = 0; pass < 200; pass++) {
      const curve = through(radii);
      const lack = radii.map(() => 0);
      for (const [spot, far] of spots) {
        const near = Math.round(spot) % RADII;
        lack[near] = Math.max(lack[near], far + GAP / 2 - curve(spot));
      }
      if (!lack.some(Boolean)) break;
      lack.forEach((d, i) => (radii[i] += d * 0.3));
    }

    const floor = bone([0, 0, 0], [0, -1, 0], [0, 0, 1]);
    const [ax, ay, az, o] =
      { [CHEST]: sides[0].bones[2], [PELVIS]: sides[0].bones[0] }[on] ?? floor;
    const round = (n) => +n.toFixed(1);
    const place3 = [...read([ax, ay, az, o], centre), ...read([ax, ay, az, [0, 0, 0]], axis)];
    return {
      k: [key, {}],
      g: [['m', TAPE, on, ...place3, start, tall, ...radii.map(round)]],
      w: [[], []],
      ...{ v, u: 6, s: [16, 7, 60], m: 1 },
      z: [half, -half].map((h) => add(centre, [0, rise + h, 0]).map(round)),
    };
  };
  return Object.fromEntries(Object.entries(MEASURES).map(([id, m]) => [id, measure(m)]));
}
