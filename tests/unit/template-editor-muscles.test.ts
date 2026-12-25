/** Mes exercices : muscle principal (choix unique) et secondaires (choix multiple). */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const saved: { list: Array<{ id: string; muscles: readonly string[] }> } = { list: [] };

vi.mock('../../apps/web/src/router.js', () => ({ navigate: vi.fn() }));
vi.mock('../../apps/web/src/lib/notify', () => ({ notify: vi.fn() }));
vi.mock('../../apps/web/src/deps', () => ({ getDeps: async () => ({ storage: {} }) }));
vi.mock('../../apps/web/src/lib/training/storage', () => ({
  loadCustomExercises: async () => saved.list,
  loadExercises: async () => saved.list,
  loadSessions: async () => [],
  loadTemplates: async () => [],
  saveCustomExercises: async (_s: unknown, list: typeof saved.list) => {
    saved.list = list;
  },
  saveTemplates: async () => undefined,
}));

import { templateEditor } from '../../apps/web/src/pages/template-editor.page.js';

function exerciseForm() {
  const t = templateEditor();
  t.view = 'exercises';
  t.newExercise();
  t.form.name = 'Développé machine convergente';
  return t;
}

beforeEach(() => {
  saved.list = [];
});

describe('formulaire exercice : muscles', () => {
  it('principal unique ; un secondaire choisi comme principal quitte les secondaires', () => {
    const t = exerciseForm();
    t.setPrimary('chest');
    t.toggleSecondary('triceps');
    t.toggleSecondary('shoulders');
    expect(t.isPrimary('chest')).toBe(true);
    expect(t.isSecondary('triceps')).toBe(true);
    expect(t.secondaryOptions.map((o) => o.key)).not.toContain('chest');

    t.setPrimary('triceps');
    expect(t.isPrimary('chest')).toBe(false);
    expect(t.isSecondary('triceps')).toBe(false);
    expect(t.form.secondaries).toEqual(['shoulders']);
    expect(t.secondaryOptions.map((o) => o.key)).toContain('chest');
  });

  it('coche puis décoche un secondaire ; 5 secondaires au plus', () => {
    const t = exerciseForm();
    t.setPrimary('quads');
    t.toggleSecondary('glutes');
    t.toggleSecondary('glutes');
    expect(t.form.secondaries).toEqual([]);
    for (const m of ['glutes', 'hamstrings', 'core', 'calves', 'adductors']) t.toggleSecondary(m);
    t.toggleSecondary('lower_back');
    expect(t.form.secondaries).toHaveLength(5);
    // Message affiché sous la rangée des secondaires (muscleError), pas près du bouton.
    expect(t.muscleError).toBe('Au plus 5 muscles secondaires.');
    t.toggleSecondary('glutes');
    expect(t.muscleError).toBe('');
    expect(t.form.secondaries).toHaveLength(4);
  });

  it('les puces ne masquent pas une erreur d’enregistrement ; le principal efface la limite', () => {
    const t = exerciseForm();
    t.formError = 'Un exercice porte déjà ce nom.';
    t.setPrimary('quads');
    for (const m of ['glutes', 'hamstrings', 'core', 'calves', 'adductors', 'traps'])
      t.toggleSecondary(m);
    expect(t.formError).toBe('Un exercice porte déjà ce nom.');
    expect(t.muscleError).toBe('Au plus 5 muscles secondaires.');
    t.setPrimary('glutes');
    expect(t.muscleError).toBe('');
  });

  it('enregistre [principal, secondaires dans l’ordre du formulaire] et le résumé', async () => {
    const t = exerciseForm();
    t.setPrimary('chest');
    t.toggleSecondary('shoulders');
    t.toggleSecondary('triceps');
    t.setEquipment('barbell');
    await t.saveExercise();
    expect(t.formError).toBe('');
    expect(saved.list).toHaveLength(1);
    expect(saved.list[0]!.muscles).toEqual(['chest', 'shoulders', 'triceps']);
    expect(t.customMeta(t.customs[0]!)).toBe(
      'Pectoraux (+ Épaules, Triceps) · Barre · En étirement',
    );
  });

  it('refuse sans muscle principal, même avec des secondaires', async () => {
    const t = exerciseForm();
    t.toggleSecondary('triceps');
    await t.saveExercise();
    expect(t.formError).toBe('Choisis le muscle principal.');
    expect(saved.list).toEqual([]);
  });

  it('modifier : pré-remplit principal et secondaires, garde les clés hors formulaire', async () => {
    saved.list = [
      {
        id: 'custom-rdl',
        name: 'RDL perso',
        muscles: ['hamstrings', 'posterior', 'glutes'],
        equipment: 'barbell',
        incrementKg: 2.5,
        custom: true,
      } as never,
    ];
    const t = templateEditor();
    t.view = 'exercises';
    t.customs = saved.list as never;
    t.exercises = saved.list as never;
    t.editExercise('custom-rdl');
    expect(t.form.primary).toBe('hamstrings');
    expect(t.form.secondaries).toEqual(['posterior', 'glutes']);
    t.setPrimary('glutes');
    await t.saveExercise();
    expect(saved.list[0]!.muscles).toEqual(['glutes', 'posterior']);
  });

  function editStored(muscles: string[]) {
    saved.list = [
      {
        id: 'custom-ancien',
        name: 'Ancien exercice',
        muscles,
        equipment: 'barbell',
        incrementKg: 2.5,
        custom: true,
      } as never,
    ];
    const t = templateEditor();
    t.view = 'exercises';
    t.customs = saved.list as never;
    t.exercises = saved.list as never;
    t.editExercise('custom-ancien');
    return t;
  }

  it('modifier un ancien exercice à 8 muscles : rien n’est perdu', async () => {
    const muscles = ['quads', 'chest', 'shoulders', 'triceps', 'core', 'glutes', 'hamstrings'];
    const t = editStored([...muscles, 'calves']);
    t.form.name = 'Ancien exercice renommé';
    await t.saveExercise();
    expect(t.formError).toBe('');
    expect([...saved.list[0]!.muscles].sort()).toEqual([...muscles, 'calves'].sort());
    expect(saved.list[0]!.muscles[0]).toBe('quads');
    // Au-delà de 5, on peut décocher mais pas ajouter.
    t.editExercise('custom-ancien');
    t.toggleSecondary('traps');
    expect(t.isSecondary('traps')).toBe(false);
    expect(t.muscleError).toBe('Au plus 5 muscles secondaires.');
  });

  it('principal inconnu : refusé, aucun secondaire promu, rien n’est réécrit', async () => {
    const t = editStored(['Pecs', 'triceps']);
    expect(t.primaryOptions.map((o) => o.key)).not.toContain('Pecs');
    await t.saveExercise();
    expect(t.formError).toBe('Choisis le muscle principal.');
    expect(saved.list[0]!.muscles).toEqual(['Pecs', 'triceps']);
  });

  it('clés de la carte hors formulaire : affichées en puces, décochables, libellées', async () => {
    const t = editStored(['posterior', 'lats', 'glutes']);
    expect(t.primaryOptions.find((o) => o.key === 'posterior')?.label).toBe('Chaîne postérieure');
    expect(t.isPrimary('posterior')).toBe(true);
    expect(t.secondaryOptions.find((o) => o.key === 'lats')?.label).toBe('Grands dorsaux');
    expect(t.customMeta(saved.list[0] as never)).toBe(
      'Chaîne postérieure (+ Grands dorsaux, Fessiers) · Barre',
    );
    t.toggleSecondary('lats');
    expect(t.secondaryOptions.map((o) => o.key)).toContain('lats');
    await t.saveExercise();
    expect(saved.list[0]!.muscles).toEqual(['posterior', 'glutes']);
  });
});
