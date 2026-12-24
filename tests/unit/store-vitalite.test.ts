import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: vi.fn(),
}));

import { getDeps } from '../../apps/web/src/deps.js';
import { vitaliteStore } from '../../apps/web/src/stores/vitalite.js';
import * as kineticCore from '@kinetic/core';
import {
  InMemoryStorage,
  FakeClock,
  SequentialIdGenerator,
  SpyNotifier,
} from '../helpers/stubs.js';

function makeMockDeps(overrides: Partial<{ storage: unknown; clock: unknown }> = {}) {
  const storage = new InMemoryStorage();
  return {
    storage: overrides.storage ?? storage,
    clock: overrides.clock ?? new FakeClock('2026-05-12'),
    idGen: new SequentialIdGenerator(),
    notifier: new SpyNotifier(),
  };
}

describe('vitaliteStore initial state', () => {
  it('starts with correct defaults', () => {
    const store = vitaliteStore();
    expect(store.tasks).toHaveLength(0);
    expect(store.loading).toBe(true);
    expect(store.completingId).toBeNull();
    expect(store.showAddForm).toBe(false);
    expect(store.showHistory).toBe(false);
    expect(store.newTaskTitle).toBe('');
    expect(store.newTaskXp).toBe(40);
    expect(store.newTaskPriority).toBe('med');
    expect(Array.isArray(store.emojiSuggestions)).toBe(true);
    expect(store.emojiSuggestions.length).toBeGreaterThan(10);
  });
});

describe('vitaliteStore.init', () => {
  let storage: InMemoryStorage;

  beforeEach(() => {
    storage = new InMemoryStorage();
    vi.mocked(getDeps).mockResolvedValue(makeMockDeps({ storage }) as any);
  });

  afterEach(() => vi.clearAllMocks());

  it('loads default tasks when storage is empty', async () => {
    const store = vitaliteStore();
    await store.init();
    expect(store.loading).toBe(false);
    expect(store.tasks.length).toBeGreaterThan(0); // DEFAULT_TASKS_SPEC items
  });

  it('marks tasks as done based on stored done-IDs', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await storage.set(`kinetic:vitalite:done:${today}`, ['morning-stretch', 'protein-target']);
    const store = vitaliteStore();
    await store.init();
    const stretch = store.tasks.find((t) => t.id === 'morning-stretch');
    const shower = store.tasks.find((t) => t.id === 'protein-target');
    expect(stretch?.done).toBe(true);
    expect(shower?.done).toBe(true);
  });

  it('handles init failure gracefully', async () => {
    vi.mocked(getDeps).mockRejectedValue(new Error('IDB unavailable'));
    const store = vitaliteStore();
    await store.init();
    expect(store.loading).toBe(false);
    expect(store.tasks.length).toBeGreaterThan(0); // fallback to defaults
  });

  it('loads custom tasks from storage', async () => {
    const customSpecs = [
      { id: 'custom-1', title: 'Custom Task', icon: '🎯', xp: 60, priority: 'high' as const },
    ];
    await storage.set('kinetic:vitalite:custom-tasks', customSpecs);
    const store = vitaliteStore();
    await store.init();
    const custom = store.tasks.find((t) => t.id === 'custom-1');
    expect(custom).toBeDefined();
    expect(custom?.title).toBe('Custom Task');
  });

  it('init(false) — relecture après synchro — ne relance pas la lecture Santé', async () => {
    const store = vitaliteStore();
    const syncHealth = vi.fn().mockResolvedValue(undefined);
    (store as unknown as { syncHealth: typeof syncHealth }).syncHealth = syncHealth;
    await store.init(false);
    expect(syncHealth).not.toHaveBeenCalled();
    await store.init();
    expect(syncHealth).toHaveBeenCalledTimes(1);
  });

  it('decodes titles saved HTML-encoded before v9.37.1', async () => {
    await storage.set('kinetic:vitalite:custom-tasks', [
      { id: 'custom-2', title: 'Pain &amp; beurre', icon: '🍞', xp: 40, priority: 'med' as const },
    ]);
    const store = vitaliteStore();
    await store.init();
    expect(store.tasks.find((t) => t.id === 'custom-2')?.title).toBe('Pain & beurre');
  });
});

describe('vitaliteStore.complete', () => {
  let storage: InMemoryStorage;

  beforeEach(() => {
    storage = new InMemoryStorage();
    vi.mocked(getDeps).mockResolvedValue(makeMockDeps({ storage }) as any);
  });

  afterEach(() => vi.clearAllMocks());

  it('ignores already-done tasks', async () => {
    const store = vitaliteStore();
    await store.init();
    const task = store.tasks.find((t) => !t.done);
    if (!task) return; // skip if no undone task (unlikely)
    // Manually mark as done
    store.tasks = store.tasks.map((t) => (t.id === task.id ? { ...t, done: true } : t));
    const getSpy = vi.spyOn(storage, 'set');
    await store.complete(task.id);
    // Should early-return without calling storage.set for the task completion
    expect(getSpy).not.toHaveBeenCalled();
  });

  it('ignores non-existent task IDs', async () => {
    const store = vitaliteStore();
    await store.init();
    const setSpy = vi.spyOn(storage, 'set');
    await store.complete('non-existent-id');
    expect(setSpy).not.toHaveBeenCalled();
  });

  it('silently catches bonus XP failure (covers lines 286-287 catch bonusErr block)', async () => {
    // _hasXpBonus() reads window.Alpine.store('xp').currentLevel — stub >= 5 to enable bonus
    vi.stubGlobal('window', {
      Alpine: {
        store: (name: string) =>
          name === 'xp' ? { currentLevel: 6, reload: vi.fn().mockResolvedValue(undefined) } : {},
      },
      dispatchEvent: vi.fn(),
    });

    // awardXp is called once for bonus XP (completeTask_usecase does NOT call awardXp)
    const awardXpSpy = vi
      .spyOn(kineticCore, 'awardXp')
      .mockRejectedValueOnce(new Error('XP service down'));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    vi.mocked(getDeps).mockResolvedValue(makeMockDeps({ storage }) as any);
    const store = vitaliteStore();
    await store.init();

    const task = store.tasks.find((t) => !t.done)!;
    await store.complete(task.id);

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('[vitalite] bonus XP failed'),
      expect.any(Error),
    );

    awardXpSpy.mockRestore();
    warnSpy.mockRestore();
    vi.unstubAllGlobals();
  });
});

