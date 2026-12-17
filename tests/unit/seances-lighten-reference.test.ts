/**
 * Séance allégée (« Adapter la séance ? » → −10 % et une série de moins, ex-« Forme
 * basse ») : l'allègement part de la charge de référence non allégée (deux jours
 * d'affilée ne cumulent pas la baisse) et « Même chose » propose la charge allégée.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { lightenSet, referencePerformance } from '@kinetic/core';

vi.mock('../../apps/web/src/pages/template-editor.page.js', () => ({
  openTemplateEditor: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

import { seances } from '../../apps/web/src/pages/seances.page.js';
import * as coachLib from '../../apps/web/src/lib/coach.js';
import type { Exercise, SetEntry, WorkoutSession } from '../../apps/web/src/lib/training/types.js';

// « Aujourd'hui » figé peu après l'historique de test : sinon la règle de reprise
// après une pause (planNextLoad, 10 jours et plus) allégerait toutes les charges.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-14T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

const BENCH: Exercise = {
  id: 'bench',
  name: 'Développé couché',
  muscles: ['chest'],
  equipment: 'barbell',
  incrementKg: 2.5,
};

const set = (weightKg: number, reps = 8) => ({
  setIndex: 0,
  weightKg,
  reps,
  rpe: 8,
  performedAt: '2026-11-10T10:00:00Z',
});

const session = (id: string, day: number, weightKg: number, lightened = false): WorkoutSession => ({
  id,
  name: 'Haut',
  startedAt: `2026-11-${String(day).padStart(2, '0')}T10:00:00Z`,
  endedAt: `2026-11-${String(day).padStart(2, '0')}T11:00:00Z`,
  entries: [{ exerciseId: 'bench', sets: [set(weightKg), set(weightKg)] }],
  ...(lightened ? { lightened: true } : {}),
});

describe('referencePerformance (domaine)', () => {
  it('ignore la dernière séance allégée', () => {
    const ref = referencePerformance([session('a', 10, 100), session('b', 12, 90, true)], 'bench');
    expect(ref?.sessionId).toBe('a');
    expect(ref?.sets[0]?.weightKg).toBe(100);
  });

  it('sans séance pleine, retombe sur la dernière (même allégée)', () => {
    const ref = referencePerformance([session('b', 12, 90, true)], 'bench');
    expect(ref?.sessionId).toBe('b');
  });

  it('exclut la séance en cours', () => {
    expect(referencePerformance([session('now', 12, 90)], 'bench', 'now')).toBeNull();
  });

  it('lightenSet : −10 % au pas de l’exercice, rien au poids du corps', () => {
    expect(lightenSet(set(100), 2.5).weightKg).toBe(90);
    expect(lightenSet(set(42.5), 2.5).weightKg).toBe(37.5);
    expect(lightenSet(set(0)).weightKg).toBe(0);
  });
});

function pageWith(history: WorkoutSession[]) {
  const page = seances();
  page.exercises = [BENCH];
  page.sessions = history;
  page.currentSession = {
    id: 'now',
    name: 'Haut',
    startedAt: new Date().toISOString(),
    entries: [{ exerciseId: 'bench', sets: [] }],
  };
  page._coachLib = coachLib;
  return page;
}

/** Choix « −10 % et une série de moins » (ex-« Appliquer » de Forme basse). */
const LIGHTEN = { sessionId: 'now', choice: 'alleger_10', from: 'declaration' } as const;

beforeEach(() => {
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

describe('séance allégée', () => {
  it('deux jours de forme basse d’affilée : −10 % de la charge pleine, pas −19 %', () => {
    // Avant-hier 100 kg (pleine), hier 90 kg (allégée).
    const page = pageWith([session('a', 10, 100), session('b', 12, 90, true)]);
    page._adapt = LIGHTEN;
    const entry = page.currentSession!.entries[0]!;
    // Plan de charge (v9.29.0, remplace setTarget) : référence non allégée, −10 % une seule fois.
    expect(page._planFor('bench')?.referenceWeightKg).toBe(100);
    expect(page._planNow('bench')?.weightKg).toBe(90);
    page._syncDraft();
    expect(page.draft.weightKg).toBe(90);
    // « Même chose » propose la charge allégée de la référence…
    expect(page._sameAsLast(entry)?.weightKg).toBe(90);
    expect(page.sameAsLastLabel(entry)).toBe('90×8');
  });

  it('séance allégée, série ratée : la suivante garde sa charge, sans −10 % de plus', () => {
    const page = pageWith([session('a', 10, 100)]);
    page._adapt = LIGHTEN;
    expect(page._planNow('bench')?.weightKg).toBe(90);
    // Série faite à la charge allégée, ratée (5 reps sous la fourchette 8-12).
    (page.currentSession!.entries[0]!.sets as SetEntry[]).push({ ...set(90, 5), setIndex: 0 });
    page._planCache = new Map();
    expect(page._planNow('bench')?.weightKg).toBe(90); // pas 80
    expect(page.planLabel('bench')).toBe('90 kg × 9');
    expect(page.coachAdvice('bench')?.weightKg).toBe(90);
  });

  it('séance normale après une séance allégée : la cible repart de la charge pleine', () => {
    const page = pageWith([session('a', 10, 100), session('b', 12, 90, true)]);
    expect(page._planFor('bench')?.referenceWeightKg).toBe(100);
    expect(page._planNow('bench')?.weightKg).toBe(100);
    // « Même chose » reste littéralement la dernière fois (hier, allégée).
    expect(page._sameAsLast(page.currentSession!.entries[0]!)?.weightKg).toBe(90);
  });

  it('séance allégée sans historique allégé : « Même chose » n’affiche pas la charge pleine', () => {
    const page = pageWith([session('a', 10, 100)]);
    page._adapt = LIGHTEN;
    expect(page._sameAsLast(page.currentSession!.entries[0]!)?.weightKg).toBe(90);
  });
});
