/**
 * Séances : enchaînements d'une vraie séance à la salle, là où des séries se perdaient.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';

vi.mock('../../apps/web/src/lib/training/template-editor-nav.js', () => ({
  openTemplateEditor: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));
const store = new Map<string, unknown>();
vi.mock('../../apps/web/src/deps.js', () => {
  const storage = {
    set: vi.fn(async (k: string, v: unknown) => void store.set(k, v)),
    get: vi.fn(async (k: string) => store.get(k) ?? null),
    remove: vi.fn(async (k: string) => void store.delete(k)),
    keys: vi.fn(async () => [...store.keys()]),
  };
  return { getDeps: vi.fn(async () => ({ storage })) };
});

import { getDeps } from '../../apps/web/src/deps.js';
import { seances } from '../../apps/web/src/pages/seances.page.js';
import { ACTIVE_SESSION_KEY } from '../../apps/web/src/lib/training/active-session.js';
import type { WorkoutSession, WorkoutTemplate } from '../../apps/web/src/lib/training/types.js';

const NOW = '2026-11-14T10:00:00.000Z';

const TEMPLATES: WorkoutTemplate[] = [
  {
    id: 'push',
    name: 'Push A',
    createdAt: '2026-01-01T00:00:00Z',
    exercises: [
      { exerciseId: 'bench', sets: 3, targetReps: 8, targetRpe: 8 },
      { exerciseId: 'plank', sets: 3, targetReps: 8, targetRpe: 8 },
    ],
  },
];

const set = (setIndex: number, weightKg: number, reps: number, performedAt = NOW) => ({
  setIndex,
  weightKg,
  reps,
  rpe: 8,
  performedAt,
});

const session = (over: Partial<WorkoutSession> = {}): WorkoutSession => ({
  id: 'now',
  name: 'Jambes',
  startedAt: NOW,
  entries: [{ exerciseId: 'bench', sets: [set(0, 60, 8), set(1, 60, 7)] }],
  ...over,
});

function makePage() {
  const p = seances();
  p.exercises = [
    {
      id: 'bench',
      name: 'Développé couché',
      muscles: ['chest'],
      equipment: 'barbell',
      incrementKg: 2.5,
    },
    {
      id: 'plank',
      name: 'Gainage',
      muscles: ['abs'],
      equipment: 'bodyweight',
      incrementKg: 1,
      measure: 'time',
    },
  ];
  p.templates = TEMPLATES;
  p.sessions = [
    session({
      id: 'old',
      name: 'Push A',
      templateId: 'push',
      startedAt: '2026-11-10T10:00:00.000Z',
      endedAt: '2026-11-10T11:00:00.000Z',
      durationMin: 60,
    }),
  ];
  p.todayId = 'push';
  return p;
}
type Page = ReturnType<typeof makePage>;

const dispatch = vi.fn();
const messages = () =>
  dispatch.mock.calls
    .map((c) => c[0] as CustomEvent<{ message: string }>)
    .filter((e) => e.type === STORAGE_KEYS.EVENT_NOTIFY)
    .map((e) => e.detail.message);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(NOW));
  store.clear();
  dispatch.mockClear();
  vi.stubGlobal('window', {
    dispatchEvent: dispatch,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setInterval: vi.fn(() => 1),
    clearInterval: vi.fn(),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('séance commencée : jamais remplacée par une autre', () => {
  const STARTS: Array<[string, (p: Page) => void]> = [
    ['séance libre', (p) => p.startFreeSession()],
    ['modèle', (p) => p.startFromTemplate('push')],
    ['séance générée', (p) => p.startAutoWorkout('push')],
    ['reprise de la dernière', (p) => p.quickRestartLast()],
    ['séance dupliquée', (p) => p.duplicateSession('old')],
    ['séance du jour', (p) => p.startTodaySession(true)],
  ];

  it.each(STARTS)('%s : les séries faites restent', (_, start) => {
    const p = makePage();
    p.currentSession = session();
    start(p);
    expect(p.currentSession).toEqual(session());
    expect(messages()).toEqual(["Termine d'abord la séance en cours."]);
  });

  it.each(STARTS)('%s : la séance d’hier en attente de « Reprendre » aussi', (_, start) => {
    const p = makePage();
    const snapshot = {
      session: session({ startedAt: '2026-11-13T17:00:00.000Z' }),
    } as unknown as Page['resumePrompt'];
    p.resumePrompt = snapshot;
    start(p);
    expect(p.currentSession).toBeNull();
    expect(p.resumePrompt).toBe(snapshot);
    expect(messages()).toEqual(["Termine d'abord la séance en cours."]);
  });

  it.each(STARTS)('%s : démarre si rien n’a encore été fait (mauvais modèle)', (_, start) => {
    const p = makePage();
    p.currentSession = session({ entries: [{ exerciseId: 'bench', sets: [] }] });
    start(p);
    expect(p.currentSession?.id).not.toBe('now');
  });

  it('« Programme » le lendemain d’une séance non terminée : elle attend toujours', async () => {
    store.set(ACTIVE_SESSION_KEY, {
      v: 1,
      session: session({ startedAt: '2026-11-13T17:00:00.000Z' }),
      restEndsAtMs: 0,
      restTotalSec: 90,
      restPresetSec: 90,
      savedAtMs: Date.parse('2026-11-13T17:20:00.000Z'),
    });
    store.set(STORAGE_KEYS.TRAINING_TEMPLATES, TEMPLATES);
    vi.stubGlobal('document', { addEventListener: vi.fn(), getElementById: () => null });
    const wanted = new Map([[STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE as string, 'push']]);
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => wanted.get(k) ?? null,
      removeItem: (k: string) => void wanted.delete(k),
    });
    const p = seances();
    (p as unknown as { $watch: () => void }).$watch = () => {};
    await p.init();
    expect(p.templates.map((t) => t.id)).toContain('push');
    expect(p.currentSession).toBeNull();
    expect(p.resumePrompt?.session.entries[0]!.sets).toHaveLength(2);
    expect(messages()).toEqual(["Termine d'abord la séance en cours."]);
  });
});

describe('« Sauver » oublié en partant', () => {
  const at = (min: number, day = 13): string =>
    new Date(Date.UTC(2026, 10, day, 17, min)).toISOString();
  const trained = () =>
    session({
      startedAt: at(0),
      entries: [
        { exerciseId: 'bench', sets: [set(0, 60, 8, at(10)), set(1, 60, 7, at(14))] },
        { exerciseId: 'plank', sets: [{ ...set(0, 0, 0, at(52)), durationSec: 60 }] },
      ],
    });

  it('terminée le lendemain : la séance s’arrête à la dernière série, durée et calories justes', async () => {
    const p = makePage();
    p.userProfile = { weightKg: 80 } as Page['userProfile'];
    p.currentSession = trained(); // 17 h → dernière série 17 h 52, « Sauver » à 11 h le lendemain
    await p.saveCurrentSession();
    const saved = p.sessions.at(-1)!;
    expect(saved).toMatchObject({ startedAt: at(0), endedAt: at(52), durationMin: 52 });
    // 52 min d'effort modéré à 80 kg : quelques centaines de kcal, pas des milliers.
    expect(saved.caloriesKcal).toBeGreaterThan(200);
    expect(saved.caloriesKcal).toBeLessThan(450);
    expect(messages().at(-1)).toMatch(/^Séance sauvegardée — 52 min/);
  });

  it('terminée après les étirements : l’heure du bouton compte, comme avant', async () => {
    vi.setSystemTime(new Date(at(92)));
    const p = makePage();
    p.currentSession = trained();
    await p.saveCurrentSession();
    expect(p.sessions.at(-1)).toMatchObject({ endedAt: at(92), durationMin: 92 });
  });

  it('reprise le lendemain : la nuit ne compte pas dans la durée', async () => {
    vi.setSystemTime(new Date(at(20, 14)));
    const p = makePage();
    const s = trained();
    p.currentSession = {
      ...s,
      entries: [...s.entries, { exerciseId: 'row', sets: [set(0, 50, 8, at(5, 14))] }],
    };
    await p.saveCurrentSession();
    // 52 min la veille, puis 15 min depuis la série du jour.
    expect(p.sessions.at(-1)).toMatchObject({ endedAt: at(20, 14), durationMin: 67 });
  });

  it('séries notées d’un coup à la fin : toute la séance compte', async () => {
    vi.setSystemTime(new Date(at(80)));
    const p = makePage();
    p.currentSession = session({
      startedAt: at(0),
      entries: [{ exerciseId: 'bench', sets: [set(0, 60, 8, at(79)), set(1, 60, 7, at(79))] }],
    });
    await p.saveCurrentSession();
    expect(p.sessions.at(-1)).toMatchObject({ endedAt: at(80), durationMin: 80 });
  });
});

describe('résumé de fin de séance', () => {
  it('la page remonte jusqu’à lui ; si rien n’a pu s’enregistrer, elle ne bouge pas', async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const p = makePage();
    p.currentSession = session();
    const { storage } = await getDeps();
    vi.mocked(storage.set).mockRejectedValueOnce(new Error('idb'));
    await p.saveCurrentSession();
    expect(p.currentSession).not.toBeNull();
    expect(scrollTo).not.toHaveBeenCalled();

    await p.saveCurrentSession();
    expect(p.justSavedSessionId).toBe('now');
    expect(scrollTo.mock.calls).toEqual([[0, 0]]);
  });
});

describe('exercice retiré par erreur (corbeille à côté du menu)', () => {
  const superset = () =>
    session({
      entries: [
        { exerciseId: 'bench', group: 'ss1', sets: [set(0, 60, 8), set(1, 60, 7)] },
        { exerciseId: 'row', group: 'ss1', sets: [set(0, 50, 10)] },
        { exerciseId: 'plank', sets: [] },
      ],
    });

  it('« Annuler » le remet à sa place avec ses séries et son superset', () => {
    const p = makePage();
    p.currentSession = superset();
    p.removeExercise('bench');
    expect(p.currentExerciseIds()).toEqual(['row', 'plank']);
    expect(p.undoLabel()).toBe('Exercice retiré');
    p.undoDeleteSet();
    expect(p.currentSession).toEqual(superset());
    expect(p.undoSet).toBeNull();
  });

  it('ce qui a été fait entre-temps reste', () => {
    const p = makePage();
    p.currentSession = superset();
    p.removeExercise('row');
    p.selectedExerciseId = 'curl';
    p.addExerciseToSession();
    p.draft = { ...p.draft, weightKg: 62.5, reps: 6, rpe: 9 };
    p.addSet('bench');
    p.undoDeleteSet();
    expect(p.currentExerciseIds()).toEqual(['bench', 'row', 'plank', 'curl']);
    expect(p.currentEntries.map((e) => e.sets.length)).toEqual([3, 1, 0, 0]);
    expect(p.currentEntries.map((e) => e.group)).toEqual(['ss1', 'ss1', undefined, undefined]);
  });

  it('dernière série supprimée puis exercice retiré : « Annuler » ramène l’exercice', () => {
    const p = makePage();
    p.currentSession = superset();
    p.swipeDeleteSet('row', 0);
    expect(p.undoLabel()).toBe('Série supprimée');
    p.removeExercise('row');
    p.undoDeleteSet();
    expect(p.currentExerciseIds()).toEqual(['bench', 'row', 'plank']);
  });
});
