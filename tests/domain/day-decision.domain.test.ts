/**
 * Coach du jour (v9.99.6) : une seule décision par jour, et des mois d'entraînement simulés
 * sur une semaine complète (plusieurs séances, plusieurs exercices). Les deux profils sont
 * inventés ; leurs habitudes (fréquence, matériel, effort noté, séries dégressives) sont
 * celles qu'on rencontre chez de vrais utilisateurs.
 */
import { describe, expect, it } from 'vitest';
import {
  DELOAD_RULES,
  adaptPlan,
  adaptSetCount,
  dayPlanSummary,
  decideDay,
  decideExercise,
  deloadState,
  fatigueSigns,
  percentOf1RM,
  trainingDaysInARow,
  type DayInput,
  type DeloadState,
  type ProgressionSessionInput,
} from '@kinetic/core';

const DAY = 86_400_000;
const NOW = new Date('2026-12-16T17:00:00');
const daysAgo = (...l: number[]) =>
  l.map((n) => ({ startedAt: new Date(NOW.getTime() - n * DAY).toISOString() }));
const CALM: DeloadState = {
  active: false,
  daysLeft: 0,
  offer: false,
  weeks: 4,
  left: 6,
  fatigue: null,
};
const day = (more: Partial<DayInput> = {}) =>
  decideDay({
    now: NOW,
    sessions: daysAgo(2, 4),
    deload: CALM,
    coach: null,
    exercises: ['monter', 'monter', 'garder'],
    ...more,
  });
const tired = {
  niveau: 'adaptation',
  titre: 'Plusieurs signaux vont dans le même sens',
  options: [
    { choix: 'normal' as const, libelle: 'Séance normale' },
    { choix: 'moins_une_serie' as const, libelle: 'Une série de moins' },
  ],
};

describe('decideDay : une seule décision, dans un ordre fixe', () => {
  it('séance normale : annonce ce que fait chaque exercice', () => {
    expect(day()).toMatchObject({ verdict: 'normale', choix: 'normal', conseil: false });
    expect(day().texte).toBe(
      'Au programme : 2\u00a0exercices en progression, 1\u00a0à consolider.',
    );
    expect(dayPlanSummary(['alleger', 'alleger', 'demarrer'])).toBe(
      '2\u00a0plus légers, 1\u00a0à découvrir',
    );
  });
  it('signaux convergents : allégée, avec l’adaptation du coach', () => {
    expect(day({ coach: tired })).toMatchObject({
      verdict: 'allegee',
      choix: 'moins_une_serie',
      conseil: true,
      semaine: false,
      texte: 'Plusieurs signaux vont dans le même sens. Aujourd’hui : une série de moins.',
    });
    expect(day({ coach: { ...tired, niveau: 'piste' } }).verdict).toBe('normale');
  });
  it('forme basse et rien que des exercices jamais faits : pas de « même charge »', () => {
    const coach = {
      niveau: 'adaptation',
      titre: 'Tu as indiqué une forme basse',
      options: [{ choix: 'garder' as const, libelle: 'Même charge' }],
    };
    expect(day({ coach, exercises: ['demarrer', 'demarrer'] }).texte).toBe(
      'Tu as indiqué une forme basse. Aujourd’hui : des charges légères, le temps de trouver tes repères.',
    );
    // Un exercice déjà fait suffit pour garder sa charge ; séance inconnue : inchangé.
    for (const exercises of [['demarrer', 'monter'] as const, []])
      expect(day({ coach, exercises }).texte).toMatch(/Aujourd’hui : même charge\.$/);
  });
  it('cinq jours d’affilée : repos ; quatre : non', () => {
    expect(trainingDaysInARow(daysAgo(1, 2, 3, 5), NOW)).toBe(3);
    expect(day({ sessions: daysAgo(1, 2, 3, 4) }).verdict).toBe('normale');
    const d = day({ sessions: daysAgo(1, 2, 3, 4, 5), coach: tired });
    expect(d).toMatchObject({ verdict: 'repos', conseil: true });
    expect(d.texte).toMatch(/^5 jours/);
  });
  it('la moitié des exercices reculent : la semaine allégée, pas une seule séance', () => {
    const deload = { ...CALM, offer: true, weeks: 7, fatigue: { down: 6, total: 9 } };
    expect(day({ deload })).toMatchObject({ verdict: 'allegee', semaine: true, conseil: true });
    // Simple précaution (aucun recul) : la séance reste normale.
    expect(day({ deload: { ...deload, fatigue: null } }).verdict).toBe('normale');
  });
  it('semaine allégée en cours avant tout conseil ; séance faite avant tout', () => {
    const deload = { ...CALM, active: true, daysLeft: 1 };
    expect(day({ deload, sessions: daysAgo(1, 2, 3, 4, 5) })).toMatchObject({
      verdict: 'allegee',
      choix: 'moins_de_series',
      conseil: false,
    });
    expect(day({ deload, sessions: daysAgo(0, 1), coach: tired }).verdict).toBe('faite');
  });
});

