/**
 * Calculs sur tout l'historique : jamais à travers les proxys réactifs d'Alpine.
 *
 * Chaque lecture d'une séance par `this.sessions` crée et traverse un proxy (dix fois plus
 * lent) : sur trois ans de séances, ouvrir l'accueil, Séances ou Progression y passait des
 * centaines de millisecondes. Ici la vraie réactivité (celle qu'Alpine embarque) enveloppe
 * les composants, et l'on compte les lectures de séances faites par un proxy (`Reflect.get`,
 * qu'il appelle à chaque lecture) : aucune, et le même résultat que sur des données brutes.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { reactive, toRaw } from '@vue/reactivity';
import { InMemoryStorage } from '../helpers/stubs.js';

const storage = new InMemoryStorage();
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/lib/notify.js', () => ({ notify: vi.fn() }));
vi.mock('../../apps/web/src/lib/lazy-component.js', () => ({
  loadMuscleMap: vi.fn(async () => {}),
  loadStrengthGoals: vi.fn(async () => {}),
  loadTrainingCalendar: vi.fn(async () => {}),
}));
vi.mock('../../apps/web/src/lib/training/template-editor-nav.js', () => ({
  openTemplateEditor: vi.fn(),
}));

import { STORAGE_KEYS, parseRecapPeriod } from '@kinetic/core';
import type { Exercise, WorkoutSession } from '../../apps/web/src/lib/training/types.js';
const { seances } = await import('../../apps/web/src/pages/seances.page.js');
const { progression } = await import('../../apps/web/src/pages/progression.page.js');
const { bilan } = await import('../../apps/web/src/pages/bilan.page.js');
const { strengthGoals } = await import('../../apps/web/src/components/strength-goals.js');
const { muscleMap } = await import('../../apps/web/src/components/muscle-map.js');
const { exercisePicker } = await import('../../apps/web/src/components/exercise-picker.js');
const { goalsStore } = await import('../../apps/web/src/stores/goals.js');

const NOW = new Date('2026-11-29T10:00:00Z');
const EXERCISES: Exercise[] = [
  {
    id: 'bp',
    name: 'Développé couché',
    muscles: ['chest'],
    equipment: 'barbell',
    incrementKg: 2.5,
  },
  { id: 'sq', name: 'Squat', muscles: ['quads'], equipment: 'barbell', incrementKg: 2.5 },
  { id: 'row', name: 'Rowing', muscles: ['back'], equipment: 'barbell', incrementKg: 2.5 },
  { id: 'curl', name: 'Curl', muscles: ['biceps'], equipment: 'dumbbell', incrementKg: 1 },
];

/** 120 séances, une tous les deux jours jusqu'à la veille ; charges en hausse lente. */
function history(): WorkoutSession[] {
  return Array.from({ length: 120 }, (_, i) => {
    const at = new Date(NOW.getTime() - (239 - 2 * i) * 86_400_000).toISOString();
    return {
      id: `s${i}`,
      name: 'Séance',
      startedAt: at,
      endedAt: at,
      durationMin: 60,
      entries: EXERCISES.map((ex, k) => ({
        exerciseId: ex.id,
        sets: [0, 1, 2].map((n) => ({
          setIndex: n,
          weightKg: 20 * (k + 1) + Math.floor(i / 12) * 2.5,
          reps: 6 + ((i + n) % 4),
          rpe: 8,
          performedAt: at,
        })),
      })),
    } as WorkoutSession;
  });
}

