/**
 * Historique des exercices : ceux de mes modèles de séance d'abord (ou seuls).
 *  - Records : filtre « Mes modèles / Tous » mémorisé sur l'appareil, intertitres ;
 *  - Progression › Force : <optgroup> et courbe par défaut sur un exercice des modèles ;
 *  - Feuille d'objectif : <optgroup> « Dans mes modèles » / « Autres exercices » ;
 *  - Séances › Progression & records : groupe « Dans mes modèles » puis groupes musculaires.
 * Sans modèle (ou sans mélange) : comportement d'avant, sans groupe vide.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STORAGE_KEYS } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs.js';
import type {
  Exercise,
  WorkoutSession,
  WorkoutTemplate,
} from '../../apps/web/src/lib/training/types.js';

const storage = new InMemoryStorage();
vi.mock('../../apps/web/src/deps.js', () => ({
  getDeps: vi.fn(async () => ({ storage })),
}));
vi.mock('../../apps/web/src/lib/notify.js', () => ({ notify: vi.fn() }));
vi.mock('../../apps/web/src/lib/lazy-component.js', () => ({
  loadMuscleMap: vi.fn(async () => {}),
  loadStrengthGoals: vi.fn(async () => {}),
  loadTrainingCalendar: vi.fn(async () => {}),
}));
vi.mock('../../apps/web/src/lib/training/template-editor-nav.js', () => ({
  openTemplateEditor: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

const { records } = await import('../../apps/web/src/pages/records.page.js');
const { progression } = await import('../../apps/web/src/pages/progression.page.js');
const { strengthGoals } = await import('../../apps/web/src/components/strength-goals.js');
const { seances } = await import('../../apps/web/src/pages/seances.page.js');

const EXERCISES: Exercise[] = [
  { id: 'curl', name: 'Curl', muscles: ['biceps'], equipment: 'dumbbell', incrementKg: 1 },
  {
    id: 'bp',
    name: 'Développé couché',
    muscles: ['chest'],
    equipment: 'barbell',
    incrementKg: 2.5,
  },
  { id: 'sq', name: 'Squat', muscles: ['quads'], equipment: 'barbell', incrementKg: 2.5 },
  { id: 'row', name: 'Rowing', muscles: ['back'], equipment: 'barbell', incrementKg: 2.5 },
];

const TEMPLATES: WorkoutTemplate[] = [
  {
    id: 't1',
    name: 'Push A',
    createdAt: '2026-01-01T00:00:00Z',
    exercises: [
      { exerciseId: 'bp', sets: 3, targetReps: 8, targetRpe: 8 },
      { exerciseId: 'sq', sets: 3, targetReps: 5, targetRpe: 8 },
    ],
  },
];

/** Séances : curl le plus fréquent (3×), puis bp (2×), sq et row (1×). */
function sessions(): WorkoutSession[] {
  const plan: Array<[string, string[]]> = [
    ['2026-11-01', ['curl', 'bp', 'row']],
    ['2026-11-05', ['curl', 'bp']],
    ['2026-11-09', ['curl', 'sq']],
  ];
  return plan.map(([day, ids], i) => ({
    id: `s${i}`,
    name: 'Séance',
    startedAt: `${day}T10:00:00Z`,
    endedAt: `${day}T11:00:00Z`,
    entries: ids.map((exerciseId, k) => ({
      exerciseId,
      sets: [
        {
          setIndex: 0,
          reps: 5,
          weightKg: 40 + 10 * k + i,
          rpe: 8,
          performedAt: `${day}T10:${10 + k}:00Z`,
        },
      ],
    })),
  })) as WorkoutSession[];
}

let ls: Map<string, string>;

beforeEach(async () => {
  ls = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => ls.get(k) ?? null,
    setItem: (k: string, v: string) => void ls.set(k, v),
  });
  vi.stubGlobal('window', {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
    location: { search: '' },
  });
  await storage.clear();
  await storage.set(STORAGE_KEYS.TRAINING_EXERCISES, EXERCISES);
  await storage.set(STORAGE_KEYS.TRAINING_TEMPLATES, TEMPLATES);
  await storage.set(STORAGE_KEYS.TRAINING_SESSIONS, sessions());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const exIds = (list: readonly { exerciseId: string }[]) => list.map((r) => r.exerciseId);

