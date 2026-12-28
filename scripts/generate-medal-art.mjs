#!/usr/bin/env node
/**
 * Génère les dessins des succès et des défis, dans apps/web/src/lib/medals/ :
 *   badge-art.ts      un dessin par badge (page Succès) ;
 *   challenge-art.ts  un dessin par mesure de défi (page Succès, accueil, « Défi réussi »).
 *
 *   node scripts/generate-medal-art.mjs
 *
 * Avant la 10.17, c'étaient des emojis : chaque marque de téléphone dessine les siens, et un
 * badge verrouillé n'en montrait qu'une ombre. Ici, une seule couleur (celle du texte) :
 * lib/medals/drawing.ts en fait un SVG, blanc sur l'émail, gris si le badge est verrouillé.
 *
 * Grille de 48. Chaque tracé commence par son genre : f plein, s trait, b trait gras, t trait
 * fin. En majuscule, il est au second plan (atténué, sans relief). Les tracés d'un même genre
 * sont réunis : deux pleins qui se recouvrent s'annuleraient (« evenodd » perce les trous).
 *
 * Vérifié par tests/unit/medal-art.test.ts et tests/e2e/medals.spec.ts.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { shortPath } from './exercise-illustrations/kit.mjs';

// ─── Formes calculées ───────────────────────────────────────────────────────

const r = (n) => Math.round(n * 10) / 10;
const rad = (deg) => (deg * Math.PI) / 180;
const polygon = (points) => shortPath(`M${points.map(([x, y]) => `${r(x)} ${r(y)}`).join('L')}Z`);
const circle = (x, y, R) =>
  `M${r(x - R)} ${y}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0z`;

/** Sommets d'une étoile à cinq branches, une pointe sur deux. */
const starPoints = (cx, cy, R, turn = -90) =>
  Array.from({ length: 10 }, (_, i) => {
    const a = rad(turn + i * 36);
    const k = i % 2 ? R * 0.42 : R;
    return [cx + k * Math.cos(a), cy + k * Math.sin(a)];
  });
const star = (cx, cy, R, turn) => polygon(starPoints(cx, cy, R, turn));
/** Moitié éclairée de chaque branche. */
const facets = (cx, cy, R) =>
  starPoints(cx, cy, R)
    .map((p, i, all) => (i % 2 ? '' : polygon([[cx, cy], p, all[i + 1]])))
    .join('');
/** Éclat à quatre pointes. */
const spark = (cx, cy, R) => {
  const k = R * 0.16;
  const q = (dx, dy, x, y) => `Q${r(cx + dx)} ${r(cy + dy)} ${r(x)} ${r(y)}`;
  return shortPath(
    `M${cx} ${r(cy - R)}${q(k, -k, cx + R, cy)}${q(k, k, cx, cy + R)}${q(-k, k, cx - R, cy)}${q(-k, -k, cx, cy - R)}Z`,
  );
};
/** Épée inclinée : cotes le long de la lame (pointe à -23, pommeau à 19,5) et en travers. */
const sword = (cx, cy, deg) => {
  const [sin, cos] = [Math.sin(rad(deg)), Math.cos(rad(deg))];
  const at = (u, v) => [cx + u * sin + v * cos, cy + u * cos - v * sin];
  const piece = (...points) => polygon(points.map(([u, v]) => at(u, v)));
  const block = (from, to, half) => piece([from, -half], [to, -half], [to, half], [from, half]);
  const [px, py] = at(19.5, 0);
  return {
    tip: (to) => piece([-23, 0], [-18.5, -2.3], [to, -2.3], [to, 2.3], [-18.5, 2.3]),
    blade: (from, to) => block(from, to, 2.3),
    hilt: block(7, 10, 6.5) + block(11.5, 17.5, 1.4) + circle(r(px), r(py), 1.9),
  };
};
const [front, back] = [sword(24, 22.5, 45), sword(24, 22.5, -45)];

// ─── Badges ─────────────────────────────────────────────────────────────────

