/** Lecture de body.bin (écrit par scripts/mannequin/body.mjs, qui décrit le format). */
import type { Skeleton, Vec } from './pose';

/** Un maillage prêt pour la carte graphique. */
export interface Mesh {
  /** Position et normale : 6 nombres par point. */
  shape: Float32Array;
  /** Trois numéros d'os et la lumière du creux, puis les trois parts et le matériau : 8 octets. */
  skin: Uint8Array;
  index: Uint16Array;
  /** Deux muscles les plus proches et l'écart entre eux. */
  muscles: { a: number; b: number; gap: number }[];
}

export interface Body {
  skeleton: Skeleton;
  half: Mesh;
  fist: Mesh;
  flat: Mesh;
}

export function readBody(buffer: ArrayBuffer): Body {
  const view = new DataView(buffer);
  let at = 0;
  const u8 = () => view.getUint8(at++);
  const u16 = () => view.getUint16((at += 2) - 2, true);
  const cm = () => view.getInt16((at += 2) - 2, true) / 100;
  const vec = (): Vec => [cm(), cm(), cm()];
  const skeleton: Skeleton = {
    ...{ hip: cm(), thigh: cm(), shank: cm(), ankle: cm(), ball: cm(), ballY: cm() },
    ...{ waist: vec(), chest: vec(), neck: vec(), head: vec(), clavicle: vec(), shoulder: vec() },
    ...{ upperArm: cm(), forearm: cm(), grip: cm() },
  };
  const mesh = (): Mesh => {
    const points = u16();
    const triangles = u16();
    const min = vec();
    const size = vec();
    const shape = new Float32Array(points * 6);
    const skin = new Uint8Array(points * 8);
    const muscles: Mesh['muscles'] = [];
    for (let i = 0; i < points; i++) {
      const q = view.getUint32((at += 4) - 4, true);
      const x = (u8() / 254) * 2 - 1;
      const y = (u8() / 254) * 2 - 1;
      const z = 1 - Math.abs(x) - Math.abs(y);
      const fold = Math.max(0, -z);
      const n = [x < 0 ? x + fold : x - fold, y < 0 ? y + fold : y - fold, z];
      const l = Math.hypot(...n);
      const p = [(q & 1023) / 1023, ((q >>> 10) & 4095) / 4095, (q >>> 22) / 1023];
      shape.set(
        [
          ...p.map((v, k) => min[k as 0 | 1 | 2] + v * size[k as 0 | 1 | 2]),
          ...n.map((v) => v / l),
        ],
        i * 6,
      );
      const w = u8() | (u16() << 8);
      const a = ((w >>> 12) & 63) / 63;
      const b = (w >>> 18) / 63;
      const m = u16();
      muscles.push({ a: m & 31, b: (m >>> 5) & 31, gap: (m >>> 10) / 25 });
      const parts = [a, b, Math.max(0, 1 - a - b)].map((v) => Math.round(v * 255));
      skin.set([w & 15, (w >>> 4) & 15, (w >>> 8) & 15, u8(), ...parts, 0], i * 8);
    }
    const index = new Uint16Array(triangles * 3);
    let high = 0;
    for (let i = 0; i < index.length; i++) {
      let d = u8();
      if (d === 255) d = u16();
      index[i] = high - d;
      if (!d) high++;
    }
    return { shape, skin, index, muscles };
  };
  return { skeleton, half: mesh(), fist: mesh(), flat: mesh() };
}
