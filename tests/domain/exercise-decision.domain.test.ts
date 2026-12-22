/**
 * Arbitre du coach : une seule décision par exercice. Chaque « défaut » ci-dessous a été
 * reproduit avec l'ancien moteur (charge et alerte de stagnation se contredisaient).
 */
import { describe, expect, it } from 'vitest';
import {
  decideExercise,
  detectPlateau,
  percentOf1RM,
  planNextLoad,
  type ExerciseDecision,
  type ProgressionContext,
  type ProgressionSessionInput,
} from '@kinetic/core';

const DAY = 86_400_000;
const T0 = Date.parse('2026-06-01T10:00:00Z');

type S = [kg: number, reps: number, rpe?: number, extra?: { lightened?: boolean }];
/** Une séance tous les 5 jours, 3 séries identiques. */
const history = (list: S[]): ProgressionSessionInput[] =>
  list.map(([weightKg, reps, rpe, extra], i) => ({
    sessionId: `s${i}`,
    startedAt: new Date(T0 + i * 5 * DAY).toISOString(),
    sets: [0, 1, 2].map(() => (rpe === undefined ? { weightKg, reps } : { weightKg, reps, rpe })),
    ...extra,
  }));
const ctx = (list: S[], more: Partial<ProgressionContext> = {}): ProgressionContext => ({
  lastSessions: history(list),
  range: { min: 8, max: 12 },
  targetRpe: 8,
  equipment: 'barbell',
  incrementKg: 2.5,
  now: T0 + list.length * 5 * DAY,
  ...more,
});
const plateauOf = (list: S[]) =>
  detectPlateau(
    history(list).map((s) => ({
      startedAt: s.startedAt,
      lightened: s.lightened,
      entries: [
        {
          exerciseId: 'x',
          sets: s.sets.map((x) => ({ weightKg: x.weightKg, reps: x.reps, rpe: x.rpe ?? 0 })),
        },
      ],
    })),
    'x',
    { now: T0 + list.length * 5 * DAY },
  );

describe('défauts corrigés', () => {
  it('1. même charge de plus en plus facile : c’est un progrès, pas une stagnation', () => {
    const list: S[] = [
      [80, 10, 9.5],
      [80, 10, 9],
      [80, 10, 8],
      [80, 10, 7.5],
      [80, 10, 7],
    ];
    expect(plateauOf(list)).toBeNull();
    const d = decideExercise(ctx(list));
    expect(d.verdict).toBe('monter');
    expect(d.plateau).toBeNull();
  });

  it('2. fourchette remplie quatre fois : on monte, sans parler de semaine plus légère', () => {
    const d = decideExercise(
      ctx([
        [80, 12, 9],
        [80, 12, 9],
        [80, 12, 9],
        [80, 12, 9],
      ]),
    );
    expect(d.verdict).toBe('monter');
    expect(d.plan.weightKg).toBe(82.5);
    expect(d.plateau).toBeNull();
  });

  it('3. les séances allégées ne comptent pas comme stagnation', () => {
    const light = { lightened: true };
    const list: S[] = [
      [80, 10, 8],
      [72.5, 10, 6, light],
      [72.5, 10, 6, light],
      [72.5, 10, 6, light],
      [80, 10, 8],
    ];
    expect(plateauOf(list)).toBeNull();
  });

  it('4. séance ratée à 75 kg, modèle à 80 : on garde 75, on ne monte pas', () => {
    const plan = planNextLoad(
      ctx(
        [
          [75, 9, 8],
          [75, 6, 9.5],
        ],
        { plannedWeightKg: 80 },
      ),
    );
    expect(plan.weightKg).toBe(75);
    expect(plan.details.join(' ')).toContain('Ton modèle vise 80 kg');
  });

  it('5. effort plus noté : même charge et mêmes reps ne deviennent pas une baisse', () => {
    const noted = decideExercise(
      ctx([
        [80, 10, 9],
        [80, 10, 9],
        [80, 10],
      ]),
    );
    expect(noted.verdict).not.toBe('alleger');
    expect(noted.plan.weightKg).toBeGreaterThanOrEqual(80);
  });
});