/** Lectures de l'historique (séances, exercices faits, séries) passées par un proxy pendant `run`. */
async function proxiedReads(sessions: WorkoutSession[], run: () => unknown): Promise<number> {
  const parts = new Set<object>();
  for (const s of sessions) {
    parts.add(s).add(s.entries);
    for (const e of s.entries) parts.add(e).add(e.sets);
  }
  const spy = vi.spyOn(Reflect, 'get');
  try {
    await run();
    return spy.mock.calls.filter(([target]) => parts.has(target)).length;
  } finally {
    spy.mockRestore();
  }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.stubGlobal('window', {
    Alpine: { raw: toRaw },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
    matchMedia: () => ({ matches: false }),
    location: { search: '' },
  });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  vi.stubGlobal('document', { getElementById: () => null, querySelector: () => null });
  vi.stubGlobal('requestAnimationFrame', vi.fn());
  await storage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/**
 * Même calcul sur le composant tel quel (données brutes) et enveloppé par la réactivité :
 * résultat identique, et au plus `max` lectures de l'historique par un proxy.
 */
async function check<C extends object>(
  create: () => C,
  fill: (c: C, sessions: WorkoutSession[]) => void,
  read: (c: C) => unknown,
  max = 0,
): Promise<void> {
  const plain = create();
  fill(plain, history());
  const expected = JSON.stringify(await read(plain));
  const sessions = history();
  const live = reactive(create()) as C;
  fill(live, sessions);
  let result: unknown;
  const reads = await proxiedReads(sessions, async () => {
    result = await read(live);
  });
  expect(JSON.stringify(result)).toBe(expected);
  expect(expected.length).toBeGreaterThan(2);
  expect(reads).toBeLessThanOrEqual(max);
}

describe('historique lu brut, même résultat', () => {
  it('Séances : semaine allégée, charge du jour, dernière fois, référence', () =>
    check(
      seances,
      (p, sessions) => {
        p.sessions = sessions;
        p.exercises = EXERCISES;
      },
      (p) => [
        p.deload(),
        EXERCISES.map(({ id }) => [
          p._decisionFor(id),
          p.lastTime(id),
          p._refTime(id),
          p.exerciseName(id),
        ]),
      ],
      // Seulement la version des caches (identifiant et dates de la dernière séance).
      60,
    ));

  it('Séances : après une suppression, la liste reste brute', async () => {
    const sessions = history();
    for (const s of sessions) await storage.set(STORAGE_KEYS.TRAINING_SESSION(s.id), s);
    const p = reactive(seances());
    p.sessions = sessions;
    await p.deleteSession('s0');
    expect(p.sessions).toHaveLength(119);
    expect(toRaw(p.sessions)[5]).toBe(sessions[6]);
  });

  it('Progression : activité, régularité, durée, comparaison de périodes', () =>
    check(
      progression,
      (p, sessions) => {
        p.sessions = sessions;
        p.exercises = EXERCISES;
        p.setPreset('month');
      },
      (p) => [
        p.heatmapGrid,
        p.longestStreak,
        p.avgSessionsPerWeek,
        p.avgDurationMin,
        p.sessionsInLastWeeks(4),
        p.comparison,
        p.exerciseName('curl'),
      ],
    ));

  it('Objectifs de force : lecture, progression et choix d’exercice', async () => {
    const goals = [
      { id: 'g1', exerciseId: 'bp', kind: 'weight', targetKg: 200, createdAt: '2026-01-01' },
      { id: 'g2', exerciseId: 'sq', kind: 'e1rm', targetKg: 60, createdAt: '2026-01-01' },
    ];
    await storage.set(STORAGE_KEYS.STRENGTH_GOALS, goals);
    await check(
      () => Object.assign(strengthGoals(), { goals }),
      (c, sessions) => {
        c.sessions = sessions;
        c.exercises = EXERCISES;
      },
      (c) => {
        c._refresh();
        return c.statuses;
      },
    );
  });

  it('Carte des muscles : volume et fatigue', () =>
    check(
      muscleMap,
      (c, sessions) => c.sync(sessions, EXERCISES),
      (c) => [c.map, c.fatigue],
    ));

  it('Sélecteur d’exercice : exercices récents', async () => {
    const sessions = history();
    const picker = exercisePicker();
    // Les séances lui viennent de la page, donc à travers la réactivité.
    const reads = await proxiedReads(sessions, () =>
      picker.sync(EXERCISES, reactive(sessions) as WorkoutSession[], []),
    );
    expect(picker._recent).toEqual(['bp', 'sq', 'row', 'curl']);
    expect(reads).toBe(0);
  });

  it('Objectifs de la semaine et bilan', async () => {
    await check(
      goalsStore,
      (s, sessions) => {
        s._sessionsCache = sessions as never;
      },
      (s) => s._applyState(s._sessionsCache),
    );
    await check(
      bilan,
      (p, sessions) => {
        p.sessions = sessions;
        p.exercises = EXERCISES;
        p.period = parseRecapPeriod('2026-11', NOW);
      },
      (p) => {
        p._compute();
        return p.recap;
      },
    );
  });
});
