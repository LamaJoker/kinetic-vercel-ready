/**
 * Historique des exercices : ceux de mes modèles de séance d'abord (ou seuls).
 *  - Records : filtre « Mes modèles / Tous » mémorisé sur l'appareil, intertitres ;
 *  - Progression › Force : <optgroup> et courbe par défaut sur un exercice des modèles ;
 *  - Feuille d'objectif : <optgroup> « Dans mes modèles » / « Autres exercices » ;
 *  - Séances › Progression & records : groupe « Dans mes modèles » puis groupes musculaires.
 * Sans modèle (ou sans mélange) : comportement d'avant, sans groupe vide.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs.js';
import type {
  Exercise,
  WorkoutSession,
  WorkoutTemplate,
} from '../../apps/web/src/lib/training/types.js';
import { pageHtml } from '../helpers/page-html';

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
    const html = pageHtml('seances.html');
    const start = html.indexOf('x-for="group in calm ? progressExerciseGroups : []"');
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

// ─── Séance d'origine : historique, courbe et records par séance ────────────

const LEGS: WorkoutTemplate[] = [
  { id: 'la', name: 'Legs A', createdAt: '2026-01-01T00:00:00Z', exercises: [] },
  { id: 'lb', name: 'Legs B', createdAt: '2026-01-01T00:00:00Z', exercises: [] },
];

/**
 * Squat 100 kg × 5 en Legs A et 60 kg × 12 en Legs B, en alternance (A, B, A, B, A, B) :
 * modèles et séances enregistrés avant la 10.22. Les pages montrent « Jambes A » et « Jambes B »,
 * séances toujours rattachées à leur modèle.
 */
function legsSessions(): WorkoutSession[] {
  return Array.from({ length: 6 }, (_, i) => {
    const a = i % 2 === 0;
    const day = `2026-11-${String(2 + i * 2).padStart(2, '0')}`;
    return {
      id: `l${i}`,
      name: a ? 'Legs A' : 'Legs B',
      templateId: a ? 'la' : 'lb',
      startedAt: `${day}T10:00:00Z`,
      endedAt: `${day}T11:00:00Z`,
      entries: [
        {
          exerciseId: 'sq',
          sets: [
            {
              setIndex: 0,
              reps: a ? 5 : 12,
              weightKg: a ? 100 + i : 60 + i,
              rpe: 8,
              performedAt: `${day}T10:10:00Z`,
            },
          ],
        },
      ],
    };
  }) as WorkoutSession[];
}