describe('vitaliteStore.undo', () => {
  let storage: InMemoryStorage;

  beforeEach(() => {
    storage = new InMemoryStorage();
    vi.mocked(getDeps).mockResolvedValue(makeMockDeps({ storage }) as any);
  });

  afterEach(() => vi.clearAllMocks());

  it('ignores undo on non-done tasks', async () => {
    const store = vitaliteStore();
    await store.init();
    const task = store.tasks.find((t) => !t.done);
    if (!task) return;
    const setSpy = vi.spyOn(storage, 'set');
    await store.undo(task.id);
    expect(setSpy).not.toHaveBeenCalled();
  });

  it('dispatches error notification when undoTask_usecase returns !ok (covers lines 338-340)', async () => {
    const dispatchFn = vi.fn();
    vi.stubGlobal('window', {
      Alpine: undefined,
      dispatchEvent: dispatchFn,
    });

    const undoSpy = vi
      .spyOn(kineticCore, 'undoTask_usecase')
      .mockResolvedValueOnce({ ok: false, error: 'task not found' } as any);

    vi.mocked(getDeps).mockResolvedValue(makeMockDeps({ storage }) as any);
    const store = vitaliteStore();
    await store.init();

    // Mark first task as done so the guard `if (!task || !task.done) return;` passes
    const task = store.tasks[0]!;
    store.tasks = store.tasks.map((t) => (t.id === task.id ? { ...t, done: true } : t));

    await store.undo(task.id);

    // notify('error', ...) should have been called → window.dispatchEvent was called
    expect(dispatchFn).toHaveBeenCalled();

    undoSpy.mockRestore();
    vi.unstubAllGlobals();
  });
});

describe('vitaliteStore computed getters', () => {
  beforeEach(() => {
    vi.mocked(getDeps).mockResolvedValue(makeMockDeps() as any);
  });

  afterEach(() => vi.clearAllMocks());

  it('doneCount returns number of completed tasks', async () => {
    const store = vitaliteStore();
    await store.init();
    expect(store.doneCount).toBe(0);
  });

  it('totalCount returns total task count', async () => {
    const store = vitaliteStore();
    await store.init();
    expect(store.totalCount).toBeGreaterThan(0);
  });

  it('progress returns 0 when nothing done', async () => {
    const store = vitaliteStore();
    await store.init();
    expect(store.progress).toBe(0);
  });

  it('allDone is false when nothing done', async () => {
    const store = vitaliteStore();
    await store.init();
    expect(store.allDone).toBe(false);
  });

  it('allDone is true when all tasks done', async () => {
    const store = vitaliteStore();
    await store.init();
    store.tasks = store.tasks.map((t) => ({ ...t, done: true }));
    expect(store.allDone).toBe(true);
  });

  it('isLocked returns false for tasks not in _pendingIds', async () => {
    const store = vitaliteStore();
    await store.init();
    expect(store.isLocked('any-id')).toBe(false);
  });

  it('isLocked returns true for tasks in _pendingIds', async () => {
    const store = vitaliteStore();
    store._pendingIds = ['locked-task'];
    expect(store.isLocked('locked-task')).toBe(true);
  });

  it('isCustom returns false for default tasks', async () => {
    const store = vitaliteStore();
    await store.init();
    expect(store.isCustom('morning-stretch')).toBe(false);
  });

  it('destroy clears pending state', async () => {
    const store = vitaliteStore();
    store._pendingIds = ['task-1', 'task-2'];
    store.completingId = 'task-1';
    store.destroy();
    expect(store._pendingIds).toHaveLength(0);
    expect(store.completingId).toBeNull();
  });
});