describe('Records : filtre « Mes modèles / Tous »', () => {
  it('par défaut « Mes modèles » : seuls bp et sq, sans intertitre, ordre du tri gardé', async () => {
    const p = records();
    await p.init();
    expect(p.scopeAvailable).toBe(true);
    expect(p.scope).toBe('templates');
    expect(p.scopePressed('templates')).toBe('true');
    expect(p.scopePressed('all')).toBe('false');
    p.sort = 'name';
    const s = p.recordSections;
    expect(s).toHaveLength(1);
    expect(s[0]!.label).toBe('');
    expect(s[0]!.items.map((r) => r.exerciseName)).toEqual(['Développé couché', 'Squat']);
  });

  it('« Tous » : « Dans mes modèles » puis « Autres exercices », choix mémorisé', async () => {
    const p = records();
    await p.init();
    p.sort = 'name';
    p.setScope('all');
    expect(ls.get(STORAGE_KEYS.EXERCISE_SCOPE)).toBe('all');
    const s = p.recordSections;
    expect(s.map((x) => x.label)).toEqual(['Dans mes modèles', 'Autres exercices']);
    expect(exIds(s[0]!.items)).toEqual(['bp', 'sq']);
    expect(exIds(s[1]!.items)).toEqual(['curl', 'row']);
    // Rechargement : le choix est relu.
    const again = records();
    await again.init();
    expect(again.scope).toBe('all');
    expect(again.scopePressed('all')).toBe('true');
  });

  it('stockage indisponible : le choix reste pour la visite, sans erreur', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('bloqué');
      },
      setItem: () => {
        throw new Error('bloqué');
      },
    });
    const p = records();
    await p.init();
    expect(p.scope).toBe('templates');
    p.setScope('all');
    expect(p.scope).toBe('all');
  });

  it('aucun modèle : pas de filtre, liste d’avant sans intertitre', async () => {
    await storage.set(STORAGE_KEYS.TRAINING_TEMPLATES, []);
    ls.set(STORAGE_KEYS.EXERCISE_SCOPE, 'templates');
    const p = records();
    await p.init();
    expect(p.scopeAvailable).toBe(false);
    expect(p.scope).toBe('all');
    const s = p.recordSections;
    expect(s).toHaveLength(1);
    expect(s[0]!.label).toBe('');
    expect(s[0]!.items).toEqual(p.sortedRecords);
    expect(p.timedSections).toEqual([]);
  });
});

describe('Records : filtre visible et éléments masqués signalés', () => {
  type Timed = { exerciseId: string; exerciseName: string; main: string; detail: string };
  const timed = (exerciseId: string): Timed => ({
    exerciseId,
    exerciseName: exerciseId,
    main: '1:00',
    detail: '',
  });

  it('le titre suit le filtre', async () => {
    const p = records();
    await p.init();
    expect(p.recordsTitle).toBe('Records de mes modèles · e1RM');
    p.setScope('all');
    expect(p.recordsTitle).toBe('Tous les records · e1RM');
  });

  it('« Mes modèles » : nombre d’exercices masqués, rien en « Tous »', async () => {
    const p = records();
    await p.init();
    expect(p.hiddenHint).toBe('2 exercices masqués · Tout afficher');
    p.setScope('all');
    expect(p.hiddenHint).toBe('');
  });

  it('« Durée et distance » masquée par le filtre : signalée, pas effacée', async () => {
    const p = records();
    await p.init();
    p.timedRecords = [timed('plank')] as typeof p.timedRecords;
    expect(p.timedSections).toEqual([]);
    expect(p.timedHiddenHint).toBe('1 exercice masqué · Tout afficher');
    p.setScope('all');
    expect(p.timedHiddenHint).toBe('');
    expect(p.timedSections).toHaveLength(1);
  });

  it('filtre proposé aussi quand seule « Durée et distance » mélange les deux', async () => {
    const p = records();
    await p.init();
    p.records = p.records.filter((r) => r.exerciseId === 'bp' || r.exerciseId === 'sq');
    p.timedRecords = [timed('sq'), timed('plank')] as typeof p.timedRecords;
    expect(p.scopeAvailable).toBe(true);
    expect(p.scope).toBe('templates');
    expect(p.scopeInTimed).toBe(false); // filtre dans la section e1RM, affichée
    expect(exIds(p.timedSections[0]!.items)).toEqual(['sq']);
  });

  it('sans record e1RM : le filtre s’affiche dans « Durée et distance »', async () => {
    const p = records();
    await p.init();
    p.records = [];
    p.timedRecords = [timed('sq'), timed('plank')] as typeof p.timedRecords;
    expect(p.scopeAvailable).toBe(true);
    expect(p.scopeInTimed).toBe(true);
  });
});

