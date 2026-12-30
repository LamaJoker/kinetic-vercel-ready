#!/usr/bin/env node
/**
 * Génère les schémas d'exercices et de mobilité (apps/web/src/lib/exercise-illustrations.json).
 *
 *   node scripts/generate-exercise-illustrations.mjs
 *
 * Un seul style pour tous : silhouette stylisée en traits épais arrondis, vue
 * de profil (ou de face pour les élévations latérales), matériel en gris plus
 * sombre, muscle principal en accent (« ventre » du muscle sur le segment).
 * Les couleurs sont portées par des classes (b : corps, f : membres éloignés,
 * g : matériel, gr : cerclage des disques, p : disques, m : muscle, s : sol) : dans
 * l'app, le SVG est inséré dans la page (x-svg) et
 * apps/web/src/lib/exercise-illustrations.css (.k-ill) applique la palette du thème.
 *
 * Les poses sont décrites par des angles absolus (degrés) : 0 = vers le bas,
 * 90 = vers l'avant (+x), 180 = vers le haut, -90 = vers l'arrière.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  L,
  FLOOR,
  rad,
  add,
  angTo,
  ik,
  line,
  bench,
  frame,
  sceneFrames,
  frontFrame,
  wall,
  roll,
  band,
} from './exercise-illustrations/kit.mjs';
import { packDrawing } from './exercise-illustrations/pack.mjs';
import { EX } from './exercise-illustrations/strength.mjs';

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

/** Tous les schémas, en SVG : ceux de la mobilité portent « mob- » devant l'identifiant du geste. */
export const DRAWINGS = Object.fromEntries([
  ...Object.entries(EX).map(([name, make]) => [name, make()]),
  ...Object.entries(MOB).map(([id, make]) => [`mob-${id}`, make()]),
]);

/** Contenu de exercise-illustrations.json : un schéma par ligne, dans son écriture courte. */
export const packed = () =>
  `${JSON.stringify(
    Object.fromEntries(Object.entries(DRAWINGS).map(([name, svg]) => [name, packDrawing(svg)])),
    null,
    2,
  )}\n`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = fileURLToPath(
    new URL('../apps/web/src/lib/exercise-illustrations.json', import.meta.url),
  );
  writeFileSync(out, packed());
  console.log(
    `${Object.keys(EX).length} schémas d’exercices et ${Object.keys(MOB).length} de mobilité écrits dans ${out}`,
  );
}