describe('Séance d’origine : /progression › Force', () => {
  type Page = {
    init(): Promise<void>;
    selectedExerciseId: string;
    sessions: WorkoutSession[];
    sessionFacets(): Array<{ key: string; text: string }>;
    sessionFilterKey(): string;
    sessionFilterPressed(key: string): string;
    setSessionFilter(key: string): void;
    forcePoints(): Array<{ sessionId: string; y: number }>;
    forceSeries(): Array<{ key: string; slot: number; points: unknown[] }>;
    forceLegend(): Array<{ key: string; label: string; dot: string; off: boolean }>;
    forceDeltaLabel(): string;
    forceSvg(): string;
    forceScrub(): { points: Array<{ label: string }> } | null;
    forceBest(): number;
    forceTrend(): string;
    forceSubtitle(): string;
    forceEmptyText(): string;
    forceRecent(): Array<{ href: string; type: string; sets: string }>;
    prDetail(pr: unknown): string;
    prHref(pr: unknown): string;
    records: unknown[];
  };

  beforeEach(async () => {
    await storage.set(STORAGE_KEYS.TRAINING_TEMPLATES, LEGS);
    await storage.set(STORAGE_KEYS.TRAINING_SESSIONS, legsSessions());
  });

  async function page(): Promise<Page> {
    const p = progression() as unknown as Page;
    await p.init();
    p.selectedExerciseId = 'sq';
    return p;
  }

  it('« Toutes » : deux courbes sur les mêmes axes, légende, chiffres globaux', async () => {
    const p = await page();
    // À égalité (3 séances chacune) : la plus récente d'abord (Jambes B).
    expect(p.sessionFacets().map((f) => f.text)).toEqual([
      'Toutes',
      'Jambes B · 3',
      'Jambes A · 3',
    ]);
    expect(p.sessionFilterKey()).toBe('all');
    expect(p.sessionFilterPressed('all')).toBe('true');
    expect(p.forcePoints()).toHaveLength(6);
    expect(p.forceSeries().map((g) => [g.key, g.slot, g.points.length])).toEqual([
      ['t:lb', 0, 3],
      ['t:la', 1, 3],
    ]);
    expect(p.forceLegend()).toEqual([
      { key: 't:lb', label: 'Jambes B', dot: 'bg-kinetic-neon', off: false },
      { key: 't:la', label: 'Jambes A', dot: 'bg-kinetic-teal', off: false },
    ]);
    const svg = p.forceSvg();
    expect(svg).toContain('aria-label="Courbe e1RM : ');
    expect(svg).toContain('class="text-kinetic-teal"');
    expect(svg).toContain('stroke-dasharray="4 3"');
    expect(svg).not.toMatch(/(fill|stroke)-kinetic-teal/);
    expect(p.forceScrub()!.points[0]!.label).toMatch(/ · Jambes A$/);
    expect(p.forceSubtitle()).toBe('Charge max estimée · Toutes les séances');
    // Record global (Jambes A). Comportement changé à la relecture (demande 6) : l'évolution
    // compare la dernière séance (Jambes B, légère) aux Jambes B d'avant, pas au squat lourd
    // de Jambes A → plus de fausse baisse sur « Toutes ».
    expect(p.forceBest()).toBeGreaterThan(110);
    expect(p.forceTrend()).toBe('up');
    expect(p.forceDeltaLabel()).toMatch(/^\+\d+\s%\sdepuis le .+ · Jambes B$/);
  });

  it('4 types : « Autres » inactif dans la légende, son toucher n’enregistre rien', async () => {
    const names = ['Legs A', 'Legs B', 'Legs C', 'Legs D', 'Legs E'];
    const p = await page();
    p.sessions = legsSessions().map((s, i) => {
      const free = { ...s, name: names[i % 5]! };
      delete free.templateId;
      return free;
    });
    p.sessions.push({ ...p.sessions[0]!, id: 'l6', startedAt: '2026-11-20T10:00:00Z' });
    const legend = p.forceLegend();
    expect(legend.map((l) => [l.key, l.off])).toEqual([
      [expect.any(String), false],
      [expect.any(String), false],
      [expect.any(String), false],
      ['autres', true],
    ]);
    p.setSessionFilter('autres');
    expect(p.sessionFilterKey()).toBe('all');
    expect(ls.has(STORAGE_KEYS.EXERCISE_SESSION_FILTER)).toBe(false);
  });

  it('poids du corps dans un des types : segments limités aux types qui ont une courbe', async () => {
    const list = legsSessions().map((s) =>
      s.templateId === 'lb'
        ? {
            ...s,
            entries: s.entries.map((e) => ({
              ...e,
              sets: e.sets.map((x) => ({ ...x, weightKg: 0 })),
            })),
          }
        : s,
    );
    const p = await page();
    p.sessions = list;
    // Jambes B n'a aucun point e1RM : un seul type avec courbe → pas de segments.
    expect(p.sessionFacets()).toEqual([]);
    expect(p.forcePoints()).toHaveLength(3);
  });

  it('filtre Jambes B : points de B seulement, record de B, pas de fausse baisse, mémorisé', async () => {
    const p = await page();
    p.setSessionFilter('t:lb');
    expect(p.sessionFilterKey()).toBe('t:lb');
    expect(p.forcePoints().map((x) => x.sessionId)).toEqual(['l1', 'l3', 'l5']);
    expect(p.forceSeries()).toHaveLength(1);
    expect(p.forceLegend()).toEqual([]);
    expect(p.forceBest()).toBeCloseTo(65 * (1 + 12 / 30), 0);
    expect(p.forceTrend()).toBe('up');
    expect(p.forceDeltaLabel()).not.toContain('Jambes B'); // une seule courbe : déjà dans le titre
    expect(p.forceSubtitle()).toBe('Charge max estimée · Jambes B');
    expect(p.forceRecent().map((r) => [r.type, r.href])).toEqual([
      ['Jambes B', '/seances?seance=l5'],
      ['Jambes B', '/seances?seance=l3'],
      ['Jambes B', '/seances?seance=l1'],
    ]);
    expect(JSON.parse(ls.get(STORAGE_KEYS.EXERCISE_SESSION_FILTER)!)).toEqual({ sq: 't:lb' });
    // Relu au chargement suivant.
    const again = await page();
    expect(again.sessionFilterKey()).toBe('t:lb');
    // « Toutes » efface le choix.
    again.setSessionFilter('all');
    expect(JSON.parse(ls.get(STORAGE_KEYS.EXERCISE_SESSION_FILTER)!)).toEqual({});
  });

  it('moins de 2 séances dans le filtre : message « dans Jambes B »', async () => {
    const sessions = legsSessions().filter((s) => s.id !== 'l3' && s.id !== 'l5');
    await storage.set(STORAGE_KEYS.TRAINING_SESSIONS, sessions);
    const p = await page();
    p.setSessionFilter('t:lb');
    expect(p.forcePoints()).toHaveLength(1);
    expect(p.forceEmptyText()).toBe(
      'Il faut au moins 2 séances avec cet exercice dans Jambes B pour tracer une courbe.',
    );
  });

  it('un seul modèle : pas de segments, une seule courbe, texte d’avant', async () => {
    await storage.set(
      STORAGE_KEYS.TRAINING_SESSIONS,
      legsSessions().filter((s) => s.templateId === 'la'),
    );
    const p = await page();
    expect(p.sessionFacets()).toEqual([]);
    expect(p.forceSeries()).toHaveLength(1);
    expect(p.forceSubtitle()).toBe('Charge max estimée (1 rép.)');
    expect(p.forceEmptyText()).toBe(
      'Il faut au moins 2 séances avec cet exercice pour tracer une courbe.',
    );
    expect(p.forceSvg()).toContain('aria-label="Courbe e1RM"');
  });

  it('exercice présent deux fois dans la séance : maximum pris sur les deux entrées', async () => {
    const two = legsSessions().slice(0, 2);
    two[1] = {
      ...two[1]!,
      entries: [
        {
          exerciseId: 'sq',
          sets: [{ setIndex: 0, reps: 5, weightKg: 50, rpe: 8, performedAt: '' }],
        },
        {
          exerciseId: 'sq',
          sets: [{ setIndex: 0, reps: 5, weightKg: 140, rpe: 8, performedAt: '' }],
        },
      ],
    };
    await storage.set(STORAGE_KEYS.TRAINING_SESSIONS, two);
    const p = await page();
    expect(p.forcePoints().at(-1)!.y).toBeCloseTo(140 * (1 + 5 / 30), 1);
  });

  it('onglet Records : séance du record et lien vers elle', async () => {
    const p = await page();
    const pr = (p.records as Array<{ exerciseId: string; sessionId: string }>).find(
      (r) => r.exerciseId === 'sq',
    )!;
    expect(p.prDetail(pr)).toMatch(/^104 kg × 5 · Jambes A · /);
    expect(p.prHref(pr)).toBe('/seances?seance=l4');
  });
});

