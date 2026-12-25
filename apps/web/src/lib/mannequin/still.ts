/**
 * Petite image d'un exercice (components/thumb.ts) : le mannequin à l'instant le plus parlant du
 * mouvement, cadré au plus près. Exercice créé par l'utilisateur : le corps debout, coupé au
 * bassin, ses muscles en couleur.
 */
import { MUSCLE_REGIONS, regionWeights } from '@kinetic/core';
import { STANDING, ZONES } from './map';
import type { Move } from './move';
import { loadFigures, readPalette, sharedStage } from './player';

/**
 * Vu du côté du muscle principal, un peu de trois quarts, et cadré sur la moitié du corps où il
 * est : les hauteurs partent du bassin. Cardio, corps entier : tout le corps.
 */
function standing(muscles: readonly string[]) {
  const weights = regionWeights(muscles);
  const worked = (part: number) =>
    ZONES.flatMap((zone, i) => (zone && weights.get(zone) === part ? [i] : []));
  const main = MUSCLE_REGIONS.find((r) => weights.get(r.key) === 1);
  const legs = /quads|adductors|calves|glutes|hamstrings/.test(main?.key ?? '');
  const move: Move = {
    ...STANDING,
    w: [worked(1), worked(0.5)],
    v: main?.views.includes('back') ? 205 : 25,
  };
  return { move, framed: (y: number) => !main || (legs ? y < 10 : y > -10) };
}

/**
 * Dessine `id` dans `canvas`, ou les muscles d'un exercice sans mouvement ; faux : ni l'un ni
 * l'autre. Échoue si la 3D est impossible.
 */
export async function drawStill(
  canvas: HTMLCanvasElement,
  id: string,
  musclesOf: (id: string) => Promise<readonly string[] | undefined>,
): Promise<boolean> {
  const { body, pieces, moves } = await loadFigures();
  const muscles = moves[id] ? undefined : await musclesOf(id);
  const own = muscles && standing(muscles);
  const move = moves[id] ?? own?.move;
  const px = Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 3));
  if (!move || !px) return false;
  const stage = sharedStage(body);
  const scene = stage.scene(move, pieces, undefined, true);
  if (own) scene.cloud = scene.cloud.filter(([, y]) => own.framed(y));
  // Dessinée deux fois plus grande, puis réduite : des contours lisses.
  const [from, palette] = [px * 2, { ...readPalette(canvas), shadow: 0 }];
  stage.draw(scene, scene.still, scene.yaw, scene.pitch, from, palette);
  stage.free(scene);
  canvas.width = canvas.height = px;
  const pen = canvas.getContext('2d')!;
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(stage.canvas, 0, 0, from, from, 0, 0, px, px);
  return true;
}
