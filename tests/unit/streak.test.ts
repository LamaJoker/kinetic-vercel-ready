/**
 * tests/unit/streak.test.ts
 *
 * Tests du moteur de streak.
 * Cas critiques : passage minuit, jours manqués, best streak.
 */

import { describe, it, expect } from 'vitest';
import {
  createStreak,
  currentStreak,
  isStreakAlive,
  processActivity,
  type StreakState,
} from '@kinetic/core';

describe('Streak Engine', () => {
  describe('processActivity — premier enregistrement', () => {
    it('initialise le streak à 1 pour la première activité', () => {
      const state = createStreak();
      const result = processActivity(state, '2026-04-20');
      expect(result.count).toBe(1);
      expect(result.best).toBe(1);
      expect(result.lastActiveDate).toBe('2026-04-20');
    });
  });

  describe('processActivity — jours consécutifs', () => {
    it('incrémente le streak sur 3 jours consécutifs', () => {
      let s = createStreak();
      s = processActivity(s, '2026-04-18');
      s = processActivity(s, '2026-04-19');
      s = processActivity(s, '2026-04-20');
      expect(s.count).toBe(3);
      expect(s.best).toBe(3);
    });

    it('ne modifie pas le streak si appelé deux fois le même jour', () => {
      let s = createStreak();
      s = processActivity(s, '2026-04-20');
      s = processActivity(s, '2026-04-20');
      expect(s.count).toBe(1);
    });

    it('met à jour best uniquement si le count dépasse', () => {
      let s: StreakState = { count: 5, best: 10, lastActiveDate: '2026-04-19' };
      s = processActivity(s, '2026-04-20');
      expect(s.count).toBe(6);
      expect(s.best).toBe(10); // best inchangé car 6 < 10
    });

    it('met à jour best quand count le dépasse', () => {
      let s: StreakState = { count: 10, best: 10, lastActiveDate: '2026-04-19' };
      s = processActivity(s, '2026-04-20');
      expect(s.count).toBe(11);
      expect(s.best).toBe(11);
    });
  });

  describe('processActivity — streak brisé', () => {
    it('remet le count à 1 après 2 jours sans activité', () => {
      let s = createStreak();
      s = processActivity(s, '2026-04-15');
      // Manque 3 jours
      s = processActivity(s, '2026-04-18');
      expect(s.count).toBe(1);
    });

    it('préserve le best streak après une rupture', () => {
      let s: StreakState = { count: 7, best: 7, lastActiveDate: '2026-04-10' };
      s = processActivity(s, '2026-04-20'); // 10 jours de gap
      expect(s.count).toBe(1);
      expect(s.best).toBe(7); // best intact
    });
  });

  describe('isStreakAlive', () => {
    it("retourne true si actif aujourd'hui", () => {
      const s: StreakState = { count: 3, best: 3, lastActiveDate: '2026-04-20' };
      expect(isStreakAlive(s, '2026-04-20')).toBe(true);
    });

    it('retourne true si actif hier (en danger mais vivant)', () => {
      const s: StreakState = { count: 3, best: 3, lastActiveDate: '2026-04-19' };
      expect(isStreakAlive(s, '2026-04-20')).toBe(true);
    });

    it('retourne false si mort (2+ jours)', () => {
      const s: StreakState = { count: 3, best: 3, lastActiveDate: '2026-04-17' };
      expect(isStreakAlive(s, '2026-04-20')).toBe(false);
    });

    it('retourne false si aucune activité', () => {
      const s = createStreak();
      expect(isStreakAlive(s, '2026-04-20')).toBe(false);
    });
  });

  describe('currentStreak — la série affichée', () => {
    const s: StreakState = { count: 12, best: 20, lastActiveDate: '2026-04-20' };

    it('reste affichée le jour même et le lendemain', () => {
      expect(currentStreak(s, '2026-04-20')).toBe(12);
      expect(currentStreak(s, '2026-04-21')).toBe(12);
    });

    it('vaut 0 dès qu’un jour entier a été manqué', () => {
      expect(currentStreak(s, '2026-04-22')).toBe(0);
      expect(currentStreak(s, '2026-05-04')).toBe(0);
    });

    it('vaut 0 sans donnée ou avec une donnée abîmée', () => {
      expect(currentStreak(null, '2026-04-20')).toBe(0);
      expect(currentStreak(undefined, '2026-04-20')).toBe(0);
      const broken = { best: 3, lastActiveDate: '2026-04-20' } as unknown as StreakState;
      expect(currentStreak(broken, '2026-04-20')).toBe(0);
    });
  });
});