describe('Séance d’origine : /records', () => {
  beforeEach(async () => {
    await storage.set(STORAGE_KEYS.TRAINING_TEMPLATES, LEGS);
    const list = legsSessions();
    list.push({
      id: 'plank-day',
      name: 'Séance libre (lun. 30 nov.)',
      startedAt: '2026-11-30T10:00:00Z',
      endedAt: '2026-11-30T11:00:00Z',
      entries: [
        {
          exerciseId: 'plank',
          sets: [{ setIndex: 0, reps: 0, weightKg: 0, rpe: 8, durationSec: 90, performedAt: '' }],
        },
      ],
    });
    await storage.set(STORAGE_KEYS.TRAINING_SESSIONS, list);
    await storage.set(STORAGE_KEYS.TRAINING_EXERCISES, [
      ...EXERCISES,
      { id: 'plank', name: 'Gainage', muscles: ['core'], measure: 'duration' },
    ]);
  });

  it('« 104 kg × 5 · Jambes A · … » et lien vers la séance (records chronométrés aussi)', async () => {
    const p = records();
    await p.init();
    const sq = p.records.find((r) => r.exerciseId === 'sq')!;
    expect(sq.dateLabel).toMatch(/^Jambes A · /);
    expect(sq.href).toBe('/seances?seance=l4');
    const plank = p.timedRecords.find((t) => t.exerciseId === 'plank')!;
    expect(plank.detail).toMatch(/^Meilleure durée · Libre · /);
    expect(plank.href).toBe('/seances?seance=plank-day');
  });

  it('date relative en jours calendaires (comme la feuille Historique) : « il y a 4 j »', async () => {
    // Lundi 07:46, séance du jeudi 10:00 : 3 j et 22 h, mais 4 jours de calendrier.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 16, 7, 46));
    try {
      const list = legsSessions();
      // l4 (record du squat) : jeudi 12 nov. 10:00, séance et série.
      const at = new Date(2026, 10, 12, 10, 0).toISOString();
      list[4]!.startedAt = at;
      list[4]!.entries[0]!.sets[0]!.performedAt = at;
      list.pop(); // l5, plus récente que le « maintenant » du test
      await storage.set(STORAGE_KEYS.TRAINING_SESSIONS, list);
      const p = records();
      await p.init();
      expect(p.records.find((r) => r.exerciseId === 'sq')!.dateLabel).toBe('Jambes A · il y a 4 j');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Séance d’origine : Séances › Progression & records', () => {
  function page() {
    const p = seances();
    p.exercises = EXERCISES;
    p.templates = LEGS;
    p.sessions = legsSessions();
    p.progressExerciseId = 'sq';
    return p;
  }

  it('segments, courbe filtrée (min, max, dernier) et deux courbes sur « Toutes »', () => {
    const p = page();
    expect(p.progressFacets().map((f) => f.text)).toEqual(['Toutes', 'Legs B · 3', 'Legs A · 3']);
    expect(p.progressPoints()).toHaveLength(6);
    const all = p.progressSvg();
    expect(all).toContain('class="text-kinetic-neon"');
    expect(all).toContain('class="text-kinetic-teal"');
    p.setProgressFilter('t:lb');
    expect(p.progressFilterPressed('t:lb')).toBe('true');
    expect(p.progressPoints().map((x) => x.sessionId)).toEqual(['l1', 'l3', 'l5']);
    expect(p.progressMax()).toBeCloseTo(65 * (1 + 12 / 30), 0);
    expect(p.progressSvg()).not.toContain('text-kinetic-teal');
    // Même choix mémorisé que /progression et la feuille Historique.
    expect(JSON.parse(ls.get(STORAGE_KEYS.EXERCISE_SESSION_FILTER)!)).toEqual({ sq: 't:lb' });
  });

  it('« Toutes » : légende et séances nommées dans l’aria-label ; « Autres » inactif', () => {
    const p = page();
    expect(p.progressLegend()).toEqual([
      { key: 't:lb', label: 'Legs B', dot: 'bg-kinetic-neon', off: false },
      { key: 't:la', label: 'Legs A', dot: 'bg-kinetic-teal', off: false },
    ]);
    expect(p.progressSvg()).toContain('aria-label="e1RM (kg) : Legs B, Legs A"');
    p.setProgressFilter('autres');
    expect(ls.has(STORAGE_KEYS.EXERCISE_SESSION_FILTER)).toBe(false);
    p.setProgressFilter('t:la');
    expect(p.progressLegend()).toEqual([]);
    expect(p.progressSvg()).toContain('aria-label="e1RM (kg)"');
  });

  it('poids du corps dans un des types : segments limités aux types qui ont une courbe', () => {
    const p = page();
    p.sessions = legsSessions().map((s) =>
      s.templateId === 'lb'
        ? {
            ...s,
            entries: s.entries.map((e) => ({
              ...e,
              sets: e.sets.map((x) => ({ ...x, weightKg: 0 })),
            })),
          }
        : s,
    );
    expect(p.progressFacets()).toEqual([]);
    expect(p.progressLegend()).toEqual([]);
    expect(p.progressPoints()).toHaveLength(3);
  });

  it('un seul modèle : pas de segments', () => {
    const p = page();
    p.sessions = legsSessions().filter((s) => s.templateId === 'lb');
    expect(p.progressFacets()).toEqual([]);
    expect(p.progressPoints()).toHaveLength(3);
  });
});

describe('Lien direct /seances?seance=<id>', () => {
  beforeEach(() => {
    vi.stubGlobal('document', {
      getElementById: () => null,
      addEventListener: vi.fn(),
      visibilityState: 'visible',
    });
    vi.stubGlobal('sessionStorage', { getItem: () => null, removeItem: vi.fn() });
  });

  it('séance existante : liste, séance dépliée, paramètre retiré de l’adresse', async () => {
    await storage.set(STORAGE_KEYS.TRAINING_SESSIONS, legsSessions());
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
      setInterval: vi.fn(() => 0),
      location: { search: '?seance=l3' },
      history: { state: { kIdx: 2 }, replaceState },
    });
    const p = seances();
    p.historyView = 'calendar';
    await p.init();
    expect(p.expandedSessionId).toBe('l3');
    expect(p.historyView).toBe('list');
    expect(replaceState).toHaveBeenCalledWith({ kIdx: 2 }, '', '/seances');
  });

  it('séance inconnue : simple avis, sans erreur', async () => {
    const { notify } = await import('../../apps/web/src/lib/notify.js');
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
      setInterval: vi.fn(() => 0),
      location: { search: '?seance=inconnu' },
      history: { state: null, replaceState: vi.fn() },
    });
    const p = seances();
    await p.init();
    expect(p.expandedSessionId).toBeNull();
    expect(notify).toHaveBeenCalledWith('info', 'Séance introuvable');
  });
});
