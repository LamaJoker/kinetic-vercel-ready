/**
 * Retour bêta (Paul) : « Ça compte PR quand tu fais la même perf que la dernière
 * fois. » Une série n'est un nouveau record que si elle BAT strictement le meilleur
 * de l'historique (séance en cours exclue) ; dans la séance, seule la première série
 * qui atteint le nouveau maximum porte le badge. Même règle pour les records
 * chronométrés et pour les repères « record » des courbes (la première fois garde
 * le record, une égalité plus tard n'en est pas un).
 */
import { describe, it, expect, vi } from 'vitest';
import { InMemoryStorage } from '../helpers/stubs.js';
import type { SetEntry, WorkoutSession } from '../../apps/web/src/lib/training/types.js';

const storage = new InMemoryStorage();
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/lib/notify.js', () => ({ notify: vi.fn() }));
vi.mock('../../apps/web/src/lib/training/template-editor-nav.js', () => ({
  openTemplateEditor: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

const { prSetIndex, timedPrSetIndexes } = await import('../../apps/web/src/lib/pr-index.js');
const { seances } = await import('../../apps/web/src/pages/seances.page.js');
const { progression } = await import('../../apps/web/src/pages/progression.page.js');

const set = (setIndex: number, weightKg: number, reps: number, extra: Partial<SetEntry> = {}) =>
  ({ setIndex, weightKg, reps, rpe: 8, performedAt: '', ...extra }) as SetEntry;

const session = (id: string, day: string, sets: SetEntry[], exerciseId = 'leg'): WorkoutSession =>
  ({
    id,
    name: id,
    startedAt: `${day}T10:00:00Z`,
    endedAt: `${day}T11:00:00Z`,
    entries: [{ exerciseId, sets }],
  }) as WorkoutSession;

describe('prSetIndex : record de la séance en cours', () => {
  it('égalité avec l’historique : pas de record', () => {
    expect(prSetIndex(100, [set(0, 75, 10)])).toBe(-1); // 75 × (1 + 10/30) = 100
  });

  it('bat l’historique : seule la première série au nouveau maximum', () => {
    const sets = [set(0, 80, 10), set(1, 80, 10), set(2, 70, 10)];
    expect(prSetIndex(100, sets)).toBe(0);
  });

  it('progression dans la séance : le badge suit le meilleur', () => {
    const sets = [set(0, 80, 10), set(1, 85, 10), set(2, 85, 10)];
    expect(prSetIndex(100, sets)).toBe(1);
  });

  it('échauffements ignorés ; premier essai (sans historique) : pas de record', () => {
    expect(prSetIndex(100, [set(0, 200, 5, { kind: 'warmup' }), set(1, 60, 5)])).toBe(-1);
    expect(prSetIndex(undefined, [set(0, 60, 5)])).toBe(-1);
    expect(prSetIndex(0, [set(0, 60, 5)])).toBe(-1);
  });
});

describe('timedPrSetIndexes : records chronométrés', () => {
  const history = {
    durationSec: 60,
    durationAt: '',
    distanceM: 400,
    distanceAt: '',
    weightKg: 0,
  };
  const t = (i: number, durationSec: number, distanceM = 0) =>
    set(i, 0, 0, { durationSec, distanceM });

  it('égalité de durée ou de distance : pas de record', () => {
    expect(timedPrSetIndexes(history, [t(0, 60, 400)])).toEqual({ duration: -1, distance: -1 });
  });

  it('première série au nouveau maximum seulement', () => {
    const r = timedPrSetIndexes(history, [t(0, 70), t(1, 70), t(2, 65, 500), t(3, 50, 500)]);
    expect(r).toEqual({ duration: 0, distance: 2 });
  });

  it('sans historique : pas de record', () => {
    expect(timedPrSetIndexes(null, [t(0, 70)])).toEqual({ duration: -1, distance: -1 });
  });
});

describe('Séances : badge PR des séries', () => {
  function page(current: SetEntry[]) {
    const p = seances();
    p.exercises = [
      { id: 'leg', name: 'Presse', muscles: ['quads'], equipment: 'machine', incrementKg: 5 },
      { id: 'plank', name: 'Gainage', muscles: ['core'], measure: 'duration' },
    ] as never;
    p.sessions = [
      session('s1', '2026-11-01', [set(0, 75, 10)]),
      session('s2', '2026-11-08', [set(0, 0, 0, { durationSec: 60 })], 'plank'),
    ];
    p.currentSession = {
      id: 'now',
      name: 'En cours',
      startedAt: new Date().toISOString(),
      entries: [
        { exerciseId: 'leg', sets: current },
        { exerciseId: 'plank', sets: [set(0, 0, 0, { durationSec: 60 })] },
      ],
    };
    return p;
  }

  it('même perf que la dernière fois : ni badge, ni célébration', () => {
    const p = page([set(0, 75, 10), set(1, 75, 10)]);
    const entry = p.currentSession!.entries[0]!;
    expect(p.isSetPr(entry, entry.sets[0]!)).toBe(false);
    expect(p.isSetPr(entry, entry.sets[1]!)).toBe(false);
    expect(p.isNewPr('leg', 75, 10)).toBe(false);
    const plank = p.currentSession!.entries[1]!;
    expect(p.isTimedSetPr(plank, plank.sets[0]!)).toBe(false);
  });

  it('record battu deux fois à l’identique : un seul badge, sur la première', () => {
    const p = page([set(0, 80, 10), set(1, 80, 10)]);
    const entry = p.currentSession!.entries[0]!;
    expect(p.isSetPr(entry, entry.sets[0]!)).toBe(true);
    expect(p.isSetPr(entry, entry.sets[1]!)).toBe(false);
    // Refaire 80 × 10 n'est plus un record (déjà fait dans la séance).
    expect(p.isNewPr('leg', 80, 10)).toBe(false);
    expect(p.isNewPr('leg', 82.5, 10)).toBe(true);
  });

  it('courbe Progression & records : un seul repère record à égalité (le premier)', () => {
    const p = page([]);
    p.currentSession = null;
    p.sessions = [
      session('a', '2026-11-01', [set(0, 75, 10)]),
      session('b', '2026-11-08', [set(0, 70, 10)]),
      session('c', '2026-11-15', [set(0, 75, 10)]),
    ];
    p.progressExerciseId = 'leg';
    const svg = p.progressSvg();
    expect(svg.match(/fill-kinetic-gold/g)).toHaveLength(1);
    expect(svg).toMatch(/fill-kinetic-gold[^>]*><title>[^<]*1er nov/);
  });
});

describe('Progression › Force : le record reste à la première fois', () => {
  it('dernière séance à égalité : le repère record reste sur la première', () => {
    const p = progression();
    p.sessions = [
      session('a', '2026-11-01', [set(0, 75, 10)]),
      session('b', '2026-11-08', [set(0, 70, 10)]),
      session('c', '2026-11-15', [set(0, 75, 10)]),
    ];
    p.selectedExerciseId = 'leg';
    const svg = p.forceSvg();
    expect(svg).toMatch(/<title>Record 1er nov/);
  });
});
