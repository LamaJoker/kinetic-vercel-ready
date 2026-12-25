/**
 * Planning de la semaine : sous chaque rond, un nom court qui garde ce qui distingue la séance
 * (sa lettre, son mouvement) au lieu d'être coupé (« Haut … », « Lundi … »).
 */
import { describe, expect, it, vi } from 'vitest';
import { PRESET_SPLITS, PROGRAMS_CATALOG, catalogPlanSessions } from '@kinetic/core';

vi.mock('../../apps/web/src/deps', () => ({ getDeps: vi.fn() }));
vi.mock('../../apps/web/src/lib/haptics', () => ({ hapticLight: vi.fn(), hapticSuccess: vi.fn() }));

const { shortName } = await import('../../apps/web/src/components/week-plan.js');

const splits = (['ppl', 'upper_lower', 'full_body', 'bro_split'] as const).map((type) =>
  PRESET_SPLITS[type].schedule.flatMap((d) => (d.restDay ? [] : [d.focus])),
);

describe('noms de la semaine', () => {
  it('découpages : la lettre reste visible', () => {
    expect(splits.map((names) => names.map(shortName))).toEqual([
      ['Push A', 'Pull A', 'Jambes A', 'Push B', 'Pull B', 'Jambes B'],
      ['Haut A', 'Bas A', 'Haut B', 'Bas B'],
      ['Full A', 'Full B', 'Full C'],
      ['Pecs', 'Dos', 'Épaules', 'Bras', 'Jambes'],
    ]);
  });

  it('catalogue : le mouvement, pas le jour déjà écrit au-dessus', () => {
    const names = PROGRAMS_CATALOG.flatMap((p) => catalogPlanSessions(p.weeks[0]!));
    for (const { name } of names) {
      expect(shortName(name), name).not.toMatch(/^(Lun|Mar|Mer|Jeu|Ven|Sam|Dim)|Day$/);
      expect(shortName(name), name).not.toBe('');
    }
  });

  it('modèle à soi : le nom choisi', () => {
    expect(shortName('Mardi gras')).toBe('Mardi gras');
    expect(shortName('Body pump')).toBe('Body pump');
  });
});
