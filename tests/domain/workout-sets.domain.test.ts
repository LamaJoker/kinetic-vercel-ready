import { describe, it, expect } from 'vitest';
import {
  formatSetsShort,
  isWarmupSet,
  lastPerformance,
  lastPerformanceIndex,
  referencePerformance,
  matchingLastSet,
  planNextLoad,
  planForSetIndex,
  warmupRamp,
  warmupSetsOf,
  workSetsOf,
  evaluateWeeklyGoals,
  entrySetsOf,
  isIntensitySet,
  intensityKindOf,
  intensityLabel,
  nextIntensityKind,
} from '../../packages/core/src/index.js';

const w = (weightKg: number, reps: number, kind?: 'warmup' | 'work') => ({
  weightKg,
  reps,
  ...(kind ? { kind } : {}),
});

describe('séries : échauffement / travail', () => {
  it('sans kind = travail (séances stockées avant le champ)', () => {
    const sets = [w(20, 10, 'warmup'), w(60, 8), w(60, 8, 'work')];
    expect(isWarmupSet(sets[0]!)).toBe(true);
    expect(workSetsOf(sets)).toHaveLength(2);
    expect(warmupSetsOf(sets)).toHaveLength(1);
  });
});

describe('séries dégressives et rest-pause', () => {
  it('séries de travail (volume, tonnage) repérées comme intensification', () => {
    const sets = [
      { weightKg: 60, reps: 8 },
      { weightKg: 45, reps: 10, kind: 'drop' },
      { weightKg: 60, reps: 3, kind: 'rest-pause' },
      { weightKg: 20, reps: 10, kind: 'warmup' },
    ];
    expect(workSetsOf(sets)).toHaveLength(3);
    expect(sets.map(isIntensitySet)).toEqual([false, true, true, false]);
    expect(sets.map(intensityKindOf)).toEqual([null, 'drop', 'rest-pause', null]);
    expect(intensityKindOf({ kind: 'autre' })).toBeNull();
  });

  it('libellés et cycle de saisie', () => {
    expect(intensityLabel('drop')).toBe('Dégressive');
    expect(intensityLabel('rest-pause')).toBe('Rest-pause');
    expect(intensityLabel('warmup')).toBe('');
    expect(intensityLabel(undefined)).toBe('');
    expect(nextIntensityKind(null)).toBe('drop');
    expect(nextIntensityKind('drop')).toBe('rest-pause');
    expect(nextIntensityKind('rest-pause')).toBeNull();
  });

  it('tonnage hebdo : les dégressives comptent', () => {
    const now = new Date('2026-12-16T12:00:00');
    const st = evaluateWeeklyGoals(
      [
        {
          startedAt: '2026-12-15T10:00:00',
          endedAt: '2026-12-15T11:00:00',
          entries: [
            {
              sets: [
                { weightKg: 60, reps: 10 },
                { weightKg: 40, reps: 10, kind: 'drop' },
              ],
            },
          ],
        },
      ],
      { targetSessions: 3, targetTonnageKg: 0 },
      now,
    );
    expect(st.doneTonnageKg).toBe(1000);
  });
});

