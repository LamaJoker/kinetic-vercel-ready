/**
 * Nutrition — jours « impossibles à noter » (repas à l'extérieur…) : hors moyennes,
 * maintenance et coach ; et recherche dans la base d'aliments.
 */
import { describe, expect, it } from 'vitest';
import {
  dayIntake,
  estimateMaintenance,
  foodSearchText,
  kcalBuckets,
  markUnloggable,
  nutritionRange,
  sanitizeUnloggableDays,
  searchFoodDb,
  summarizeIntakes,
  unloggableDates,
  unloggableInRange,
  withUnloggable,
  type DayIntake,
} from '../../packages/core/src/index';

const food = (kcal: number) => ({
  name: 'Repas',
  kcalPer100: kcal,
  proteinPer100: 10,
  carbsPer100: 10,
  fatPer100: 5,
});
const log = (kcal: number) => [{ mealName: 'Déjeuner', items: [{ food: food(kcal), grams: 100 }] }];

describe('marques « impossible à noter »', () => {
  it('sanitize : jours valides, off booléen, at texte', () => {
    expect(
      sanitizeUnloggableDays({
        '2026-12-10': { off: true, at: '2026-12-10T20:00:00Z' },
        '2026-13-40': { off: true, at: 'x' },
        hier: { off: true, at: 'x' },
        '2026-12-11': { off: 'oui', at: 'x' },
        '2026-12-12': { off: true },
        '2026-12-13': null,
      }),
    ).toEqual({ '2026-12-10': { off: true, at: '2026-12-10T20:00:00Z' } });
    expect(sanitizeUnloggableDays(null)).toEqual({});
    expect(sanitizeUnloggableDays([1, 2])).toEqual({});
  });

  it('unloggableDates : seuls les jours encore marqués', () => {
    const d = unloggableDates({
      '2026-12-10': { off: true, at: 'a' },
      '2026-12-11': { off: false, at: 'b' },
    });
    expect([...d]).toEqual(['2026-12-10']);
  });

  it('markUnloggable : marque puis démarque (la démarque reste, pour la synchro)', () => {
    const on = markUnloggable({}, '2026-12-10', true, 't1');
    expect(on).toEqual({ '2026-12-10': { off: true, at: 't1' } });
    const off = markUnloggable(on, '2026-12-10', false, 't2');
    expect(off).toEqual({ '2026-12-10': { off: false, at: 't2' } });
    expect(markUnloggable(on, 'pas un jour', true, 't3')).toEqual(on);
  });

  it('withUnloggable : logged faux, aliments gardés ; sans marque, rien ne change', () => {
    const days = [dayIntake('2026-12-10', log(800)), dayIntake('2026-12-11', log(2000))];
    expect(withUnloggable(days, new Set())).toEqual(days);
    const out = withUnloggable(days, new Set(['2026-12-10']));
    expect(out[0]).toMatchObject({
      date: '2026-12-10',
      logged: false,
      unloggable: true,
      kcal: 800,
    });
    expect(out[0]!.meals).toHaveLength(1);
    expect(out[1]).toBe(days[1]);
  });

  it('moyennes et barres : un jour marqué (repas dehors, à moitié noté) n’y entre pas', () => {
    const today = '2026-12-15';
    const range = nutritionRange(7, today, null);
    const days: DayIntake[] = [
      dayIntake('2026-12-12', log(2200)),
      dayIntake('2026-12-13', log(600)), // déjeuner au restaurant non noté
      dayIntake('2026-12-14', log(2000)),
    ];
    expect(summarizeIntakes(days, range).average!.kcal).toBe(1600);
    const marked = withUnloggable(days, new Set(['2026-12-13']));
    const s = summarizeIntakes(marked, range);
    expect(s.loggedDays).toBe(2);
    expect(s.average!.kcal).toBe(2100);
    const bucket = kcalBuckets(marked, range, 1).find((b) => b.from === '2026-12-13')!;
    expect(bucket.kcal).toBeNull();
  });

  it('maintenance : les jours marqués ne tirent plus l’apport moyen vers le bas', () => {
    const today = '2026-12-31';
    const days: DayIntake[] = [];
    for (let i = 1; i <= 28; i++) {
      const d = `2026-12-${String(i).padStart(2, '0')}`;
      days.push(dayIntake(d, log(i % 4 === 0 ? 500 : 2400)));
    }
    const weights = Array.from({ length: 10 }, (_, i) => ({
      date: `2026-12-${String(i * 3 + 1).padStart(2, '0')}`,
      weight: 80,
    }));
    const range = nutritionRange(30, today, null);
    const raw = estimateMaintenance({ intakes: days, weights, range, today });
    const off = new Set(days.filter((_, i) => (i + 1) % 4 === 0).map((d) => d.date));
    const fixed = estimateMaintenance({
      intakes: withUnloggable(days, off),
      weights,
      range,
      today,
    });
    expect(raw.ok && fixed.ok).toBe(true);
    if (raw.ok && fixed.ok) {
      expect(fixed.loggedDays).toBe(21);
      expect(fixed.avgKcal).toBe(2400);
      expect(raw.avgKcal).toBeLessThan(2000);
    }
  });

  it('unloggableInRange : seuls les jours de la période', () => {
    const range = nutritionRange(7, '2026-12-15', null);
    expect(unloggableInRange(new Set(['2026-12-01', '2026-12-10', '2026-12-15']), range)).toBe(1);
  });
});

describe('recherche dans la base d’aliments', () => {
  const db = [
    { name: 'Pain blanc' },
    { name: 'Pain d’épices', keywords: ['gâteau'] },
    { name: 'Pain au chocolat', keywords: ['chocolatine', 'viennoiserie'] },
    { name: 'Chocolat noir 70%' },
    { name: 'Œufs entiers' },
    { name: 'Blanc de poulet cru', aliases: ['Blanc de poulet'] },
    { name: 'Burger (cheeseburger)', keywords: ['hamburger', 'mcdo'] },
  ];
  const names = (q: string) => searchFoodDb(db, q).map((f) => f.name);

  it('texte comparable : sans accents, œ déplié, ponctuation en espaces', () => {
    expect(foodSearchText('Pain d’Épices')).toBe('pain d epices');
    expect(foodSearchText('Œufs')).toBe('oeufs');
    expect(foodSearchText('Chocolat 70%')).toBe('chocolat 70%');
  });

  it('sans accents et en plusieurs mots', () => {
    expect(names('pain epice')).toEqual(['Pain d’épices']);
    expect(names("pain d'épices")).toEqual(['Pain d’épices']);
    expect(names('oeuf')).toEqual(['Œufs entiers']);
  });

  it('mots-clés et anciens noms', () => {
    expect(names('chocolatine')).toEqual(['Pain au chocolat']);
    expect(names('mcdo')).toEqual(['Burger (cheeseburger)']);
    expect(names('gateau')).toEqual(['Pain d’épices']);
  });

  it('ordre : le nom qui commence par la recherche d’abord', () => {
    expect(names('chocolat')).toEqual(['Chocolat noir 70%', 'Pain au chocolat']);
    expect(names('blanc')).toEqual(['Blanc de poulet cru', 'Pain blanc']);
  });

  it('moins de 2 lettres : rien ; limite respectée', () => {
    expect(names('p')).toEqual([]);
    expect(names('  ')).toEqual([]);
    expect(searchFoodDb(db, 'pain', 2)).toHaveLength(2);
  });
});
