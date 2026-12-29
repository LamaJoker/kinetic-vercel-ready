import { describe, it, expect } from 'vitest';
import {
  parseTextSizePref,
  textBaseCss,
  textBasePx,
  TEXT_SIZE_LABELS,
  TEXT_SIZE_PREFS,
  TEXT_BASE_MAX_PX,
  TEXT_BASE_MIN_PX,
} from '@kinetic/core';

describe('parseTextSizePref', () => {
  it('accepte les quatre réglages', () => {
    for (const p of TEXT_SIZE_PREFS) expect(parseTextSizePref(p)).toBe(p);
  });
  it('revient à « Système » pour une valeur inconnue', () => {
    expect(parseTextSizePref(null)).toBe('system');
    expect(parseTextSizePref('huge')).toBe('system');
    expect(parseTextSizePref(18)).toBe('system');
  });
  it('a un libellé français pour chaque réglage', () => {
    expect(TEXT_SIZE_LABELS).toEqual({
      system: 'Système',
      normal: 'Normal',
      large: 'Grand',
      xlarge: 'Très grand',
    });
  });
});

describe('textBasePx', () => {
  it('fixe la base pour Normal / Grand / Très grand, quel que soit le téléphone', () => {
    expect(textBasePx('normal', 2, 411)).toBe(16);
    expect(textBasePx('large', null, 411)).toBe(18);
    expect(textBasePx('xlarge', 0.85, 411)).toBe(20);
  });
  it('Système, téléphone inconnu (navigateur) : laisse la taille du navigateur', () => {
    expect(textBasePx('system', null, 390)).toBeNull();
    expect(textBasePx('system', Number.NaN, 390)).toBeNull();
    expect(textBasePx('system', 0, 390)).toBeNull();
  });
  it('Système : suit la taille du téléphone, au quart de pixel', () => {
    expect(textBasePx('system', 1, 411)).toBe(16);
    expect(textBasePx('system', 1.15, 411)).toBe(18.5); // Android, « Grande »
    expect(textBasePx('system', 1.2999999523162842, 411)).toBe(20.75); // Android 11 à 13, au plus
    expect(textBasePx('system', 19 / 17, 390)).toBe(18); // iPhone, un cran au-dessus
    expect(textBasePx('system', 14 / 17, 390)).toBe(TEXT_BASE_MIN_PX); // iPhone, au plus petit
  });
  it('au plus grand : 125 % sur 320 px, 160 % sur 411 px, jamais plus de 200 %', () => {
    const largest = (screen: number) => textBasePx('system', 53 / 17, screen);
    expect(largest(320)).toBe(TEXT_BASE_MAX_PX);
    expect(largest(280)).toBe(TEXT_BASE_MAX_PX);
    expect(largest(360)).toBe(22.5);
    expect(largest(390)).toBe(24.25);
    expect(largest(411)).toBe(25.5);
    expect(largest(800)).toBe(32);
    // Même disposition que sur 320 px : jamais moins de 16 fois la base en largeur.
    for (let screen = 320; screen <= 480; screen++)
      expect(screen / largest(screen)!, `${screen} px`).toBeGreaterThanOrEqual(16);
  });
});

describe('textBaseCss', () => {
  it('exprime la base en pourcentage (compose avec le zoom du navigateur)', () => {
    expect(textBaseCss(16)).toBe('100%');
    expect(textBaseCss(20)).toBe('125%');
    expect(textBaseCss(18)).toBe('112.5%');
  });
  it('au-delà de 125 % : bornée aussi par la largeur de la fenêtre (écran partagé)', () => {
    expect(textBaseCss(25.5)).toBe('min(159.38%, max(125%, 6.25vw))');
  });
  it('chaîne vide = pas de surcharge', () => {
    expect(textBaseCss(null)).toBe('');
  });
});
