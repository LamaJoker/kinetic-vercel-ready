/**
 * Objectif principal : repères par objectif (séries, volume, protéines, calories),
 * découpages et programmes conseillés.
 */
import { describe, expect, it } from 'vitest';
import {
  GOAL_GUIDES,
  PRESET_SPLITS,
  PROGRAMS_CATALOG,
  TRAINING_GOAL_IDS,
  goalGuide,
  goalGuideLines,
  isTrainingGoal,
  programFitsGoal,
  splitRankForGoal,
} from '../../packages/core/src/index';

describe('GOAL_GUIDES', () => {
  it('les 4 objectifs du profil, mêmes ids que l’inscription', () => {
    expect(TRAINING_GOAL_IDS).toEqual(['lose_fat', 'gain_muscle', 'recomp', 'performance']);
  });

  it('fourchettes cohérentes et dans les repères publiés', () => {
    for (const g of Object.values(GOAL_GUIDES)) {
      for (const [lo, hi] of [g.reps, g.rir, g.weeklySets, g.proteinGPerKg]) {
        expect(lo).toBeLessThanOrEqual(hi);
      }
      expect(g.rir[0]).toBeGreaterThanOrEqual(0);
      expect(g.rir[1]).toBeLessThanOrEqual(4);
      expect(g.weeklySets[0]).toBeGreaterThanOrEqual(6);
      expect(g.weeklySets[1]).toBeLessThanOrEqual(25);
      expect(g.proteinGPerKg[0]).toBeGreaterThanOrEqual(1.6);
      expect(g.proteinGPerKg[1]).toBeLessThanOrEqual(2.4);
      expect(g.splits.length).toBeGreaterThan(0);
      for (const s of g.splits) expect(PRESET_SPLITS[s]).toBeDefined();
    }
  });

  it('prise de muscle : le plus de volume ; force : les répétitions les plus basses', () => {
    const maxSets = Math.max(...Object.values(GOAL_GUIDES).map((g) => g.weeklySets[1]));
    expect(GOAL_GUIDES.gain_muscle.weeklySets[1]).toBe(maxSets);
    const minReps = Math.min(...Object.values(GOAL_GUIDES).map((g) => g.reps[1]));
    expect(GOAL_GUIDES.performance.reps[1]).toBe(minReps);
  });
});

describe('lecture et lignes', () => {
  it('objectif inconnu : pas de guide (rien d’inventé)', () => {
    expect(isTrainingGoal('maintain')).toBe(false);
    expect(goalGuide(undefined)).toBeNull();
    expect(goalGuide('toString')).toBeNull();
    expect(goalGuide('recomp')?.label).toBe('Recomposition');
  });

  it('« ce que ça change » : séries, volume, protéines, calories', () => {
    const lines = goalGuideLines(GOAL_GUIDES.gain_muscle);
    expect(lines).toEqual([
      'Séries : 6 à 15 répétitions, 0 à 3 en réserve',
      'Volume : 10 à 20 séries dures par muscle et par semaine',
      'Protéines : 1,6 à 2,2 g par kg de poids',
      GOAL_GUIDES.gain_muscle.calories,
    ]);
  });
});

describe('conseillé pour ton objectif', () => {
  it('découpages : rang dans la liste, -1 sinon ou sans objectif', () => {
    expect(splitRankForGoal('ppl', 'gain_muscle')).toBe(0);
    expect(splitRankForGoal('bro_split', 'performance')).toBe(-1);
    expect(splitRankForGoal('ppl', null)).toBe(-1);
  });

  const fits = (goal: unknown) =>
    PROGRAMS_CATALOG.filter((p) => programFitsGoal(p.id, goal)).map((p) => p.name);

  it('programmes publiés : deux par objectif, un pour débuter, un pour continuer', () => {
    expect(fits('gain_muscle')).toEqual(['5/3/1 BBB', 'GZCLP']);
    expect(fits('recomp')).toEqual(['5/3/1 BBB', 'GZCLP']);
    expect(fits('performance')).toEqual(['Starting Strength', 'Madcow 5x5']);
    expect(fits('lose_fat')).toEqual(['Starting Strength', 'Madcow 5x5']);
    // Objectif inconnu ou absent : rien n'est conseillé.
    for (const none of [undefined, null, 'maintain']) expect(fits(none)).toEqual([]);
  });

  it('le choix vient du contenu : à chaque niveau, le plus de répétitions dans la fourchette de l’objectif', () => {
    for (const { label, reps, programs } of Object.values(GOAL_GUIDES)) {
      const share = (p: (typeof PROGRAMS_CATALOG)[number]): number => {
        const sets = p.weeks.flatMap((w) =>
          w.sessions.flatMap((s) => s.exercises.flatMap((e) => e.sets.map((x) => x.reps))),
        );
        const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
        return sum(sets.filter((r) => r >= reps[0] && r <= reps[1])) / sum(sets);
      };
      const best = (['beginner', 'intermediate'] as const).map((level) => {
        const [first, second] = PROGRAMS_CATALOG.filter((p) => p.level === level).sort(
          (a, b) => share(b) - share(a),
        );
        expect(share(first!), `${label}, ${level}`).toBeGreaterThan(share(second!));
        return first!.id;
      });
      expect(programs, label).toEqual(best);
    }
  });
});
