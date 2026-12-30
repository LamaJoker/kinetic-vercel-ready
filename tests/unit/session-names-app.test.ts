/**
 * Noms que l'app donnait en anglais jusqu'à la 10.21 (« Push A », « Bro Split », « Finisher
 * HIIT ») : ce que voit quelqu'un qui a déjà ses modèles et ses séances quand la 10.22 arrive.
 * Tout s'affiche en français, rien n'est réécrit, et ce qu'il a tapé lui-même reste à lui.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS, buildSharedSession } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs.js';

const db = vi.hoisted(() => ({ storage: null as unknown }));
vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: vi.fn(async () => ({ storage: db.storage })),
}));
vi.mock('../../apps/web/src/router.js', () => ({ navigate: vi.fn() }));
vi.mock('../../apps/web/src/lib/notify.js', () => ({ notify: vi.fn() }));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

import { withDuplicatedTemplate } from '../../apps/web/src/lib/training/duplicate.js';
import { DEFAULT_TEMPLATES } from '../../apps/web/src/lib/training/seed.js';
import { loadExercises, loadTemplates } from '../../apps/web/src/lib/training/storage.js';
import { seances } from '../../apps/web/src/pages/seances.page.js';
import { templateEditor } from '../../apps/web/src/pages/template-editor.page.js';
import type { WorkoutSession, WorkoutTemplate } from '../../apps/web/src/lib/training/types.js';

const LINES = [{ exerciseId: 'bp', sets: 3, targetReps: 8, targetRpe: 8 }];
const template = (id: string, name: string, over: Partial<WorkoutTemplate> = {}) => ({
  id,
  name,
  createdAt: '2026-01-01T00:00:00Z',
  exercises: LINES,
  ...over,
});
const session = (id: string, name: string, templateId?: string): WorkoutSession => ({
  id,
  name,
  startedAt: '2026-12-01T10:00:00.000Z',
  endedAt: '2026-12-01T11:00:00.000Z',
  ...(templateId ? { templateId } : {}),
  entries: [
    {
      exerciseId: 'bp',
      sets: [{ setIndex: 0, reps: 8, weightKg: 80, rpe: 8, performedAt: '' }],
    },
  ],
});

let storage: InMemoryStorage;
beforeEach(() => {
  storage = new InMemoryStorage();
  db.storage = storage;
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  });
  vi.stubGlobal('document', { getElementById: () => null });
  vi.stubGlobal('window', { dispatchEvent: () => true, matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('requestAnimationFrame', () => 1);
});
afterEach(() => vi.unstubAllGlobals());

describe('modèles déjà sur le téléphone', () => {
  const STORED = [
    template('tpl-push-a', 'Push A'),
    template('k3f', 'Full Body B', { updatedAt: '2026-11-02T00:00:00Z' }),
    template('copie', 'Pull A (copie)'),
    template('mien', 'Push pecs lourd'),
    template('voulu', 'Legs A', { nameChosen: true }),
  ];

  it('montrés en français, sans rien réécrire ; les noms tapés restent', async () => {
    await storage.set(STORAGE_KEYS.TRAINING_TEMPLATES, STORED);
    const write = vi.spyOn(storage, 'set');
    const shown = await loadTemplates(storage);
    expect(shown.map((t) => t.name)).toEqual([
      'Poussée A',
      'Tout le corps B',
      'Tirage A (copie)',
      'Push pecs lourd',
      'Legs A',
    ]);
    // Seul le nom change ; un modèle qui n'est pas concerné est rendu tel quel.
    expect(shown[1]).toEqual({ ...STORED[1], name: 'Tout le corps B' });
    expect(write).not.toHaveBeenCalled();
    expect(await storage.get(STORAGE_KEYS.TRAINING_TEMPLATES)).toEqual(STORED);
  });

  it('modèle abîmé, sans nom : la liste se lit quand même', async () => {
    await storage.set(STORAGE_KEYS.TRAINING_TEMPLATES, [{ id: 'x', exercises: [] }, STORED[0]]);
    expect((await loadTemplates(storage)).map((t) => t.name)).toEqual([undefined, 'Poussée A']);
  });

  it('modèles livrés avec l’app : les identifiants d’avant, donc les mêmes séances', () => {
    expect(DEFAULT_TEMPLATES.map((t) => [t.id, t.name])).toEqual([
      ['tpl-push-a', 'Poussée A'],
      ['tpl-pull-a', 'Tirage A'],
      ['tpl-legs-a', 'Jambes A'],
      ['tpl-push-b', 'Poussée B'],
      ['tpl-pull-b', 'Tirage B'],
      ['tpl-legs-b', 'Jambes B'],
      ['tpl-upper-a', 'Haut du corps A'],
      ['tpl-fullbody-a', 'Tout le corps'],
    ]);
  });

  /** Éditeur ouvert sur un modèle enregistré, tel que la page le fait. */
  async function edited(id: string, name?: string) {
    const t = templateEditor();
    const list = await loadTemplates(storage);
    const own = list.find((x) => x.id === id)!;
    Object.assign(t, { templateId: id, name: own.name, lines: own.exercises });
    if (name !== undefined) t.name = name;
    await t.saveTemplate();
    return (await storage.get<WorkoutTemplate[]>(STORAGE_KEYS.TRAINING_TEMPLATES))!.find(
      (x) => x.id === id,
    )!;
  }

  it('éditeur : le nom montré est enregistré ; l’ancien, retapé exprès, est gardé', async () => {
    await storage.set(STORAGE_KEYS.TRAINING_TEMPLATES, STORED);
    const plain = await edited('tpl-push-a');
    expect(plain.name).toBe('Poussée A');
    expect(plain).not.toHaveProperty('nameChosen');

    expect(await edited('tpl-push-a', 'Push A')).toMatchObject({
      name: 'Push A',
      nameChosen: true,
    });
    const names = async () => (await loadTemplates(storage)).map((t) => t.name);
    expect((await names())[0]).toBe('Push A');
    // Puis un autre nom : plus rien à retenir.
    expect(await edited('tpl-push-a', 'Pecs lourds')).not.toHaveProperty('nameChosen');
    expect((await names())[0]).toBe('Pecs lourds');
  });

  it('copier : la copie parle comme son modèle', () => {
    const shown = [
      template('a', 'Poussée A'),
      template('voulu', 'Legs A', { nameChosen: true }),
    ] as WorkoutTemplate[];
    const copy = (id: string) =>
      withDuplicatedTemplate(shown, id, 'neuf', '2026-12-30T00:00:00Z').find(
        (t) => t.id === 'neuf',
      )!;
    expect(copy('a').name).toBe('Poussée A (copie)');
    expect(copy('a')).not.toHaveProperty('nameChosen');
    expect(copy('voulu')).toMatchObject({ name: 'Legs A (copie)', nameChosen: true });
  });
});

