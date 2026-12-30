/**
 * tests/unit/domain/streak.domain.test.ts
 *
 * Tests unitaires du moteur de streak.
 * Couvre tous les cas : consécutifs, rupture, même jour, best streak.
 */

import { describe, it, expect } from 'vitest';
import {
  createStreak,
  processActivity,
  isStreakAlive,
  getStreakStatus,
  daysBetween,
  streakFromDays,
} from '@kinetic/core';
import type { StreakState } from '@kinetic/core';

describe('createStreak', () => {
  it('crée un état initial vide', () => {
    const s = createStreak();
    expect(s.count).toBe(0);
    expect(s.best).toBe(0);
    expect(s.lastActiveDate).toBeNull();
  });
});

describe('processActivity', () => {
  describe('premier enregistrement', () => {
    it('initialise le streak à 1', () => {
      const s = processActivity(createStreak(), '2026-04-20');
      expect(s.count).toBe(1);
      expect(s.best).toBe(1);
      expect(s.lastActiveDate).toBe('2026-04-20');
    });
  });

  describe('jours consécutifs', () => {
    it('incrémente sur 3 jours de suite', () => {
      let s = createStreak();
      s = processActivity(s, '2026-04-18');
      s = processActivity(s, '2026-04-19');
      s = processActivity(s, '2026-04-20');
      expect(s.count).toBe(3);
      expect(s.best).toBe(3);
    });

    it('ne double pas si appelé deux fois le même jour', () => {
      let s = createStreak();
      s = processActivity(s, '2026-04-20');
      s = processActivity(s, '2026-04-20');
      expect(s.count).toBe(1);
    });

    it('met à jour best uniquement quand count dépasse', () => {
      const s: StreakState = { count: 5, best: 10, lastActiveDate: '2026-04-19' };
      const r = processActivity(s, '2026-04-20');
      expect(r.count).toBe(6);
      expect(r.best).toBe(10); // best inchangé car 6 < 10
    });

    it('met à jour best quand count le dépasse', () => {
      const s: StreakState = { count: 10, best: 10, lastActiveDate: '2026-04-19' };
      const r = processActivity(s, '2026-04-20');
      expect(r.count).toBe(11);
      expect(r.best).toBe(11);
    });
  });

  describe('rupture du streak', () => {
    it('remet count à 1 après 2 jours de gap', () => {
      let s = processActivity(createStreak(), '2026-04-15');
      s = processActivity(s, '2026-04-18'); // gap de 3 jours
      expect(s.count).toBe(1);
    });

    it('préserve le best streak après une rupture', () => {
      const s: StreakState = { count: 7, best: 7, lastActiveDate: '2026-04-10' };
      const r = processActivity(s, '2026-04-20');
      expect(r.count).toBe(1);
      expect(r.best).toBe(7);
    });

    it('ignore les dates dans le passé (protection)', () => {
      const s: StreakState = { count: 5, best: 5, lastActiveDate: '2026-04-20' };
      const r = processActivity(s, '2026-04-19'); // date passée
      expect(r.count).toBe(5); // inchangé
    });
  });

  describe('validation', () => {
    it('lève une erreur pour un format de date invalide', () => {
      expect(() => processActivity(createStreak(), '20-04-2026')).toThrow(TypeError);
      expect(() => processActivity(createStreak(), 'invalid')).toThrow(TypeError);
    });
  });

  describe('immutabilité', () => {
    it("ne mute jamais l'état original", () => {
      const original: StreakState = { count: 3, best: 3, lastActiveDate: '2026-04-19' };
      const frozen = Object.freeze({ ...original });
      processActivity(frozen, '2026-04-20');
      expect(frozen.count).toBe(3); // inchangé
    });
  });
});

