/** Feuille « Historique » d'un exercice : volume par séance et semaine contre semaine. */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn() }));

import { weekLabel, workLabel } from '../../apps/web/src/pages/seances/exercise-history.js';

describe('volume dans la feuille Historique', () => {
  it('par séance : volume en charge, reps au poids du corps, rien en chrono', () => {
    expect(workLabel(1856, 'kg')).toBe('Volume 1 856 kg');
    expect(workLabel(22, 'reps')).toBe('22 reps au total');
    expect(workLabel(0, 'kg')).toBe('');
    expect(workLabel(60, null)).toBe('');
  });

  it('semaine contre semaine : pourcentage seulement à nombre de séances comparable', () => {
    const w = { unit: 'kg' as const, thisWeek: 2400, lastWeek: 2100, thisCount: 2, lastCount: 2 };
    expect(weekLabel(w)).toBe('Cette semaine : 2 400 kg · semaine dernière : 2 100 kg (+14 %)');
    expect(weekLabel({ ...w, thisWeek: 1800 })).toBe(
      'Cette semaine : 1 800 kg · semaine dernière : 2 100 kg (−14 %)',
    );
    // Semaine entamée (1 séance contre 2) : pas de « baisse » trompeuse.
    expect(weekLabel({ ...w, thisWeek: 1200, thisCount: 1 })).toBe(
      'Cette semaine : 1 200 kg · semaine dernière : 2 100 kg',
    );
    expect(weekLabel({ unit: 'reps', thisWeek: 22, lastWeek: 0, thisCount: 1, lastCount: 0 })).toBe(
      'Cette semaine : 22 reps · semaine dernière : aucune séance',
    );
    expect(weekLabel({ ...w, thisWeek: 0, thisCount: 0 })).toBe(
      'Cette semaine : pas encore · semaine dernière : 2 100 kg',
    );
    expect(weekLabel(null)).toBe('');
  });
});
