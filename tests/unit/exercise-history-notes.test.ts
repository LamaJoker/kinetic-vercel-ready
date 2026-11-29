/**
 * Notes des séries dans la feuille « Historique » d'un exercice
 * (packages/core/src/domain/exercise-history.domain.ts, champ `notes`).
 */
import { describe, it, expect } from 'vitest';
import { exerciseHistory } from '../../packages/core/src/domain/exercise-history.domain.js';

interface S {
  weightKg: number;
  reps: number;
  kind?: 'warmup';
  durationSec?: number;
  note?: string;
}
const set = (weightKg: number, reps: number, extra: Partial<S> = {}): S => ({
  weightKg,
  reps,
  ...extra,
});
const session = (
  id: string,
  startedAt: string,
  entries: Array<{ exerciseId: string; sets: S[] }>,
) => ({
  id,
  startedAt,
  entries,
});

describe('historique d’un exercice : notes des séries', () => {
  it('numérotées parmi les séries de travail, échauffements à part, dans l’ordre', () => {
    const h = exerciseHistory(
      [
        session('a', '2026-11-03T10:00:00Z', [
          {
            exerciseId: 'sq',
            sets: [
              set(60, 5, { kind: 'warmup', note: 'hanches raides' }),
              set(100, 5),
              set(100, 5, { note: '  genou un peu sensible  ' }),
              set(100, 4, { note: '   ' }),
            ],
          },
        ]),
        session('b', '2026-11-10T10:00:00Z', [{ exerciseId: 'sq', sets: [set(102.5, 5)] }]),
      ],
      'sq',
    );
    expect(h.recent.map((r) => r.sessionId)).toEqual(['b', 'a']);
    expect(h.recent[0]!.notes).toEqual([]);
    expect(h.recent[1]!.notes).toEqual([
      { setNumber: 1, text: 'hanches raides', warmup: true },
      { setNumber: 2, text: 'genou un peu sensible' },
    ]);
  });

  it('exercice présent deux fois dans la séance (superset) : numérotation continue', () => {
    const h = exerciseHistory(
      [
        session('a', '2026-11-03T10:00:00Z', [
          { exerciseId: 'bp', sets: [set(80, 8, { note: 'pause' })] },
          { exerciseId: 'row', sets: [set(60, 10, { note: 'autre exercice' })] },
          { exerciseId: 'bp', sets: [set(80, 8), set(80, 7, { note: 'dernière dure' })] },
        ]),
      ],
      'bp',
    );
    expect(h.recent[0]!.notes).toEqual([
      { setNumber: 1, text: 'pause' },
      { setNumber: 3, text: 'dernière dure' },
    ]);
  });

  it('séries chronométrées : notes reprises ; anciennes séances sans note : liste vide', () => {
    const h = exerciseHistory(
      [
        session('a', '2026-11-03T10:00:00Z', [
          { exerciseId: 'plank', sets: [set(0, 0, { durationSec: 60, note: 'dos plat' })] },
        ]),
      ],
      'plank',
    );
    expect(h.recent[0]!.notes).toEqual([{ setNumber: 1, text: 'dos plat' }]);
  });
});
