/**
 * Corps du mannequin, muscle par muscle (moitié gauche : l'autre est son reflet). Chaque volume
 * porte le muscle qu'il représente : c'est lui que l'app colore.
 */
import { V, blend, box, cone, egg } from './sdf.mjs';
import { SKELETON, restJoints } from './skeleton.mjs';

/** Muscles colorables, dans l'ordre des numéros enregistrés dans body.bin. */
export const MUSCLES = [
  'none',
  'chest',
  'front_delts',
  'side_delts',
  'rear_delts',
  'traps',
  'upper_back',
  'lats',
  'lower_back',
  'abs',
  'obliques',
  'biceps',
  'triceps',
  'forearms',
  'glutes',
  'abductors',
  'adductors',
  'quads',
  'hamstrings',
  'calves',
  'tibialis',
  'hip_flexors',
];
const M = Object.fromEntries(MUSCLES.map((m, i) => [m, i]));

const J = restJoints();
const Z = [0, 0, 1];

/** Repère d'un membre : `s` cm le long de l'os, `o` vers l'extérieur, `f` vers l'avant. */
const limb = (from, dir) => {
  const out = V.cross(Z, dir);
  const o = out[0] < 0 ? V.mul(out, -1) : out;
  return {
    at: (s, a = 0, f = 0) => V.add(V.add(V.add(from, dir, s), o, a), Z, f),
    dir,
    o,
  };
};
const arm = limb(J.shoulder, J.armDir);
const fore = limb(J.elbow, J.armDir);
const thigh = limb(J.hip, J.legDir);
const shank = limb(J.knee, J.legDir);

/** Axes tournés : `deg` autour de z (dans le plan de face), puis `turn` autour de y. */
const axes = (deg, turn = 0) => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  const [ct, st] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  return [
    [c * ct, s, -c * st],
    [-s * ct, c, s * st],
    [st, 0, ct],
  ];
};

