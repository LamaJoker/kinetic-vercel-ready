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
const PLANK: Exercise = { id: 'plank', name: 'Gainage', muscles: ['core'], measure: 'duration' };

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
    // Sans mémo : 10 × (5 × 10 + 9) × 300 ≈ 177 000 lectures. Avec : 5 + 1 passes.
    expect(reads()).toBe(300 * (IDS.length + 1));
  });
});
