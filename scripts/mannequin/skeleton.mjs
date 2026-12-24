/**
 * Squelette du mannequin (1,80 m), en centimètres : x vers sa gauche, y vers le haut, z devant
 * lui. Un seul côté est décrit, l'autre est son reflet. Écrit en tête de body.bin : l'app n'en
 * garde pas de copie.
 */
import { V } from './sdf.mjs';

export const SKELETON = {
  /** Hanche : écart au milieu du bassin (x). Le bassin est à mi-hauteur entre les deux hanches. */
  hip: 9,
  thigh: 42.5,
  shank: 41.5,
  /** Cheville : hauteur au-dessus du sol, pied à plat. */
  ankle: 8.5,
  /** Appui des orteils : devant la cheville, et hauteur de l'articulation. */
  ball: 13,
  ballY: 2.6,
  /** Colonne : bassin → taille → thorax → cou → tête, dans le repère de chaque étage. */
  waist: [0, 12, -1.5],
  chest: [0, 13, 0],
  neck: [0, 31, -1],
  head: [0, 9, 1.5],
  /** Clavicule, puis épaule, dans le repère du thorax. */
  clavicle: [3, 27.5, 1],
  shoulder: [18.8, 27.5, -1.5],
  upperArm: 29,
  forearm: 26,
  /** Du poignet au creux de la main fermée. */
  grip: 8,
};

/** Pose de la sculpture : bras écartés, jambes entrouvertes. */
export const REST = { hipY: SKELETON.thigh + SKELETON.shank, arm: 45, leg: 8 };

const rad = (d) => (d * Math.PI) / 180;

/** Articulations de la pose de sculpture (côté gauche) et axes des membres. */
export function restJoints(S = SKELETON) {
  const c = Math.cos(rad(REST.leg));
  const legDir = [Math.sin(rad(REST.leg)), -c, 0];
  const P = [0, REST.hipY * c + S.ankle, 0];
  const waist = V.add(P, S.waist);
  const chest = V.add(waist, S.chest);
  const neck = V.add(chest, S.neck);
  const head = V.add(neck, S.head);
  const armDir = [Math.sin(rad(REST.arm)), -Math.cos(rad(REST.arm)), 0];
  const shoulder = V.add(chest, S.shoulder);
  const elbow = V.add(shoulder, armDir, S.upperArm);
  const hip = V.add(P, [S.hip, 0, 0]);
  const knee = V.add(hip, legDir, S.thigh);
  return {
    pelvis: P,
    ...{ waist, chest, neck, head },
    ...{ clavicle: V.add(chest, S.clavicle), shoulder, elbow },
    wrist: V.add(elbow, armDir, S.forearm),
    ...{ hip, knee, ankle: V.add(knee, legDir, S.shank) },
    ...{ armDir, legDir },
  };
}