describe('Progression › Force', () => {
  type Page = {
    init(): Promise<void>;
    selectedExerciseId: string;
    exerciseStats: Array<{ exerciseId: string }>;
    exerciseGroups: Array<{ label: string; items: Array<{ exerciseId: string }> }>;
    exerciseFlat: Array<{ exerciseId: string }>;
  };

  it('<optgroup> modèles en tête, courbe par défaut sur le premier exercice des modèles', async () => {
    const p = progression() as unknown as Page;
    await p.init();
    const order = exIds(p.exerciseStats);
    expect(order[0]).toBe('curl'); // le plus fréquent, hors modèles
    expect(p.selectedExerciseId).toBe(order.find((id) => id === 'bp' || id === 'sq'));
    expect(p.exerciseFlat).toEqual([]);
    expect(p.exerciseGroups.map((g) => g.label)).toEqual(['Dans mes modèles', 'Autres exercices']);
    // Ordre interne = ordre de l'écran (fréquence).
    expect(exIds(p.exerciseGroups[0]!.items)).toEqual(
      order.filter((id) => id === 'bp' || id === 'sq'),
    );
    expect(exIds(p.exerciseGroups[1]!.items)).toEqual(
      order.filter((id) => id === 'curl' || id === 'row'),
    );
  });

  it('un choix déjà fait n’est pas écrasé au chargement', async () => {
    const p = progression() as unknown as Page;
    p.selectedExerciseId = 'row';
    await p.init();
    expect(p.selectedExerciseId).toBe('row');
  });

  it('aucun modèle : liste simple, premier exercice comme avant', async () => {
    await storage.set(STORAGE_KEYS.TRAINING_TEMPLATES, []);
    const p = progression() as unknown as Page;
    await p.init();
    expect(p.exerciseGroups).toEqual([]);
    expect(exIds(p.exerciseFlat)).toEqual(exIds(p.exerciseStats));
    expect(p.selectedExerciseId).toBe(p.exerciseStats[0]!.exerciseId);
  });
});

describe('Feuille d’objectif', () => {
  type Goals = {
    $el: { hasAttribute(n: string): boolean };
    init(): Promise<void>;
    options: Array<{ id: string; name: string }>;
    optionGroups: Array<{ label: string; items: Array<{ id: string }> }>;
    optionsFlat: Array<{ id: string }>;
  };
  const make = (): Goals => {
    const g = strengthGoals() as unknown as Goals;
    g.$el = { hasAttribute: () => false };
    return g;
  };

  it('« Dans mes modèles » puis « Autres exercices », ordre d’origine gardé', async () => {
    const g = make();
    await g.init();
    expect(g.optionsFlat).toEqual([]);
    expect(g.optionGroups.map((x) => x.label)).toEqual(['Dans mes modèles', 'Autres exercices']);
    const order = g.options.map((o) => o.id);
    expect(g.optionGroups[0]!.items.map((o) => o.id)).toEqual(
      order.filter((id) => id === 'bp' || id === 'sq'),
    );
    expect(g.optionGroups[1]!.items.map((o) => o.id)).toEqual(
      order.filter((id) => id === 'curl' || id === 'row'),
    );
  });

  it('carte compacte du tableau de bord (sans choix d’exercice) : modèles non lus', async () => {
    await storage.set(STORAGE_KEYS.STRENGTH_GOALS, [
      {
        id: 'g1',
        exerciseId: 'bp',
        kind: 'e1rm',
        targetKg: 500,
        createdAt: '2026-01-01T00:00:00Z',
      },
    ]);
    const get = vi.spyOn(storage, 'get');
    const g = strengthGoals() as unknown as Goals & { templateIds: Set<string> };
    g.$el = { hasAttribute: (n: string) => n === 'data-compact' };
    await g.init();
    expect(get.mock.calls.map((c) => c[0])).not.toContain(STORAGE_KEYS.TRAINING_TEMPLATES);
    expect(g.templateIds.size).toBe(0);
    get.mockRestore();
  });

  it('aucun modèle : liste simple, sans groupe', async () => {
    await storage.set(STORAGE_KEYS.TRAINING_TEMPLATES, []);
    const g = make();
    await g.init();
    expect(g.optionGroups).toEqual([]);
    expect(g.optionsFlat).toEqual(g.options);
  });
});

