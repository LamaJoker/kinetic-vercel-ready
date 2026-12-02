/**
 * Jour affiché par la page Nutrition : bornes (un an en arrière, 14 jours en avant),
 * libellés relatifs, bandeau, et jours « prévus » (à venir) exclus de toute statistique.
 */
import { describe, expect, it } from 'vitest';
import {
  NUTRITION_FUTURE_DAYS,
  NUTRITION_PAST_DAYS,
  dayIntake,
  estimateMaintenance,
  isNutritionDayInRange,
  isPlannedDay,
  kcalBuckets,
  nutritionDayBanner,
  nutritionDayBounds,
  nutritionDayFrom,
  nutritionDayLabel,
  nutritionDayStep,
  nutritionLogDates,
  nutritionRange,
  shiftDay,
  summarizeIntakes,
} from '@kinetic/core';

const TODAY = '2026-12-02';

describe('bornes du jour affiché', () => {
  it('un an en arrière, 14 jours en avant', () => {
    expect(NUTRITION_PAST_DAYS).toBe(365);
    expect(NUTRITION_FUTURE_DAYS).toBe(14);
    expect(nutritionDayBounds(TODAY)).toEqual({ min: '2025-12-02', max: '2026-12-16' });
    // Fin de mois, année bissextile : calcul en jours, pas en mois.
    expect(nutritionDayBounds('2028-03-01')).toEqual({ min: '2027-03-02', max: '2028-03-15' });
  });

  it('isNutritionDayInRange : bornes incluses, dates invalides refusées', () => {
    expect(isNutritionDayInRange('2025-12-02', TODAY)).toBe(true);
    expect(isNutritionDayInRange('2025-12-01', TODAY)).toBe(false);
    expect(isNutritionDayInRange('2026-12-16', TODAY)).toBe(true);
    expect(isNutritionDayInRange('2026-12-17', TODAY)).toBe(false);
    expect(isNutritionDayInRange('2026-02-30', TODAY)).toBe(false);
    expect(isNutritionDayInRange('hier', TODAY)).toBe(false);
    expect(isNutritionDayInRange(undefined, TODAY)).toBe(false);
  });

  it('nutritionDayFrom : lien invalide → aujourd’hui ; hors bornes → borne la plus proche', () => {
    expect(nutritionDayFrom(null, TODAY)).toBe(TODAY);
    expect(nutritionDayFrom('2026-13-01', TODAY)).toBe(TODAY);
    expect(nutritionDayFrom('<script>', TODAY)).toBe(TODAY);
    expect(nutritionDayFrom('2026-12-01', TODAY)).toBe('2026-12-01');
    expect(nutritionDayFrom('2020-01-01', TODAY)).toBe('2025-12-02');
    expect(nutritionDayFrom('2027-06-01', TODAY)).toBe('2026-12-16');
  });

  it('nutritionDayStep : jour voisin, null au-delà des bornes', () => {
    expect(nutritionDayStep(TODAY, -1, TODAY)).toBe('2026-12-01');
    expect(nutritionDayStep(TODAY, 1, TODAY)).toBe('2026-12-03');
    expect(nutritionDayStep('2026-12-31', 1, '2026-12-30')).toBe('2027-01-01');
    expect(nutritionDayStep('2025-12-02', -1, TODAY)).toBeNull();
    expect(nutritionDayStep('2026-12-16', 1, TODAY)).toBeNull();
    // Jour vide (champ date effacé) : on repart d'aujourd'hui.
    expect(nutritionDayStep('', -1, TODAY)).toBe('2026-12-01');
  });

  it('isPlannedDay : seulement après aujourd’hui', () => {
    expect(isPlannedDay('2026-12-03', TODAY)).toBe(true);
    expect(isPlannedDay(TODAY, TODAY)).toBe(false);
    expect(isPlannedDay('2026-12-01', TODAY)).toBe(false);
  });
});