// ─── Des mois de séances ─────────────────────────────────────────────────────

function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Lift {
  max: number;
  step: number;
  cap?: number;
}
interface Life {
  /** Exercices de chaque séance de la rotation. */
  split: Lift[][];
  /** Jours entre deux séances (tourne en boucle). */
  gaps: number[];
  range: { min: number; max: number };
  /** Reps gardées en réserve (0 : va toujours à l'échec). */
  reserve: number;
  /** Séries suivantes plus légères quand ça baisse. */
  backoff: boolean;
  gainPerWeek: number;
  /** Écart d'un jour à l'autre, commun à toute la séance, puis propre à l'exercice. */
  dayNoise: number;
  liftNoise: number;
}

const lift = (max: number, step = 2.5, cap?: number): Lift => ({ max, step, ...(cap && { cap }) });
const LIVES: Record<string, Life> = {
  // Haltères et barre à la maison, reps longues, charge max limitée, une rep en réserve.
  'à la maison': {
    split: [
      [lift(90, 2, 64), lift(70), lift(22, 1), lift(24, 1), lift(85)],
      [lift(95), lift(85), lift(30, 1), lift(30, 1), lift(20, 1)],
      [lift(110, 2.5, 80), lift(70, 5), lift(60, 2, 40), lift(100)],
      [lift(90), lift(60, 2), lift(22, 1), lift(30, 1)],
    ],
    gaps: [1, 1, 1, 2, 2],
    range: { min: 12, max: 16 },
    reserve: 1,
    backoff: false,
    gainPerWeek: 0.006,
    dayNoise: 0.02,
    liftNoise: 0.02,
  },
  // Salle, machines et poulies, toujours à l'échec, charge qui descend à chaque série.
  'en salle, à l’échec': {
    split: [
      [lift(210), lift(90, 5), lift(105), lift(72), lift(85)],
      [lift(65), lift(120), lift(45), lift(22, 1), lift(45)],
      [lift(35, 1), lift(16), lift(64), lift(22, 1), lift(39)],
      [lift(72), lift(80), lift(60), lift(45), lift(20, 1)],
    ],
    gaps: [1, 1, 1, 1, 2, 1],
    range: { min: 10, max: 14 },
    reserve: 0,
    backoff: true,
    gainPerWeek: 0.005,
    dayNoise: 0.02,
    liftNoise: 0.025,
  },
};

interface Outcome {
  /** Semaine (0…) de la première proposition, null si jamais. */
  offer: number | null;
  reason: string | null;
  light: number;
  /** Force finale / force de départ, tous exercices. */
  progress: number;
  /** Charge portée / charge juste, 8 dernières séances. */
  fit: number;
}

/**
 * La personne suit le coach à la lettre. `tiredFrom` : semaine où une fatigue de fond
 * s'installe (−2 % par semaine) et ne part qu'avec une semaine allégée.
 */
function live(p: Life, seed: number, weeks: number, tiredFrom = Infinity): Outcome {
  const rand = rng(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
  const lifts = p.split.map((s) =>
    s.map((l) => ({ ...l, now: l.max, past: [] as ProgressionSessionInput[] })),
  );
  const done: Array<{ startedAt: string; endedAt: string; lightened: boolean }> = [];
  const out: Outcome = { offer: null, reason: null, light: 0, progress: 0, fit: 0 };
  const fits: number[] = [];
  let stored: { startedAt?: string } = {};
  let tiredness = 0;
  let resetAt = tiredFrom;
  const start = Date.parse('2026-06-01T17:00:00Z');
  let t = start;
  for (let i = 0; t < start + weeks * 7 * DAY; i++) {
    const gap = p.gaps[i % p.gaps.length]!;
    t += gap * DAY;
    const week = (t - start) / (7 * DAY);
    const signs = fatigueSigns(
      lifts.flat().map((l) => l.past),
      t,
    );
    let d = deloadState({ sessions: done, stored, now: t, signs });
    if (d.offer) {
      out.offer ??= Math.floor(week);
      out.reason ??= d.fatigue ? 'fatigue' : 'précaution';
      stored = { startedAt: new Date(t).toISOString() };
      d = deloadState({ sessions: done, stored, now: t, signs });
    }
    if (week >= resetAt) tiredness = Math.min(0.12, (week - resetAt) * 0.02);
    if (d.active) {
      out.light++;
      if (d.daysLeft <= 2) {
        tiredness = 0;
        if (resetAt < Infinity) resetAt = week + 8;
      }
    }
    const form = (1 - tiredness) * (1 + gauss() * p.dayNoise);
    const startedAt = new Date(t).toISOString();
    for (const l of lifts[i % lifts.length]!) {
      l.now *= 1 + (p.gainPerWeek * gap * lifts.length) / 7;
      const today = l.now * form * (1 + gauss() * p.liftNoise);
      const dec = decideExercise({
        lastSessions: l.past,
        range: p.range,
        targetRpe: 8,
        incrementKg: l.step,
        equipment: 'dumbbell',
        maxKg: l.cap,
        now: t,
      });
      const plan = d.active
        ? adaptPlan(dec.plan, 'moins_de_series', { incrementKg: l.step })
        : dec.plan;
      let kg = plan.weightKg || Math.round((l.max * 0.6) / l.step) * l.step;
      const goal = plan.action === 'first' ? p.range.min : plan.reps;
      const count = d.active ? adaptSetCount(3, 'moins_de_series') : 3;
      const sets = Array.from({ length: count }, (_, n) => n).map((n) => {
        const able = (() => {
          let r = 0;
          while (r < 30 && kg <= today * (1 - n * 0.03) * percentOf1RM(r + 1, 10)) r++;
          return r;
        })();
        const reps = Math.max(1, p.reserve === 0 && !d.active ? able : Math.min(goal, able - 1));
        const set = { weightKg: kg, reps, rpe: Math.max(6, Math.min(10, 10 - (able - reps))) };
        if (p.backoff && reps < p.range.min + 1 && n < 2) kg = Math.max(l.step, kg - 2 * l.step);
        return set;
      });
      if (!d.active && l.past.length > 4 && !(l.cap && kg >= l.cap))
        fits.push(sets[0]!.weightKg / (l.now * (1 - tiredness) * percentOf1RM(p.range.min, 9)));
      l.past.push({ sessionId: `s${i}`, startedAt, lightened: d.active, sets });
    }
    done.push({ startedAt, endedAt: startedAt, lightened: d.active });
  }
  out.progress = lifts.flat().reduce((n, l) => n + l.now / l.max, 0) / lifts.flat().length;
  out.fit = med(fits);
  return out;
}

const med = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1]!;
const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);

