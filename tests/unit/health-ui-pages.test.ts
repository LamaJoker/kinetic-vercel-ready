/**
 * Apple Santé via Raccourcis, lot B : Séances (mesures de la montre à la place de
 * l'estimation, sans toucher à la séance) et Pesées (pesée Santé en cours de modification).
 */
import { describe, it, expect, vi } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';

const h = vi.hoisted(() => ({ data: new Map<string, unknown>() }));

vi.mock('../../apps/web/src/lib/training/template-editor-nav.js', () => ({
  openTemplateEditor: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/lazy-component.js', () => ({
  loadTrainingCalendar: vi.fn(async () => {}),
  loadMuscleMap: vi.fn(async () => {}),
}));
vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: vi.fn(async () => ({
    storage: {
      set: vi.fn(async () => {}),
      get: vi.fn(async (k: string) => h.data.get(k) ?? null),
      remove: vi.fn(async () => {}),
      keys: vi.fn(async () => []),
    },
  })),
}));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

import { seances } from '../../apps/web/src/pages/seances.page.js';
import { bodyweight } from '../../apps/web/src/pages/bodyweight.page.js';
import type { WorkoutSession } from '../../apps/web/src/lib/training/types.js';

const session = (id: string, caloriesKcal?: number): WorkoutSession =>
  ({
    id,
    name: 'Push',
    startedAt: '2026-12-07T18:30:00.000Z',
    endedAt: '2026-12-07T19:42:00.000Z',
    durationMin: 72,
    entries: [],
    ...(caloriesKcal ? { caloriesKcal } : {}),
  }) as WorkoutSession;

