import { describe, it, expect } from 'vitest';

import {
  readDecimal,
  stepWeight,
  stepReps,
  stepRpe,
  weightStep,
} from '../../apps/web/src/lib/stepper-values.js';

describe('readDecimal : saisie française', () => {
  it('accepte la virgule et le point', () => {
    expect(readDecimal('82,5')).toBe(82.5);
    expect(readDecimal('82.5')).toBe(82.5);
    expect(readDecimal(' 7,5 ')).toBe(7.5);
    expect(readDecimal(60)).toBe(60);
  });
  it('vide → valeur de repli ; illisible → NaN', () => {
    expect(readDecimal('')).toBeNaN();
    expect(readDecimal('', 0)).toBe(0);
    expect(readDecimal(null, 3)).toBe(3);
    expect(readDecimal(undefined)).toBeNaN();
    expect(readDecimal('abc')).toBeNaN();
    expect(readDecimal('8,5,1')).toBeNaN();
  });
});

describe('stepWeight (bumpWeight)', () => {
  it('part de la valeur saisie avec virgule, pas de 0', () => {
    expect(stepWeight('82,5', 1, 2.5)).toBe(85);
    expect(stepWeight('82,5', -1, 2.5)).toBe(80);
  });
  it('champ vide ou illisible : part de 0', () => {
    expect(stepWeight('', 1, 2.5)).toBe(2.5);
    expect(stepWeight('x', 1)).toBe(2.5);
    expect(stepWeight(Number.NaN, 1, 2)).toBe(2);
  });
  it('jamais négative', () => {
    expect(stepWeight(1, -1, 2.5)).toBe(0);
    expect(stepWeight(0, -1)).toBe(0);
  });
  it('pas de l’exercice ; pas absent, nul ou illisible → 2,5 kg', () => {
    expect(stepWeight(40, 1, 5)).toBe(45);
    expect(stepWeight(40, 1, 0)).toBe(42.5);
    expect(stepWeight(40, 1, undefined)).toBe(42.5);
    expect(stepWeight(40, 1, '1,25')).toBe(41.25);
    expect(weightStep(-2)).toBe(2.5);
  });
  it('arrondi au quart de kilo', () => {
    expect(stepWeight(40.1, 1, 2.5)).toBe(42.5);
  });
});

describe('stepReps (bumpReps)', () => {
  it('entier, minimum 1', () => {
    expect(stepReps(10, 1)).toBe(11);
    expect(stepReps('8', -1)).toBe(7);
    expect(stepReps(1, -1)).toBe(1);
    expect(stepReps('', 1)).toBe(1);
  });
});

describe('stepRpe (bumpRpe)', () => {
  it('demi-points, virgule acceptée', () => {
    expect(stepRpe(8, 0.5)).toBe(8.5);
    expect(stepRpe('7,5', 0.5)).toBe(8);
    expect(stepRpe('7,5', -0.5)).toBe(7);
  });
  it('champ vide ou illisible : part de 8', () => {
    expect(stepRpe('', 0.5)).toBe(8.5);
    expect(stepRpe('', -0.5)).toBe(7.5);
    expect(stepRpe(Number.NaN, 0.5)).toBe(8.5);
  });
  it('borné à 6–10', () => {
    expect(stepRpe(10, 0.5)).toBe(10);
    expect(stepRpe(6, -0.5)).toBe(6);
    expect(stepRpe(12, -0.5)).toBe(10);
    expect(stepRpe(3, 0.5)).toBe(6);
  });
});