export const BADGES = {
  // Séances : médaille, 10, cible, cocarde, 100, trophée
  'sessions:1': [
    'F M12 5h9l8 13h-9.5zM36 5h-9l-1.9 3.1 5.3 8.6z',
    `f ${circle(24, 30, 12)}M25.8 23.4h-2.3l-4.2 3v3l3.4-2.2v9.4h3.1z`,
  ],
  'sessions:10': [
    'b M10.5 17.6l5.6-4.4v21.6M31 13.2c-5.2 0-7 4.8-7 10.8s1.8 10.8 7 10.8 7-4.8 7-10.8-1.8-10.8-7-10.8z',
  ],
  'sessions:25': [
    's M30 10.6A15 15 0 1 0 38.6 20M27 19A7 7 0 1 0 30.6 23.4M23.5 25.5L38 11',
    'f M34 9.5v5h5l4.5-4.5H39v-4.5z',
  ],
  'sessions:50': [
    'F M16 27l-5 15 6.5-2 4 5 4-15zM32 27l5 15-6.5-2-4 5-4-15z',
    `f ${circle(24, 19, 13.5)}${star(24, 19.4, 8)}`,
  ],
  'sessions:100': [
    'b M6 17.2l4-3.4v18.4M21.5 13.8c-3.6 0-4.6 4.2-4.6 9.2s1 9.2 4.6 9.2 4.6-4.2 4.6-9.2-1-9.2-4.6-9.2zM37 13.8c-3.6 0-4.6 4.2-4.6 9.2s1 9.2 4.6 9.2 4.6-4.2 4.6-9.2-1-9.2-4.6-9.2z',
    'S M12 40.5h24',
  ],
  'sessions:250': [
    'S M14.5 10.5H7.6v2.4a7 7 0 0 0 7 7M33.5 10.5h6.9v2.4a7 7 0 0 1-7 7',
    'f M14.5 7h19v11.5a9.5 9.5 0 0 1-19 0zM15.5 41.5v-2a3.6 3.6 0 0 1 3.6-3.6h9.8a3.6 3.6 0 0 1 3.6 3.6v2z',
    's M24 28v7',
  ],
  // Régularité : flamme, éclair, épées, dragon, couronne
  'streak:3': [
    'f M25.6 4.5c1.4 8 11.4 12.3 11.4 23.4a13 13 0 0 1-26 0c0-5.6 2.7-9.2 5.4-12.6.4 3 1.6 5 3.6 6.2.2-6.8 1.2-12.4 5.6-17zM24.3 25.5c-1 3.8-5 5-5 9.2a5 5 0 0 0 10 0c0-4.2-3.8-5.4-5-9.2z',
  ],
  'streak:7': ['f M27.5 4.5L11 27h10.5l-3 16.5 18.5-24H25.5z'],
  'streak:14': [
    `F ${back.tip(-4)}${back.blade(4, 5.5)}${back.hilt}`,
    `f ${front.tip(5.5)}${front.hilt}`,
  ],
  'streak:30': [
    'F M38.5 26c2.5 1.5 3 3.5 2.3 5.5 1.7-.5 2.5-1.5 2.7-3 1.5 3 .5 6.5-2.5 8-3 1.3-6-.5-5.8-3.5 1 .8 1.9.8 2.6.2-1-2.2-.5-4.7.7-7.2z',
    'f M9 43l-1-9 4.5-1.5L9 27l6-.5-1.5-6.5 6 .5-1-5-10-8 13.5 4-4-8L28.5 10l5 2.5 6 1.5 3.5 4-1 4-3-1-1.5 3-2.5-2.5-2.5 2.5-5.5 1 3 3.5 6 .5 1 3-6 2.5-7-1-3 4 .5 5.5zM28 14.5l1 4 5-.5z',
  ],
  'streak:100': ['f M7.5 14.5l8.5 7L24 9l8 12.5 8.5-7-3 19h-27z', 'S M11.5 40h25'],
  // Records : éclats, étoile à facettes, étoile en orbite, étoile filante, planète
  'pr:1': [`F ${spark(36.5, 12, 7)}${spark(37, 36.5, 5)}`, `f ${spark(20, 26, 14.5)}`],
  'pr:5': [`F ${star(24, 25, 19)}`, `f ${facets(24, 25, 19)}`],
  'pr:10': [
    'S M39.5 16A17.5 17.5 0 0 1 33 38.5',
    `f ${star(24, 24.5, 12)}`,
    's M8.5 32A17.5 17.5 0 0 1 15 9.5',
  ],
  'pr:25': [
    'S M31 24.5L42 16M19 12l5-4.5',
    `f ${star(17.5, 30.5, 12, -100)}`,
    's M24.5 17l13-10.5',
  ],
  'pr:50': [
    'f M14.4 30.4A11.5 11.5 0 1 1 35.4 22.7 19.9 3.3-20 0 1 14.4 30.4zM33.8 30A11.5 11.5 0 0 1 20.3 34.9 22.1 9.5-20 0 0 33.8 30z',
    's M34.7 14.8A21 6.4-20 1 1 9.9 23.8',
  ],
  // Volume soulevé : barre chargée, grue, rochers, moaï, outils
  'volume:1t': [
    'F M9.3 15h3v18h-3zM35.7 15h3v18h-3zM5.6 19h2v10h-2zM40.4 19h2v10h-2z',
    's M4 24h40',
    'f M14 11.5h4v25h-4zM30 11.5h4v25h-4z',
  ],
  'volume:10t': [
    'S M15.5 7L8 14.5M15.5 7l24 7.5',
    's M15.5 42V8.5M7.5 14.5h34M9.5 42h12',
    't M35 15v10',
    'f M29 26h12v11H29z',
  ],
  'volume:50t': [
    'F M10.3 25.2l14.2.8-4 12.5H8L6.5 33z',
    'f M11.5 22.5L17 13l12-3.5 8.5 7.5-11.7 6.5zM27.5 26l11.3-6.3L42 29l-1.5 9.5h-17z',
  ],
  'volume:100t': [
    'f M14.5 8c5.5-3.5 13.5-3.5 19 0l1.5 8.5-1.5 2 2.5 13.5-5 11.5H17l-5-11.5 2.5-13.5-1.5-2zM15.5 18.5l6 .8L20 31h8l-1.5-11.7 6-.8v-2.6c-5-1.8-12-1.8-17 0zM18 35.5v2.4h12v-2.4z',
  ],
  'volume:500t': [
    'S M31 17L9 39M22 8.5c8.5-1.5 15.5 3 18 17.5',
    's M17 17l22 22',
    'f M6.5 16.5l10-10 7 4.5-12.5 12.5z',
  ],
  // Force : un geste par mouvement, quel que soit le palier
  'strength:bench': [
    'F M6.5 34h25v3.6h-25zM10.5 37.6h3v5h-3zM25 37.6h3v5h-3z',
    `f ${circle(9.5, 27, 4)}${circle(22.5, 12.5, 1.8)}`,
    'b M17 29.3h14.5',
    `s M31.5 29l7-5.5 2 18.5M18.5 28.5l4-16${circle(22.5, 12.5, 8)}`,
  ],
  'strength:squat': [
    'F M5 11h1.9v10H5zM41.1 11H43v10h-1.9z',
    `f ${circle(24, 7.5, 3.9)}M8.5 8.5H12v15H8.5zM36 8.5h3.5v15H36zM18.5 17h11l-2 11.5h-7z`,
    's M4 16h40M22.5 28.5l-9.5 2 3.5 12M25.5 28.5l9.5 2-3.5 12',
  ],
  'strength:deadlift': [
    'F M5 24.5h1.9v10H5zM41.1 24.5H43v10h-1.9z',
    `f ${circle(24, 7.5, 3.9)}M8.5 22H12v15H8.5zM36 22h3.5v15H36zM18 14.5h12l-2.3 14h-7.4z`,
    's M4 29.5h40M17.8 16l-2 13.5M30.2 16l2 13.5M22 28.5l-1.5 14M26 28.5l1.5 14',
  ],
};