describe('une seule décision', () => {
  const tired: S[] = [
    [80, 9, 9],
    [80, 9, 9],
    [80, 9, 9],
    [80, 9, 9],
  ];

  it('stagnation fatiguée : une séance plus légère, sans alerte en plus', () => {
    const d = decideExercise(ctx(tired));
    expect(d.verdict).toBe('alleger');
    expect(d.plan.weightKg).toBeLessThan(80);
    expect(d.plan.weightKg).toBeGreaterThanOrEqual(64);
    expect(d.plateau).toBeNull();
  });

  it('séance légère réussie : retour direct à la charge d’avant', () => {
    const light = decideExercise(ctx(tired)).plan;
    const d = decideExercise(ctx([...tired, [light.weightKg, light.reps, 7]]));
    expect(d.verdict).toBe('monter');
    expect(d.plan.weightKg).toBe(80);
  });

  it('retour après allègement : jamais au-dessus de la charge max disponible', () => {
    const light = decideExercise(ctx(tired)).plan;
    const d = decideExercise(ctx([...tired, [light.weightKg, light.reps, 7]], { maxKg: 75 }));
    expect(d.plan.weightKg).toBeLessThanOrEqual(75);
  });

  it('toujours bloqué après avoir allégé : on change un levier, on n’allège pas deux fois', () => {
    const light = decideExercise(ctx(tired)).plan;
    const d = decideExercise(
      ctx([...tired, [light.weightKg, light.reps, 7], [80, 9, 9], [80, 9, 9]]),
    );
    expect(d.verdict).toBe('changer');
    expect(d.plateau).not.toBeNull();
    expect(d.plan.weightKg).toBe(80);
  });

  it('stagnation sans fatigue : des pistes, la charge reste', () => {
    const d = decideExercise(
      ctx([
        [80, 9, 8],
        [80, 9, 8],
        [80, 9, 8],
        [80, 9, 8],
      ]),
    );
    expect(d.verdict).toBe('changer');
    expect(d.plan.weightKg).toBe(80);
  });

  it('va toujours à l’échec : un effort de 10 n’est pas pris pour de la fatigue', () => {
    const d = decideExercise(
      ctx([
        [80, 9, 10],
        [80, 9, 10],
        [80, 9, 10],
        [80, 9, 10],
      ]),
    );
    expect(d.verdict).toBe('changer');
  });

  it('reps en recul deux séances de suite : on allège, même en allant toujours à l’échec', () => {
    const down: S[] = [
      [80, 11, 10],
      [80, 11, 10],
      [80, 9, 10],
      [80, 8, 10],
    ];
    const d = decideExercise(ctx(down));
    expect(d.verdict).toBe('alleger');
    expect(d.plan.details.join(' ')).toContain('Tes reps reculent');
    // Une seule séance en recul ne suffit pas.
    expect(decideExercise(ctx([...down.slice(0, 3), [80, 10, 10]])).verdict).not.toBe('alleger');
  });

  it('après six semaines d’arrêt : pas de stagnation par rapport à la force d’avant', () => {
    const before = history([
      [80, 12, 8],
      [80, 12, 8],
      [80, 12, 8],
    ]);
    const after = history([
      [80, 8, 8],
      [80, 8, 8],
    ]).map((s) => ({
      ...s,
      startedAt: new Date(Date.parse(s.startedAt) + 52 * DAY).toISOString(),
    }));
    const d = decideExercise({
      ...ctx([]),
      lastSessions: [...before, ...after],
      now: T0 + 60 * DAY,
    });
    expect(d.plateau).toBeNull();
  });

  it('retour à la charge habituelle raté deux fois : on allège, ce n’est pas « plus lourd exprès »', () => {
    const d = decideExercise(
      ctx([
        [70, 11, 8],
        [70, 10, 9],
        [62.5, 8, 7],
        [70, 7, 10],
        [70, 6, 10],
      ]),
    );
    expect(d.verdict).toBe('alleger');
    expect(d.plan.weightKg).toBeLessThan(70);
  });

  it('remonte rep par rep après une baisse : pas de stagnation annoncée', () => {
    const d = decideExercise(
      ctx([
        [72.5, 9, 9],
        [72.5, 7, 9],
        [65, 8, 9],
        [65, 9, 9],
        [65, 10, 9],
        [65, 11, 9],
      ]),
    );
    expect(d.verdict).toBe('monter');
    expect(d.plateau).toBeNull();
  });

  it('alerte masquée : ni alerte, ni allègement qui en découle', () => {
    const d = decideExercise(ctx(tired), { plateauMuted: true });
    expect(d.plateau).toBeNull();
    expect(d.verdict).not.toBe('alleger');
    expect(d.plan.weightKg).toBe(80);
  });

  it('une mauvaise séance ne change pas la charge ; deux d’affilée, si', () => {
    const one = decideExercise(
      ctx([
        [80, 10, 8],
        [80, 6, 9.5],
      ]),
    );
    expect(one.plan.weightKg).toBe(80);
    const two = decideExercise(
      ctx([
        [80, 10, 8],
        [80, 6, 9.5],
        [80, 6, 9.5],
      ]),
    );
    expect(two.verdict).toBe('alleger');
    expect(two.plan.weightKg).toBeLessThan(80);
  });

  it('chaque décision dit ce qui la ferait changer', () => {
    for (const list of [[], tired, [[80, 12, 8] as S]])
      expect(decideExercise(ctx(list)).until.length).toBeGreaterThan(20);
  });
});

