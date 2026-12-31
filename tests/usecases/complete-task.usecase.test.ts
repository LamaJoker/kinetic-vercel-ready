/**
 * tests/unit/usecases/complete-task.usecase.test.ts
 *
 * Tests du use case completeTask.
 * Couvre : flux nominal, guards idempotence, XP, streak, notifications.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { completeTask_usecase } from '@kinetic/core';
import { createTask } from '@kinetic/core';
import { makeTestDeps } from '@test-helpers/stubs.ts';
import type { TestDeps } from '@test-helpers/stubs.ts';
import type { Task } from '@kinetic/core';

// ─── Fixtures ────────────────────────────────────────────────────────────────

function makeRecurringTask(): Task {
  return createTask({
    id: 'vitalite-stretch',
    title: 'Étirements',
    type: 'recurring',
    xp: 50,
    priority: 'high',
    createdAt: '2026-04-20',
  });
}

function makeOneTimeTask(): Task {
  return createTask({
    id: 'onboarding-done',
    title: "Compléter l'onboarding",
    type: 'one-time',
    xp: 100,
    priority: 'high',
    createdAt: '2026-04-20',
  });
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('completeTask_usecase', () => {
  let deps: TestDeps;

  beforeEach(() => {
    deps = makeTestDeps();
  });

  // ── Flux nominal ────────────────────────────────────────────────────────────

  describe('flux nominal', () => {
    it('retourne ok:true avec xpAwarded correct', async () => {
      const task = makeRecurringTask();
      const result = await completeTask_usecase(deps, {
        task,
        idempotencyKey: 'vitalite-stretch:2026-04-20',
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.xpAwarded).toBe(50);
        expect(result.leveledUp).toBe(false);
      }
    });

    it('persiste le nouveau XP dans le storage', async () => {
      const task = makeRecurringTask();
      await completeTask_usecase(deps, {
        task,
        idempotencyKey: 'vitalite-stretch:2026-04-20',
      });

      const saved = await deps.storage.get<{ xp: number }>('kinetic:xp');
      expect(saved?.xp).toBe(50);
    });

    it("persiste la clé d'idempotence", async () => {
      const task = makeRecurringTask();
      await completeTask_usecase(deps, {
        task,
        idempotencyKey: 'vitalite-stretch:2026-04-20',
      });

      const keys = await deps.storage.get<string[]>('kinetic:completed-keys');
      expect(keys).toContain('vitalite-stretch:2026-04-20');
    });

    it('incrémente le XP du jour (séparé du cumul)', async () => {
      const today = deps.clock.todayIsoDate();
      // XP cumulé déjà à 200 (jours précédents)
      await deps.storage.set('kinetic:xp', { xp: 200 });

      const task = makeRecurringTask(); // 50 XP
      await completeTask_usecase(deps, { task, idempotencyKey: 'k1' });

      // Cumul = 250, daily = 50
      const cumul = await deps.storage.get<{ xp: number }>('kinetic:xp');
      const daily = await deps.storage.get<{ xp: number }>(`kinetic:xp:earned:${today}`);
      expect(cumul?.xp).toBe(250);
      expect(daily?.xp).toBe(50);
    });

    it("le XP du jour s'accumule sur plusieurs tâches", async () => {
      const today = deps.clock.todayIsoDate();
      const task = makeRecurringTask(); // 50 XP

      await completeTask_usecase(deps, { task, idempotencyKey: 'k1' });
      await completeTask_usecase(deps, { task, idempotencyKey: 'k2' });
      await completeTask_usecase(deps, { task, idempotencyKey: 'k3' });

      const daily = await deps.storage.get<{ xp: number }>(`kinetic:xp:earned:${today}`);
      expect(daily?.xp).toBe(150);
    });

    it('émet une notification de succès', async () => {
      const task = makeRecurringTask();
      await completeTask_usecase(deps, {
        task,
        idempotencyKey: 'vitalite-stretch:2026-04-20',
      });

      expect(deps.notifier.count).toBe(1);
      expect(deps.notifier.last?.kind).toBe('success');
      expect(deps.notifier.last?.message).toContain('+50 XP');
    });
  });

  // ── Guard : déjà done ───────────────────────────────────────────────────────

  describe('guard : tâche déjà done', () => {
    it('retourne ok:false / already_done pour one-time done', async () => {
      const { completeTask } = await import('@kinetic/core');
      const base = makeOneTimeTask();
      const done = completeTask(base, '2026-04-20');

      const result = await completeTask_usecase(deps, {
        task: done,
        idempotencyKey: 'onboarding-done:2026-04-20',
      });

      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe('already_done');
    });

    it('ne crédite pas de XP pour une tâche already_done', async () => {
      const { completeTask } = await import('@kinetic/core');
      const done = completeTask(makeOneTimeTask(), '2026-04-20');

      await completeTask_usecase(deps, { task: done, idempotencyKey: 'k' });

      const saved = await deps.storage.get<{ xp: number }>('kinetic:xp');
      expect(saved).toBeNull();
    });
  });

  // ── Guard : idempotence ─────────────────────────────────────────────────────

  describe('guard : idempotence', () => {
    it('keys without trailing date are kept by pruneCompletedKeys (covers parseTrailingIsoDate null branch at line 48)', async () => {
      // A key that does NOT end with a date pattern → parseTrailingIsoDate returns null → kept forever
      const task = makeRecurringTask();
      const noDateKey = 'vitalite-stretch-nodatekey';

      // Seed a stale non-dated key to force the pruning code path
      await deps.storage.set('kinetic:completed-keys', [noDateKey]);
      const result = await completeTask_usecase(deps, {
        task,
        idempotencyKey: 'vitalite-stretch:2026-04-20',
      });

      // Should succeed — the no-date key is preserved but doesn't block the new key
      expect(result.ok).toBe(true);
      const keys = await deps.storage.get<string[]>('kinetic:completed-keys');
      expect(keys).toContain(noDateKey);
      expect(keys).toContain('vitalite-stretch:2026-04-20');
    });

    it('pruneCompletedKeys keeps key with regex-matching but invalid date (covers parseTrailingIsoDate !isFinite branch)', async () => {
      // '2099-13-45' matches /(\d{4}-\d{2}-\d{2})$/ but Date.parse returns NaN (month 13 invalid)
      // → !Number.isFinite(parsed) → returns null → key is kept forever
      const task = makeRecurringTask();
      const invalidDateKey = 'task:2099-13-45';

      await deps.storage.set('kinetic:completed-keys', [invalidDateKey]);
      const result = await completeTask_usecase(deps, {
        task,
        idempotencyKey: 'vitalite-stretch:2026-04-20',
      });

      expect(result.ok).toBe(true);
      const keys = await deps.storage.get<string[]>('kinetic:completed-keys');
      expect(keys).toContain(invalidDateKey);
      expect(keys).toContain('vitalite-stretch:2026-04-20');
    });

    it('bloque une deuxième complétion avec la même clé', async () => {
      const task = makeRecurringTask();
      const key = 'vitalite-stretch:2026-04-20';

      await completeTask_usecase(deps, { task, idempotencyKey: key });
      const result2 = await completeTask_usecase(deps, { task, idempotencyKey: key });

      expect(result2.ok).toBe(false);
      if (!result2.ok) expect(result2.reason).toBe('already_completed_today');
    });

    it('ne double pas le XP', async () => {
      const task = makeRecurringTask();
      const key = 'vitalite-stretch:2026-04-20';

      await completeTask_usecase(deps, { task, idempotencyKey: key });
      await completeTask_usecase(deps, { task, idempotencyKey: key });

      const saved = await deps.storage.get<{ xp: number }>('kinetic:xp');
      expect(saved?.xp).toBe(50); // Une seule fois, pas 100
    });

    it('permet une clé différente le lendemain', async () => {
      const task = makeRecurringTask();

      await completeTask_usecase(deps, {
        task,
        idempotencyKey: 'vitalite-stretch:2026-04-20',
      });

      deps.clock.advanceDays(1);

      const result2 = await completeTask_usecase(deps, {
        task,
        idempotencyKey: 'vitalite-stretch:2026-04-21',
      });

      expect(result2.ok).toBe(true);
      if (result2.ok) expect(result2.xpAwarded).toBe(50);

      const saved = await deps.storage.get<{ xp: number }>('kinetic:xp');
      expect(saved?.xp).toBe(100); // 2 × 50
    });
  });

  // ── XP et level-up ─────────────────────────────────────────────────────────

  describe('level-up', () => {
    it("détecte le passage de niveau et l'indique dans le résultat", async () => {
      // Positionner à 180 XP (proche du niveau 2 à 200)
      await deps.storage.set('kinetic:xp', { xp: 180 });

      const task = createTask({ id: 't', title: 'Big task', xp: 50, createdAt: '2026-04-20' });
      const result = await completeTask_usecase(deps, {
        task,
        idempotencyKey: 't:2026-04-20',
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.leveledUp).toBe(true);
        expect(result.newLevel).toBe(2);
      }
    });

    it('la notification ne répète pas le niveau (carte de célébration)', async () => {
      await deps.storage.set('kinetic:xp', { xp: 180 });

      const task = createTask({ id: 't', title: 'Big task', xp: 50, createdAt: '2026-04-20' });
      await completeTask_usecase(deps, { task, idempotencyKey: 't:2026-04-20' });

      expect(deps.notifier.last?.message).toBe('+50 XP — Big task ✓');
      expect(deps.notifier.last?.message).not.toContain('Niveau');
    });

    it('bonus versé à part par l’app : le message annonce le total, l’XP écrite reste la sienne', async () => {
      const task = createTask({ id: 't', title: 'Big task', xp: 50, createdAt: '2026-04-20' });
      const input = { task, idempotencyKey: 't:2026-04-20', bonusXp: 10 };
      expect(await completeTask_usecase(deps, input)).toMatchObject({ ok: true, xpAwarded: 50 });
      expect(deps.notifier.last?.message).toBe('+60 XP — Big task ✓');
      expect(await deps.storage.get('kinetic:xp')).toEqual({ xp: 50 });
    });
  });

  // ── Streak ─────────────────────────────────────────────────────────────────

  describe('streak', () => {
    it('initialise le streak au premier jour', async () => {
      const task = makeRecurringTask();
      await completeTask_usecase(deps, {
        task,
        idempotencyKey: 'vitalite-stretch:2026-04-20',
      });

      const streak = await deps.storage.get<{ count: number }>('kinetic:streak');
      expect(streak?.count).toBe(1);
    });

    it('incrémente le streak le lendemain', async () => {
      const key1 = 'task:2026-04-20';
      const key2 = 'task:2026-04-21';
      const task = makeRecurringTask();

      await completeTask_usecase(deps, { task, idempotencyKey: key1 });

      deps.clock.advanceDays(1);
      await completeTask_usecase(deps, { task, idempotencyKey: key2 });

      const streak = await deps.storage.get<{ count: number; best: number }>('kinetic:streak');
      expect(streak?.count).toBe(2);
      expect(streak?.best).toBe(2);
    });
  });
});