// ─── Défis, par mesure ──────────────────────────────────────────────────────

export const CHALLENGES = {
  // Haltère
  sessions: [
    'F M7.5 33.5l7 7-2 2-7-7zM33.5 7.5l7 7 2-2-7-7z',
    's M17 31l14-14',
    'f M10 27l11 11-3 3-11-11zM27 10l11 11 3-3-11-11z',
  ],
  // Kettlebell
  tonnage: [
    's M17 17.5C13 8 18 5.5 24 5.5S35 8 31 17.5',
    `f ${circle(24, 29, 13.5)}${circle(24, 29, 5)}`,
  ],
  // Répétition d'une série
  sets: [
    's M9 21.5V19a7 7 0 0 1 7-7h22M32 6l6.5 6-6.5 6M39 26.5V29a7 7 0 0 1-7 7H10M16 30l-6.5 6 6.5 6',
  ],
  // Bras fléchi
  reps: [
    'f M14 38.5c-3-4-4-9-3-14l3.5-15c.6-2.5 3-3.5 5.5-3l5 1c2.5.6 3.5 2.5 3 5l-1 3.5c-.4 1.5-1.5 2.2-3 2l-2-.3-1 6.3c4-3.5 9-4 13-1.5 5 3 6 9.5 2.5 14.5-3.5 4.5-9 5.5-13.5 4.5-3 1.5-6.5 1-9-3z',
  ],
  // Chronomètre
  minutes: [`s ${circle(24, 27, 15)}M24 18.5V27l5.5 3.5M19.5 5.5h9M24 5.5V11M36 12.5l2.5-2.5`],
  // Soleil
  checkinStreak: [
    `f ${circle(24, 24, 8.5)}`,
    's M24 5.5v4M24 38.5v4M5.5 24h4M38.5 24h4M10.9 10.9l2.8 2.8M34.3 34.3l2.8 2.8M37.1 10.9l-2.8 2.8M13.7 34.3l-2.8 2.8',
  ],
  // Goutte d'eau
  waterDays: [
    'f M24 5c6 7.5 12.5 14.5 12.5 23a12.5 12.5 0 0 1-25 0C11.5 19.5 18 12.5 24 5zM17 28.5a7 7 0 0 0 6.5 7v-2.6a4.5 4.5 0 0 1-4-4.4z',
  ],
};