// ─── Mois de séances simulés ─────────────────────────────────────────────────

function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Profile {
  /** 1RM réel de départ et gain par semaine (fraction). */
  max: number;
  gain: number;
  /** Variation d'un jour à l'autre (écart type, fraction). */
  noise: number;
  /** Jours entre deux séances. */
  gap: (i: number) => number;
  /** Forme du moment (1 = normal). */
  form?: (i: number) => number;
  rpeNoted?: (i: number) => boolean;
  /** Répétitions gardées en réserve au plus dur (0 : va à l'échec). */
  reserve?: number;
  sessions: number;
}

interface Step {
  d: ExerciseDecision;
  prevKg: number | null;
  prevReps: number | null;
  kg: number;
  reps: number;
  /** Charge juste pour 8 reps avec 2 en réserve, ce jour-là, sans le hasard. */
  ideal: number;
}

/** Suit la décision à la lettre ; s'arrête à 1 rep de l'échec, au plus 12 reps. */
function simulate(p: Profile, seed: number): Step[] {
  const rand = rng(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
  const past: ProgressionSessionInput[] = [];
  const steps: Step[] = [];
  let ms = T0;
  let max = p.max;
  for (let i = 0; i < p.sessions; i++) {
    const gap = p.gap(i);
    ms += gap * DAY;
    // Au-delà de deux semaines d'arrêt, on perd au lieu de gagner.
    max *= gap > 14 ? 1 - Math.min(0.12, (gap - 14) * 0.004) : 1 + (p.gain * gap) / 7;
    const base = max * (p.form?.(i) ?? 1);
    const today = base * (1 + gauss() * p.noise);
    const d = decideExercise({
      lastSessions: past,
      range: { min: 8, max: 12 },
      targetRpe: 8,
      equipment: 'barbell',
      incrementKg: 2.5,
      now: ms,
    });
    const last = past.at(-1)?.sets[0];
    const kg = d.verdict === 'demarrer' ? Math.round((p.max * 0.65) / 2.5) * 2.5 : d.plan.weightKg;
    let able = 0;
    while (able < 20 && kg <= today * percentOf1RM(able + 1, 10)) able++;
    const goal = d.verdict === 'demarrer' ? 8 : d.plan.reps;
    const reps = Math.max(1, Math.min(goal, able - (p.reserve ?? 1)));
    const rpe = Math.max(6, Math.min(10, 10 - (able - reps)));
    steps.push({
      d,
      prevKg: last?.weightKg ?? null,
      prevReps: last?.reps ?? null,
      kg,
      reps,
      ideal: base * percentOf1RM(8, 8),
    });
    const set = p.rpeNoted?.(i) === false ? { weightKg: kg, reps } : { weightKg: kg, reps, rpe };
    past.push({
      sessionId: `s${i}`,
      startedAt: new Date(ms).toISOString(),
      sets: [set, { ...set }, { ...set }],
    });
  }
  return steps;
}

const PROFILES: Record<string, Profile> = {
  débutant: { max: 60, gain: 0.012, noise: 0.02, gap: () => 4, sessions: 45 },
  confirmé: { max: 130, gain: 0.0015, noise: 0.02, gap: () => 4, sessions: 45 },
  irrégulier: {
    max: 90,
    gain: 0.004,
    noise: 0.05,
    gap: (i) => [3, 8, 5, 12, 4, 9][i % 6]!,
    rpeNoted: (i) => i % 3 !== 0,
    sessions: 40,
  },
  fatigué: {
    max: 100,
    gain: 0.002,
    noise: 0.02,
    gap: () => 4,
    form: (i) => (i >= 15 && i < 25 ? 0.92 : 1),
    sessions: 45,
  },
  plafonné: { max: 100, gain: 0, noise: 0.015, gap: () => 4, sessions: 45 },
  surmené: {
    max: 100,
    gain: 0.001,
    noise: 0.015,
    gap: () => 4,
    form: (i) => (i < 15 ? 1 : Math.max(0.8, 1 - (i - 14) * 0.02)),
    sessions: 32,
  },
  'surmené, va à l’échec': {
    max: 100,
    gain: 0.001,
    noise: 0.015,
    reserve: 0,
    gap: () => 4,
    form: (i) => (i < 15 ? 1 : Math.max(0.8, 1 - (i - 14) * 0.02)),
    sessions: 32,
  },
  'retour de pause': {
    max: 100,
    gain: 0.004,
    noise: 0.02,
    gap: (i) => (i === 18 ? 42 : 4),
    sessions: 40,
  },
};
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const med = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1]!;

