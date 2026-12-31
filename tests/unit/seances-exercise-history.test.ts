/**
 * Séance en cours : « Précédent » (série n de la dernière fois) et feuille
 * « Historique » d'un exercice, calculés une fois par historique (mémo).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../apps/web/src/pages/template-editor.page.js', () => ({
  openTemplateEditor: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

import { seances } from '../../apps/web/src/pages/seances.page.js';
import type { Exercise, WorkoutSession } from '../../apps/web/src/lib/training/types.js';

const BENCH: Exercise = {
  id: 'bench',
  name: 'Développé couché',
  muscles: ['chest'],
  equipment: 'barbell',
  incrementKg: 2.5,
};
const PLANK: Exercise = {
  id: 'plank',
  name: 'Gainage',
  muscles: ['core'],
  equipment: 'bodyweight',
  incrementKg: 0,
  measure: 'time',
};

function set(weightKg: number, reps: number, kind?: 'warmup') {
  return {
    setIndex: 0,
    weightKg,
    reps,
    rpe: 8,
    performedAt: '2026-11-10T10:00:00Z',
    ...(kind ? { kind } : {}),
  };
}
function session(
  id: string,
  startedAt: string,
  exerciseId: string,
  sets: ReturnType<typeof set>[],
) {
  return {
    id,
    name: 'Haut',
    startedAt,
    endedAt: startedAt,
    entries: [{ exerciseId, sets }],
  } as WorkoutSession;
}

function page() {
  const p = seances();
  p.exercises = [BENCH, PLANK];
  p.sessions = [
    session('a', '2026-11-03T10:00:00Z', 'bench', [set(75, 8), set(75, 8)]),
    session('b', '2026-11-10T10:00:00Z', 'bench', [
      set(40, 10, 'warmup'),
      set(80, 8),
      set(80, 8),
      set(82.5, 6),
    ]),
  ];
  p.currentSession = {
    id: 'now',
    name: 'Haut',
    startedAt: new Date().toISOString(),
    entries: [{ exerciseId: 'bench', sets: [] }],
  };
  return p;
}

beforeEach(() => {
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('séance : précédent', () => {
  it('série n de la dernière séance, rien au-delà', () => {
    const p = page();
    expect(p.previousLabel('bench', 0)).toBe('80×8');
    expect(p.previousHint('bench', 2)).toBe('Préc. 82,5×6');
    expect(p.previousHint('bench', 3)).toBe('');
    expect(p.previousLabel('plank', 0)).toBe('');
  });

  it('un appui recopie charge et reps dans la saisie, sans valider', () => {
    const p = page();
    const entry = p.currentSession!.entries[0]!;
    p.draft.weightKg = 20;
    p.draft.reps = 3;
    expect(p.draftPreviousShown(entry)).toBe(true);
    expect(p.draftPreviousLabel(entry)).toBe('80×8');
    p.usePrevious(entry);
    expect([p.draft.weightKg, p.draft.reps]).toEqual([80, 8]);
    expect(p.currentSession!.entries[0]!.sets).toHaveLength(0);
    p.draftWarmup = true;
    expect(p.draftPreviousShown(entry)).toBe(false);
  });

  it('chronométré : recopie la durée', () => {
    const p = page();
    p.sessions = [
      ...p.sessions,
      session('c', '2026-11-12T10:00:00Z', 'plank', [
        { ...set(0, 0), durationSec: 75 } as ReturnType<typeof set>,
      ]),
    ];
    const entry = { exerciseId: 'plank', sets: [] };
    expect(p.draftPreviousLabel(entry)).toBe('1:15');
    p.usePrevious(entry);
    expect(p.draft.duration).toBe('1:15');
  });

  it('calculé une fois par historique, recalculé quand les séances changent', () => {
    const p = page();
    const first = p._previousSets('bench');
    for (let i = 0; i < 20; i++) p.previousLabel('bench', i % 3);
    expect(p._previousSets('bench')).toBe(first); // même tableau : aucun recalcul
    p.sessions = [...p.sessions, session('d', '2026-11-20T10:00:00Z', 'bench', [set(85, 5)])];
    expect(p.previousLabel('bench', 0)).toBe('85×5');
  });
});

describe('séance : feuille Historique', () => {
  it('records, dernières séances et variation', () => {
    const p = page();
    expect(p.exHistory).toBeNull();
    p.openHistory('bench');
    expect(p.historyAria('bench')).toBe('Historique de Développé couché');
    const v = p.exHistory!;
    expect(v.title).toBe('Historique · Développé couché');
    expect(v.stats.map((s) => s.label)).toEqual([
      'Meilleure série',
      'Plus lourd',
      'Meilleur volume',
    ]);
    expect(v.stats[0]!.value).toBe('80×8');
    expect(v.stats[0]!.sub).toMatch(/^e1RM 101,3 kg · /);
    expect(v.stats[1]!.value).toBe('82,5 kg');
    expect(v.rows.map((r) => r.sets)).toEqual([
      '80×8 · 80×8 · 82,5×6 · +1 échauffement',
      '75×8 · 75×8',
    ]);
    expect(v.rows[0]!.trend).toBe('↑');
    expect(v.rows[0]!.aria).toBe('En hausse par rapport à la séance d’avant');
    expect(v.rows[1]!.trend).toBe('');
    // Sans variation (plus ancienne séance) : pas d'image sans nom (axe « role-img-alt »).
    expect(v.rows[1]!.role).toBeNull();
    expect(v.rows[1]!.aria).toBeNull();
    expect(v.rows[0]!.role).toBe('img');
    expect(p.exHistoryEmpty()).toBe(false);
    // Mémoïsé : même objet tant que l'historique ne change pas.
    expect(p.exHistory).toBe(v);
    p.closeHistory();
    expect(p.exHistory).toBeNull();
  });

  it('dates relatives recalculées le lendemain (« Aujourd’hui » ne reste pas)', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 10, 10, 20, 0));
      const p = page();
      p.sessions = [session('t', new Date(2026, 10, 10, 9).toISOString(), 'bench', [set(80, 8)])];
      p.openHistory('bench');
      expect(p.exHistory!.rows[0]!.date).toBe('Aujourd’hui');
      vi.setSystemTime(new Date(2026, 10, 11, 8, 0));
      expect(p.exHistory!.rows[0]!.date).toBe('Hier');
    } finally {
      vi.useRealTimers();
    }
  });

  it('exercice personnalisé renommé : le titre suit, l’historique (par id) reste', () => {
    const p = page();
    p.openHistory('bench');
    expect(p.exHistory!.title).toBe('Historique · Développé couché');
    p.exercises = [{ ...BENCH, name: 'Couché maison' }, PLANK];
    expect(p.exHistory!.title).toBe('Historique · Couché maison');
    expect(p.historyAria('bench')).toBe('Historique de Couché maison');
    expect(p.exHistory!.rows).toHaveLength(2);
  });

  it('séance en cours exclue, état vide', () => {
    const p = page();
    p.sessions = [...p.sessions, p.currentSession as WorkoutSession];
    p.openHistory('plank');
    expect(p.exHistory!.stats).toEqual([]);
    expect(p.exHistoryEmpty()).toBe(true);
  });
});

describe('performance : 300 séances (lectures comptées, déterministe)', () => {
  const IDS = ['bench', 'squat', 'row', 'press', 'plank'];
  /** 300 séances, chaque lecture de `entries` comptée. */
  function counted300(): { sessions: WorkoutSession[]; reads: () => number } {
    let reads = 0;
    const sessions = Array.from({ length: 300 }, (_, i) => {
      const day = new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString();
      const entries = IDS.map((exerciseId, k) => ({
        exerciseId,
        sets: [set(40, 10, 'warmup'), set(60 + ((i + k) % 20), 8), set(60 + (i % 15), 6)],
      }));
      const s = { id: `h${i}`, name: 'S', startedAt: day, endedAt: day } as WorkoutSession;
      Object.defineProperty(s, 'entries', {
        enumerable: true,
        get: () => {
          reads++;
          return entries;
        },
      });
      return s;
    });
    return { sessions, reads: () => reads };
  }

  it('une passe par exercice affiché, une par feuille ouverte, jamais par liaison', () => {
    const p = page();
    const { sessions, reads } = counted300();
    p.sessions = sessions;
    p.currentSession = {
      id: 'now',
      name: 'S',
      startedAt: new Date().toISOString(),
      entries: IDS.map((exerciseId) => ({ exerciseId, sets: [set(70, 8), set(70, 8)] })),
    };
    p.openHistory('bench');
    // 10 rendus : par exercice, 4 « Préc. » ×2 (deux lignes possibles), le raccourci
    // « Précédent » (x-show + libellé), et la feuille lue par ~8 liaisons.
    for (let round = 0; round < 10; round++) {
      for (const entry of p.currentSession.entries) {
        for (let k = 0; k < 4; k++) {
          p.previousHint(entry.exerciseId, k);
          p.previousHint(entry.exerciseId, k);
        }
        p.draftPreviousShown(entry);
        p.draftPreviousLabel(entry);
      }
      for (let b = 0; b < 8; b++) void p.exHistory;
      p.exHistoryEmpty();
    }
    // Sans mémo : 10 × (5 × 10 + 9) × 300 ≈ 177 000 lectures. Avec (v9.35.2) : la
    // séance en cours a le même modèle que l'historique → UNE passe pour tous les
    // exercices (index du modèle) + 1 pour la feuille (avant : 5 + 1 passes).
    expect(reads()).toBe(300 * 2);
  });

  it('exercices jamais faits dans le modèle en cours : une passe par exercice, pas plus', () => {
    const p = page();
    const { sessions, reads } = counted300();
    p.sessions = sessions;
    p.currentSession = {
      id: 'now',
      name: 'Autre modèle',
      startedAt: new Date().toISOString(),
      entries: IDS.map((exerciseId) => ({ exerciseId, sets: [set(70, 8)] })),
    };
    for (let round = 0; round < 10; round++) {
      for (const entry of p.currentSession.entries) {
        for (let k = 0; k < 4; k++) p.previousHint(entry.exerciseId, k);
        p.lastTimeLabel(entry.exerciseId);
        p.draftPreviousLabel(entry);
      }
    }
    // Index du modèle : aucune séance de ce modèle, rien de lu ; repli : 1 passe par
    // exercice pour « Préc. » et 1 pour « Dernière fois » (caches distincts, comme
    // avant v9.35.2).
    expect(reads()).toBe(300 * IDS.length * 2);
  });
});