describe('isStreakAlive', () => {
  it("true si actif aujourd'hui", () => {
    const s: StreakState = { count: 3, best: 3, lastActiveDate: '2026-04-20' };
    expect(isStreakAlive(s, '2026-04-20')).toBe(true);
  });

  it('true si actif hier (en danger mais vivant)', () => {
    const s: StreakState = { count: 3, best: 3, lastActiveDate: '2026-04-19' };
    expect(isStreakAlive(s, '2026-04-20')).toBe(true);
  });

  it("false si 2+ jours d'inactivité", () => {
    const s: StreakState = { count: 3, best: 3, lastActiveDate: '2026-04-17' };
    expect(isStreakAlive(s, '2026-04-20')).toBe(false);
  });

  it('false si jamais actif', () => {
    expect(isStreakAlive(createStreak(), '2026-04-20')).toBe(false);
  });
});

describe('getStreakStatus', () => {
  it('"active" si actif aujourd\'hui', () => {
    const s: StreakState = { count: 5, best: 5, lastActiveDate: '2026-04-20' };
    expect(getStreakStatus(s, '2026-04-20')).toBe('active');
  });

  it('"at_risk" si actif hier mais pas encore aujourd\'hui', () => {
    const s: StreakState = { count: 5, best: 5, lastActiveDate: '2026-04-19' };
    expect(getStreakStatus(s, '2026-04-20')).toBe('at_risk');
  });

  it('"dead" si 2+ jours de gap', () => {
    const s: StreakState = { count: 5, best: 5, lastActiveDate: '2026-04-10' };
    expect(getStreakStatus(s, '2026-04-20')).toBe('dead');
  });

  it('"none" si jamais actif', () => {
    expect(getStreakStatus(createStreak(), '2026-04-20')).toBe('none');
  });

  it('"none" si count = 0', () => {
    const s: StreakState = { count: 0, best: 0, lastActiveDate: '2026-04-19' };
    expect(getStreakStatus(s, '2026-04-20')).toBe('none');
  });
});

describe('daysBetween', () => {
  it('retourne 0 pour la même date', () => {
    expect(daysBetween('2026-04-20', '2026-04-20')).toBe(0);
  });

  it('retourne 1 pour le lendemain', () => {
    expect(daysBetween('2026-04-19', '2026-04-20')).toBe(1);
  });

  it('retourne 7 pour une semaine', () => {
    expect(daysBetween('2026-04-13', '2026-04-20')).toBe(7);
  });

  it('gère les changements de mois', () => {
    expect(daysBetween('2026-03-31', '2026-04-01')).toBe(1);
  });

  it('gère les années bissextiles', () => {
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2); // 2024 est bissextile
    expect(daysBetween('2023-02-28', '2023-03-01')).toBe(1); // 2023 non bissextile
  });

  it('retourne négatif si from > to', () => {
    expect(daysBetween('2026-04-20', '2026-04-19')).toBe(-1);
  });
});

/**
 * Un jour compte dès qu'il y a une séance, une routine de mobilité ou une tâche cochée. La série
 * se recompte d'après ces jours ; ce qui était déjà compté (gels compris) n'est jamais retiré.
 */
