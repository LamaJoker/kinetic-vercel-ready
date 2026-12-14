import { describe, it, expect } from 'vitest';
import {
  elevationDeg,
  hangingAxisSign,
  romReferenceText,
  steadyAngle,
  tiltFromVerticalDeg,
  trimSamples,
  getRomTest,
  validateMobilityLibrary,
} from '@kinetic/core';

const G = 9.81;
const rad = (d: number) => (d * Math.PI) / 180;
/** Téléphone dont le bord long fait `deg` avec la verticale ; `sign` = sens de l'axe y. */
const phone = (deg: number, sign = 1, roll = 0) => ({
  x: G * Math.sin(rad(deg)) * Math.sin(rad(roll)),
  y: sign * G * Math.cos(rad(deg)),
  z: G * Math.sin(rad(deg)) * Math.cos(rad(roll)),
});

describe('inclinomètre : angles depuis la gravité', () => {
  it('tibia : angle avec la verticale, quel que soit le signe des axes (Android / iOS)', () => {
    expect(tiltFromVerticalDeg(phone(0))).toBeCloseTo(0, 5);
    expect(tiltFromVerticalDeg(phone(30))).toBeCloseTo(30, 5);
    expect(tiltFromVerticalDeg(phone(30, -1))).toBeCloseTo(30, 5);
    // Rotation du téléphone autour de son bord long : sans effet.
    expect(tiltFromVerticalDeg(phone(42, 1, 70))).toBeCloseTo(42, 5);
    expect(tiltFromVerticalDeg(phone(90))).toBeCloseTo(90, 5);
  });

  it('bras : sens relevé en position pendante, élévation de 0° à 180°', () => {
    expect(hangingAxisSign(phone(0, -1))).toBe(-1);
    expect(hangingAxisSign(phone(10, 1))).toBe(1);
    // Pas assez vertical pour servir de départ.
    expect(hangingAxisSign(phone(45, 1))).toBeNull();
    expect(elevationDeg(phone(0, -1), -1)).toBeCloseTo(0, 5);
    expect(elevationDeg(phone(90, -1), -1)).toBeCloseTo(90, 5);
    // Bras levé : l'axe y s'est retourné.
    expect(elevationDeg(phone(20, 1), -1)).toBeCloseTo(160, 5);
    expect(elevationDeg(phone(0, 1), -1)).toBeCloseTo(180, 5);
  });

  it('mouvement brusque ou valeur absente : pas de lecture', () => {
    expect(tiltFromVerticalDeg({ x: 0, y: 2 * G, z: 0 })).toBeNull();
    expect(tiltFromVerticalDeg({ x: 0, y: 0.3 * G, z: 0 })).toBeNull();
    expect(tiltFromVerticalDeg({ x: Number.NaN, y: G, z: 0 })).toBeNull();
    expect(tiltFromVerticalDeg(null)).toBeNull();
    expect(elevationDeg({ x: 0, y: 3 * G, z: 0 }, 1)).toBeNull();
    expect(hangingAxisSign(undefined)).toBeNull();
  });
});

describe('inclinomètre : valeur stable', () => {
  const series = (from: number, to: number, deg: (t: number) => number, step = 100) => {
    const out = [];
    for (let t = from; t <= to; t += step) out.push({ t, deg: deg(t) });
    return out;
  };

  it('retient la moyenne arrondie quand l’angle reste dans la tolérance assez longtemps', () => {
    const s = series(0, 1500, (t) => 30 + (t % 200 === 0 ? 0.8 : 0));
    expect(steadyAngle(s, 1500)).toBe(30);
  });

  it('rien tant que ça bouge, que la durée manque ou sous le minimum', () => {
    expect(
      steadyAngle(
        series(0, 1500, (t) => t / 100),
        1500,
      ),
    ).toBeNull();
    expect(
      steadyAngle(
        series(900, 1500, () => 30),
        1500,
      ),
    ).toBeNull();
    expect(
      steadyAngle(
        series(0, 1500, () => 3),
        1500,
        { minDeg: 5 },
      ),
    ).toBeNull();
    expect(steadyAngle([], 1500)).toBeNull();
    expect(
      steadyAngle(
        series(0, 2000, () => 150),
        2000,
        { holdMs: 2000, minDeg: 60 },
      ),
    ).toBe(150);
  });

  it('fenêtre glissante', () => {
    const s = series(0, 5000, () => 10);
    expect(trimSamples(s, 5000, 3000).every((x) => x.t >= 2000)).toBe(true);
  });
});

describe('tests en degrés : contenu et repères publiés', () => {
  it('deux tests mesurables au téléphone, sources vérifiées', () => {
    expect(validateMobilityLibrary()).toEqual([]);
    const tibia = getRomTest('fente-angle-tibia')!;
    expect(tibia.measure).toMatchObject({ kind: 'deg', sensor: 'tibia' });
    expect(tibia.sources).toEqual(expect.arrayContaining(['bennell1998', 'banwell2019']));
    const bras = getRomTest('flexion-epaule-angle')!;
    expect(bras.measure).toMatchObject({ kind: 'deg', sensor: 'bras', max: 180 });
    expect(bras.sources).toEqual(expect.arrayContaining(['gill2020', 'fleisig2022']));
  });

  it('situe une mesure par rapport à la moyenne publiée', () => {
    expect(romReferenceText('fente-angle-tibia', 34)).toBe(
      'Dans la moyenne des jeunes adultes en bonne santé (≈ 30°).',
    );
    expect(romReferenceText('fente-angle-tibia', 20)).toBe(
      '10° sous la moyenne des jeunes adultes en bonne santé (≈ 30°).',
    );
    expect(romReferenceText('fente-angle-tibia', 42)).toBe(
      '12° au-dessus de la moyenne des jeunes adultes en bonne santé (≈ 30°).',
    );
    expect(romReferenceText('flexion-epaule-angle', 140)).toBe(
      '20° sous la moyenne des adultes (≈ 160°).',
    );
    expect(romReferenceText('knee-to-wall', 10)).toBeNull();
    expect(romReferenceText('fente-angle-tibia', Number.NaN)).toBeNull();
  });
});
