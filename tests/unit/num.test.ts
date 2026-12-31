import { describe, it, expect } from 'vitest';
import { num } from '../../apps/web/src/lib/num.js';

describe('$num', () => {
  it('arrondit, borne et calcule des pourcentages sûrs', () => {
    expect(num.round(2.345, 1)).toBe(2.3);
    expect(num.round(Number.NaN)).toBe(0);
    expect(num.min(100, 140)).toBe(100);
    expect(num.abs(-2.4)).toBe(2.4);
    expect(num.pct(3, 8)).toBe(38);
    expect(num.pct(12, 8)).toBe(100);
    expect(num.pct(1, 0)).toBe(0);
  });

  it('milliers séparés, comme partout ailleurs dans l’app', () => {
    expect(num.fr(2350).replace(/\s/g, ' ')).toBe('2 350');
    expect(num.fr(950)).toBe('950');
    expect(num.fr(0)).toBe('0');
  });

  it('un nombre géant rétrécit avec sa longueur : la virgule et « : » comptent pour un demi-chiffre', () => {
    expect(num.fit(105)).toBe('--n:3');
    expect(num.fit(102.5)).toBe('--n:4.5');
    expect(num.fit(101.25)).toBe('--n:5.5');
    expect(num.fit('12:30')).toBe('--n:4.5');
    // Jamais zéro : la taille est une division par ce nombre.
    expect(num.fit('')).toBe('--n:1');
  });
});