describe('séance : feuille Historique par séance d’origine', () => {
  const TEMPLATES = [
    { id: 'la', name: 'Legs A', createdAt: '2026-01-01T00:00:00Z', exercises: [] },
    { id: 'lb', name: 'Legs B', createdAt: '2026-01-01T00:00:00Z', exercises: [] },
  ];
  /** Squat lourd en Legs A (100 kg × 5), léger en Legs B (60 kg × 12), en alternance. */
  function legs(current: 'la' | 'lb' | null = 'lb') {
    const p = seances();
    const SQ: Exercise = {
      id: 'sq',
      name: 'Squat',
      muscles: ['quads'],
      equipment: 'barbell',
      incrementKg: 2.5,
    };
    p.exercises = [SQ];
    p.templates = TEMPLATES;
    p.sessions = Array.from({ length: 4 }, (_, i) => {
      const a = i % 2 === 0;
      return {
        ...session(`l${i}`, `2026-11-0${2 + i * 2}T10:00:00Z`, 'sq', [
          a ? set(100 + i, 5) : set(60, 12),
        ]),
        name: a ? 'Legs A' : 'Legs B',
        templateId: a ? 'la' : 'lb',
      };
    });
    p.currentSession = {
      id: 'now',
      name: current === 'la' ? 'Legs A' : current === 'lb' ? 'Legs B' : 'Séance libre (lun.)',
      ...(current ? { templateId: current } : {}),
      startedAt: new Date().toISOString(),
      entries: [{ exerciseId: 'sq', sets: [] }],
    };
    return p;
  }

  it('chaque ligne affiche la séance ; par défaut, le type de la séance en cours', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 20, 18, 0)); // « 8 nov. » : l'année est la même
    const p = legs('lb');
    p.openHistory('sq');
    expect(p.exSessionFacets().map((f) => f.text)).toEqual(['Toutes', 'Legs B · 2', 'Legs A · 2']);
    expect(p.exSessionPressed('t:lb')).toBe('true');
    const v = p.exHistory!;
    expect(v.rows.map((r) => r.type)).toEqual(['Legs B', 'Legs B']);
    // Tendance B → B : stable (et non une baisse après Legs A).
    expect(v.rows[0]!.trend).toBe('=');
    expect(v.stats[0]!.sub).toMatch(/^e1RM 84 kg · Legs B · \d+ nov\.$/);
    expect(v.stats[1]!.sub).toMatch(/^Legs B · /);
  });

  it('« Toutes » : lignes de chaque séance ; choix mémorisé pour l’exercice', () => {
    const p = legs('lb');
    p.openHistory('sq');
    const before = p.exHistory;
    p.setExSessionFilter('all');
    expect(p.exHistory).not.toBe(before); // mémo invalidé par le filtre
    expect(p.exHistory!.rows.map((r) => r.type)).toEqual(['Legs B', 'Legs A', 'Legs B', 'Legs A']);
    // Comportement changé à la relecture (demande 6) : sur « Toutes », Legs B est comparée
    // à la Legs B d'avant (=), plus à la Legs A lourde (fausse baisse ↓).
    expect(p.exHistory!.rows[0]!.trend).toBe('=');
    expect(p.exHistory!.stats[0]!.sub).toMatch(/· Legs A · /);
    expect(p.exSessionPrefs).toEqual({});
    p.setExSessionFilter('t:la');
    expect(p.exSessionPrefs).toEqual({ sq: 't:la' });
    // Réouverture : le type de la séance en cours reprend la main…
    p.openHistory('sq');
    expect(p.exSessionPressed('t:lb')).toBe('true');
    // …et dans une séance libre, le choix mémorisé s'applique.
    const free = legs(null);
    free.exSessionPrefs = { sq: 't:la' };
    free.openHistory('sq');
    expect(free.exSessionPressed('t:la')).toBe('true');
    expect(free.exHistory!.rows.map((r) => r.type)).toEqual(['Legs A', 'Legs A']);
  });

  it('modèle renommé : le nouveau nom apparaît (mémo invalidé)', () => {
    const p = legs('lb');
    p.openHistory('sq');
    expect(p.exHistory!.rows[0]!.type).toBe('Legs B');
    p.templates = [TEMPLATES[0]!, { ...TEMPLATES[1]!, name: 'Jambes légères' }];
    expect(p.exHistory!.rows[0]!.type).toBe('Jambes légères');
    expect(p.exSessionFacets()[1]!.text).toBe('Jambes légères · 2');
  });

  it('un seul type de séance : pas de segments', () => {
    const p = legs('la');
    p.sessions = p.sessions.filter((s) => s.templateId === 'la');
    p.openHistory('sq');
    expect(p.exSessionFacets()).toEqual([]);
    expect(p.exHistory!.rows).toHaveLength(2);
  });

  it('« Dernière fois » : la séance est nommée si elle diffère de la séance en cours', () => {
    // Comportement changé (retour bêta de Paul, v9.35.2) : en Legs A, la dernière fois
    // est la dernière Legs A (103×5), plus la Legs B légère faite entre-temps. La
    // séance n'est nommée que si l'exercice n'a jamais été fait dans ce modèle.
    const p = legs('la');
    expect(p.lastTimeLabel('sq')).toBe('Dernière fois · 102×5');
    const same = legs('lb');
    expect(same.lastTimeLabel('sq')).toBe('Dernière fois · 60×12');
    const other = legs('la');
    other.sessions = other.sessions.filter((s) => s.templateId === 'lb');
    expect(other.lastTimeLabel('sq')).toMatch(/^Dernière fois \(Legs B, [^)]+\) · 60×12$/);
  });

  it('« Précédent » et « Même chose » reprennent la séance du même modèle', () => {
    const a = legs('la');
    const entry = a.currentSession!.entries[0]!;
    expect(a.previousLabel('sq', 0)).toBe('102×5');
    a.usePrevious(entry);
    expect([a.draft.weightKg, a.draft.reps]).toEqual([102, 5]);
    const b = legs('lb');
    expect(b.previousLabel('sq', 0)).toBe('60×12');
    // Séance libre : toutes les séances (la plus récente, Legs B).
    expect(legs(null).previousLabel('sq', 0)).toBe('60×12');
    // Exercice jamais fait dans ce modèle : repli sur la dernière fois tout court.
    const c = legs('la');
    c.sessions = c.sessions.filter((s) => s.templateId === 'lb');
    expect(c.previousLabel('sq', 0)).toBe('60×12');
  });
});