describe('Séances : mesures de la montre', () => {
  it('remplacent l’estimation ; valeurs synchronisées illisibles ignorées', async () => {
    h.data.set(STORAGE_KEYS.HEALTH_SESSION_METRICS, {
      a: { kcal: 312, hrAvg: 128, at: 'x' },
      b: { kcal: null, hrAvg: 131, at: 'x' },
      c: { kcal: '<img onerror>', hrAvg: 9999 },
    });
    const page = seances();
    await page._loadWatchMetrics();
    const [a, b, c, d] = [session('a', 280), session('b', 250), session('c', 240), session('d')];
    expect(page.sessionKcal(a)).toBe('312 kcal');
    expect(page.watchLabel(a)).toBe('Montre : 312 kcal · FC moy. 128');
    expect(page.sessionKcal(b)).toBe('~250 kcal');
    expect(page.watchLabel(b)).toBe('Montre : FC moy. 131');
    expect(page.sessionKcal(c)).toBe('~240 kcal');
    expect(page.watchLabel(c)).toBe('');
    expect(page.sessionKcal(d)).toBe('');
    // La séance elle-même n'est pas modifiée (XP, records, volume inchangés).
    expect(a.caloriesKcal).toBe(280);
  });

  it('clé « __proto__ » venue de la synchro (JSON) : aucune pollution du prototype', async () => {
    // Comme le stockage la rend : JSON.parse crée une VRAIE clé « __proto__ ».
    const raw = JSON.parse(
      '{"__proto__":{"kcal":500,"hrAvg":120},"a":{"kcal":312,"at":"x"}}',
    ) as Record<string, unknown>;
    expect(Object.keys(raw)).toContain('__proto__');
    h.data.set(STORAGE_KEYS.HEALTH_SESSION_METRICS, raw);
    const page = seances();
    await page._loadWatchMetrics();
    expect(page.sessionKcal(session('a', 280))).toBe('312 kcal');
    // Une autre séance n'hérite de rien.
    expect(page.sessionKcal(session('zz', 250))).toBe('~250 kcal');
    expect(page.watchLabel(session('kcal', 250))).toBe('');
    expect(Object.getPrototypeOf(page.watchMetrics)).not.toMatchObject({ kcal: 500 });
    expect(({} as { kcal?: number }).kcal).toBeUndefined();
  });

  it('séance déplacée après l’import : estimation de nouveau (mesure de l’ancien créneau)', async () => {
    h.data.set(STORAGE_KEYS.HEALTH_SESSION_METRICS, {
      a: { kcal: 312, hrAvg: 128, start: '2026-12-07T18:30:00.000Z', at: 'x' },
    });
    const page = seances();
    await page._loadWatchMetrics();
    expect(page.sessionKcal(session('a', 280))).toBe('312 kcal');
    const moved = { ...session('a', 280), startedAt: '2026-12-06T18:30:00.000Z' };
    expect(page.sessionKcal(moved)).toBe('~280 kcal');
    expect(page.watchLabel(moved)).toBe('');
  });

  it('import Santé pendant que Séances est ouvert : mesures relues', async () => {
    const handlers = new Map<string, () => void>();
    const on = {
      addEventListener: vi.fn((t: string, f: () => void) => void handlers.set(t, f)),
      removeEventListener: vi.fn((t: string) => void handlers.delete(t)),
    };
    vi.stubGlobal('window', {
      ...on,
      dispatchEvent: vi.fn(),
      setInterval: vi.fn(() => 1),
      clearInterval: vi.fn(),
    });
    vi.stubGlobal('document', { ...on, getElementById: () => null, visibilityState: 'visible' });
    vi.stubGlobal('sessionStorage', { getItem: () => null, removeItem: vi.fn() });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
    vi.stubGlobal(
      'IntersectionObserver',
      vi.fn(() => ({ observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() })),
    );
    try {
      h.data.delete(STORAGE_KEYS.HEALTH_SESSION_METRICS);
      const page = seances();
      await page.init();
      expect(page.sessionKcal(session('a', 280))).toBe('~280 kcal');
      h.data.set(STORAGE_KEYS.HEALTH_SESSION_METRICS, { a: { kcal: 312, at: 'x' } });
      handlers.get(STORAGE_KEYS.EVENT_HEALTH_IMPORTED)!();
      await vi.waitFor(() => expect(page.sessionKcal(session('a', 280))).toBe('312 kcal'));
      page.destroy();
      expect(handlers.has(STORAGE_KEYS.EVENT_HEALTH_IMPORTED)).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('aucune donnée Santé : estimation comme avant', async () => {
    h.data.delete(STORAGE_KEYS.HEALTH_SESSION_METRICS);
    const page = seances();
    await page._loadWatchMetrics();
    expect(page.sessionKcal(session('a', 280))).toBe('~280 kcal');
    expect(page.watchLabel(session('a', 280))).toBe('');
  });
});

describe('Pesées : pesée venue de Santé', () => {
  it('aide affichée seulement pendant la modification d’une pesée Santé', () => {
    vi.stubGlobal('document', { getElementById: () => null });
    const page = bodyweight();
    page.entries = [
      { date: '2026-12-06', weight: 80.2, bodyFatPct: null, note: null, source: 'sante' },
      { date: '2026-12-07', weight: 81, bodyFatPct: null, note: null },
    ];
    expect(page.editingFromHealth).toBe(false);
    page.startEdit(page.entries[0]!);
    expect(page.editingFromHealth).toBe(true);
    page.startEdit(page.entries[1]!);
    expect(page.editingFromHealth).toBe(false);
    vi.unstubAllGlobals();
  });
  it('Health Connect et Garmin : pesées importées aussi (aide, étiquette)', () => {
    vi.stubGlobal('document', { getElementById: () => null });
    const page = bodyweight();
    page.entries = [
      { date: '2026-12-05', weight: 80.4, bodyFatPct: null, note: null, source: 'hc' },
      { date: '2026-12-06', weight: 80.2, bodyFatPct: null, note: null, source: 'garmin' },
    ];
    expect(page.sourceBadge(page.entries[0])).toBe('Health Connect');
    expect(page.sourceBadge(page.entries[1])).toBe('Garmin');
    page.startEdit(page.entries[1]!);
    expect(page.editingFromHealth).toBe(true);
    vi.unstubAllGlobals();
  });
});
