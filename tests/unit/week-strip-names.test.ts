/**
 * Planning de la semaine : sous chaque rond, un nom court qui garde ce qui distingue la séance
 * (sa lettre, son mouvement) au lieu d'être coupé (« Haut … », « Lundi … »).
 */
import { describe, expect, it, vi } from 'vitest';
import { PRESET_SPLITS, PROGRAMS_CATALOG, catalogPlanSessions, planWeek } from '@kinetic/core';

vi.mock('../../apps/web/src/deps', () => ({ getDeps: vi.fn() }));
vi.mock('../../apps/web/src/lib/haptics', () => ({ hapticLight: vi.fn(), hapticSuccess: vi.fn() }));

const { shortName, weekPlan } = await import('../../apps/web/src/components/week-plan.js');

const splits = (['ppl', 'upper_lower', 'full_body', 'bro_split'] as const).map((type) =>
  PRESET_SPLITS[type].schedule.flatMap((d) => (d.restDay ? [] : [d.focus])),
);

describe('noms de la semaine', () => {
  it('découpages : la lettre reste visible', () => {
    expect(splits.map((names) => names.map(shortName))).toEqual([
      // Un mot long prend toute la place d'un jour : sa lettre passe dessous.
      ['Poussée\nA', 'Tirage\nA', 'Jambes\nA', 'Poussée\nB', 'Tirage\nB', 'Jambes\nB'],
      ['Haut A', 'Bas A', 'Haut B', 'Bas B'],
      ['Tout A', 'Tout B', 'Tout C'],
      ['Pecs', 'Dos', 'Épaules', 'Bras', 'Jambes'],
    ]);
  });

  it('programmes publiés : un mot, celui qui distingue la séance', () => {
    expect(
      Object.fromEntries(
        PROGRAMS_CATALOG.map((p) => [
          p.id,
          catalogPlanSessions(p.weeks[0]!).map((s) => shortName(s.name)),
        ]),
      ),
    ).toEqual({
      '531-bbb': ['Militaire', 'Terre', 'Couché', 'Squat'],
      'starting-strength': ['A', 'B', 'A'],
      gzclp: ['Squat', 'Militaire', 'Couché', 'Terre'],
      'madcow-5x5': ['Lourd', 'Léger', 'Record'],
      'nsuns-531-lp': ['Volume', 'Squat', 'Couché', 'Terre'],
    });
  });

  it('dans le rond, la première lettre de ce mot : quatre mouvements, quatre lettres', async () => {
    const page = weekPlan();
    const [bbb] = PROGRAMS_CATALOG;
    page.view = {
      plan: planWeek(catalogPlanSessions(bbb!.weeks[0]!), [], 0),
    } as unknown as NonNullable<typeof page.view>;
    expect(page.cells.map((c) => c.mark)).toEqual(['M', 'T', '·', 'C', 'S', '·', '·']);
  });

  it('modèle à soi : le nom choisi', () => {
    expect(shortName('Mardi gras')).toBe('Mardi gras');
    expect(shortName('Body pump')).toBe('Body pump');
    expect(shortName('Poussée lourde A')).toBe('Poussée lourde A');
  });
});