describe('séances déjà enregistrées', () => {
  async function page(sessions: WorkoutSession[], templates: WorkoutTemplate[]) {
    await storage.set(STORAGE_KEYS.TRAINING_TEMPLATES, templates);
    const p = seances();
    p.templates = await loadTemplates(storage);
    p.sessions = sessions;
    p.exercises = [];
    return p;
  }

  it('historique : la séance garde son nom, sans répéter celui du modèle en français', async () => {
    const p = await page(
      [
        session('1', 'Push A', 'tpl-push-a'),
        session('2', 'Poussée A', 'tpl-push-a'),
        session('3', 'Pecs du mardi', 'tpl-push-a'),
        session('4', 'Séance libre (mar. 1 déc.)'),
      ],
      [template('tpl-push-a', 'Push A')],
    );
    expect(p.sessions.map((s) => s.name)[0]).toBe('Push A');
    expect(p.sessions.map((s) => p.sessionTypeLabel(s))).toEqual([
      'Poussée A',
      'Poussée A',
      'Poussée A',
      'Libre',
    ]);
    expect(p.sessions.map((s) => p.sessionTypeShown(s))).toEqual([false, false, true, true]);
    // Un seul filtre pour les trois.
    expect(p.historyFacets().map((f) => f.text)).toEqual([
      'Tous · 4',
      'Poussée A · 3',
      'Libre · 1',
    ]);
    // Nom gardé exprès : rien à répéter non plus.
    const own = await page(
      [session('1', 'Push A', 'x')],
      [template('x', 'Push A', { nameChosen: true })],
    );
    expect(own.sessionTypeShown(own.sessions[0]!)).toBe(false);
  });

  it('refaire une ancienne séance : la nouvelle porte le nom d’aujourd’hui', async () => {
    const redone = async (past: WorkoutSession, ...templates: WorkoutTemplate[]) => {
      const p = await page([past], templates);
      await p.quickRestartLast();
      const again = p.currentSession!.name;
      p.currentSession = null;
      await p.duplicateSession(past.id);
      expect(p.sessions).toEqual([past]);
      return [again, p.currentSession!.name, p.currentSession!.templateId];
    };
    expect(
      await redone(session('1', 'Push A', 'tpl-push-a'), template('tpl-push-a', 'Push A')),
    ).toEqual(['Poussée A (reprise)', 'Poussée A', 'tpl-push-a']);
    expect(
      await redone(session('1', 'Push A', 'x'), template('x', 'Push A', { nameChosen: true })),
    ).toEqual(['Push A (reprise)', 'Push A', 'x']);
    expect(await redone(session('1', 'Push du soir'))).toEqual([
      'Push du soir (reprise)',
      'Push du soir',
      undefined,
    ]);
  });

  it('« Enregistrer comme modèle » : le nom tapé, même ancien, est celui qu’on retrouve', async () => {
    const p = await page([], []);
    p.currentSession = session('en-cours', 'Séance libre');
    p.templateName = 'Push A';
    await p.saveTemplateFromCurrent();
    expect((await loadTemplates(storage)).map((t) => t.name)).toEqual(['Push A']);
  });

  it('amis : le nom du modèle n’est envoyé que s’il apprend autre chose', () => {
    const shared = (name: string, model: string) =>
      buildSharedSession(
        session('1', name, 'm'),
        [{ id: 'bp', name: 'Développé couché' }],
        [{ id: 'm', name: model }],
        new Date('2026-12-02T00:00:00Z'),
      )!;
    expect(shared('Push A', 'Poussée A')).not.toHaveProperty('templateName');
    expect(shared('Poussée A', 'Poussée A')).not.toHaveProperty('templateName');
    expect(shared('Mardi', 'Poussée A').templateName).toBe('Poussée A');
    expect(shared('Push A', 'Poussée A').name).toBe('Push A');
  });
});

it('« Finisher HIIT », ajouté par les minuteurs d’avant : montré en français, pas réécrit', async () => {
  const old = {
    id: 'finisher_hiit',
    name: 'Finisher HIIT',
    muscles: ['conditioning'],
    equipment: 'bodyweight',
    incrementKg: 1,
    measure: 'time',
    hidden: true,
  };
  await storage.set(STORAGE_KEYS.TRAINING_CUSTOM_EXERCISES, [old]);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
  const shown = (await loadExercises(storage)).find((e) => e.id === 'finisher_hiit');
  expect(shown).toMatchObject({ name: 'HIIT de fin de séance', hidden: true });
  expect(await storage.get(STORAGE_KEYS.TRAINING_CUSTOM_EXERCISES)).toEqual([old]);
});
