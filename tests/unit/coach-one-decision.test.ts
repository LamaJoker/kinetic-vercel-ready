/**
 * Charge proposée et alerte de stagnation viennent de la même décision (decideExercise) :
 * Séances et Progression ne peuvent plus se contredire.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const storage = vi.hoisted(() => ({
  set: vi.fn(async () => {}),
  get: vi.fn(async () => null),
  remove: vi.fn(async () => {}),
  keys: vi.fn(async () => []),
}));
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

import { progression } from '../../apps/web/src/pages/progression.page.js';
import { seances } from '../../apps/web/src/pages/seances.page.js';
import type {
  Exercise,
  WorkoutSession,
  WorkoutTemplate,
} from '../../apps/web/src/lib/training/types.js';

// « Aujourd'hui » figé peu après l'historique de test : sinon la règle de reprise
// après une pause (planNextLoad, 10 jours et plus) allégerait toutes les charges.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

const SQUAT: Exercise = {
  id: 'sq',
  name: 'Squat',
  muscles: ['quads'],
  equipment: 'barbell',
  incrementKg: 5,
};

const tpl = (id: string, name: string, reps: number, weightKg: number): WorkoutTemplate => ({
  id,
  name,
  createdAt: '2026-01-01T00:00:00Z',
  exercises: [
    { exerciseId: 'sq', sets: 3, targetReps: reps, targetRpe: 8, targetWeightKg: weightKg },
  ],
});
const LEGS_B = tpl('tpl-b', 'Legs B', 12, 70);

const past = (
  id: string,
  t: WorkoutTemplate,
  day: number,
  weightKg: number,
  reps: number,
): WorkoutSession => {
  const at = `2026-11-${day}T10:00:00Z`;
  return {
    id,
    name: t.name,
    templateId: t.id,
    startedAt: at,
    endedAt: `2026-11-${day}T11:00:00Z`,
    entries: [
      {
        exerciseId: 'sq',
        sets: [0, 1].map((setIndex) => ({ setIndex, weightKg, reps, rpe: 8, performedAt: at })),
      },
    ],
  };
};

/** 4 séances identiques à 5 jours d'écart, à la charge et aux reps données. */
const four = (kg: number, reps: number, rpe: number) =>
  [14, 19, 24, 29].map((day) => {
    const s = past(`s${day}`, LEGS_B, day, kg, reps);
    return {
      ...s,
      entries: s.entries.map((e) => ({ ...e, sets: e.sets.map((x) => ({ ...x, rpe })) })),
    };
  });

function pages(sessions: WorkoutSession[]) {
  const s = seances();
  Object.assign(s, { exercises: [SQUAT], templates: [LEGS_B], sessions });
  s.startFromTemplate('tpl-b');
  const p = progression();
  Object.assign(p, { exercises: [SQUAT], templates: [LEGS_B], sessions });
  return { s, p };
}

describe('Séances et Progression : une seule décision par exercice', () => {
  it('haut de fourchette : la charge monte, aucune des deux pages ne parle de plateau', () => {
    const { s, p } = pages(four(70, 16, 8));
    expect(s._planFor('sq')!.weightKg).toBeGreaterThan(70);
    expect(s.plateauLabel('sq')).toBe('');
    expect(p.plateau('sq')).toBeNull();
  });

  it('vraie stagnation : la même alerte sur les deux pages, la charge reste', () => {
    const { s, p } = pages(four(70, 13, 8));
    expect(s._planFor('sq')!.weightKg).toBe(70);
    expect(s.plateauLabel('sq')).toBe('Plateau depuis 4 séances');
    expect(p.plateau('sq')).toMatchObject({ exerciseId: 'sq', sessions: 4 });
  });

  it('charges d’un programme publié : c’est lui qui décide, aucune alerte de stagnation', () => {
    const lifts = [{ ref: 'squat' as const, role: 0, exerciseId: 'sq', base: 90, oneRm: 100 }];
    const planned = four(70, 13, 8).map((s) => ({
      ...s,
      program: { id: '531-bbb', week: 0, session: 3, lifts },
    }));
    expect(pages(planned).p.plateau('sq')).toBeNull();
    // Programme quitté : le coach reprend la main dès la séance suivante.
    const { program: _program, ...own } = planned.at(-1)!;
    expect(pages([...planned.slice(0, -1), own]).p.plateau('sq')).not.toBeNull();
  });

  it('fatigue : une séance plus légère proposée, expliquée, sans alerte en plus', () => {
    const { s, p } = pages(four(70, 13, 9));
    expect(s._planFor('sq')!.weightKg).toBeLessThan(70);
    expect(s.planReason('sq')).toContain('puis retour à 70 kg');
    expect(s.planDetails('sq').at(-1)).toContain('retour à ta charge d’avant');
    expect(s.plateauLabel('sq')).toBe('');
    expect(p.plateau('sq')).toBeNull();
  });

  it('alerte masquée : elle disparaît tout de suite, sans changer la charge', async () => {
    const { s } = pages(four(70, 13, 8));
    expect(s.plateauLabel('sq')).not.toBe('');
    await s.hidePlateau('sq');
    expect(s.plateauLabel('sq')).toBe('');
    expect(s._planFor('sq')!.weightKg).toBe(70);
  });
});