describe.each(Object.entries(PROFILES))('mois simulés : %s', (name, p) => {
  const runs = SEEDS.map((s) => simulate(p, s));

  it('jamais deux avis contraires, jamais de saut déraisonnable', () => {
    for (const run of runs)
      for (const { d, prevKg, prevReps } of run) {
        if (d.verdict !== 'changer') expect(d.plateau).toBeNull();
        if (d.verdict === 'demarrer') continue;
        if (d.verdict === 'garder' || d.verdict === 'changer')
          expect(d.plan.action).not.toBe('deload');
        if (d.verdict === 'alleger' || d.verdict === 'reprendre')
          expect(d.plan.weightKg).toBeLessThanOrEqual(prevKg!);
        if (d.verdict === 'monter') expect(d.plan.weightKg).toBeGreaterThanOrEqual(prevKg!);
        expect(d.plan.weightKg).toBeGreaterThan(prevKg! * 0.7);
        // Pas de montée juste après une séance sous la fourchette.
        if (prevReps! < 8) expect(d.plan.weightKg).toBeLessThanOrEqual(prevKg!);
      }
  });

  it('deux séances ratées sans progrès à la même charge : jamais une troisième', () => {
    for (const run of runs)
      for (let i = 2; i < run.length; i++) {
        const [a, b, c] = [run[i - 2]!, run[i - 1]!, run[i]!];
        if (a.kg !== b.kg || a.reps >= 8 || b.reps >= 8 || b.reps > a.reps) continue;
        expect(c.d.plan.weightKg).toBeLessThan(b.kg);
      }
  });

  it('la charge suit la vraie force', () => {
    const ratio = med(runs.flatMap((r) => r.slice(-8).map((s) => s.kg / s.ideal)));
    const missed = runs.flatMap((r) => r.slice(5)).filter((s) => s.reps < 8).length;
    const share = missed / runs.reduce((n, r) => n + r.length - 5, 0);
    const deloads = med(runs.map((r) => r.filter((s) => s.d.verdict === 'alleger').length));
    if (process.env.SIM) {
      const v: Record<string, number> = {};
      for (const x of runs.flat()) v[x.d.verdict] = (v[x.d.verdict] ?? 0) + 1 / runs.length;
      console.log(name, JSON.stringify({ ratio, share, deloads, v }));
      console.log(runs[0]!.map((x) => `${x.kg}x${x.reps}${x.d.verdict[0]}`).join(' '));
    }
    expect(ratio).toBeGreaterThan(0.88);
    expect(ratio).toBeLessThan(1.08);
    expect(share).toBeLessThan(0.2);
  });
});
