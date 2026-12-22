/**
 * Retour bêta (Paul) : « Je ne peux pas modifier les exos du modèle » — ajouter les
 * ischios en secondaire à sa presse horizontale sans la supprimer ni perdre sa
 * progression.
 *  - Éditeur de modèle : « Modifier l'exercice » sur une ligne d'exercice perso ouvre
 *    le formulaire existant puis revient au modèle (sans ajouter de ligne en double).
 *  - Lien direct /exercices?modifier=<id> (depuis Séances) : formulaire ouvert, puis
 *    retour à l'écran d'avant.
 *  - Même id : historique, record et progression intacts ; la carte des muscles compte
 *    le nouveau secondaire.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildMuscleMap } from '@kinetic/core';
import type { Exercise, WorkoutSession } from '../../apps/web/src/lib/training/types.js';

const saved: { list: Exercise[] } = { list: [] };
const navigate = vi.fn();
let historyIdx = 3;

vi.mock('../../apps/web/src/router.js', () => ({ navigate }));
vi.mock('../../apps/web/src/lib/nav-motion.js', () => ({
  currentHistoryIdx: () => historyIdx,
  scrollAt: () => 0,
}));
vi.mock('../../apps/web/src/lib/notify', () => ({ notify: vi.fn() }));
vi.mock('../../apps/web/src/deps', () => ({ getDeps: async () => ({ storage: {} }) }));
vi.mock('../../apps/web/src/lib/training/storage', () => ({
  loadCustomExercises: async () => saved.list,
  loadExercises: async () => [BENCH, ...saved.list],
  loadSessions: async () => [],
  loadTemplates: async () => [TEMPLATE],
  saveCustomExercises: async (_s: unknown, list: Exercise[]) => {
    saved.list = list;
  },
  saveTemplates: async () => undefined,
}));
vi.mock('../../apps/web/src/lib/training/template-editor-nav', () => ({
  readEditedTemplateId: () => 'tpl',
}));

const BENCH: Exercise = {
  id: 'bench',
  name: 'Développé couché',
  muscles: ['chest'],
  equipment: 'barbell',
  incrementKg: 2.5,
};
const PRESS: Exercise = {
  id: 'custom_press_leg',
  name: 'Press leg horizontal',
  muscles: ['quads'],
  equipment: 'machine',
  incrementKg: 5,
  custom: true,
};
const TEMPLATE = {
  id: 'tpl',
  name: 'Jambes',
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
  exercises: [
    { exerciseId: 'custom_press_leg', sets: 3, targetReps: 10, targetRpe: 8 },
    { exerciseId: 'bench', sets: 3, targetReps: 8, targetRpe: 8 },
  ],
};

const { templateEditor } = await import('../../apps/web/src/pages/template-editor.page.js');
const { seances } = await import('../../apps/web/src/pages/seances.page.js');

function setLocation(pathname: string, search = ''): void {
  vi.stubGlobal('window', { location: { pathname, search }, history: { back } });
}

const back = vi.fn();
beforeEach(() => {
  saved.list = [{ ...PRESS }];
  navigate.mockClear();
  back.mockClear();
  historyIdx = 3;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Éditeur de modèle : modifier un exercice perso', () => {
  it('« Modifier l’exercice » seulement sur un exercice perso', async () => {
    setLocation('/modele');
    const t = templateEditor();
    await t.init();
    expect(t.isCustom('custom_press_leg')).toBe(true);
    expect(t.isCustom('bench')).toBe(false);
  });

  it('ajoute les ischios en secondaire puis revient au modèle, sans ligne en double', async () => {
    setLocation('/modele');
    const t = templateEditor();
    await t.init();
    t.name = 'Jambes (modifié)';
    t.editExercise('custom_press_leg');
    expect(t.isExerciseView).toBe(true);
    expect(t.form.id).toBe('custom_press_leg');
    t.toggleSecondary('hamstrings');
    await t.saveExercise();
    expect(t.isTemplateView).toBe(true);
    expect(t.lines.map((l) => l.exerciseId)).toEqual(['custom_press_leg', 'bench']);
    expect(t.name).toBe('Jambes (modifié)'); // saisie du modèle conservée
    expect(saved.list).toHaveLength(1);
    expect(saved.list[0]).toMatchObject({
      id: 'custom_press_leg',
      name: 'Press leg horizontal',
      muscles: ['quads', 'hamstrings'],
      custom: true,
    });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('« Annuler » revient au modèle sans rien changer', async () => {
    setLocation('/modele');
    const t = templateEditor();
    await t.init();
    t.editExercise('custom_press_leg');
    t.cancelExercise();
    expect(t.isTemplateView).toBe(true);
    expect(saved.list[0]!.muscles).toEqual(['quads']);
  });
});

describe('Lien direct /exercices?modifier=<id> (depuis Séances)', () => {
  it('ouvre le formulaire de l’exercice, puis revient à l’écran d’avant', async () => {
    setLocation('/exercices', '?modifier=custom_press_leg');
    const t = templateEditor();
    await t.init();
    expect(t.isExerciseView).toBe(true);
    expect(t.form.name).toBe('Press leg horizontal');
    t.toggleSecondary('hamstrings');
    await t.saveExercise();
    expect(saved.list[0]!.muscles).toEqual(['quads', 'hamstrings']);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('ouvert sans écran d’avant (lien collé) : retour à Séances ; annuler aussi', async () => {
    historyIdx = 0;
    setLocation('/exercices', '?modifier=custom_press_leg');
    const t = templateEditor();
    await t.init();
    t.cancelExercise();
    expect(back).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/seances', true);
  });

  it('exercice du catalogue ou inconnu : liste « Mes exercices », rien d’ouvert', async () => {
    setLocation('/exercices', '?modifier=bench');
    const t = templateEditor();
    await t.init();
    expect(t.isExercisesView).toBe(true);
  });
});

describe('Même id : historique, records et progression gardés', () => {
  const day = (d: string, kg: number): WorkoutSession => ({
    id: `s-${d}`,
    name: 'Jambes',
    startedAt: `${d}T10:00:00Z`,
    endedAt: `${d}T11:00:00Z`,
    entries: [
      {
        exerciseId: 'custom_press_leg',
        sets: [{ setIndex: 0, weightKg: kg, reps: 10, rpe: 8, performedAt: `${d}T10:10:00Z` }],
      },
    ],
  });
  const sessions = [day('2026-12-01', 160), day('2026-12-04', 170)];

  it('Séances : record et historique de l’exercice identiques ; muscles mis à jour', async () => {
    setLocation('/modele');
    const t = templateEditor();
    await t.init();
    const s = seances();
    s.sessions = sessions;
    s.exercises = [BENCH, ...saved.list];
    const prBefore = s.pr('custom_press_leg');
    expect(prBefore).toBeCloseTo(170 * (1 + 10 / 30), 5);
    expect(s.isCustomExercise('custom_press_leg')).toBe(true);
    expect(s.isCustomExercise('bench')).toBe(false);

    t.editExercise('custom_press_leg');
    t.toggleSecondary('hamstrings');
    await t.saveExercise();

    s.exercises = [BENCH, ...saved.list];
    expect(s.pr('custom_press_leg')).toBe(prBefore);
    expect(s.exerciseName('custom_press_leg')).toBe('Press leg horizontal');
    s.openHistory('custom_press_leg');
    expect(s.exHistory!.rows).toHaveLength(2);
  });

  it('carte des muscles : les ischios comptent (½ série) après la modification', async () => {
    const now = new Date('2026-12-05T12:00:00Z');
    const map = (list: Exercise[]) =>
      buildMuscleMap({
        sessions,
        musclesOf: (id) => list.find((e) => e.id === id)?.muscles ?? [],
        days: 7,
        now,
      });
    expect(map(saved.list).regions.hamstrings.sets).toBe(0);
    setLocation('/modele');
    const t = templateEditor();
    await t.init();
    t.editExercise('custom_press_leg');
    t.toggleSecondary('hamstrings');
    await t.saveExercise();
    expect(map(saved.list).regions.hamstrings.sets).toBe(1);
    expect(map(saved.list).regions.quads.sets).toBe(2);
  });
});