describe('vitaliteStore.hideTask / unhideTask', () => {
  let storage: InMemoryStorage;

  beforeEach(() => {
    storage = new InMemoryStorage();
    vi.mocked(getDeps).mockResolvedValue(makeMockDeps({ storage }) as any);
  });

  afterEach(() => vi.clearAllMocks());

  it('hideTask removes a default task from the active list and persists hiddenIds', async () => {
    const store = vitaliteStore();
    await store.init();
    const initialCount = store.tasks.length;
    expect(store.tasks.some((t) => t.id === 'morning-stretch')).toBe(true);

    await store.hideTask('morning-stretch');

    expect(store.tasks.some((t) => t.id === 'morning-stretch')).toBe(false);
    expect(store.tasks.length).toBe(initialCount - 1);
    expect(store.hiddenIds).toContain('morning-stretch');
    const persisted = await storage.get<string[]>('kinetic:vitalite:hiddenIds');
    expect(persisted).toEqual(['morning-stretch']);
  });

  it('hideTask refuses to hide a custom task (use deleteCustomTask instead)', async () => {
    const customSpecs = [
      { id: 'custom-1', title: 'My task', icon: '🎯', xp: 60, priority: 'high' as const },
    ];
    await storage.set('kinetic:vitalite:custom-tasks', customSpecs);
    const store = vitaliteStore();
    await store.init();
    expect(store.tasks.some((t) => t.id === 'custom-1')).toBe(true);

    await store.hideTask('custom-1');

    // Custom tâche reste visible, hiddenIds inchangé
    expect(store.tasks.some((t) => t.id === 'custom-1')).toBe(true);
    expect(store.hiddenIds).not.toContain('custom-1');
  });

  it('hideTask is idempotent (hiding twice is a no-op)', async () => {
    const store = vitaliteStore();
    await store.init();
    await store.hideTask('morning-stretch');
    await store.hideTask('morning-stretch');
    expect(store.hiddenIds.filter((id) => id === 'morning-stretch')).toHaveLength(1);
  });

  it('init() filters out previously hidden default tasks', async () => {
    await storage.set('kinetic:vitalite:hiddenIds', ['morning-stretch', 'protein-target']);
    const store = vitaliteStore();
    await store.init();
    expect(store.tasks.some((t) => t.id === 'morning-stretch')).toBe(false);
    expect(store.tasks.some((t) => t.id === 'protein-target')).toBe(false);
    expect(store.hiddenIds).toEqual(['morning-stretch', 'protein-target']);
  });

  it('unhideTask restores a previously hidden task and persists', async () => {
    const store = vitaliteStore();
    await store.init();
    await store.hideTask('morning-stretch');
    expect(store.tasks.some((t) => t.id === 'morning-stretch')).toBe(false);

    await store.unhideTask('morning-stretch');

    expect(store.tasks.some((t) => t.id === 'morning-stretch')).toBe(true);
    expect(store.hiddenIds).not.toContain('morning-stretch');
    const persisted = await storage.get<string[]>('kinetic:vitalite:hiddenIds');
    expect(persisted).toEqual([]);
  });

  it('unhideTask preserves the done state of the restored task', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await storage.set(`kinetic:vitalite:done:${today}`, ['morning-stretch']);
    const store = vitaliteStore();
    await store.init();
    // Tâche cochée, on la masque puis on la restaure
    await store.hideTask('morning-stretch');
    await store.unhideTask('morning-stretch');
    const restored = store.tasks.find((t) => t.id === 'morning-stretch');
    expect(restored?.done).toBe(true);
  });

  it('unhideTask is a no-op when the task is not hidden', async () => {
    const store = vitaliteStore();
    await store.init();
    await store.unhideTask('morning-stretch'); // pas masquée
    expect(store.hiddenIds).toHaveLength(0);
    expect(store.tasks.some((t) => t.id === 'morning-stretch')).toBe(true);
  });

  it('unhideTask dispatches error notification when storage.set throws', async () => {
    const dispatchFn = vi.fn();
    vi.stubGlobal('window', { dispatchEvent: dispatchFn });

    const failStorage = new InMemoryStorage();
    // Override for BOTH init() and unhideTask() getDeps calls (not once)
    vi.mocked(getDeps).mockResolvedValue({ storage: failStorage } as any);

    const store = vitaliteStore();
    await store.init();

    // Pre-hide in state without persisting (to avoid the first set call)
    store.hiddenIds = ['morning-stretch'];
    store.tasks = store.tasks.filter((t) => t.id !== 'morning-stretch');

    // Make storage.set throw on the unhideTask persist call
    vi.spyOn(failStorage, 'set').mockRejectedValueOnce(new Error('disk full'));

    await store.unhideTask('morning-stretch');

    expect(dispatchFn).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it('hideTask dispatches error notification when storage.set throws', async () => {
    const dispatchFn = vi.fn();
    vi.stubGlobal('window', { dispatchEvent: dispatchFn });

    const failStorage = new InMemoryStorage();
    // Both init() and hideTask() getDeps calls use failStorage
    vi.mocked(getDeps).mockResolvedValue({ storage: failStorage } as any);

    const store = vitaliteStore();
    await store.init();

    // Make storage.set throw when hideTask tries to persist hiddenIds
    vi.spyOn(failStorage, 'set').mockRejectedValueOnce(new Error('quota exceeded'));

    await store.hideTask('morning-stretch');

    // The catch block at lines 464-467 should have fired
    expect(dispatchFn).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it('hiddenSpecsList contains full specs of currently hidden default tasks', async () => {
    const store = vitaliteStore();
    await store.init();
    await store.hideTask('morning-stretch');
    await store.hideTask('protein-target');
    const specs = store.hiddenSpecsList;
    expect(specs).toHaveLength(2);
    expect(specs.map((s) => s.id).sort()).toEqual(['morning-stretch', 'protein-target']);
    expect(specs.find((s) => s.id === 'morning-stretch')?.title).toBe('Mobilité 10 minutes');
    expect(specs.find((s) => s.id === 'morning-stretch')?.xp).toBeGreaterThan(0);
  });

  it('hiddenSpecsList shrinks when a task is unhidden', async () => {
    const store = vitaliteStore();
    await store.init();
    await store.hideTask('morning-stretch');
    await store.hideTask('protein-target');
    expect(store.hiddenSpecsList).toHaveLength(2);
    await store.unhideTask('morning-stretch');
    expect(store.hiddenSpecsList).toHaveLength(1);
    expect(store.hiddenSpecsList[0]?.id).toBe('protein-target');
  });
});

describe('vitaliteStore.complete (success path)', () => {
  let storage: InMemoryStorage;

  beforeEach(() => {
    storage = new InMemoryStorage();
    vi.mocked(getDeps).mockResolvedValue(makeMockDeps({ storage }) as any);
    vi.stubGlobal('window', { dispatchEvent: vi.fn(), Alpine: undefined });
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('marks the task done and persists the done-ID', async () => {
    const store = vitaliteStore();
    await store.init();
    const task = store.tasks.find((t) => !t.done);
    if (!task) throw new Error('no undone task found');

    await store.complete(task.id);

    const updated = store.tasks.find((t) => t.id === task.id);
    expect(updated?.done).toBe(true);

    const today = new Date().toISOString().slice(0, 10);
    const doneIds = await storage.get<string[]>(`kinetic:vitalite:done:${today}`);
    expect(doneIds).toContain(task.id);
  });

  it('is idempotent when completing an already-pending task', async () => {
    const store = vitaliteStore();
    await store.init();
    const task = store.tasks.find((t) => !t.done);
    if (!task) throw new Error('no undone task found');

    store._pendingIds = [task.id];
    const setSpy = vi.spyOn(storage, 'set');
    await store.complete(task.id);
    expect(setSpy).not.toHaveBeenCalled();
  });

  it('awards bonus XP when _hasXpBonus() returns true (covers lines 273-283)', async () => {
    // Override window: Alpine returns currentLevel=5 so _hasXpBonus()=true and reload works
    const dispatchFn = vi.fn();
    vi.stubGlobal('window', {
      dispatchEvent: dispatchFn,
      Alpine: {
        store: (_name: string) => ({
          currentLevel: 5, // _hasXpBonus() checks >= 5
          reload: vi.fn().mockResolvedValue(undefined),
        }),
      },
    });

    const store = vitaliteStore();
    await store.init();
    const task = store.tasks.find((t) => !t.done);
    if (!task) throw new Error('no undone task found');

    // Complete the task — bonus XP awardXp call should execute without throwing
    await expect(store.complete(task.id)).resolves.not.toThrow();

    // Task should be marked done (main path succeeded despite bonus path running)
    const updated = store.tasks.find((t) => t.id === task.id);
    expect(updated?.done).toBe(true);
  });

  it('dispatches EVENT_LEVELUP when a task completion causes a level-up (covers lines 298-304)', async () => {
    // Override window with a working Alpine mock so _refreshXpStore does not throw
    const dispatchFn = vi.fn();
    vi.stubGlobal('window', {
      dispatchEvent: dispatchFn,
      Alpine: { store: (_name: string) => ({ reload: vi.fn().mockResolvedValue(undefined) }) },
    });

    // Pre-seed XP at 190; level 2 threshold is 200.
    // Completing any default task (xp >= 30) pushes total above 200 → level up.
    await storage.set('kinetic:xp', { xp: 190 });

    const store = vitaliteStore();
    await store.init();

    const task = store.tasks.find((t) => !t.done);
    if (!task) throw new Error('no undone task found');

    await store.complete(task.id);

    // EVENT_LEVELUP custom event should have been dispatched
    const levelUpCall = dispatchFn.mock.calls.find((args) =>
      (args[0] as Event | undefined)?.type?.includes('levelup'),
    );
    expect(levelUpCall).toBeDefined();
  });
});

describe('vitaliteStore.undo (success path)', () => {
  let storage: InMemoryStorage;

  beforeEach(() => {
    storage = new InMemoryStorage();
    vi.mocked(getDeps).mockResolvedValue(makeMockDeps({ storage }) as any);
    vi.stubGlobal('window', { dispatchEvent: vi.fn(), Alpine: undefined });
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('unmarks a completed task and updates state', async () => {
    const store = vitaliteStore();
    await store.init();

    const task = store.tasks.find((t) => !t.done);
    if (!task) throw new Error('no undone task found');

    await store.complete(task.id);
    expect(store.tasks.find((t) => t.id === task.id)?.done).toBe(true);

    await store.undo(task.id);
    expect(store.tasks.find((t) => t.id === task.id)?.done).toBe(false);
  });

  it('reaches syncDailyLog in undo when Alpine.store is properly mocked (covers lines 358-362)', async () => {
    // Provide a working Alpine mock so _refreshXpStore() does not throw,
    // allowing execution to continue to the void syncDailyLog(...) call.
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn(),
      Alpine: { store: (_name: string) => ({ reload: vi.fn().mockResolvedValue(undefined) }) },
    });

    const store = vitaliteStore();
    await store.init();

    const task = store.tasks.find((t) => !t.done);
    if (!task) throw new Error('no undone task found');

    await store.complete(task.id);
    await store.undo(task.id);

    expect(store.tasks.find((t) => t.id === task.id)?.done).toBe(false);
  });

  it('shows info notification when task was not in done list in storage (covers lines 342-344)', async () => {
    const store = vitaliteStore();
    await store.init();

    const task = store.tasks.find((t) => !t.done);
    if (!task) throw new Error('no undone task found');

    // Mark task as done in memory only — no call to complete(), so storage has no done entry
    store.tasks = store.tasks.map((t) => (t.id === task.id ? { ...t, done: true } : t));

    await store.undo(task.id);

    // undoTask_usecase returns { ok: true, undone: false } since task not in IDB done list
    // → vitalite.ts fires notify('info', "Cette tache n'etait plus completee.")
    // Task remains done in memory (no update happened)
    expect(store.tasks.find((t) => t.id === task.id)?.done).toBe(true);
  });
});

describe('vitaliteStore.addCustomTask', () => {
  let storage: InMemoryStorage;

  beforeEach(() => {
    storage = new InMemoryStorage();
    vi.mocked(getDeps).mockResolvedValue(makeMockDeps({ storage }) as any);
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('adds a new custom task and persists it', async () => {
    const store = vitaliteStore();
    await store.init();
    const initialCount = store.tasks.length;

    store.newTaskTitle = 'Read every day';
    store.newTaskIcon = '📖';
    store.newTaskXp = 60;
    store.newTaskPriority = 'high';

    await store.addCustomTask();

    expect(store.tasks.length).toBe(initialCount + 1);
    expect(store.tasks.some((t) => t.title === 'Read every day')).toBe(true);
    expect(store.showAddForm).toBe(false);
    expect(store.newTaskTitle).toBe('');

    const persisted = await storage.get<unknown[]>('kinetic:vitalite:custom-tasks');
    expect(Array.isArray(persisted)).toBe(true);
    expect((persisted as any[]).some((s: any) => s.title === 'Read every day')).toBe(true);
  });

  it('sets addFormError when title is empty', async () => {
    const store = vitaliteStore();
    await store.init();

    store.newTaskTitle = '';
    await store.addCustomTask();

    expect(store.addFormError).toBeTruthy();
    expect(store.tasks.some((t) => t.title === '')).toBe(false);
  });

  // Changé volontairement (v9.37.1) : ce test vérifiait qu'un titre de 60 « < » était
  // refusé « trop long » à cause de l'encodage HTML (60 → 240 caractères). C'était le
  // bug : un titre valide était rejeté, et un « & » s'affichait « &amp; ». Le titre est
  // désormais gardé en texte brut, borné à 60 caractères.
  it('keeps special characters as plain text, within 60 chars', async () => {
    const store = vitaliteStore();
    await store.init();

    store.newTaskTitle = '<'.repeat(60);
    await store.addCustomTask();
    expect(store.addFormError).toBe('');
    expect(store.tasks.some((t) => t.title === '<'.repeat(60))).toBe(true);

    store.newTaskTitle = '  Pain & beurre « bio »  ';
    await store.addCustomTask();
    const persisted = (await storage.get<{ title: string }[]>('kinetic:vitalite:custom-tasks'))!;
    expect(persisted.map((s) => s.title)).toContain('Pain & beurre « bio »');
    expect(store.tasks.some((t) => t.title === 'Pain & beurre « bio »')).toBe(true);
  });

  it('truncates an over-long title to 60 chars instead of rejecting it', async () => {
    const store = vitaliteStore();
    await store.init();
    store.newTaskTitle = 'x'.repeat(80);
    await store.addCustomTask();
    expect(store.tasks.some((t) => t.title === 'x'.repeat(60))).toBe(true);
  });

  it('resets the form after successful add', async () => {
    const store = vitaliteStore();
    await store.init();

    store.newTaskTitle = 'My task';
    store.newTaskIcon = '🎯';
    store.newTaskXp = 80;
    store.newTaskPriority = 'low';
    store.showAddForm = true;

    await store.addCustomTask();

    expect(store.newTaskTitle).toBe('');
    expect(store.newTaskIcon).toBe('⭐');
    expect(store.newTaskXp).toBe(40);
    expect(store.newTaskPriority).toBe('med');
    expect(store.showAddForm).toBe(false);
  });

  it('dispatches error notification when storage.set throws in addCustomTask', async () => {
    const failStorage = new InMemoryStorage();
    vi.mocked(getDeps).mockResolvedValue({ storage: failStorage } as any);

    const dispatchFn = vi.fn();
    vi.stubGlobal('window', { dispatchEvent: dispatchFn });

    const store = vitaliteStore();
    await store.init();

    // Make storage.set throw during the persist step
    vi.spyOn(failStorage, 'set').mockRejectedValueOnce(new Error('disk full'));

    store.newTaskTitle = 'New task';
    await store.addCustomTask();

    expect(dispatchFn).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});

describe('vitaliteStore.deleteCustomTask', () => {
  let storage: InMemoryStorage;

  beforeEach(() => {
    storage = new InMemoryStorage();
    vi.mocked(getDeps).mockResolvedValue(makeMockDeps({ storage }) as any);
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('removes a custom task from state and storage', async () => {
    const customSpecs = [
      { id: 'custom-1', title: 'My task', icon: '🎯', xp: 60, priority: 'high' as const },
    ];
    await storage.set('kinetic:vitalite:custom-tasks', customSpecs);

    const store = vitaliteStore();
    await store.init();
    expect(store.tasks.some((t) => t.id === 'custom-1')).toBe(true);

    await store.deleteCustomTask('custom-1');

    expect(store.tasks.some((t) => t.id === 'custom-1')).toBe(false);
    expect(store.customSpecs.some((s) => s.id === 'custom-1')).toBe(false);

    const persisted = await storage.get<unknown[]>('kinetic:vitalite:custom-tasks');
    expect((persisted as any[]).some((s: any) => s.id === 'custom-1')).toBe(false);
  });

  it('is a no-op when task ID is currently pending', async () => {
    const store = vitaliteStore();
    await store.init();
    store._pendingIds = ['custom-1'];
    const setSpy = vi.spyOn(storage, 'set');
    await store.deleteCustomTask('custom-1');
    expect(setSpy).not.toHaveBeenCalled();
  });

  it('dispatches error notification when storage.set throws in deleteCustomTask', async () => {
    const customSpecs = [
      { id: 'custom-1', title: 'My task', icon: '🎯', xp: 60, priority: 'high' as const },
    ];
    const failStorage = new InMemoryStorage();
    await failStorage.set('kinetic:vitalite:custom-tasks', customSpecs);
    vi.mocked(getDeps).mockResolvedValue({ storage: failStorage } as any);

    const dispatchFn = vi.fn();
    vi.stubGlobal('window', { dispatchEvent: dispatchFn });

    const store = vitaliteStore();
    await store.init();

    // Make storage.set throw during the persist step of deleteCustomTask
    vi.spyOn(failStorage, 'set').mockRejectedValueOnce(new Error('disk full'));

    await store.deleteCustomTask('custom-1');

    expect(dispatchFn).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});

describe('vitaliteStore.loadHistory / toggleHistory', () => {
  let storage: InMemoryStorage;

  beforeEach(() => {
    storage = new InMemoryStorage();
    vi.mocked(getDeps).mockResolvedValue(makeMockDeps({ storage }) as any);
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn(),
      Alpine: { store: () => ({ historyDays: 7 }) },
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('loadHistory populates historyDays with the last 7 days', async () => {
    const store = vitaliteStore();
    await store.init();
    await store.loadHistory();

    expect(store.historyDays.length).toBeGreaterThan(0);
    expect(store.historyLoading).toBe(false);
    expect(store.historyDays[0]).toHaveProperty('date');
    expect(store.historyDays[0]).toHaveProperty('doneIds');
  });

  it('loadHistory is idempotent when historyLoading is already true', async () => {
    const store = vitaliteStore();
    await store.init();
    store.historyLoading = true;
    const getSpy = vi.spyOn(storage, 'get');
    await store.loadHistory();
    expect(getSpy).not.toHaveBeenCalled();
  });

  it('toggleHistory sets showHistory and loads when first opened', async () => {
    const store = vitaliteStore();
    await store.init();
    expect(store.showHistory).toBe(false);

    await store.toggleHistory();

    expect(store.showHistory).toBe(true);
    expect(store.historyDays.length).toBeGreaterThan(0);
  });

  it('toggleHistory hides panel on second call without reloading', async () => {
    const store = vitaliteStore();
    await store.init();

    await store.toggleHistory(); // open + load
    const loadedDays = store.historyDays.length;

    await store.toggleHistory(); // close
    expect(store.showHistory).toBe(false);
    expect(store.historyDays.length).toBe(loadedDays); // unchanged
  });

  describe('jours et tâches de l’historique', () => {
    const TZ = process.env['TZ'];
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 10, 21, 10, 0)); // samedi 21 novembre
    });
    afterEach(() => {
      vi.useRealTimers();
      if (TZ === undefined) delete process.env['TZ'];
      else process.env['TZ'] = TZ;
    });

    it('tâche personnalisée supprimée : nommée, pas son identifiant interne', async () => {
      await storage.set('kinetic:vitalite:done:2026-11-20', ['custom-1732000000000-abc12']);
      const store = vitaliteStore();
      await store.init();
      await store.loadHistory();
      expect(store.historyDays[0]!.tasks.map((t) => t.title)).toEqual(['Tâche supprimée']);
    });

    it('application restée ouverte : hier entre dans l’historique déjà lu', async () => {
      const store = vitaliteStore();
      await store.init();
      await store.toggleHistory();
      expect(store.historyDays[0]!.date).toBe('2026-11-20');
      // Historique affiché au passage de minuit : relu sur place.
      vi.setSystemTime(new Date(2026, 10, 22, 0, 1));
      await store.init();
      await vi.waitFor(() => expect(store.historyDays[0]!.date).toBe('2026-11-21'));
      // Refermé : relu à la prochaine ouverture.
      await store.toggleHistory();
      vi.setSystemTime(new Date(2026, 10, 23, 8, 0));
      await store.init();
      await store.toggleHistory();
      expect(store.historyDays[0]!.date).toBe('2026-11-22');
    });

    it('à l’ouest de Greenwich, le libellé est celui du jour (pas la veille)', async () => {
      process.env['TZ'] = 'America/Guadeloupe';
      vi.setSystemTime(new Date(2026, 10, 21, 10, 0));
      const store = vitaliteStore();
      await store.init();
      await store.loadHistory();
      expect(store.historyDays[0]!.date).toBe('2026-11-20');
      expect(store.historyDays[0]!.label).toContain('20');
    });
  });

  it('loadHistory handles storage.get throwing gracefully', async () => {
    const failStorage = new InMemoryStorage();
    vi.mocked(getDeps)
      .mockResolvedValueOnce({ storage: failStorage } as any) // for init
      .mockResolvedValueOnce({ storage: failStorage } as any); // for loadHistory

    const store = vitaliteStore();
    await store.init();

    // Make get throw during loadHistory
    vi.spyOn(failStorage, 'get').mockRejectedValueOnce(new Error('IDB error'));

    await store.loadHistory(); // Should not throw

    expect(store.historyLoading).toBe(false); // finally block still runs
  });
});

describe('vitaliteStore._hasXpBonus / _rewardsHistoryDays', () => {
  beforeEach(() => {
    vi.mocked(getDeps).mockResolvedValue(makeMockDeps() as any);
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('_hasXpBonus returns false when Alpine is not available', () => {
    vi.stubGlobal('window', {});
    const store = vitaliteStore();
    expect(store._hasXpBonus()).toBe(false);
  });

  it('_hasXpBonus returns false when xp level < 5', () => {
    vi.stubGlobal('window', {
      Alpine: { store: () => ({ currentLevel: 3 }) },
    });
    const store = vitaliteStore();
    expect(store._hasXpBonus()).toBe(false);
  });

  it('_hasXpBonus returns true when xp level >= 5', () => {
    vi.stubGlobal('window', {
      Alpine: { store: () => ({ currentLevel: 5 }) },
    });
    const store = vitaliteStore();
    expect(store._hasXpBonus()).toBe(true);
  });

  it('_rewardsHistoryDays returns the rewards store historyDays value', () => {
    vi.stubGlobal('window', {
      Alpine: { store: () => ({ historyDays: 30 }) },
    });
    const store = vitaliteStore();
    expect(store._rewardsHistoryDays()).toBe(30);
  });

  it('_rewardsHistoryDays returns 7 as fallback when Alpine is unavailable', () => {
    vi.stubGlobal('window', {});
    const store = vitaliteStore();
    expect(store._rewardsHistoryDays()).toBe(7);
  });

  it('_hasXpBonus returns false when Alpine.store throws', () => {
    vi.stubGlobal('window', {
      Alpine: {
        store: () => {
          throw new Error('store not registered');
        },
      },
    });
    const store = vitaliteStore();
    expect(store._hasXpBonus()).toBe(false);
  });

  it('_rewardsHistoryDays returns 7 when Alpine.store throws', () => {
    vi.stubGlobal('window', {
      Alpine: {
        store: () => {
          throw new Error('store not registered');
        },
      },
    });
    const store = vitaliteStore();
    expect(store._rewardsHistoryDays()).toBe(7);
  });
});

describe('vitaliteStore — présentation', () => {
  const task = (priority: 'high' | 'med' | 'low', done = false) =>
    ({ id: 't', title: 'T', icon: '', xp: 10, priority, done }) as any;

  it('priorityDot colore selon la priorité, gris une fois la tâche faite', () => {
    const store = vitaliteStore();
    expect(store.priorityDot(task('high'))).toBe('bg-kinetic-coral');
    expect(store.priorityDot(task('med'))).toBe('bg-kinetic-gold');
    expect(store.priorityDot(task('low'))).toBe('bg-kinetic-teal');
    expect(store.priorityDot(task('high', true))).toBe('bg-gray-700');
  });

  it('ringStyle reflète la progression du jour', () => {
    const store = vitaliteStore();
    expect(store.ringStyle).toBe('--p: 0');
    store.tasks = [task('high', true), task('low')];
    expect(store.ringStyle).toBe('--p: 50');
  });
});

describe('vitaliteStore : modifier une tâche (fiche « Modifier la tâche »)', () => {
  let storage: InMemoryStorage;

  beforeEach(() => {
    storage = new InMemoryStorage();
    vi.mocked(getDeps).mockResolvedValue(makeMockDeps({ storage }) as any);
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('mode Modifier : toucher une tâche ouvre sa fiche au lieu de la cocher', async () => {
    const store = vitaliteStore();
    await store.init(false);
    const task = store.tasks.find((t) => t.id === 'protein-target')!;
    store.editing = true;
    expect(store.tapDisabled(task)).toBe(false);
    store.tapTask(task);
    expect(store.editTaskId).toBe('protein-target');
    expect(store.editTitle).toBe(task.title);
    expect(store.tasks.find((t) => t.id === 'protein-target')!.done).toBe(false);
  });

  it('tâche par défaut : titre, icône, XP et priorité modifiés, gardés au rechargement', async () => {
    const store = vitaliteStore();
    await store.init(false);
    store.openEdit('protein-target');
    store.editTitle = '  Manger 140 g de protéines ';
    store.editIcon = '🥩';
    store.editXp = 70;
    store.editPriority = 'med';
    await store.saveEdit();
    expect(store.editTaskId).toBeNull();
    const task = store.tasks.find((t) => t.id === 'protein-target')!;
    expect(task).toMatchObject({
      title: 'Manger 140 g de protéines',
      icon: '🥩',
      xp: 70,
      priority: 'med',
    });
    const saved = (await storage.get<Record<string, unknown>>('kinetic:vitalite:task-edits'))!;
    expect(saved['protein-target']).toMatchObject({ title: 'Manger 140 g de protéines', xp: 70 });

    const again = vitaliteStore();
    await again.init(false);
    expect(again.tasks.find((t) => t.id === 'protein-target')!.title).toBe(
      'Manger 140 g de protéines',
    );
  });

  it('tâche cochée automatiquement : titre fixe, explication affichée, XP modifiable', async () => {
    const store = vitaliteStore();
    await store.init(false);
    store.openEdit('evening-walk');
    expect(store.editAutoHint).toMatch(/8 000 pas/);
    store.editTitle = 'Marcher 12 000 pas';
    store.editXp = 60;
    await store.saveEdit();
    const task = store.tasks.find((t) => t.id === 'evening-walk')!;
    expect(task.title).toBe('Marcher 8 000 pas');
    expect(task.xp).toBe(60);
  });

  it('état coché conservé après modification', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await storage.set(`kinetic:vitalite:done:${today}`, ['screen-off']);
    const store = vitaliteStore();
    await store.init(false);
    store.openEdit('screen-off');
    store.editTitle = 'Pas d’écran 1 h avant de dormir';
    await store.saveEdit();
    expect(store.tasks.find((t) => t.id === 'screen-off')).toMatchObject({
      done: true,
      title: 'Pas d’écran 1 h avant de dormir',
    });
  });

  it('titre vide refusé (tâche non automatique)', async () => {
    const store = vitaliteStore();
    await store.init(false);
    store.openEdit('screen-off');
    store.editTitle = '   ';
    await store.saveEdit();
    expect(store.editError).toBe('Le titre est requis.');
    expect(store.editTaskId).toBe('screen-off');
  });

  it('« Revenir à la tâche d’origine » : surcouche vide datée, tâche d’origine', async () => {
    const store = vitaliteStore();
    await store.init(false);
    store.openEdit('protein-target');
    store.editTitle = 'Protéines';
    await store.saveEdit();
    store.openEdit('protein-target');
    expect(store.editCanReset).toBe(true);
    await store.resetEdit();
    expect(store.tasks.find((t) => t.id === 'protein-target')!.title).toBe(
      'Atteindre ton objectif de protéines',
    );
    const saved = (await storage.get<Record<string, Record<string, unknown>>>(
      'kinetic:vitalite:task-edits',
    ))!;
    expect(Object.keys(saved['protein-target']!)).toEqual(['at']);
    store.openEdit('protein-target');
    expect(store.editCanReset).toBe(false);
  });

  it('tâche perso : modifiée en place (updatedAt), puis supprimée après confirmation', async () => {
    await storage.set('kinetic:vitalite:custom-tasks', [
      { id: 'custom-1', title: 'Pompes', icon: '💪', xp: 40, priority: 'low' },
    ]);
    const store = vitaliteStore();
    await store.init(false);
    store.openEdit('custom-1');
    expect(store.editIsCustom).toBe(true);
    expect(store.editRemoveLabel).toBe('Supprimer la tâche');
    store.editTitle = '20 pompes';
    await store.saveEdit();
    const specs = (await storage.get<Array<Record<string, unknown>>>(
      'kinetic:vitalite:custom-tasks',
    ))!;
    expect(specs[0]).toMatchObject({ id: 'custom-1', title: '20 pompes' });
    expect(typeof specs[0]!['updatedAt']).toBe('string');

    vi.stubGlobal('window', { confirm: () => false, dispatchEvent: () => true });
    store.openEdit('custom-1');
    await store.removeFromEdit();
    expect(store.tasks.some((t) => t.id === 'custom-1')).toBe(true);

    vi.stubGlobal('window', { confirm: () => true, dispatchEvent: () => true });
    await store.removeFromEdit();
    expect(store.tasks.some((t) => t.id === 'custom-1')).toBe(false);
    expect(store.editTaskId).toBeNull();
  });

  it('tâche par défaut : « Retirer de ma routine » la masque (réversible), titre modifié dans la liste des masquées', async () => {
    const store = vitaliteStore();
    await store.init(false);
    store.openEdit('screen-off');
    store.editTitle = 'Écrans éteints à 22 h';
    await store.saveEdit();
    store.openEdit('screen-off');
    expect(store.editRemoveLabel).toBe('Retirer de ma routine');
    await store.removeFromEdit();
    expect(store.tasks.some((t) => t.id === 'screen-off')).toBe(false);
    expect(store.hiddenIds).toContain('screen-off');
    expect(store.hiddenSpecsList.find((s) => s.id === 'screen-off')!.title).toBe(
      'Écrans éteints à 22 h',
    );
  });

  it('historique : régularité de chaque tâche affichée sur la période', async () => {
    const d = (offset: number) => {
      const x = new Date();
      x.setDate(x.getDate() + offset);
      return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    };
    await storage.set(`kinetic:vitalite:done:${d(-1)}`, ['hydration', 'screen-off']);
    await storage.set(`kinetic:vitalite:done:${d(-2)}`, ['hydration']);
    const store = vitaliteStore();
    await store.init(false);
    await store.loadHistory();
    expect(store.historyTitle).toBe('7 derniers jours');
    const water = store.regularity.find((r) => r.id === 'hydration')!;
    expect(water).toMatchObject({ done: 2, days: 7, label: '2 / 7 j', barStyle: 'width: 29%' });
    expect(store.regularity.map((r) => r.id)).toEqual(store.tasks.map((t) => t.id));
  });
});