describe('libellés et bandeau', () => {
  it('Aujourd’hui, Hier, Demain, sinon « lun. 30 nov. » (année si différente)', () => {
    expect(nutritionDayLabel(TODAY, TODAY)).toBe("Aujourd'hui");
    expect(nutritionDayLabel('2026-12-01', TODAY)).toBe('Hier');
    expect(nutritionDayLabel('2026-12-03', TODAY)).toBe('Demain');
    expect(nutritionDayLabel('2026-11-30', TODAY)).toBe('lun. 30 nov.');
    expect(nutritionDayLabel('2026-12-05', TODAY)).toBe('sam. 5 déc.');
    expect(nutritionDayLabel('2025-12-31', TODAY)).toBe('mer. 31 déc. 2025');
    expect(nutritionDayLabel('nope', TODAY)).toBe('');
    // Passage d'année : « Hier » au 1er janvier.
    expect(nutritionDayLabel('2026-12-31', '2027-01-01')).toBe('Hier');
  });

  it('bandeau : vide aujourd’hui, « Tu modifies le journal d’hier » avec le plan actuel', () => {
    expect(nutritionDayBanner(TODAY, TODAY)).toEqual({ title: '', note: '' });
    expect(nutritionDayBanner('2026-12-01', TODAY)).toEqual({
      title: "Tu modifies le journal d'hier",
      note: 'Objectifs affichés : ceux de ton plan actuel.',
    });
    expect(nutritionDayBanner('2026-11-30', TODAY).title).toBe(
      'Tu modifies le journal du lun. 30 nov.',
    );
  });

  it('bandeau d’un jour à venir : repas prévus, hors historique et moyennes', () => {
    expect(nutritionDayBanner('2026-12-03', TODAY)).toEqual({
      title: 'Repas prévus de demain',
      note: "Ils n'entreront dans ton historique et tes moyennes qu'une fois la journée passée.",
    });
    expect(nutritionDayBanner('2026-12-10', TODAY).title).toBe('Repas prévus du jeu. 10 déc.');
  });
});

describe('jours prévus exclus des statistiques', () => {
  const PREFIX = 'kinetic:nutrition:log:';
  const meal = (kcal: number) => [
    {
      mealName: 'Déjeuner',
      items: [
        {
          food: {
            name: 'Plat',
            kcalPer100: kcal,
            proteinPer100: 20,
            carbsPer100: 50,
            fatPer100: 10,
          },
          grams: 100,
        },
      ],
    },
  ];

  it('nutritionLogDates(…, until) écarte les jours après aujourd’hui', () => {
    const keys = [
      `${PREFIX}2026-12-01`,
      `${PREFIX}${TODAY}`,
      `${PREFIX}2026-12-03`,
      `${PREFIX}2026-12-16`,
    ];
    expect(nutritionLogDates(keys, PREFIX, TODAY)).toEqual(['2026-12-01', TODAY]);
    // Sans `until` : comportement inchangé (toutes les dates valides).
    expect(nutritionLogDates(keys, PREFIX)).toHaveLength(4);
  });

  it('moyennes, barres et maintenance ignorent un jour prévu même s’il est fourni', () => {
    const intakes = [
      dayIntake('2026-11-30', meal(2000)),
      dayIntake('2026-12-01', meal(2400)),
      dayIntake(TODAY, meal(800)), // en cours
      dayIntake('2026-12-03', meal(9000)), // prévu
    ];
    for (const period of [7, 30, 'all'] as const) {
      const range = nutritionRange(period, TODAY, '2026-11-30');
      expect(range.to).toBe('2026-12-01');
      const s = summarizeIntakes(intakes, range);
      expect(s.logged.map((d) => d.date)).toEqual(['2026-12-01', '2026-11-30']);
      expect(s.average?.kcal).toBe(2200);
      const buckets = kcalBuckets(intakes, range, 1);
      expect(buckets.every((b) => b.to <= '2026-12-01')).toBe(true);
      expect(buckets.some((b) => b.kcal === 9000)).toBe(false);
    }
    const est = estimateMaintenance({
      intakes,
      weights: [],
      range: nutritionRange(30, TODAY, null),
      today: TODAY,
    });
    expect(est.to).toBe('2026-12-01');
    expect(est.loggedDays).toBe(2);
  });

  it('« Tout » ne commence jamais à un jour prévu', () => {
    const range = nutritionRange('all', TODAY, shiftDay(TODAY, 3));
    expect(range.days).toBe(0);
  });
});
