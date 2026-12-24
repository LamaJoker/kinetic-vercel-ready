import { describe, it, expect } from 'vitest';
import { buildWeeklyReview, type AnalyticsSet } from '@kinetic/core';

// Référence fixe : mercredi 17 juin 2026. Semaine précédente = autour du 10 juin.
const REF = '2026-06-17T12:00:00.000Z';

function aset(o: Partial<AnalyticsSet> & { performedAt: string }): AnalyticsSet {
  return {
    sessionId: 's1',
    exerciseId: 'squat',
    muscles: ['quads'],
    reps: 5,
    weightKg: 100,
    rpe: 8,
    ...o,
  };
}

describe('buildWeeklyReview', () => {
  it('retourne un bilan vide cohérent sans données', () => {
    const r = buildWeeklyReview([], REF);
    expect(r.tonnageKg).toBe(0);
    expect(r.totalSets).toBe(0);
    expect(r.sessions).toBe(0);
    expect(r.prCount).toBe(0);
    expect(r.tonnageDeltaPct).toBeNull();
    expect(r.trend).toBe('flat');
  });

  it("marque 'first' quand il y a des données cette semaine mais aucune avant", () => {
    const r = buildWeeklyReview(
      [aset({ performedAt: '2026-06-17T10:00:00Z', reps: 10, weightKg: 100 })],
      REF,
    );
    expect(r.tonnageKg).toBe(1000);
    expect(r.tonnageDeltaPct).toBeNull();
    expect(r.trend).toBe('first');
  });

  it('calcule la hausse de tonnage vs la semaine précédente', () => {
    const sets = [
      aset({ performedAt: '2026-06-10T10:00:00Z', reps: 10, weightKg: 100 }), // prev: 1000
      aset({ performedAt: '2026-06-17T10:00:00Z', reps: 12, weightKg: 100 }), // this: 1200
    ];
    const r = buildWeeklyReview(sets, REF);
    expect(r.tonnageKg).toBe(1200);
    expect(r.prevTonnageKg).toBe(1000);
    expect(r.tonnageDeltaPct).toBe(20);
    expect(r.trend).toBe('up');
  });

  it('détecte une baisse de tonnage', () => {
    const sets = [
      aset({ performedAt: '2026-06-10T10:00:00Z', reps: 10, weightKg: 100 }), // prev: 1000
      aset({ performedAt: '2026-06-17T10:00:00Z', reps: 5, weightKg: 100 }), // this: 500
    ];
    const r = buildWeeklyReview(sets, REF);
    expect(r.tonnageDeltaPct).toBe(-50);
    expect(r.trend).toBe('down');
  });

  it("considère 'flat' une variation sous le seuil de bruit", () => {
    const sets = [
      aset({ performedAt: '2026-06-10T10:00:00Z', reps: 10, weightKg: 100 }), // prev: 1000
      aset({ performedAt: '2026-06-17T10:00:00Z', reps: 10, weightKg: 101 }), // this: 1010 → +1%
    ];
    const r = buildWeeklyReview(sets, REF);
    expect(r.tonnageDeltaPct).toBe(1);
    expect(r.trend).toBe('flat');
  });

  it('compte séances, jours et exercices distincts de la semaine', () => {
    const sets = [
      aset({ sessionId: 'a', exerciseId: 'squat', performedAt: '2026-06-15T10:00:00Z' }),
      aset({ sessionId: 'a', exerciseId: 'bench', performedAt: '2026-06-15T10:30:00Z' }),
      aset({ sessionId: 'b', exerciseId: 'squat', performedAt: '2026-06-17T18:00:00Z' }),
    ];
    const r = buildWeeklyReview(sets, REF);
    expect(r.sessions).toBe(2); // a, b
    expect(r.trainingDays).toBe(2); // 06-15, 06-17
    expect(r.exercises).toBe(2); // squat, bench
    expect(r.totalSets).toBe(3);
  });

  it('ne compte que les PR battus cette semaine', () => {
    const sets = [
      // PR initial la semaine d'avant (ne doit pas compter cette semaine)
      aset({ exerciseId: 'squat', performedAt: '2026-06-10T10:00:00Z', reps: 5, weightKg: 100 }),
      // nouveau record cette semaine (bat l'e1RM précédent)
      aset({ exerciseId: 'squat', performedAt: '2026-06-17T10:00:00Z', reps: 5, weightKg: 110 }),
      // set plus faible cette semaine (pas un PR)
      aset({ exerciseId: 'squat', performedAt: '2026-06-17T11:00:00Z', reps: 3, weightKg: 90 }),
    ];
    const r = buildWeeklyReview(sets, REF);
    expect(r.prCount).toBe(1);
    expect(r.prs[0]!.exerciseId).toBe('squat');
    expect(r.prs[0]!.weightKg).toBe(110);
  });

  it('une première fois n’est pas un record battu', () => {
    const sets = [
      aset({ exerciseId: 'bench', performedAt: '2026-06-15T10:00:00Z', reps: 8, weightKg: 25 }),
      aset({ exerciseId: 'bench', performedAt: '2026-06-17T10:00:00Z', reps: 8, weightKg: 27.5 }),
    ];
    expect(buildWeeklyReview(sets, REF).prCount).toBe(0);
    // La semaine suivante, le battre compte.
    const next = aset({
      exerciseId: 'bench',
      performedAt: '2026-06-22T10:00:00Z',
      reps: 8,
      weightKg: 30,
    });
    expect(buildWeeklyReview([...sets, next], '2026-06-24T12:00:00.000Z').prCount).toBe(1);
  });

  it('un exercice battu plusieurs fois dans la semaine compte une fois, avec le meilleur', () => {
    const sets = [
      aset({ performedAt: '2026-06-10T10:00:00Z', weightKg: 100 }),
      aset({ sessionId: 'a', performedAt: '2026-06-15T10:00:00Z', weightKg: 102.5 }),
      aset({ sessionId: 'a', performedAt: '2026-06-15T10:05:00Z', weightKg: 105 }),
      aset({ sessionId: 'b', performedAt: '2026-06-17T10:00:00Z', weightKg: 107.5 }),
    ];
    const r = buildWeeklyReview(sets, REF);
    expect(r.prCount).toBe(1);
    expect(r.prs[0]!.weightKg).toBe(107.5);
  });

  describe('même période de la semaine précédente', () => {
    it("un mercredi, n'inclut pas la fin de la semaine précédente (pas de faux −84 %)", () => {
      const sets = [
        aset({ performedAt: '2026-06-08T10:00:00Z', reps: 10, weightKg: 100 }), // lun. préc. : 1000
        aset({ performedAt: '2026-06-11T10:00:00Z', reps: 30, weightKg: 100 }), // jeu. préc. : hors période
        aset({ performedAt: '2026-06-13T10:00:00Z', reps: 20, weightKg: 100 }), // sam. préc. : hors période
        aset({ performedAt: '2026-06-15T10:00:00Z', reps: 10, weightKg: 100 }), // lun. : 1000
      ];
      const r = buildWeeklyReview(sets, REF);
      expect(r.prevTonnageKg).toBe(1000);
      expect(r.tonnageDeltaPct).toBe(0);
      expect(r.trend).toBe('flat');
    });

    it("s'arrête à la même heure le même jour", () => {
      const sets = [
        aset({ performedAt: '2026-06-10T11:59:00Z', reps: 10, weightKg: 100 }), // inclus
        aset({ performedAt: '2026-06-10T18:00:00Z', reps: 10, weightKg: 100 }), // après l'heure : exclu
        aset({ performedAt: '2026-06-17T09:00:00Z', reps: 10, weightKg: 100 }),
      ];
      const r = buildWeeklyReview(sets, REF);
      expect(r.prevTonnageKg).toBe(1000);
      expect(r.tonnageDeltaPct).toBe(0);
    });

    it('compare la semaine complète le dimanche soir', () => {
      const sets = [
        aset({ performedAt: '2026-06-13T10:00:00Z', reps: 10, weightKg: 100 }),
        aset({ performedAt: '2026-06-20T10:00:00Z', reps: 15, weightKg: 100 }),
      ];
      const r = buildWeeklyReview(sets, '2026-06-21T20:00:00.000Z');
      expect(r.prevTonnageKg).toBe(1000);
      expect(r.tonnageDeltaPct).toBe(50);
    });

    it("rien à la même période mais séances plus tard la semaine dernière : en avance, pas 'first'", () => {
      const sets = [
        aset({ performedAt: '2026-06-12T10:00:00Z', reps: 10, weightKg: 100 }), // ven. préc.
        aset({ performedAt: '2026-06-16T10:00:00Z', reps: 10, weightKg: 100 }),
      ];
      const r = buildWeeklyReview(sets, REF);
      expect(r.prevTonnageKg).toBe(0);
      expect(r.tonnageDeltaPct).toBeNull();
      expect(r.trend).toBe('up');
      expect(buildWeeklyReview(sets.slice(0, 1), REF).trend).toBe('flat');
    });
  });
});