/** Volumes du corps : [distance, raccord, muscle]. L'ordre compte peu : tout est fondu. */
export function bodyParts() {
  const parts = [];
  const add = (f, k, m = 'none') => parts.push({ f, k, m: M[m] });
  const on = (l, c, r, k, m) => add(egg(l.at(...c), [r[1], r[0], r[2]], l.o, l.dir, Z), k, m);

  // Tête et cou : un visage à peine suggéré, pour voir d'un coup d'œil où regarde le mannequin.
  add(egg([0, 170.2, -1.2], [7.5, 9, 9.2]), 0);
  add(egg([0, 164, 2.2], [6.2, 8.4, 6.6]), 4);
  add(egg([0, 159.6, 4.6], [3.8, 3, 3.4]), 3);
  add(cone([0, 168, 7.7], [0, 164.6, 8.9], 0.7, 1), 2.2);
  add(egg([7.3, 166.4, -1], [0.9, 2.9, 1.8], ...axes(-6)), 0.8);
  add(cone([0, 146, -3.4], [0, 160.5, -2.2], 6.9, 6.1), 2.6);
  add(cone([6.2, 162.6, -3], [1.7, 147, 2.4], 1.4, 1.6), 2);

  // Tronc.
  add(egg([0, 129.5, -1.8], [15.4, 20, 10.8]), 3);
  add(egg([0, 108, -0.8], [13, 18, 8.8]), 6);
  add(egg([0, 94, -0.8], [15.4, 11, 9.6]), 6);
  add(cone([3, 146.2, 1], [17, 146.8, -2.4], 1.7, 2.4), 3.2);
  add(egg([13.4, 141.4, -0.6], [6.6, 5.6, 5.4]), 4);

  // Trapèzes et haut du dos.
  add(cone([3.2, 158, -5.2], [16, 147.4, -4.4], 2.2, 2.7), 3.4, 'traps');
  add(egg([5, 149, -7.4], [6.8, 5, 3.4], ...axes(-20)), 3, 'traps');
  add(egg([4.2, 137, -10.2], [4.6, 12, 2.7], ...axes(-10)), 2.2, 'upper_back');
  add(egg([11.4, 138, -9.4], [5.8, 5.4, 2.8], ...axes(-24, -14)), 2, 'upper_back');
  add(cone([10.4, 132, -9.2], [18, 139.6, -5.6], 2.2, 2.2), 2.4, 'upper_back');

  // Grand dorsal : large en haut, il file vers la taille.
  add(egg([12, 124.4, -4.6], [5.2, 16, 6.8], ...axes(-13, -22)), 2.4, 'lats');
  add(egg([7.6, 117, -8.4], [5, 12.5, 2.7], ...axes(-24, -10)), 2.4, 'lats');

  // Bas du dos.
  add(cone([3.2, 98, -8.8], [3.2, 122, -10], 2.5, 2), 2.4, 'lower_back');

  // Pectoraux : deux portions qui se rejoignent vers l'aisselle.
  add(egg([7.9, 132, 6.6], [8.2, 5.6, 3.6], ...axes(14, 24)), 1.6, 'chest');
  add(egg([8.8, 137.8, 5.2], [8.6, 4.8, 3.5], ...axes(10, 26)), 1.6, 'chest');
  add(cone([12.6, 136.8, 5], [19, 141, 0.6], 3, 2.4), 2.2, 'chest');

  // Abdominaux : quatre étages de chaque côté, puis le bas du ventre.
  add(egg([3.15, 119.6, 7], [3.1, 3.3, 1.7]), 0.9, 'abs');
  add(egg([3.15, 113.1, 7.2], [3.1, 3.2, 1.75]), 0.9, 'abs');
  add(egg([3.1, 106.7, 7.2], [3, 3.2, 1.75]), 0.9, 'abs');
  add(egg([2.95, 97, 7], [2.9, 6.9, 1.7]), 1, 'abs');
  add(egg([9.8, 107.6, 1.6], [4.3, 11, 6.2], ...axes(6, 24)), 2.6, 'obliques');
  for (const [i, y] of [125, 121, 117.2].entries())
    add(
      egg([12.3 - i * 0.5, y, 2.6 - i * 0.2], [2.5, 1.7, 3.6], ...axes(-28, 44)),
      2.8,
      'obliques',
    );

  // Hanches et fessiers.
  add(egg([7.8, 90.6, -7], [7.7, 9, 6.4], ...axes(-16, -14)), 2, 'glutes');
  add(egg([11.6, 97.4, -2.6], [4.4, 8, 6], ...axes(-10)), 3.4, 'abductors');
  add(egg([9.4, 91, 4.8], [4.2, 7.4, 3.2], ...axes(20, 18)), 2.6, 'hip_flexors');

  // Épaule : trois faisceaux autour de l'articulation.
  add(egg(V.add(J.shoulder, [0.8, 0.8, 0]), [6.4, 6.2, 6.4]), 2.6, 'side_delts');
  on(arm, [6.6, 3.4, 0.1], [9.4, 4.7, 4.6], 1.1, 'side_delts');
  on(arm, [5.4, 0.8, 4.1], [9, 4, 3.4], 1.1, 'front_delts');
  on(arm, [5.4, 0.6, -4], [9, 4, 3.4], 1.1, 'rear_delts');

  // Bras.
  add(cone(arm.at(2), arm.at(28), 4.8, 3.7), 2);
  on(arm, [18.4, -0.5, 2.8], [8.8, 3.9, 3.6], 0.9, 'biceps');
  on(arm, [15.2, 2.1, -2.5], [9.8, 3.5, 3.7], 0.8, 'triceps');
  on(arm, [16.4, -2.1, -2.3], [10, 3.2, 3.6], 0.8, 'triceps');
  on(arm, [22, 3.2, 0.8], [6, 1.9, 2.2], 1, 'biceps');
  add(egg(J.elbow, [3.4, 3.6, 3.5]), 1.8);

  // Avant-bras.
  add(cone(fore.at(0), fore.at(25.5), 3.5, 2.5), 1.8);
  on(fore, [5.4, 1.2, 2.1], [9, 2.7, 2.8], 1, 'forearms');
  on(fore, [7, -1.7, 0.2], [9.2, 2.6, 3.3], 1, 'forearms');
  on(fore, [7, 1.7, -1.3], [9.2, 2.4, 3], 1, 'forearms');
  add(egg(fore.at(25), [1.9, 2.4, 2.9], fore.o, fore.dir, Z), 1.8);

  // Cuisse.
  add(cone(thigh.at(2), thigh.at(42), 7.6, 4.8), 3);
  on(thigh, [20, 0.6, 4.5], [17.4, 3.7, 3.3], 1.1, 'quads');
  on(thigh, [20.5, 4.8, 1.4], [16.6, 3.5, 4.8], 1.1, 'quads');
  on(thigh, [32, -3.3, 2.9], [8.6, 2.9, 3], 1.1, 'quads');
  on(thigh, [12, -4, -0.4], [13, 3.9, 5.2], 2, 'adductors');
  on(thigh, [22, 2.5, -4.4], [16, 3.2, 3.4], 0.9, 'hamstrings');
  on(thigh, [22, -2.3, -4.3], [16, 3.1, 3.4], 0.9, 'hamstrings');
  add(egg(shank.at(-1, 0, 0), [4.8, 5.4, 4.9]), 2.4);
  on(shank, [-1.6, 0, 3.6], [3.2, 2.4, 1.8], 1.6);

  // Mollet et tibia.
  add(cone(shank.at(1), shank.at(40), 4.3, 3.1), 2.2);
  on(shank, [11.6, -2.5, -3], [10.6, 3.5, 3.6], 0.8, 'calves');
  on(shank, [10.6, 2.5, -3], [10, 3.3, 3.4], 0.8, 'calves');
  on(shank, [20, 0, -1.6], [12, 3.7, 2.8], 1.4, 'calves');
  on(shank, [13, 1.8, 2], [12.4, 2, 2], 1.3, 'tibialis');
  add(cone(shank.at(29, 0, -2.4), shank.at(41, 0, -3.4), 1.4, 1.6), 2);

  // Pied, posé à plat.
  const [ax, , az] = J.ankle;
  const foot = (x, y, z) => [ax + x, y, az + z];
  add(egg(foot(0, 8.6, -0.4), [3.6, 3.4, 4]), 2);
  add(egg(foot(0, 3.8, -2.8), [3.5, 4, 4.4]), 2.4);
  add(cone(foot(0, 6.4, 1.6), foot(0.5, 3.4, 9.6), 3.4, 3), 3);
  add(egg(foot(0.6, 2.7, 11), [4.6, 2.7, 6]), 2.4);
  add(egg(foot(0.4, 2.1, 15.4), [4, 2, 3.8]), 2.2);
  return parts;
}

