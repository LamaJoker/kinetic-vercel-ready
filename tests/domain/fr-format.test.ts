import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { frDate, frNumber, frShortDate } from '@kinetic/core';

const TZ = process.env.TZ;
afterEach(() => {
  vi.restoreAllMocks();
  if (TZ === undefined) delete process.env.TZ;
  else process.env.TZ = TZ;
});

/** Fichiers source qui finissent par `ext`, avec leur texte. */
function* sources(dirs: string[], ext: string): Generator<[string, string]> {
  const root = resolve(__dirname, '../..');
  for (const dir of dirs)
    for (const f of readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' }))
      if (f.endsWith(ext)) yield [f, readFileSync(join(root, dir, f), 'utf8')];
}

describe('frNumber / frDate : même texte que les méthodes natives, « 1er » compris', () => {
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
    for (const d of [new Date(2026, 0, 11, 0, 30), new Date(2025, 6, 21, 23, 59), new Date(NaN)])
      for (const o of [
        undefined,
        { day: 'numeric', month: 'short' },
        { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
      ] as const)
        expect(frDate(d, o)).toBe(d.toLocaleDateString('fr-FR', o));
  });

  it('premier du mois : « 1er », seul ou avec le jour de la semaine et l’année', () => {
    const d = new Date(2027, 0, 1, 12);
    const day = 'numeric';
    expect(frDate(d, { weekday: 'long', day, month: 'long' })).toBe('vendredi 1er janvier');
    expect(frDate(d, { weekday: 'short', day, month: 'short' })).toBe('ven. 1er janv.');
    expect(frDate(d, { day, month: 'long', year: 'numeric' })).toBe('1er janvier 2027');
    expect(frDate(d, { weekday: 'short', day })).toBe('ven. 1er');
    expect(frDate(d, { day })).toBe('1er');
    // Rien d'autre ne change : ni le mois seul, ni la date en chiffres, ni les 11, 21 et 31.
    expect(frDate(d, { month: 'long', year: 'numeric' })).toBe('janvier 2027');
    expect(frDate(d)).toBe('01/01/2027');
    for (const n of [11, 21, 31]) expect(frShortDate(new Date(2027, 0, n, 12))).toBe(`${n} janv.`);
  });

  it('date courte : l’année seulement si elle diffère de celle d’aujourd’hui', () => {
    const now = new Date(2027, 0, 2, 12);
    expect(frShortDate(new Date(2027, 0, 1, 12), now)).toBe('1er janv.');
    expect(frShortDate(new Date(2026, 11, 1, 12), now)).toBe('1er déc. 2026');
    expect(frShortDate(new Date(2026, 11, 1, 12))).toBe('1er déc.');
    expect(frShortDate(new Date(NaN), now)).toBe('Invalid Date');
  });

  it('toute l’app passe par frDate : ni appel direct, ni liste de mois recopiée', () => {
    const found: string[] = [];
    const dirs = ['apps/web/src', 'packages/core/src', 'packages/adapter-web/src'];
    for (const [f, code] of sources(dirs, '.ts'))
      if (
        !f.endsWith('fr-format.domain.ts') &&
        /toLocaleDateString\(|Intl\.DateTimeFormat\(|'f[ée]vr?(\.|ier)'/.test(code)
      )
        found.push(f);
    expect(found).toEqual([]);
  });

  it('toute l’app écrit les calories avec leurs milliers : « 1 046 kcal », jamais « 1046 kcal »', () => {
    const texts: string[] = [];
    // « ${…} kcal » : la valeur passe par un des formateurs ci-dessous.
    for (const [f, code] of sources(['apps/web/src', 'packages/core/src'], '.ts'))
      for (const [, value = ''] of code.matchAll(/\$\{([^{}]*)\}(?: |\\u00a0)kcal/g))
        texts.push(/^(frNumber|formatKcal|int|fmt)\(/.test(value) ? 'ok' : `${f} : ${value}`);
    // Gabarits : `$num.fr(…)`, ou un texte déjà écrit par la page (« kcalText »).
    for (const [f, html] of sources(['apps/web/src'], '.html'))
      for (const [, value = ''] of html.matchAll(
        /(?:x-text|:aria-label|:title)="([^"]*kcal[^"]*)"/gi,
      ))
        texts.push(/\$num\.fr\(|kcalText|^sessionKcal\(/i.test(value) ? 'ok' : `${f} : ${value}`);
    expect(texts.length).toBeGreaterThan(40);
    expect(texts.filter((t) => t !== 'ok')).toEqual([]);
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
