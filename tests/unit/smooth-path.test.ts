/**
 * Tracé lissé partagé (courbe de poids, historique nutrition × poids).
 */
import { describe, it, expect } from 'vitest';
import { smoothPath } from '../../apps/web/src/lib/smooth-path';
import { smoothPath as fromBodyweight } from '../../apps/web/src/pages/bodyweight.page';

describe('smoothPath (lib partagée)', () => {
  it('est la même fonction que celle de la page Poids', () => {
    expect(fromBodyweight).toBe(smoothPath);
  });

  it('palier plat : tangentes nulles, la courbe reste à plat sans dépasser', () => {
    const d = smoothPath([
      [0, 10],
      [10, 10],
      [20, 20],
    ]);
    expect(d.startsWith('M0.0 10.0 C3.3 10.0 6.7 10.0 10.0 10.0')).toBe(true);
  });

  it('deux points à la même abscisse : segment droit', () => {
    const d = smoothPath([
      [0, 10],
      [10, 12],
      [10, 14],
      [20, 16],
    ]);
    expect(d).toContain(' L10.0 14.0');
  });

  it('montée brusque : tangentes limitées (Fritsch–Carlson), pas de dépassement', () => {
    const d = smoothPath([
      [0, 0],
      [1, 1],
      [2, 10],
    ]);
    const ys = [...d.matchAll(/C[\d.]+ ([\d.-]+) [\d.]+ ([\d.-]+)/g)].flatMap((m) => [
      Number(m[1]),
      Number(m[2]),
    ]);
    // Les points de contrôle du premier segment restent entre 0 et 1.
    expect(ys[0]).toBeGreaterThanOrEqual(0);
    expect(ys[1]).toBeLessThanOrEqual(1);
  });
});
