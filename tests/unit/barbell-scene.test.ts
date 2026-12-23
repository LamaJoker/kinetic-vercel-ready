/** Bilan en histoire : barre chargée et athlète (tracés calculés, mouvement continu). */
import { describe, expect, it } from 'vitest';
import {
  barbellSvg,
  frame,
  joint,
  LIFT_S,
  lifterSvg,
  LOCKOUT_S,
  poseAt,
  type Tone,
} from '../../apps/web/src/pages/bilan/barbell-scene';

const TONES: Tone[] = ['violet', 'teal', 'coral'];
const count = (s: string, re: RegExp): number => (s.match(re) ?? []).length;

describe('barre', () => {
  it('un disque de chaque côté par statistique, seul le dernier arrive', () => {
    expect(count(barbellSvg([], true), /ks-plate/g)).toBe(0);
    expect(count(barbellSvg(TONES, true), /ks-plate/g)).toBe(6);
    expect(count(barbellSvg(TONES, true), /k-recap-coral ks-plate is-new/g)).toBe(2);
    expect(count(barbellSvg(TONES, true), /is-new/g)).toBe(2);
    expect(barbellSvg(TONES, false)).not.toContain('is-new');
  });
  it('dix disques, le maximum, tiennent sur le manchon', () => {
    const ten = Array.from({ length: 10 }, (): Tone => 'amber');
    const xs = [...lifterSvg(ten, poseAt(0)).matchAll(/<rect x="([\d.]+)" y="-8" width="6"/g)];
    expect(xs.length).toBe(2); // collier de serrage, des deux côtés
    expect(Number(xs[0]![1]) + 6).toBeLessThanOrEqual(194);
  });
});

describe('athlète', () => {
  it('la barre part du sol et finit bras tendus au-dessus de la tête, avec le sourire', () => {
    expect(poseAt(0).bar).toBe(40); // rayon du plus grand disque
    const end = poseAt(LIFT_S);
    expect(end).toMatchObject({ bend: 0, joy: 1 });
    expect(end.bar).toBeGreaterThan(end.sh + 60);
    expect(poseAt(99)).toEqual(end);
    expect(LOCKOUT_S).toBeLessThan(LIFT_S);
  });
  it('mouvement continu, tracés toujours valides, membres jamais étirés', () => {
    for (let t = 0; t <= LIFT_S; t += 1 / 60) {
      const p = poseAt(t);
      const q = poseAt(t + 1 / 60);
      for (const k of ['hip', 'sh', 'bar'] as const)
        expect(Math.abs(q[k] - p[k]), `${k} à ${t}`).toBeLessThan(8);
      for (const [k, d] of Object.entries(frame(p))) expect(d, k).not.toMatch(/NaN|Infinity|--/);
      // Épaule → main et bassin → pied : jamais plus loin que deux segments.
      expect(Math.hypot(29, p.bar - p.sh + 4), `bras à ${t}`).toBeLessThanOrEqual(82.5);
      expect(Math.hypot(16, p.hip - 9), `jambe à ${t}`).toBeLessThanOrEqual(102);
    }
  });
  it('articulation à égale distance des deux bouts, du côté demandé', () => {
    const [x, y] = joint([0, 0], [0, -60], 50, 1);
    expect([x, y]).toEqual([40, -30]);
    expect(joint([0, 0], [0, -60], 50, -1)[0]).toBe(-40);
  });
});