describe('Séances › Progression & records', () => {
  const names = (groups: Array<{ category: string }>) => groups.map((g) => g.category);
  const flat = (groups: Array<{ exercises: Array<{ id: string }> }>) =>
    groups.flatMap((g) => g.exercises.map((e) => e.id));

  it('« Dans mes modèles » en tête, puis les groupes musculaires sans ces exercices', () => {
    const p = seances();
    p.exercises = EXERCISES;
    p.templates = TEMPLATES;
    const before = p.exercisesByGroup;
    const groups = p.progressExerciseGroups;
    expect(groups[0]!.category).toBe('Dans mes modèles');
    // Ordre interne : celui de la liste par groupe musculaire.
    expect(groups[0]!.exercises.map((e) => e.id)).toEqual(
      flat(before).filter((id) => id === 'bp' || id === 'sq'),
    );
    expect(names(groups.slice(1))).toEqual(
      names(before.filter((g) => g.exercises.some((e) => e.id === 'curl' || e.id === 'row'))),
    );
    expect(flat(groups.slice(1))).toEqual(
      flat(before).filter((id) => id === 'curl' || id === 'row'),
    );
    // Le choix d'exercice à ajouter en séance n'est pas touché.
    expect(p.exercisesByGroup).toBe(before);
  });

  it('groupe « Dans mes modèles » trié A–Z (il n’a plus d’intitulé musculaire)', () => {
    const p = seances();
    p.exercises = EXERCISES;
    p.templates = [
      {
        ...TEMPLATES[0]!,
        exercises: ['row', 'bp', 'curl'].map((exerciseId) => ({
          exerciseId,
          sets: 3,
          targetReps: 8,
          targetRpe: 8,
        })),
      },
    ];
    expect(p.progressExerciseGroups[0]!.exercises.map((e) => e.name)).toEqual([
      'Curl',
      'Développé couché',
      'Rowing',
    ]);
  });

  it('l’exercice choisi reste affiché quand il change de groupe (:selected)', () => {
    const html = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../../apps/web/src/pages/seances.html'),
      'utf8',
    );
    const start = html.indexOf('x-for="group in progressExerciseGroups"');
    expect(start).toBeGreaterThan(0);
    const block = html.slice(start, html.indexOf('</select>', start));
    expect(block).toContain(':selected="ex.id === progressExerciseId"');
  });

  it('aucun modèle, ou tous les exercices dans les modèles : groupes musculaires d’avant', () => {
    const p = seances();
    p.exercises = EXERCISES;
    p.templates = [];
    expect(p.progressExerciseGroups).toBe(p.exercisesByGroup);
    p.templates = [
      {
        ...TEMPLATES[0]!,
        exercises: EXERCISES.map((e) => ({
          exerciseId: e.id,
          sets: 3,
          targetReps: 8,
          targetRpe: 8,
        })),
      },
    ];
    expect(p.progressExerciseGroups).toBe(p.exercisesByGroup);
  });
});
