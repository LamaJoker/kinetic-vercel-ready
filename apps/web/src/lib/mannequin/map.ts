/**
 * Carte des muscles sur le mannequin (components/body-figure.ts) : de face et de dos, côte à côte.
 * Une image fixe, sans rien qui tourne : redessinée seulement quand quelque chose change.
 */
import type { MuscleRegion } from '@kinetic/core';
import type { BodyView } from '../../components/muscle-map-svg';
import type { Move } from './move';
import { linear, loadBody, mix, readColor, sharedStage } from './player';
import type { Scene, Stage } from './stage';

/** Zone de la carte de chaque muscle du corps, par son numéro (MUSCLES, sculpt.mjs). */
export const ZONES: readonly (MuscleRegion | null)[] = [
  ...([null, 'chest', 'shoulders', 'shoulders', 'rear_delts', 'traps', 'upper_back'] as const),
  ...(['lats', 'lower_back', 'core', 'core', 'biceps', 'triceps', 'forearms', 'glutes'] as const),
  ...(['glutes', 'adductors', 'quads', 'hamstrings', 'calves', null, 'quads'] as const),
];

/** Debout, bras un peu écartés : aucun muscle ne se cache derrière un autre. */
export const STANDING: Move = {
  k: [{ p: [0, 0, 0], a: [0, 14, 4, 12, 60, 0], l: [0, 5, 0, 4, 80, 14] }],
  w: [[], []],
};
/** De face, puis de dos ; l'œil un peu au-dessus de l'horizon. */
const YAWS = [0, 180];
const PITCH = 4;
/** Points de l'image dessinée, au plus : au-delà, de la mémoire pour rien. */
const SHARPEST = 900;

/** `use` : la carte 3D et le mannequin debout, `groups` étant les muscles de chaque couleur. */
async function standing<T>(groups: number[][], use: (stage: Stage, scene: Scene) => T): Promise<T> {
  const stage = sharedStage(await loadBody());
  const scene = stage.scene(STANDING, [], groups);
  // Cadre symétrique : la même taille de face et de dos.
  scene.cloud.push(...scene.cloud.map(([x, y, z]) => [x, y, -z] as const));
  try {
    return use(stage, scene);
  } finally {
    stage.free(scene);
  }
}

/** Dessine les deux vues dans `canvas`. Échoue si la 3D est impossible. */
export function drawMap(canvas: HTMLCanvasElement, { tones, selected }: BodyView): Promise<void> {
  const muscles = (keep: (zone: MuscleRegion) => boolean) =>
    ZONES.flatMap((zone, i) => (zone && keep(zone) ? [i] : []));
  const groups = [1, 2, 3, 4].map((t) => muscles((z) => z !== selected && tones[z] === t));
  return standing([...groups, muscles((z) => z === selected)], (stage, scene) => {
    const [w, h] = [canvas.clientWidth, canvas.clientHeight].map((v) =>
      Math.round(v * Math.min(devicePixelRatio, 3)),
    ) as [number, number];
    if (!w || !h) return;
    const color = (name: string) => linear(readColor(canvas, name));
    const body = color('--k-mm-body');
    const all = ['--k-mm-low', '--k-success', '--k-warning', '--k-hot'].map(color);
    // Zone touchée : elle seule garde sa couleur, les autres s'effacent.
    const own = selected && tones[selected];
    const palette = {
      colors: [body, body, body, body] as [typeof body, typeof body, typeof body, typeof body],
      tones: [
        ...all.map((c) => (selected ? mix(body, c, 0.3) : c)),
        own ? all[own - 1]! : color('--tx2-rgb'),
      ],
      shadow: 0,
    };
    // Dessiné deux fois plus grand, puis réduit : des contours lisses.
    const px = Math.min(h * 2, SHARPEST);
    const cut = (px * w) / h / 2;
    [canvas.width, canvas.height] = [w, h];
    const pen = canvas.getContext('2d')!;
    YAWS.forEach((yaw, i) => {
      stage.draw(scene, 0, yaw, PITCH, px, palette);
      const at = (w * i) / 2;
      pen.drawImage(stage.canvas, (px - cut) / 2, 0, cut, px, at, 0, w / 2, h);
    });
  });
}

/** Zone au point (x, y) de l'écran ; null : à côté du corps. */
export function zoneAt(canvas: HTMLElement, x: number, y: number): Promise<MuscleRegion | null> {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  const back = x - left > width / 2;
  const at = [
    (x - left - width * (back ? 0.75 : 0.25)) / (height / 2),
    1 - (y - top) / (height / 2),
  ] as const;
  return standing([], (stage, scene) => {
    const known = (muscle: number) => ZONES[muscle] !== null;
    return ZONES[stage.muscleAt(scene, back ? 180 : 0, PITCH, at, known)] ?? null;
  });
}
