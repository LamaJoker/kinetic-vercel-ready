/**
 * Charge max disponible (haltères jusqu'à 64 kg) : le coach ne propose jamais plus,
 * et une fois la charge max atteinte, il fait progresser en reps. Réglée depuis
 * « Pourquoi ? » (« Je n'ai pas plus lourd », ±, Retirer), stockée par exercice.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';

const store = vi.hoisted(() => new Map<string, unknown>());
const storage = vi.hoisted(() => ({
  set: vi.fn(async (k: string, v: unknown) => {
    store.set(k, v);
  }),
  get: vi.fn(async (k: string) => store.get(k) ?? null),
  remove: vi.fn(async () => {}),
  keys: vi.fn(async () => []),
}));
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

import { seances } from '../../apps/web/src/pages/seances.page.js';
import { normalizeLoadCaps } from '../../apps/web/src/pages/seances/load-plan.js';
import type {
  Exercise,
  WorkoutSession,
  WorkoutTemplate,
} from '../../apps/web/src/lib/training/types.js';

beforeEach(() => {
  store.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const IBP: Exercise = {
  id: 'ibp',
  name: 'Incline Bench Press',
  muscles: ['chest'],
  equipment: 'dumbbell',
  incrementKg: 2,
};
const PUSH: WorkoutTemplate = {
  id: 'tpl-push',
  name: 'Push',
  createdAt: '2026-01-01T00:00:00Z',
  exercises: [{ exerciseId: 'ibp', sets: 3, targetReps: 10, targetRpe: 8 }],
};
const done = (day: number, weightKg: number, reps: number): WorkoutSession => {
  const at = `2026-12-0${day}T10:00:00Z`;
  return {
    id: `s${day}`,
    name: 'Push',
    templateId: PUSH.id,
    startedAt: at,
    endedAt: `2026-12-0${day}T11:00:00Z`,
    entries: [
      {
        exerciseId: 'ibp',
        sets: [0, 1, 2].map((setIndex) => ({ setIndex, weightKg, reps, rpe: 8, performedAt: at })),
      },
    ],
  };
};

function page(sessions: WorkoutSession[]) {
  const p = seances();
  p.exercises = [IBP];
  p.templates = [PUSH];
  p.sessions = sessions;
  p.startFromTemplate(PUSH.id);
  return p;
}

describe('charge max disponible', () => {
  it('fourchette remplie à 64 kg sans charge max : +2 kg (66 kg)', () => {
    expect(page([done(8, 64, 14)]).planLabel('ibp')).toBe('66 kg × 10');
  });

  it('« Je n’ai pas plus lourd » : 64 kg gardés, une rep de plus, enregistré', async () => {
    const p = page([done(6, 60, 12), done(8, 64, 14)]);
    await p.setLoadCap('ibp');
    expect(p.loadCapLabel('ibp')).toBe('Charge max dispo : 64 kg');
    expect(p.planLabel('ibp')).toBe('64 kg × 15');
    expect(p.planReason('ibp')).toBe('Charge max (64 kg) : vise 15 reps.');
    expect(store.get(STORAGE_KEYS.LOAD_CAPS)).toEqual({ ibp: 64 });
  });

  it('± un pas, puis Retirer (0 gardé pour la synchro)', async () => {
    const p = page([done(8, 64, 14)]);
    await p.setLoadCap('ibp');
    await p.stepLoadCap('ibp', 1);
    expect(p.loadCapLabel('ibp')).toBe('Charge max dispo : 66 kg');
    await p.clearLoadCap('ibp');
    expect(p.hasLoadCap('ibp')).toBe(false);
    expect(p.loadCapLabel('ibp')).toBe('Charge max dispo : aucune');
    expect(store.get(STORAGE_KEYS.LOAD_CAPS)).toEqual({ ibp: 0 });
    expect(p.planLabel('ibp')).toBe('66 kg × 10');
  });

  it('lecture du stockage : valeurs invalides et 0 écartés', () => {
    expect(normalizeLoadCaps({ ibp: 64, ohp: 0, bp: 'x', dip: -2, sq: 22.5 })).toEqual({
      ibp: 64,
      sq: 22.5,
    });
    expect(normalizeLoadCaps(null)).toEqual({});
    expect(normalizeLoadCaps([1, 2])).toEqual({});
  });
});