describe('la dernière fois', () => {
  const sessions = [
    {
      id: 'a',
      startedAt: '2026-11-01T10:00:00Z',
      entries: [{ exerciseId: 'bench', sets: [w(40, 8)] }],
    },
    {
      id: 'b',
      startedAt: '2026-11-08T10:00:00Z',
      entries: [
        { exerciseId: 'bench', sets: [w(20, 10, 'warmup'), w(40, 8), w(42.5, 8), w(42.5, 7)] },
      ],
    },
    // Plus récente mais échauffement seulement : ignorée
    {
      id: 'c',
      startedAt: '2026-11-10T10:00:00Z',
      entries: [{ exerciseId: 'bench', sets: [w(20, 10, 'warmup')] }],
    },
    {
      id: 'cur',
      startedAt: '2026-11-12T10:00:00Z',
      entries: [{ exerciseId: 'bench', sets: [w(50, 5)] }],
    },
  ];

  it('prend la séance la plus récente avec des séries de travail, hors séance en cours', () => {
    const last = lastPerformance(sessions, 'bench', 'cur');
    expect(last?.sessionId).toBe('b');
    expect(formatSetsShort(last!.sets)).toBe('40×8 · 42,5×8 · 42,5×7');
    expect(lastPerformance(sessions, 'squat')).toBeNull();
  });

  it('poids du corps : « 8 reps » plutôt que « 0×8 »', () => {
    expect(
      formatSetsShort([
        { weightKg: 0, reps: 8 },
        { weightKg: 0, reps: 7 },
      ]),
    ).toBe('8 reps · 7 reps');
  });

  it('série correspondante, la dernière au-delà', () => {
    const sets = [w(40, 8), w(42.5, 8)];
    expect(matchingLastSet(sets, 0)).toEqual(w(40, 8));
    expect(matchingLastSet(sets, 5)).toEqual(w(42.5, 8));
    expect(matchingLastSet([], 0)).toBeNull();
  });

  // nextSetTarget (dernière fois / coach) remplacé par planNextLoad (v9.29.0) :
  // la proposition ne recule jamais sous la dernière fois et monte d'une rep ou d'un pas.
  it('proposition de la série suivante : jamais sous la dernière fois, progression à la clé', () => {
    const lastSets = [w(40, 8), w(42.5, 8), w(42.5, 7)];
    const plan = planNextLoad({
      lastSessions: [{ sessionId: 'a', startedAt: '2026-11-10T10:00:00Z', sets: lastSets }],
      range: { min: 8, max: 12 },
      targetRpe: 8,
      equipment: 'barbell',
    });
    for (let i = 0; i < 3; i++) {
      const next = planForSetIndex(plan, lastSets.slice(0, i), i);
      expect(next).toEqual({ weightKg: 42.5, reps: 9 });
      expect(next.weightKg).toBeGreaterThanOrEqual(matchingLastSet(lastSets, i)!.weightKg);
    }
  });
});

describe('montée d’échauffement', () => {
  it('barre : barre seule puis 40/60/80 % arrondis aux disques', () => {
    expect(warmupRamp({ workKg: 100, barbell: true })).toEqual([
      { weightKg: 20, reps: 10 },
      { weightKg: 40, reps: 8 },
      { weightKg: 60, reps: 5 },
      { weightKg: 80, reps: 3 },
    ]);
    // Disques limités (pas de 2,5) : arrondi vers le bas à ce qu'on peut charger
    expect(
      warmupRamp({ workKg: 85, barbell: true, plates: [20, 10, 5] }).map((s) => s.weightKg),
    ).toEqual([20, 30, 50, 60]);
  });

  it('barre : charge trop légère → rien, doublons écartés', () => {
    expect(warmupRamp({ workKg: 20, barbell: true })).toEqual([]);
    expect(warmupRamp({ workKg: 40, barbell: true }).map((s) => s.weightKg)).toEqual([
      20, 22.5, 30,
    ]);
  });

  it('sans barre : au pas de charge de l’exercice', () => {
    expect(warmupRamp({ workKg: 30, barbell: false, incrementKg: 2 })).toEqual([
      { weightKg: 12, reps: 10 },
      { weightKg: 18, reps: 6 },
      { weightKg: 24, reps: 3 },
    ]);
    expect(warmupRamp({ workKg: 0, barbell: false })).toEqual([]);
  });
});

describe('objectifs hebdo : échauffements hors tonnage', () => {
  it('ne compte que les séries de travail', () => {
    const now = new Date('2026-11-18T12:00:00');
    const state = evaluateWeeklyGoals(
      [
        {
          startedAt: '2026-11-17T10:00:00',
          endedAt: '2026-11-17T11:00:00',
          entries: [{ sets: [w(20, 10, 'warmup'), w(100, 5)] }],
        },
      ],
      { targetSessions: 3, targetTonnageKg: 10000 },
      now,
    );
    expect(state.doneTonnageKg).toBe(500);
  });
});

