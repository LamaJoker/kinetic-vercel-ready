/**
 * Éditeur de modèle : chaque exercice dit s'il charge en étirement ou en contraction, et « À
 * compléter » propose celui qui manque à un muscle. Exercices perso : tension devinée d'après
 * le nom, ou choisie.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exerciseTension, type TemplateLine } from '@kinetic/core';
import type { Exercise, WorkoutTemplate } from '../../apps/web/src/lib/training/types.js';

const CATALOG = JSON.parse(
  readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
) as Exercise[];
const db = vi.hoisted(() => ({
  customs: [] as unknown[],
  templates: [] as unknown[],
  sessions: [] as unknown[],
}));

vi.mock('../../apps/web/src/router.js', () => ({ navigate: vi.fn() }));
vi.mock('../../apps/web/src/lib/notify', () => ({ notify: vi.fn() }));
vi.mock('../../apps/web/src/deps', () => ({ getDeps: async () => ({ storage: {} }) }));
vi.mock('../../apps/web/src/lib/training/storage', () => ({
  loadCustomExercises: async () => db.customs,
  loadExercises: async () => [...CATALOG, ...db.customs],
  loadSessions: async () => db.sessions,
  loadTemplates: async () => db.templates,
  saveCustomExercises: async (_s: unknown, list: unknown[]) => void (db.customs = list),
  saveTemplates: async (_s: unknown, list: unknown[]) => void (db.templates = list),
}));

import { templateEditor } from '../../apps/web/src/pages/template-editor.page.js';

const line = (exerciseId: string, group?: string): TemplateLine => ({
  exerciseId,
  sets: 3,
  targetReps: 10,
  targetRpe: 8,
  ...(group ? { group } : {}),
});

function editor(...lines: TemplateLine[]) {
  const t = templateEditor();
  t.exercises = [...CATALOG, ...(db.customs as Exercise[])];
  t.customs = db.customs as Exercise[];
  t.lines = lines;
  return t;
}

beforeEach(() => {
  db.customs = [];
  db.templates = [];
  db.sessions = [];
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('sessionStorage', { getItem: () => null, removeItem: () => undefined });
});

describe('modèle : étirement et contraction', () => {
  it('étiquette de chaque exercice ; rien pour un maintien', () => {
    const t = editor();
    expect(t.tag('bp').text).toBe('En étirement');
    expect(t.tag('latraise').text).toBe('En contraction');
    expect(t.tag('plank')).toEqual({ text: '', cls: 'hidden', state: '' });
    expect(t.tag('inconnu').text).toBe('');
  });

  it('dit ce qui manque, et l’ajoute après les exercices du même muscle', () => {
    const t = editor(line('bp'), line('latraise'), line('ohtriext'), line('triext'));
    expect(t.gaps.map((g) => g.why)).toEqual([
      'Pectoraux · en contraction',
      'Épaules · en étirement',
    ]);
    const [chest] = t.gaps;
    expect(chest!.name).toBe(CATALOG.find((e) => e.id === chest!.id)!.name);
    t.fillGaps(chest!.id);
    expect(t.lineIds.slice(0, 2)).toEqual(['bp', chest!.id]);
    expect(t.gaps.map((g) => g.why)).toEqual(['Épaules · en étirement']);
  });

  it('« Tout ajouter » : le modèle est complet, rien n’est enregistré avant le bouton', async () => {
    const t = editor(line('sq'), line('bp'), line('row'));
    t.name = 'Ma séance';
    expect(t.gaps.length).toBeGreaterThanOrEqual(3);
    t.fillGaps();
    expect(t.gaps).toEqual([]);
    expect(new Set(t.lineIds).size).toBe(t.lineIds.length);
    expect(db.templates).toEqual([]);
    await t.saveTemplate();
    expect((db.templates[0] as WorkoutTemplate).exercises.map((e) => e.exerciseId)).toEqual(
      t.lineIds,
    );
  });

  it('superset : l’exercice ajouté se place après lui, jamais au milieu', () => {
    const t = editor(line('bp', 'g'), line('row', 'g'), line('curl'));
    const chest = t.gaps.find((g) => g.why.startsWith('Pectoraux'))!;
    t.fillGaps(chest.id);
    expect(t.lineIds.slice(0, 3)).toEqual(['bp', 'row', chest.id]);
    expect(t.linkedWithNext(0)).toBe(true);
  });

  it('les exercices habituels d’abord', () => {
    expect(editor(line('bp')).gaps[0]!.id).toBe('fly');
    const t = editor(line('bp'));
    t.sessions = [{ entries: [{ exerciseId: 'pecdeck' }] }] as unknown as typeof t.sessions;
    expect(t.gaps[0]!.id).toBe('pecdeck');
  });
});

describe('exercice perso : tension', () => {
  it('devinée d’après le nom, sans rien enregistrer de plus', async () => {
    const t = editor();
    t.newExercise();
    t.form.name = 'Curl incliné machine';
    t.nameTyped();
    expect(t.isTension('stretch')).toBe(true);
    t.setPrimary('biceps');
    await t.saveExercise();
    const saved = db.customs[0] as Exercise;
    expect(saved).not.toHaveProperty('tension');
    expect(exerciseTension(saved)).toBe('stretch');
    expect(t.customMeta(saved)).toBe('Biceps · En étirement');
  });

  it('choisie à la main : gardée, même si le nom change ensuite', async () => {
    const t = editor(line('bp'));
    t.view = 'exercises';
    t.newExercise();
    t.form.name = 'Machine convergente';
    t.nameTyped();
    expect(t.form.tension).toBeNull();
    t.setPrimary('chest');
    t.setTension('contraction');
    t.form.name = 'Presse convergente';
    t.nameTyped();
    expect(t.isTension('contraction')).toBe(true);
    await t.saveExercise();
    const saved = db.customs[0] as Exercise;
    expect(saved.tension).toBe('contraction');

    // Relu dans sa fiche ; modifié ensuite, le reste ne bouge pas.
    t.editExercise(saved.id);
    expect(t.isTension('contraction')).toBe(true);
    t.setTension('stretch');
    await t.saveExercise();
    expect(db.customs[0]).toMatchObject({ ...saved, tension: 'stretch' });
  });

  it('touchée une seconde fois : de nouveau d’après le nom', () => {
    const t = editor();
    t.newExercise();
    t.form.name = 'Machine convergente';
    t.setTension('stretch');
    t.setTension('stretch');
    expect(t.form.tension).toBeNull();
    t.form.name = 'Curl incliné machine';
    t.nameTyped();
    t.setTension('contraction');
    expect(t.isTension('contraction')).toBe(true);
    t.setTension('contraction');
    expect(t.isTension('stretch')).toBe(true);
  });

  it('ce qui manque au modèle suit la tension choisie', async () => {
    db.customs = [
      {
        id: 'custom-x',
        name: 'Machine convergente',
        muscles: ['chest'],
        equipment: 'machine',
        incrementKg: 2.5,
        custom: true,
      },
    ];
    const t = editor(line('custom-x'));
    // Tension inconnue : c’est peut-être celui qui manque, rien n’est dit.
    expect(t.gaps).toEqual([]);
    t.editExercise('custom-x');
    t.setTension('stretch');
    await t.saveExercise();
    expect(t.gaps.map((g) => g.why)).toEqual(['Pectoraux · en contraction']);
  });

  it('un choix inconnu ne passe pas', async () => {
    const t = editor();
    t.newExercise();
    t.form.name = 'Machine convergente';
    t.setPrimary('chest');
    t.setTension('autre' as never);
    await t.saveExercise();
    expect(db.customs[0]).not.toHaveProperty('tension');
  });
});