describe.each(Object.entries(LIVES))('six mois simulés, %s', (name, p) => {
  const calm = SEEDS.map((s) => live(p, s, 26));
  const worn = SEEDS.map((s) => live(p, s, 26, 6));
  if (process.env.SIM) {
    const show = (l: Outcome[]) =>
      JSON.stringify({
        offer: l.map((x) => `${x.offer}${x.reason?.[0]}`).join(' '),
        fit: med(l.map((x) => x.fit)),
        light: med(l.map((x) => x.light)),
      });
    console.log(name, '\n calme', show(calm), '\n fatigue', show(worn));
  }
  it('sans fatigue : pas de semaine allégée avant 10 semaines, sauf rare hasard', () => {
    const early = calm.filter((x) => x.reason === 'fatigue').length;
    expect(early / calm.length).toBeLessThanOrEqual(0.1);
  });
  it('fatigue installée à la 6e semaine : vue avant le calendrier', () => {
    const seen = worn.filter((x) => x.reason === 'fatigue' && x.offer! >= 6);
    expect(seen.length / worn.length).toBeGreaterThanOrEqual(0.8);
    expect(med(seen.map((x) => x.offer!))).toBeLessThanOrEqual(DELOAD_RULES.withoutSignsWeeks);
  });
  it('les charges restent à la portée de la personne', () => {
    for (const runs of [calm, worn]) {
      expect(med(runs.map((x) => x.fit))).toBeGreaterThan(0.85);
      expect(med(runs.map((x) => x.fit))).toBeLessThan(1.1);
    }
  });
});

describe('fatigueSigns : recul de l’ensemble des charges', () => {
  const past = (l: Array<[kg: number, reps: number, rpe?: number]>, lightLast = false) =>
    l.map(([weightKg, reps, rpe], i) => ({
      startedAt: new Date(NOW.getTime() - (l.length - i) * 4 * DAY).toISOString(),
      lightened: lightLast && i === l.length - 1,
      sets: [rpe === undefined ? { weightKg, reps } : { weightKg, reps, rpe }],
    }));
  const down = past([
    [80, 10, 8],
    [80, 10, 8],
    [80, 8, 9],
    [80, 8, 9],
  ]);
  const flat = past([
    [80, 10, 8],
    [80, 10, 8],
    [80, 10, 8],
    [80, 10, 8],
  ]);
  it('compte les exercices en recul, ignore ceux sans assez de séances', () => {
    const s = fatigueSigns([down, down, flat, past([[80, 10, 8]])], NOW.getTime());
    expect(s).toMatchObject({ total: 3, down: 2 });
    expect(s.drift).toBeLessThan(-0.03);
  });
  it('charge plus légère sans RPE ou séance allégée : on n’en conclut rien', () => {
    const lighter = past([
      [80, 10],
      [80, 10],
      [70, 10],
      [70, 10],
    ]);
    expect(fatigueSigns([lighter], NOW.getTime()).total).toBe(0);
    expect(
      fatigueSigns(
        [
          past(
            [
              [80, 10, 8],
              [80, 10, 8],
              [80, 10, 8],
              [60, 8, 6],
            ],
            true,
          ),
        ],
        NOW.getTime(),
      ).total,
    ).toBe(0);
  });
});