describe('streakFromDays', () => {
  const TODAY = '2027-01-01';
  const state = (count: number, best: number, lastActiveDate: string | null): StreakState => ({
    count,
    best,
    lastActiveDate,
  });

  it('une séance aujourd’hui, sans aucune tâche : 1 jour', () => {
    expect(streakFromDays(null, [TODAY], TODAY)).toEqual(state(1, 1, TODAY));
    expect(streakFromDays(createStreak(), [TODAY], TODAY)).toEqual(state(1, 1, TODAY));
  });

  it('séance le lendemain d’une tâche : la série continue, nouvelle année comprise', () => {
    expect(streakFromDays(state(6, 12, '2026-12-31'), [TODAY], TODAY)).toEqual(state(7, 12, TODAY));
  });

  it('jours dans le désordre et en double (deux séances le même jour) : comptés une fois', () => {
    const days = [TODAY, '2026-12-30', '2026-12-31', TODAY, '2026-12-30'];
    expect(streakFromDays(null, days, TODAY)).toEqual(state(3, 3, TODAY));
  });

  it('séance oubliée puis ajoutée : elle recolle les deux morceaux', () => {
    const before = streakFromDays(null, ['2026-12-28', '2026-12-29', '2026-12-31', TODAY], TODAY);
    expect(before).toEqual(state(2, 2, TODAY));
    const days = ['2026-12-28', '2026-12-29', '2026-12-31', TODAY, '2026-12-30'];
    expect(streakFromDays(before, days, TODAY)).toEqual(state(5, 5, TODAY));
  });

  it('jour manqué : la série repart, le record garde la plus longue suite', () => {
    const days = ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-31', TODAY];
    expect(streakFromDays(null, days, TODAY)).toEqual(state(2, 3, TODAY));
  });

  it('l’acquis reste : série et record ne baissent jamais, même sans historique', () => {
    // Douze jours de tâches, dont les relevés ont été nettoyés ; aucune séance.
    expect(streakFromDays(state(12, 40, TODAY), [], TODAY)).toEqual(state(12, 40, TODAY));
    // Un gel hier (aucune trace dans les historiques), séance aujourd'hui.
    expect(streakFromDays(state(5, 5, '2026-12-31'), [TODAY], TODAY)).toEqual(state(6, 6, TODAY));
    // Séance retirée après coup : le jour déjà compté le reste.
    expect(streakFromDays(state(6, 6, TODAY), ['2026-12-31'], TODAY)).toEqual(state(6, 6, TODAY));
  });

  it('des jours plus anciens allongent la série par le début', () => {
    const days = ['2026-12-27', '2026-12-28'];
    expect(streakFromDays(state(2, 2, '2026-12-30'), days, '2026-12-30')).toEqual(
      state(4, 4, '2026-12-30'),
    );
  });

  it('rien ne change : le même état est rendu (rien à réécrire ni à synchroniser)', () => {
    const same = state(3, 9, TODAY);
    expect(streakFromDays(same, [TODAY, '2026-12-31'], TODAY)).toBe(same);
    expect(streakFromDays(same, [], TODAY)).toBe(same);
  });

  it('écarte les jours à venir et les dates illisibles', () => {
    const days = ['2027-01-02', '', 'hier', '2026-13-45', '2027-01-01T10:00:00Z'];
    expect(streakFromDays(null, days, TODAY)).toEqual(createStreak());
    expect(streakFromDays(null, [...days, TODAY], TODAY)).toEqual(state(1, 1, TODAY));
  });

  it('état abîmé : jamais de NaN, jamais de série négative', () => {
    const broken = { count: Number.NaN, best: undefined, lastActiveDate: 'x' };
    expect(streakFromDays(broken as unknown as StreakState, [TODAY], TODAY)).toEqual(
      state(1, 1, TODAY),
    );
    expect(streakFromDays(state(-4, 2, TODAY), [], TODAY)).toEqual(state(0, 2, null));
  });

  it('changement d’heure (mars, octobre) : un jour reste un jour', () => {
    const march = ['2027-03-27', '2027-03-28', '2027-03-29'];
    expect(streakFromDays(null, march, '2027-03-29').count).toBe(3);
    const october = ['2027-10-30', '2027-10-31', '2027-11-01'];
    expect(streakFromDays(null, october, '2027-11-01').count).toBe(3);
  });

  it('même résultat que jour après jour, sur 400 historiques tirés au hasard', () => {
    let seed = 20270101;
    const random = (): number => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    for (let run = 0; run < 400; run++) {
      const kept: string[] = [];
      let step = createStreak();
      const density = 0.3 + random() * 0.65;
      for (let i = 0; i < 45; i++) {
        const day = new Date(Date.UTC(2026, 10, 18 + i)).toISOString().slice(0, 10);
        if (random() > density) continue;
        kept.push(day);
        step = processActivity(step, day);
      }
      const all = streakFromDays(null, [...kept].reverse(), TODAY);
      expect(all).toEqual(step);
      // Recompté avec l'acquis : rien ne bouge (deux appareils tombent d'accord).
      expect(streakFromDays(all, kept, TODAY)).toBe(all);
    }
  });
});
