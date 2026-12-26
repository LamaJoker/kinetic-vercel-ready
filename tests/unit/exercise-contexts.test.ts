/**
 * Contexte de charge d'une séance de programme publié : même type que la séance une fois
 * enregistrée, pour que ses références soient les siennes, et non celles d'un autre jour.
 */
import { describe, expect, it } from 'vitest';
import { sessionTypeMap } from '@kinetic/core';
import { exerciseContexts, templateContexts } from '../../apps/web/src/lib/exercise-contexts.js';
import type {
  SessionPlan,
  WorkoutSession,
  WorkoutTemplate,
} from '../../apps/web/src/lib/training/types.js';

const AT = '2026-12-14T10:00:00.000Z';
const lifts = [{ ref: 'squat' as const, role: 0, exerciseId: 'sq', base: 126, oneRm: 140 }];
const PLAN: SessionPlan = {
  id: 'Squat',
  name: 'Squat',
  createdAt: AT,
  exercises: [
    { exerciseId: 'sq', sets: 1, targetReps: 5, targetRpe: 8 },
    { exerciseId: 'situp', sets: 5, targetReps: 10, targetRpe: 8 },
  ],
  program: { id: '531-bbb', week: 0, session: 3, lifts },
};
const done = (extra: Partial<WorkoutSession> = {}): WorkoutSession => ({
  id: 's1',
  name: PLAN.name,
  startedAt: AT,
  endedAt: AT,
  program: PLAN.program!,
  entries: PLAN.exercises.map((e) => ({
    exerciseId: e.exerciseId,
    sets: [{ setIndex: 0, weightKg: 100, reps: 5, rpe: 8, performedAt: AT }],
  })),
  ...extra,
});
const own = (name: string): WorkoutTemplate => ({
  id: 'tpl-1',
  name,
  createdAt: AT,
  exercises: PLAN.exercises,
});

describe('séance d’un programme publié', () => {
  it('type : celui de la séance enregistrée, avec ou sans modèle du même nom', () => {
    const typeKey = (session: WorkoutSession, templates: WorkoutTemplate[]) => {
      const plan = session.templateId ? { ...PLAN, id: session.templateId } : PLAN;
      const [squat] = templateContexts(plan, [session], [], templates, 'hypertrophie');
      expect(squat!.ctx.typeKey).toBe(sessionTypeMap([session], templates).get('s1')!.key);
      return squat!.ctx.typeKey;
    };
    expect(typeKey(done(), [])).toBe('n:squat');
    expect(typeKey(done(), [own('Haut du corps')])).toBe('n:squat');
    expect(typeKey(done({ templateId: 'tpl-1' }), [own('Squat')])).toBe('t:tpl-1');
  });

  it('décidés par le programme : ses mouvements, pas ses compléments, tant qu’on le suit', () => {
    const planned = (sessions: WorkoutSession[]) =>
      [...exerciseContexts(sessions, [], [], 'hypertrophie')]
        .filter(([, ctx]) => ctx.planned)
        .map(([id]) => id);
    expect(planned([done()])).toEqual(['sq']);
    const { program: _program, ...free } = done({
      id: 's2',
      startedAt: '2026-12-15T10:00:00.000Z',
    });
    expect(planned([done(), free])).toEqual([]);
    expect(planned([free, done({ id: 's3', startedAt: '2026-12-16T10:00:00.000Z' })])).toEqual([
      'sq',
    ]);
  });
});