describe('entrySetsOf', () => {
  it('réunit les séries de toutes les entrées de l’exercice (ajouté deux fois, superset)', () => {
    const session = {
      entries: [
        { exerciseId: 'sq', sets: [w(100, 5)] },
        { exerciseId: 'bp', sets: [w(80, 8)] },
        { exerciseId: 'sq', sets: [w(20, 10, 'warmup'), w(110, 3)] },
      ],
    };
    expect(entrySetsOf(session, 'sq')).toEqual([w(100, 5), w(20, 10, 'warmup'), w(110, 3)]);
    expect(entrySetsOf(session, 'dl')).toEqual([]);
  });
});

describe('lastPerformanceIndex (dernière fois par modèle, une passe)', () => {
  /** Série de travail (`kind` absent) : même forme que les échauffements de `wu`. */
  type Set = { weightKg: number; reps: number; kind?: 'warmup' };
  const w = (weightKg: number, reps: number): Set => ({ weightKg, reps });
  const wu = (weightKg: number) => ({ weightKg, reps: 10, kind: 'warmup' as const });
  const sessions = [
    {
      id: 'p1',
      startedAt: '2026-11-01T10:00:00Z',
      t: 'push',
      entries: [{ exerciseId: 'sk', sets: [w(30, 10)] }],
    },
    {
      id: 'e1',
      startedAt: '2026-11-03T10:00:00Z',
      t: 'bras',
      entries: [{ exerciseId: 'sk', sets: [w(36, 8)] }],
    },
    {
      id: 'p2',
      startedAt: '2026-11-05T10:00:00Z',
      t: 'push',
      lightened: true,
      entries: [
        { exerciseId: 'sk', sets: [wu(20), w(27, 10)] },
        { exerciseId: 'sk', sets: [w(27, 9)] },
        { exerciseId: 'dc', sets: [wu(40)] },
      ],
    },
  ];

  it('ne retient que les séances gardées ; réunit les entrées ; ignore les échauffements', () => {
    const idx = lastPerformanceIndex(sessions, (s) => (s as { t?: string }).t === 'push');
    expect(idx.get('sk')!.last.sessionId).toBe('p2');
    expect(idx.get('sk')!.last.sets).toEqual([w(27, 10), w(27, 9)]);
    // Référence : la dernière NON allégée du modèle (p1), jamais la séance « bras ».
    expect(idx.get('sk')!.ref!.sessionId).toBe('p1');
    expect(idx.has('dc')).toBe(false); // échauffements seuls
  });

  it('même résultat que lastPerformance / referencePerformance sur tout l’historique', () => {
    const idx = lastPerformanceIndex(sessions, () => true);
    expect(idx.get('sk')!.last.sessionId).toBe(lastPerformance(sessions, 'sk')!.sessionId);
    expect(idx.get('sk')!.ref!.sessionId).toBe(referencePerformance(sessions, 'sk')!.sessionId);
  });

  it('toutes allégées : ref null ; date invalide ignorée ; égalité : la première', () => {
    const idx = lastPerformanceIndex(
      [
        {
          id: 'a',
          startedAt: '2026-11-01T10:00:00Z',
          lightened: true,
          entries: [{ exerciseId: 'x', sets: [w(10, 5)] }],
        },
        {
          id: 'b',
          startedAt: '2026-11-01T10:00:00Z',
          lightened: true,
          entries: [{ exerciseId: 'x', sets: [w(11, 5)] }],
        },
        { id: 'c', startedAt: 'pas une date', entries: [{ exerciseId: 'x', sets: [w(99, 5)] }] },
      ],
      () => true,
    );
    expect(idx.get('x')!.last.sessionId).toBe('a');
    expect(idx.get('x')!.ref).toBeNull();
  });
});