/** Distance au corps entier (les deux moitiés), coupé net au ras du sol. */
export function field(parts) {
  // Un volume centré est son propre reflet : ne pas le fondre avec lui-même.
  const probe = [2.3, 101, 3.1];
  const central = parts.map(
    ({ f }) => Math.abs(f(probe) - f([-probe[0], probe[1], probe[2]])) < 1e-6,
  );
  return (p) => {
    let d = 1e3;
    const m = [-p[0], p[1], p[2]];
    const near = Math.abs(p[0]) < 9;
    parts.forEach(({ f, k }, i) => {
      d = blend(d, f(p), k);
      if (near && !central[i]) d = blend(d, f(m), k);
    });
    const floor = 0.15 - p[1];
    return -blend(-d, -floor, 1.6);
  };
}

/**
 * Main gauche dans son repère : le poignet à l'origine, les doigts vers −y, le pouce vers +z, la
 * paume vers −x. Fermée sur une barre (axe z) ou à plat.
 */
export function handParts(flat) {
  const parts = [];
  const add = (f, k) => parts.push({ f, k, m: M.none });
  add(cone([0, 1.5, 0], [0, -2, 0], 2.3, 2.3), 0);
  add(box([0.2, -5, 0], [1.5, 4.6, 4], 1.4), 1.6);
  for (const [i, z] of [3, 1, -1, -2.9].entries()) {
    const r = i === 3 ? 0.85 : 1;
    const l = [0.4, 1, 0.5, -1][i];
    if (flat) {
      add(cone([0.2, -8.6, z], [0, -13.4 - l * 0.6, z * 1.08], r, r * 0.92), 0.5);
      add(
        cone([0, -13.4 - l * 0.6, z * 1.08], [-0.4, -16.6 - l, z * 1.1], r * 0.92, r * 0.78),
        0.3,
      );
    } else {
      add(cone([0.6, -8.8, z], [-1.6, -11, z], r * 1.05, r), 0.5);
      add(cone([-1.6, -11, z], [-4.4, -9.6, z], r, r * 0.95), 0.3);
      add(cone([-4.4, -9.6, z], [-4.2, -7, z], r * 0.95, r * 0.85), 0.3);
    }
  }
  add(cone([-0.4, -2.2, 2.6], flat ? [-1, -6, 5.4] : [-2, -6, 4.4], 1.5, 1.2), 0.9);
  if (flat) add(cone([-1, -6, 5.4], [-1.4, -9.4, 6.2], 1.15, 0.85), 0.4);
  else add(cone([-2, -6, 4.4], [-4.6, -8.8, 3.2], 1.15, 0.95), 0.4);
  return parts;
}

export { J as JOINTS, SKELETON };
