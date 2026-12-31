/**
 * Plan de charge par type de séance : un exercice présent dans deux modèles (squat
 * lourd en Legs A, squat en 12 reps en Legs B) part de l'historique du modèle en
 * cours ; première fois dans ce modèle ou séance libre : historique toutes séances.
 * « Dernière fois » affiche le nom ACTUEL du modèle (modèle renommé).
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
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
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
const LEGS_A = tpl('tpl-a', 'Legs A', 5, 100);
const LEGS_B = tpl('tpl-b', 'Legs B', 12, 70);

const past = (
  id: string,
  t: WorkoutTemplate,
  day: number,
  weightKg: number,
  reps: number,
): WorkoutSession => {
  const at = `2026-12-0${day}T10:00:00Z`;
  return {
    id,
    name: t.name,
    templateId: t.id,
    startedAt: at,
    endedAt: `2026-12-0${day}T11:00:00Z`,
    entries: [
      {
        exerciseId: 'sq',
        sets: [0, 1].map((setIndex) => ({ setIndex, weightKg, reps, rpe: 8, performedAt: at })),
      },
    ],
  };
};

function page(sessions: WorkoutSession[], templates = [LEGS_A, LEGS_B], start = 'tpl-b') {
  const p = seances();
  p.exercises = [SQUAT];
  p.templates = templates;
  p.sessions = sessions;
  if (start) p.startFromTemplate(start);
  else p.startFreeSession();
  return p;
}

beforeEach(() => {
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('plan de charge : historique du modèle en cours', () => {
  const history = [past('b1', LEGS_B, 1, 70, 12), past('a1', LEGS_A, 3, 100, 5)];

  it('Legs B après un Legs A lourd : progression de Legs B (70 kg), pas 100 kg × 12', () => {
    const p = page(history);
    p.setActiveEntry('sq');
    p._syncDraft();
    expect([p.draft.weightKg, p.draft.reps]).toEqual([70, 13]);
    expect(p.planLabel('sq')).toBe('70 kg × 13');
    expect(p.planTarget('sq')).toBe('Cible : 70 kg × 13 @ RPE 7,5');
    expect(p.planRef('sq')).toBe('Dernière fois : 70 × 12 · 70 × 12 (Legs B, 1er déc.)');
    expect(p.coachAdvice('sq')?.weightKg).toBe(70);
    // (« Décharge et périodisation : mêmes séances que le plan » retiré au lot 2 du coach
    // transversal : bandeau deload et note de périodisation remplacés par la carte
    // « Adapter la séance ? », dont le moteur choisit lui-même le type de séance.)
  });

  it('Legs A : sa propre dernière séance (100 kg)', () => {
    const p = page(history, undefined, 'tpl-a');
    expect(p._planFor('sq')?.referenceWeightKg).toBe(100);
    expect(p.planRef('sq')).toContain('(Legs A, 3 déc.)');
  });

  it('première fois dans Legs B : repli sur l’historique toutes séances', () => {
    const p = page([past('a1', LEGS_A, 3, 100, 5)]);
    expect(p._planFor('sq')?.referenceWeightKg).toBe(100);
    // (Historique de la décharge retiré avec elle : voir plus haut.)
  });

  it('séance libre : dernière séance toutes séances confondues', () => {
    const p = page(history, undefined, '');
    expect(p._planFor('sq')?.referenceWeightKg).toBe(100);
    // (Historique de la décharge retiré avec elle : voir plus haut.)
  });

  it('modèle renommé : « Dernière fois » donne le nom actuel du modèle', () => {
    const renamed = { ...LEGS_B, name: 'Jambes B' };
    const p = page(history, [LEGS_A, renamed]);
    expect(p.planRef('sq')).toBe('Dernière fois : 70 × 12 · 70 × 12 (Jambes B, 1er déc.)');
  });
});

describe('aperçu de la prochaine séance (v9.75.0)', () => {
  const history = [past('b1', LEGS_B, 1, 70, 12), past('a1', LEGS_A, 3, 100, 5)];

  it('même cible qu’en séance, sans démarrer de séance', () => {
    const p = page(history, undefined, '');
    p.currentSession = null;
    p.openPreview('tpl-b');
    expect(p.previewTitle()).toBe('Prochaine séance : Legs B');
    const [row] = p.previewRows();
    expect(row?.name).toBe('Squat');
    expect(row?.target).toBe('70 kg × 13');
    expect(row?.detail).toBe('Dernière fois : 70 × 12 · 70 × 12 (Legs B, 1er déc.)');
    expect(p.previewOutlook()).toMatch(/allégée/);
    expect(p.currentSession).toBeNull();
  });

  it('première fois : poids visé du modèle, sinon au choix ; « Commencer » lance le modèle', () => {
    const bare: WorkoutTemplate = {
      ...LEGS_B,
      id: 'tpl-c',
      exercises: [{ exerciseId: 'sq', sets: 3, targetReps: 8, targetRpe: 8 }],
    };
    const p = page([], [LEGS_A, bare], '');
    p.currentSession = null;
    p.openPreview('tpl-a');
    expect(p.previewRows()[0]?.target).toBe('100 kg × 5');
    p.openPreview('tpl-c');
    expect(p.previewRows()[0]?.target).toBe('Première fois : à toi de choisir');
    p.openPreview('tpl-a');
    p.startPreview();
    expect(p.previewId).toBeNull();
    expect((p.currentSession as WorkoutSession | null)?.templateId).toBe('tpl-a');
  });
});
