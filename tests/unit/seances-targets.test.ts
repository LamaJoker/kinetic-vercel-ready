/**
 * Séance en cours : objectifs par exercice (feuille « Objectif »), case « Garder pour
 * les prochaines fois », pré-remplissage par le poids visé ; notes des séries dans
 * l'historique (feuille « Historique », détail d'une séance passée).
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

import { STORAGE_KEYS } from '@kinetic/core';
import { seances } from '../../apps/web/src/pages/seances.page.js';
import type {
  Exercise,
  SetEntry,
  WorkoutSession,
  WorkoutTemplate,
} from '../../apps/web/src/lib/training/types.js';
import { pageHtml } from '../helpers/page-html';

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
const ROW: Exercise = {
  id: 'row',
  name: 'Rowing',
  muscles: ['back'],
  equipment: 'barbell',
  incrementKg: 2.5,
};

const TEMPLATE: WorkoutTemplate = {
  id: 'tpl',
  name: 'Haut',
  createdAt: '2026-01-01T00:00:00Z',
  exercises: [
    { exerciseId: 'bench', sets: 4, targetReps: 8, targetRpe: 8, targetWeightKg: 80 },
    // Ancien modèle : pas de poids visé.
    { exerciseId: 'row', sets: 3, targetReps: 10, targetRpe: 8 },
  ],
};

const done = (weightKg: number, reps: number, setIndex: number, note?: string) => ({
  setIndex,
  weightKg,
  reps,
  rpe: 8,
  performedAt: '2026-11-10T10:00:00Z',
  ...(note ? { note } : {}),
});

const PAST: WorkoutSession = {
  id: 'past',
  name: 'Haut',
  templateId: 'tpl',
  startedAt: '2026-11-10T10:00:00Z',
  endedAt: '2026-11-10T11:00:00Z',
  entries: [
    { exerciseId: 'bench', sets: [done(75, 8, 0), done(75, 8, 1, 'épaule gauche')] },
    { exerciseId: 'row', sets: [done(60, 10, 0)] },
  ],
};

function page(fromTemplate = true) {
  const p = seances();
  p.exercises = [BENCH, ROW];
  p.templates = [TEMPLATE];
  p.sessions = [PAST];
  if (fromTemplate) p.startFromTemplate('tpl');
  else p.startFreeSession();
  return p;
}

beforeEach(() => {
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  storage.set.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('objectifs initialisés depuis le modèle', () => {
  it('chaque exercice reçoit son objectif ; ancien modèle sans poids = pas de poids visé', () => {
    const p = page();
    const [bench, row] = p.currentSession!.entries;
    expect(bench!.target).toEqual({ sets: 4, reps: 8, rpe: 8, weightKg: 80 });
    expect(row!.target).toEqual({ sets: 3, reps: 10, rpe: 8 });
    expect(p.targetLabel(bench!)).toBe('Objectif 4 × 8 · 80 kg · RPE 8');
    expect(p.targetLabel(row!)).toBe('Objectif 3 × 10 · RPE 8,5'); // tirage : effort de son type
    expect(p.plannedSets('bench')).toBe(4);
  });

  it('séance relancée depuis une séance passée du modèle : objectifs repris', () => {
    const p = page(false);
    p.currentSession = null;
    p.duplicateSession('past');
    expect(p.currentSession!.entries[0]!.target).toEqual({
      sets: 4,
      reps: 8,
      rpe: 8,
      weightKg: 80,
    });
  });

  it('séance libre (et anciennes séances) : pas d’objectif, libellé vide', () => {
    const p = page(false);
    p.selectedExerciseId = 'bench';
    p.addExerciseToSession();
    const entry = p.currentSession!.entries[0]!;
    expect(entry.target).toBeUndefined();
    expect(p.targetLabel(entry)).toBe('');
  });
});

describe('pré-remplissage par le poids visé', () => {
  it('poids et reps visés, même avec un historique (« Précédent » reste affiché)', () => {
    const p = page();
    p.setActiveEntry('bench');
    p._syncDraft();
    expect([p.draft.weightKg, p.draft.reps]).toEqual([80, 8]);
    const entry = p.currentSession!.entries[0]!;
    expect(p.draftPreviousLabel(entry)).toBe('75×8');
    expect(p.coachAdvice('bench')).not.toBeNull();
  });

  it('sans poids visé : plan de charge depuis l’historique (60 × 10 → 60 × 11)', () => {
    const p = page();
    p.setActiveEntry('row');
    p._syncDraft();
    expect([p.draft.weightKg, p.draft.reps]).toEqual([60, 11]);
  });

  it('poids visé plus léger que l’historique : ignoré et expliqué (« Pourquoi ? »)', () => {
    const p = page();
    p.setActiveEntry('bench');
    p.currentSession!.entries[0]!.target = { sets: 4, reps: 8, rpe: 8, weightKg: 10 };
    p._syncDraft();
    expect([p.draft.weightKg, p.draft.reps]).toEqual([75, 9]);
    expect(p.hasPlan('bench')).toBe(true);
    expect(p.planLabel('bench')).toBe('75 kg × 9');
    expect(p.planReason('bench')).toBe('Même charge, vise 9 reps.');
    expect(p.planDetails('bench')).toContain(
      'Ton modèle visait 10 kg, mais tu as fait 75 kg × 8 la dernière fois : on part de ton historique.',
    );
    expect(p.planRef('bench')).toMatch(/^Dernière fois : 75 × 8 · 75 × 8 \(Haut, 10 nov\.\)$/);
  });

  it('série du jour plus lourde que la proposition et réussie : la suivante garde sa charge', () => {
    const p = page();
    p.setActiveEntry('row');
    (p.currentSession!.entries[1]!.sets as SetEntry[]).push({ ...done(62.5, 11, 0) });
    p._syncDraft();
    expect(p.draft.weightKg).toBe(62.5);
    expect(p.planDetails('row')).toContain(
      'Série précédente du jour : on garde sa charge (62,5 kg).',
    );
  });

  it('coach : cite la fourchette du modèle, pas la zone de l’objectif qu’il ignore', () => {
    const p = page();
    p.coachGoal = 'force';
    const msg = p.coachAdvice('row')!.message;
    expect(msg).toContain('(fourchette de ton modèle : 10–14 reps)');
    expect(msg).not.toContain('3–6 reps');
    // Séance libre : la zone de l'objectif, alignée sur sa fourchette (Hypertrophie 8–12).
    const free = page(false);
    free.selectedExerciseId = 'row';
    free.addExerciseToSession();
    expect(free.coachAdvice('row')!.message).toContain('(8–12 reps @ RPE 7–9)');
  });

  it('coach, exercice jamais fait : vise l’objectif affiché, pas la zone générale', () => {
    const p = page(false);
    p.sessions = [];
    p.startFromTemplate('tpl');
    const row = p.currentSession!.entries[1]!;
    expect(p.targetLabel(row)).toBe('Objectif 3 × 10 · RPE 8,5');
    expect(p.coachAdvice('row')!.message).toBe(
      'Première fois. Commence léger (RPE 6–7) pour trouver ta charge, puis vise 10 reps @ RPE 8,5.',
    );
    // Séance libre, sans objectif : la zone de l'objectif du coach.
    const free = page(false);
    free.sessions = [];
    free.selectedExerciseId = 'row';
    free.addExerciseToSession();
    expect(free.coachAdvice('row')!.message).toContain('puis vise 8–12 reps @ RPE 7–9.');
  });

  it('une seule fois par série : une saisie n’est jamais écrasée', () => {
    const p = page();
    p.setActiveEntry('bench');
    p._syncDraft();
    p.draft.weightKg = 85;
    p._syncDraft();
    expect(p.draft.weightKg).toBe(85);
  });
});

describe('feuille « Objectif »', () => {
  it('libellés accessibles, valeurs de la séance, case « garder » active (séance d’un modèle)', () => {
    const p = page();
    expect(p.targetAria('bench')).toBe('Objectif de Développé couché');
    p.openTarget('bench');
    expect(p.targetForm).toEqual({
      exerciseId: 'bench',
      sets: 4,
      reps: 8,
      weightKg: 80,
      rpe: 8,
      rpeShown: 8,
      keep: false,
    });
    expect(p.targetTitle()).toBe('Objectif de Développé couché');
    expect(p.targetCanKeep()).toBe(true);
    expect(p.targetKeepHint()).toBe('Met aussi à jour le modèle « Haut ».');
    expect(p.targetHint()).toContain('Précédent : 75×8');
    p.closeTarget();
    expect(p.targetForm).toBeNull();
  });

  it('feuille ouverte sans objectif : reps = bas de la fourchette, pas la proposition du jour', () => {
    const p = page(false);
    p.selectedExerciseId = 'row';
    p.addExerciseToSession();
    // Proposition du jour : 60 × 11 ; fourchette Hypertrophie 8-12.
    expect(p.coachAdvice('row')!.reps).toBe(11);
    p.openTarget('row');
    expect(p.targetForm!.reps).toBe(8);
  });

  it('RPE : non touchée, elle suit le type d’exercice ; réglée à 8, elle reste à 8', async () => {
    const p = page();
    p.openTarget('row');
    expect(p.targetForm!.rpe).toBe(8.5);
    p.targetForm!.rpe = 8;
    p.targetForm!.keep = true;
    await p.saveTarget();
    const row = p.currentSession!.entries[1]!;
    expect(row.target).toMatchObject({ rpe: 8, rpeChosen: true });
    expect(p.targetLabel(row)).toBe('Objectif 3 × 10 · RPE 8');
    expect(p.planTarget('row')).toContain('RPE 8');
    expect(p.templates[0]!.exercises[1]).toMatchObject({ targetRpe: 8, rpeChosen: true });
  });

  it('pour cette séance seulement : le modèle reste inchangé', async () => {
    const p = page();
    p.openTarget('row');
    p.targetForm!.weightKg = 62.5;
    p.targetForm!.reps = 8;
    await p.saveTarget();
    expect(p.targetForm).toBeNull();
    expect(p.currentSession!.entries[1]!.target).toEqual({
      sets: 3,
      reps: 8,
      rpe: 8,
      weightKg: 62.5,
    });
    expect(p.templates[0]).toEqual(TEMPLATE);
    expect(storage.set).not.toHaveBeenCalledWith(
      STORAGE_KEYS.TRAINING_TEMPLATES,
      expect.anything(),
    );
  });

  it('« Garder pour les prochaines fois » : modèle d’origine mis à jour et enregistré', async () => {
    const p = page();
    p.openTarget('row');
    p.targetForm!.weightKg = 62.5;
    p.targetForm!.sets = 4;
    p.targetForm!.keep = true;
    await p.saveTarget();
    const tpl = p.templates[0]!;
    expect(tpl.exercises[1]).toEqual({
      exerciseId: 'row',
      sets: 4,
      targetReps: 10,
      targetRpe: 8,
      targetWeightKg: 62.5,
    });
    expect(tpl.exercises[0]).toEqual(TEMPLATE.exercises[0]);
    expect(typeof tpl.updatedAt).toBe('string');
    expect(storage.set).toHaveBeenCalledWith(STORAGE_KEYS.TRAINING_TEMPLATES, [
      JSON.parse(JSON.stringify(tpl)),
    ]);
  });

  it('poids vidé : plus de poids visé (modèle compris si gardé)', async () => {
    const p = page();
    p.openTarget('bench');
    p.targetForm!.weightKg = '';
    p.targetForm!.keep = true;
    await p.saveTarget();
    expect(p.currentSession!.entries[0]!.target).toEqual({ sets: 4, reps: 8, rpe: 8 });
    expect(p.templates[0]!.exercises[0]).not.toHaveProperty('targetWeightKg');
  });

  it('séance sans modèle : case désactivée avec explication, rien n’est écrit', async () => {
    const p = page(false);
    p.selectedExerciseId = 'bench';
    p.addExerciseToSession();
    p.openTarget('bench');
    expect(p.targetCanKeep()).toBe(false);
    expect(p.targetKeepHint()).toBe('Séance sans modèle : l’objectif vaut pour cette séance.');
    p.targetForm!.keep = true; // forcé : ignoré
    p.targetForm!.weightKg = 70;
    await p.saveTarget();
    expect(p.currentSession!.entries[0]!.target).toMatchObject({ weightKg: 70 });
    expect(storage.set).not.toHaveBeenCalledWith(
      STORAGE_KEYS.TRAINING_TEMPLATES,
      expect.anything(),
    );
  });

  it('moins de séries que celles faites : aucune série supprimée, objectif ramené au fait', async () => {
    const p = page();
    p.setActiveEntry('bench');
    p._syncDraft();
    p.addSet('bench');
    p.addSet('bench');
    p.addSet('bench');
    p.openTarget('bench');
    p.targetForm!.sets = 1;
    await p.saveTarget();
    const entry = p.currentSession!.entries[0]!;
    expect(entry.sets).toHaveLength(3);
    expect(entry.target!.sets).toBe(3);
    expect(p.plannedSets('bench')).toBe(3);
  });

  it('nouveau poids visé : la saisie non touchée suit, une saisie modifiée est gardée', async () => {
    const p = page();
    p.setActiveEntry('bench');
    p._syncDraft();
    p.openTarget('bench');
    p.targetForm!.weightKg = 85;
    await p.saveTarget();
    expect(p.draft.weightKg).toBe(85);

    p.draft.weightKg = 90; // saisie de l'utilisateur
    p.openTarget('bench');
    p.targetForm!.weightKg = 70;
    await p.saveTarget();
    expect(p.draft.weightKg).toBe(90);
  });

  it('objectif d’un autre exercice : la saisie de l’exercice actif (chronométré) reste intacte', async () => {
    const p = page();
    p.exercises = [
      BENCH,
      ROW,
      {
        id: 'plank',
        name: 'Gainage',
        muscles: ['core'],
        equipment: 'bodyweight',
        incrementKg: 0,
        measure: 'time',
      },
    ];
    p.selectedExerciseId = 'plank';
    p.addExerciseToSession();
    p.setActiveEntry('plank');
    p._syncDraft();
    p.draft.duration = '1:30'; // saisie en cours
    p.openTarget('bench');
    p.targetForm!.weightKg = 90;
    await p.saveTarget();
    expect(p.draft.duration).toBe('1:30');
    expect(p.currentSession!.entries[0]!.target!.weightKg).toBe(90);
  });

  it('modèle créé depuis la séance : reprend les objectifs', async () => {
    const p = page();
    p.templateName = 'Copie';
    await p.saveTemplateFromCurrent();
    const created = p.templates.at(-1)!;
    expect(created.exercises[0]).toMatchObject({ sets: 4, targetReps: 8, targetWeightKg: 80 });
    expect(created.exercises[1]).not.toHaveProperty('targetWeightKg');
  });
});

describe('historique : notes des séries', () => {
  it('feuille « Historique » : « S2 · … » sous la ligne de la séance', () => {
    const p = page();
    p.openHistory('bench');
    expect(p.exHistory!.rows[0]!.notes).toEqual(['S2 · épaule gauche']);
    p.openHistory('row');
    expect(p.exHistory!.rows[0]!.notes).toEqual([]);
  });

  it('gabarit : note sous chaque série du détail et de la feuille, feuille « Objectif » complète', () => {
    const html = pageHtml('seances.html');
    expect(html).toContain('x-text="$num.loc(set.note)"');
    expect(html).toContain('x-for="n in r.notes"');
    expect(html).toContain(':aria-label="targetAria(entry.exerciseId)"');
    expect(html).toContain('Garder pour les prochaines fois (modifier le modèle)');
    expect(html).toContain('x-model.number="targetForm.weightKg"');
    expect(html).toContain('@submit.prevent="saveTarget()"');
    for (const field of ['sets', 'reps', 'rpe']) {
      expect(html).toContain(`x-model.number="targetForm.${field}"`);
    }
  });
});
