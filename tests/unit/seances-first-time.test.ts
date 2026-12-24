/**
 * Première fois sur un exercice : rien à reprendre. La saisie s'ouvre sur les reps du
 * modèle et une charge légère selon le matériel, jamais sur 40 kg d'office (« Dips » avec
 * 40 kg de lest) ni sur la charge de l'exercice d'avant ; et rien n'est encore un record.
 */
import { describe, it, expect, vi } from 'vitest';
import { InMemoryStorage } from '../helpers/stubs.js';
import type { WorkoutSession } from '../../apps/web/src/lib/training/types.js';

const storage = new InMemoryStorage();
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/lib/notify.js', () => ({ notify: vi.fn() }));
vi.mock('../../apps/web/src/lib/training/template-editor-nav.js', () => ({
  openTemplateEditor: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

const { seances } = await import('../../apps/web/src/pages/seances.page.js');
const { DEFAULT_EXERCISES } = await import('../../apps/web/src/lib/training/seed.js');

const target = (reps: number) => ({ sets: 3, reps, rpe: 8 });

function page(entries: Array<{ exerciseId: string; reps?: number }>) {
  const p = seances();
  p.exercises = [
    ...DEFAULT_EXERCISES,
    { id: 'lat~1', name: 'Un bras', muscles: ['back'], equipment: 'cable', incrementKg: 2.5 },
  ];
  p.sessions = [];
  p.currentSession = {
    id: 's',
    name: 'Première',
    startedAt: '2026-12-28T17:00:00Z',
    entries: entries.map((e) => ({
      exerciseId: e.exerciseId,
      sets: [],
      ...(e.reps ? { target: target(e.reps) } : {}),
    })),
  } as unknown as WorkoutSession;
  const open = (id: string) => {
    p.setActiveEntry(id);
    p._syncDraft();
    return `${p.draft.weightKg} × ${p.draft.reps}`;
  };
  return { p, open };
}

describe('première fois sur un exercice', () => {
  it('charge légère selon le matériel, reps du modèle', () => {
    const { open } = page([
      { exerciseId: 'dip', reps: 10 },
      { exerciseId: 'bp', reps: 5 },
      { exerciseId: 'curl', reps: 12 },
      { exerciseId: 'lat' },
    ]);
    expect(open('dip')).toBe('0 × 10');
    expect(open('bp')).toBe('20 × 5');
    expect(open('curl')).toBe('6 × 12');
    expect(open('lat')).toBe('10 × 8');
  });

  it('un côté à la fois : la moitié de la charge des deux bras, pas la moitié d’une charge de débutant', async () => {
    const { p, open } = page([{ exerciseId: 'lat', reps: 10 }]);
    const at = '2026-12-21T17:00:00Z';
    const sets = [{ setIndex: 0, weightKg: 60, reps: 8, rpe: 8, performedAt: at }];
    p.sessions = [
      {
        id: 'avant',
        name: 'Pull',
        startedAt: at,
        endedAt: at,
        entries: [{ exerciseId: 'lat', sets }],
      },
    ] as unknown as WorkoutSession[];
    open('lat');
    p.draft.weightKg = 60;
    await p.toggleSides('lat');
    expect(p.draft.weightKg).toBe(30);
    // Le rendu qui suit ne la remplace pas ; page rechargée : toujours la moitié.
    p._syncDraft();
    expect(p.draft.weightKg).toBe(30);
    p._draftKey = '';
    p._syncDraft();
    expect(p.draft.weightKg).toBe(30);
  });

  it('jamais la charge de l’exercice d’avant ; la série du jour, elle, se refait', () => {
    const { p, open } = page([{ exerciseId: 'sq', reps: 5 }, { exerciseId: 'curl' }]);
    open('sq');
    p.draft.weightKg = 100;
    p.addSet('sq');
    p._syncDraft();
    expect(`${p.draft.weightKg} × ${p.draft.reps}`).toBe('100 × 5');
    expect(open('curl')).toBe('6 × 8');
    expect(open('sq')).toBe('100 × 5');
  });

  it('valeurs tapées puis un autre exercice ouvert : retrouvées au retour, jamais ailleurs', () => {
    const { p, open } = page([{ exerciseId: 'bp' }, { exerciseId: 'dip', reps: 10 }]);
    open('bp');
    p.draft.weightKg = 62.5;
    expect(open('dip')).toBe('0 × 10');
    expect(open('bp')).toBe('62.5 × 8');
    // Validée : la série suivante part d'elle, et la saisie gardée ne revient plus.
    p.addSet('bp');
    p.draft.weightKg = 65;
    p.addSet('bp');
    open('dip');
    expect(open('bp')).toBe('65 × 8');
  });

  it('objectif changé après un aller-retour : la proposition est refaite', () => {
    const { p, open } = page([{ exerciseId: 'bp', reps: 8 }, { exerciseId: 'dip' }]);
    open('bp');
    p.draft.weightKg = 62.5;
    open('dip');
    open('bp');
    p._draftKey = '';
    p._syncDraft();
    expect(`${p.draft.weightKg} × ${p.draft.reps}`).toBe('20 × 8');
  });

  it('« Nouveau PR ! » seulement s’il y a un record à battre', () => {
    const { p, open } = page([{ exerciseId: 'bp', reps: 8 }]);
    open('bp');
    expect(p.isNewPr('bp', 20, 8)).toBe(false);
    p.addSet('bp');
    expect(p.isNewPr('bp', 20, 8)).toBe(false);
    expect(p.isNewPr('bp', 22.5, 8)).toBe(true);
  });
});
