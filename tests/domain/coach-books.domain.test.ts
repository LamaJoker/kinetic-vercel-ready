/**
 * Réglages du coach repris des ouvrages (v10.1.0) : effort et repos selon le type d'exercice,
 * hausse du volume par paliers, semaine allégée en séries, bases vérifiées avant une piste.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MAX_SESSION_SETS,
  adaptPlan,
  adaptSetCount,
  buildMuscleMap,
  decideExercise,
  exerciseKind,
  planNextLoad,
  recentSleepHours,
  refineSuggestions,
  regionRhythm,
  repRangeFor,
  restSecondsFor,
  reviewActions,
  targetRpeFor,
  volumeStep,
  weeklyVolumeReport,
  type KindInput,
  type PlateauSuggestion,
  type ProgressionContext,
  type ProgressionSessionInput,
} from '@kinetic/core';

const DAY = 86_400_000;
const NOW = new Date('2026-12-20T18:00:00');
const at = (daysAgo: number) => new Date(NOW.getTime() - daysAgo * DAY).toISOString();

describe('exerciseKind : catalogue et exercices perso', () => {
  const file = new URL('../../apps/web/public/exercises.v1.json', import.meta.url);
  const raw = JSON.parse(readFileSync(file, 'utf8')) as { exercises?: KindInput[] } | KindInput[];
  const kinds = new Map(
    (Array.isArray(raw) ? raw : (raw.exercises ?? [])).map((e) => [e.id, exerciseKind(e)]),
  );
  it.each([
    ['lourd', ['sq', 'fsq', 'box_sq', 'dl', 'rdl', 'sumo', 'goodmorning', 'powerclean', 'trap_dl']],
    ['compose', ['bp', 'ibp', 'ohp', 'dbbp', 'dip', 'pushup', 'lunges', 'legpress', 'hacksquat']],
    ['compose', ['gobsquat', 'bss', 'pistol', 'hipthrust', 'cgbp']],
    ['guide', ['row', 'lat', 'cableRow', 'pullup', 'sarow', 'chest_mach', 'machohp', 'chestRow']],
    ['isolation', ['curl', 'latraise', 'fly', 'pecdeck', 'triext', 'skull', 'legext', 'legcurl']],
    ['isolation', ['calfraise', 'seatedcalf', 'facepull', 'rearraise', 'shrug', 'crunch', 'plank']],
    ['isolation', ['db_fly', 'lowfly', 'pullover', 'kickback', 'cable_glute', 'back_ext']],
  ] as const)('%s : %j', (kind, ids) => {
    for (const id of ids) expect([id, kinds.get(id)]).toEqual([id, kind]);
  });
  it('noms français, avec accents', () => {
    const k = (name: string, equipment: string, ...muscles: string[]) =>
      exerciseKind({ id: 'custom-x', name, equipment, muscles });
    expect(k('Soulevé de terre jambes tendues', 'barbell', 'hamstrings')).toBe('lourd');
    expect(k('Écarté à la poulie', 'cable', 'chest')).toBe('isolation');
    expect(k('Développé machine pronation', 'machine', 'chest')).toBe('guide');
    expect(k('Presse à cuisses horizontale', 'machine', 'quads', 'glutes')).toBe('compose');
    expect(k('Élévations latérales', 'dumbbell', 'shoulders')).toBe('isolation');
  });
  it('exercice inconnu : la cible habituelle', () => {
    expect(exerciseKind({})).toBe('compose');
    expect(targetRpeFor(null, 'compose', 'hypertrophie', 8)).toBe(8);
  });
});

describe('effort, reps et repos', () => {
  it('le 8 écrit d’office suit le type ; toute RPE réglée est respectée', () => {
    const rpe = (t: { rpe: number; rpeChosen?: boolean } | null, k: 'lourd' | 'isolation') =>
      targetRpeFor(t, k, 'hypertrophie', 8);
    expect([rpe({ rpe: 8 }, 'lourd'), rpe({ rpe: 8 }, 'isolation')]).toEqual([7.5, 9]);
    expect(rpe({ rpe: 8, rpeChosen: true }, 'isolation')).toBe(8);
    expect(rpe({ rpe: 9.5 }, 'lourd')).toBe(9.5);
    expect(targetRpeFor({ rpe: 8 }, 'isolation', 'force', 8.5)).toBe(8);
    expect(targetRpeFor(null, 'isolation', 'endurance', 7)).toBe(7);
  });
  it('fourchette : celle du modèle d’abord, sinon celle du type', () => {
    expect(repRangeFor(10, 'hypertrophie', 'isolation')).toEqual({ min: 10, max: 14 });
    expect(repRangeFor(undefined, 'hypertrophie', 'isolation')).toEqual({ min: 10, max: 15 });
    expect(repRangeFor(undefined, 'hypertrophie', 'lourd')).toEqual({ min: 6, max: 10 });
    expect(repRangeFor(undefined, 'force', 'isolation')).toEqual({ min: 3, max: 6 });
  });
  it('repos : 2 min ou plus en polyarticulaire, 60 à 90 s en isolation (2 min à l’échec)', () => {
    for (const k of ['lourd', 'compose', 'guide'] as const)
      for (const rpe of [6, 7, 8, 9, 10])
        expect(restSecondsFor(rpe, k)).toBeGreaterThanOrEqual(120);
    expect([6, 8, 9, 10].map((r) => restSecondsFor(r, 'isolation'))).toEqual([60, 90, 90, 120]);
  });
});

const past = (rpe: number, n = 3, sets = 3): ProgressionSessionInput[] =>
  Array.from({ length: n }, (_, i) => ({
    sessionId: `s${i}`,
    startedAt: at((n - i) * 4),
    sets: Array.from({ length: sets }, () => ({ weightKg: 80, reps: 9 + i, rpe })),
  }));
const ctx = (more: Partial<ProgressionContext>): ProgressionContext => ({
  lastSessions: past(10),
  range: { min: 8, max: 12 },
  targetRpe: 8,
  equipment: 'barbell',
  now: NOW.getTime(),
  ...more,
});

describe('échec à chaque séance : prévenir sans attendre la stagnation', () => {
  it('la marge conseillée dépend du type', () => {
    expect(planNextLoad(ctx({ kind: 'lourd' })).reserve).toMatch(/Garde 2 reps en réserve/);
    expect(planNextLoad(ctx({ kind: 'compose' })).reserve).toMatch(/1 à 2 reps en réserve/);
    expect(planNextLoad(ctx({ kind: 'isolation' })).reserve).toMatch(/pour la dernière série\.$/);
  });
  it('effort normal : rien de plus ; la charge proposée ne change pas', () => {
    expect(planNextLoad(ctx({ kind: 'lourd', lastSessions: past(8) })).reserve).toBeUndefined();
    const a = planNextLoad(ctx({ kind: 'lourd' }));
    const b = planNextLoad(ctx({}));
    expect([a.weightKg, a.reps, a.action]).toEqual([b.weightKg, b.reps, b.action]);
  });
});

describe('semaine allégée : la charge reste, les séries baissent', () => {
  it('30 à 50 % de séries en moins, jamais zéro', () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => adaptSetCount(n, 'moins_de_series'))).toEqual([
      1, 1, 2, 2, 3, 4,
    ]);
  });
  it('aucune hausse, aucune baisse de charge', () => {
    const plan = planNextLoad(
      ctx({
        lastSessions: past(8).map((s) => ({ ...s, sets: s.sets.map((x) => ({ ...x, reps: 12 })) })),
      }),
    );
    expect(plan.weightKg).toBeGreaterThan(80);
    expect(adaptPlan(plan, 'moins_de_series', { incrementKg: 2.5 }).weightKg).toBe(80);
  });
});

describe('volume : par paliers', () => {
  const musclesOf = (id: string) => (id === 'row' ? ['back'] : ['chest', 'triceps']);
  const session = (d: number, ...e: Array<[string, number]>) => ({
    startedAt: at(d),
    entries: e.map(([exerciseId, n]) => ({
      exerciseId,
      sets: Array.from({ length: n }, () => ({ weightKg: 50, reps: 10 })),
    })),
  });
  it('20 % de plus au maximum, deux séries au moins', () => {
    expect([0, 5, 10, 15, 20].map(volumeStep)).toEqual([2, 2, 2, 3, 4]);
  });
  it('fréquence et séance la plus chargée, demi-séries comprises', () => {
    const r = regionRhythm({
      sessions: [
        session(2, ['bp', 4], ['row', 12]),
        session(9, ['bp', 6]),
        session(40, ['bp', 20]),
      ],
      musclesOf,
      days: 14,
      now: NOW,
    });
    expect(r.get('chest')).toEqual({ perWeek: 1, maxSession: 6 });
    expect(r.get('triceps')).toEqual({ perWeek: 1, maxSession: 3 });
    expect(r.get('lats')).toEqual({ perWeek: 0.5, maxSession: 12 });
  });
  it(`séance à plus de ${MAX_SESSION_SETS} séries : répartir ; sans détail, avis inchangé`, () => {
    const sessions = [session(2, ['row', 12]), session(6, ['row', 12])];
    const map = buildMuscleMap({ sessions, musclesOf, days: 14, now: NOW });
    const rhythm = regionRhythm({ sessions, musclesOf, days: 14, now: NOW });
    const back = (r?: typeof rhythm) =>
      weeklyVolumeReport(map, null, r).rows.find((x) => x.key === 'back')!.advice;
    expect(back(rhythm)).toMatch(/^Une séance monte à 12 séries/);
    expect(back()).toBe('Dans la plage visée.');
  });
  it('+1 série : jamais dans une séance déjà pleine pour ce muscle', () => {
    const of = (sets: number) =>
      reviewActions({
        review: {
          stalled: [],
          muscles: [{ key: 'back', label: 'Dos', verdict: 'ajouter', text: '' }] as never,
        },
        templates: [
          {
            id: 'a',
            exercises: [
              { exerciseId: 'row', sets: 5 },
              { exerciseId: 'lat', sets },
            ],
          },
          { id: 'b', exercises: [{ exerciseId: 'row', sets: 3 }] },
        ],
        exerciseMuscles: { row: ['back'], lat: ['back'] },
        variantOf: () => null,
        now: NOW.getTime(),
      }).map((x) => x.templateId);
    expect(of(4)).toEqual(['a']);
    expect(of(5)).toEqual(['b']);
  });
});

describe('stagnation : les bases d’abord, dans l’ordre', () => {
  const s = (id: PlateauSuggestion['id']): PlateauSuggestion => ({ id, title: id, detail: id });
  const suggestions = ['reps-range', 'micro-load', 'volume', 'intensify', 'variant', 'deload'].map(
    (id) => s(id as PlateauSuggestion['id']),
  );
  const ids = (avgRpe: number | null, f: Parameters<typeof refineSuggestions>[1]) =>
    refineSuggestions({ avgRpe, suggestions }, f).map((x) => x.id);
  it('rien à signaler, ou rien de connu : pistes inchangées', () => {
    expect(ids(8, {})).toEqual(suggestions.map((x) => x.id));
    expect(ids(8, { sleepHours: 7.5, weightPctPerWeek: 0.1, weeklySets: 12, perWeek: 2 })).toEqual(
      suggestions.map((x) => x.id),
    );
  });
  it('sommeil, alimentation, effort, fréquence ; la variante reste proposée', () => {
    expect(
      ids(6.5, { sleepHours: 6.3, weightPctPerWeek: -0.6, weeklySets: 12, perWeek: 1 }),
    ).toEqual(['sleep', 'food', 'effort', 'frequency', 'reps-range', 'variant']);
    expect(ids(8, { sleepHours: 6 })).toEqual([
      'sleep',
      'reps-range',
      'micro-load',
      'volume',
      'variant',
    ]);
  });
  it('palier de volume déjà pris : pas de série de plus', () => {
    expect(ids(8, { volumeOk: false })).not.toContain('volume');
  });
  it('textes chiffrés', () => {
    const [sleep, food] = refineSuggestions(
      { avgRpe: 8, suggestions },
      { sleepHours: 6.34, weightPctPerWeek: -0.62 },
    );
    expect(sleep!.detail).toMatch(/^Environ 6 h 20 par nuit/);
    expect(food!.detail).toMatch(/^Environ −0,6 % par semaine/);
  });
  it('sommeil : montre, sinon check-in ; inconnu sous 4 nuits', () => {
    const now = new Date('2026-12-20T08:00:00');
    const day = (i: number) => `2026-12-${String(20 - i).padStart(2, '0')}`;
    const health = Object.fromEntries([0, 1, 2].map((i) => [day(i), { sleepMin: 360 }]));
    expect(recentSleepHours(health, null, now)).toBeNull();
    const said = { date: day(3), sleep: 'good', energy: 3, soreness: 'none', sleepHours: 8 };
    expect(recentSleepHours(health, { [day(3)]: said }, now)).toBe(6.5);
  });
  it('exercice pratiqué depuis 2 ans : 6 séances sans mieux au lieu de 4', () => {
    const flat = Array.from({ length: 5 }, (_, i) => ({
      sessionId: `f${i}`,
      startedAt: at((5 - i) * 4),
      sets: [{ weightKg: 80, reps: 10, rpe: 8 }],
    }));
    const old = {
      sessionId: 'old',
      startedAt: at(800),
      sets: [{ weightKg: 60, reps: 10, rpe: 8 }],
    };
    expect(decideExercise(ctx({ lastSessions: flat })).verdict).toBe('changer');
    expect(decideExercise(ctx({ lastSessions: [old, ...flat] })).verdict).not.toBe('changer');
  });
});
