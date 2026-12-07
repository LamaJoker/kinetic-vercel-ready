/**
 * Record chronométré combiné (historique + séance en cours) : la séance du
 * record suit la meilleure valeur, comme `bestTimed` sur l'ensemble.
 */
import { describe, it, expect } from 'vitest';
import { mergeTimedBest } from '../../apps/web/src/lib/pr-index.js';

const best = (durationSec: number, distanceM: number, id: string) => ({
  durationSec,
  durationAt: `${id}-d`,
  distanceM,
  distanceAt: `${id}-m`,
  weightKg: 0,
  durationSessionId: id,
  distanceSessionId: id,
});

describe('mergeTimedBest : séance du record', () => {
  it('la séance en cours bat la durée : son id ; la distance reste celle de l’historique', () => {
    const merged = mergeTimedBest(best(60, 400, 'old'), best(90, 100, 'now'));
    expect(merged).toMatchObject({
      durationSec: 90,
      durationSessionId: 'now',
      distanceM: 400,
      distanceSessionId: 'old',
    });
  });

  it('égalité : la plus ancienne garde le record', () => {
    expect(mergeTimedBest(best(60, 0, 'old'), best(60, 0, 'now'))?.durationSessionId).toBe('old');
  });
});