// ─── Fichiers ───────────────────────────────────────────────────────────────

/** « .5 » pour « 0.5 », rien d'autre : le tracé reste celui qui est écrit plus haut. */
const compact = (d) =>
  d.replace(/\d*\.\d+/g, (n) => String(Number(n)).replace(/^0\./, '.')).replace(/ (?=-)/g, '');

/** Tracés d'un dessin, bout à bout : « F » + chemin, « ; », « f » + chemin… */
export const pack = (layers) => layers.map((layer) => layer[0] + compact(layer.slice(2))).join(';');

function file(name, comment, art) {
  const lines = Object.entries(art).map(([key, layers]) => {
    const label = /^\w+$/.test(key) ? key : `'${key}'`;
    return `  ${label}: '${pack(layers)}',`;
  });
  return [
    '// Généré par scripts/generate-medal-art.mjs : ne pas modifier à la main.',
    `/** ${comment} */`,
    `export const ${name}: Readonly<Record<string, string>> = {`,
    ...lines,
    '};\n',
  ].join('\n');
}

/** Contenu des deux fichiers générés, par nom. */
export const files = () => ({
  'badge-art.ts': file('BADGE_ART', 'Dessin de chaque badge, par identifiant.', BADGES),
  'challenge-art.ts': file('CHALLENGE_ART', 'Dessin de chaque défi, par mesure.', CHALLENGES),
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [name, content] of Object.entries(files())) {
    writeFileSync(new URL(`../apps/web/src/lib/medals/${name}`, import.meta.url), content);
    console.log(`${name} : ${content.length} octets`);
  }
}
