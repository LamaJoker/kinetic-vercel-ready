import { afterEach, describe, expect, it, vi } from 'vitest';
import { frDate, frNumber } from '@kinetic/core';

const TZ = process.env.TZ;
afterEach(() => {
  vi.restoreAllMocks();
  if (TZ === undefined) delete process.env.TZ;
  else process.env.TZ = TZ;
});

describe('frNumber / frDate : même texte que les méthodes natives', () => {
  it('nombres', () => {
    for (const n of [0, -0.5, 1.25, 12400.6, 1e6, NaN, Infinity])
      for (const o of [
        undefined,
        { maximumFractionDigits: 0 },
        { maximumFractionDigits: 1 },
        { minimumFractionDigits: 1, maximumFractionDigits: 1 },
      ])
        expect(frNumber(n, o)).toBe(n.toLocaleString('fr-FR', o));
  });

  it('dates, y compris invalides', () => {
    for (const d of [new Date(2026, 0, 1, 0, 30), new Date(2025, 6, 14, 23, 59), new Date(NaN)])
      for (const o of [
        undefined,
        { day: 'numeric', month: 'short' },
        { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
      ] as const)
        expect(frDate(d, o)).toBe(d.toLocaleDateString('fr-FR', o));
  });

  it('changement de fuseau app ouverte : la date suit', () => {
    const d = new Date('2026-03-10T23:30:00Z');
    const o = { day: 'numeric', month: 'short' } as const;
    process.env.TZ = 'UTC';
    expect(frDate(d, o)).toBe('10 mars');
    process.env.TZ = 'Asia/Tokyo';
    expect(frDate(d, o)).toBe('11 mars');
  });

  it('un seul formateur pour une longue liste', () => {
    const spy = vi.spyOn(Intl, 'DateTimeFormat');
    const o = { day: '2-digit', month: 'long', year: '2-digit' } as const;
    for (let i = 1; i <= 28; i++) frDate(new Date(2026, 0, i), o);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
