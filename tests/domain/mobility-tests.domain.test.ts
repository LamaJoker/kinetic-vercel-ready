import { describe, it, expect } from 'vitest';
import {
  appendRomEntry,
  dueForRetest,
  getMobilityProgram,
  limitingJointsFrom,
  normalizeProgramState,
  normalizeRomEntries,
  programProgress,
  romAsymmetry,
  romNeedsWork,
  romTrend,
  romValue,
  weeklyStretchMinutes,
  MOBILITY_PROGRAMS,
  ROM_ENTRIES_MAX,
  ROM_TEST_PATTERNS,
  STRETCH_PLATEAU_NOTE,
  ROM_PROGRESS_NOTE,
} from '../../packages/core/src/domain/mobility-tests.domain.js';
import {
  getMobilityRoutine,
  getMobilitySource,
  getRomTest,
  routineHoldSecByRegion,
  type MobilityLogEntry,
  type RomTestEntry,
} from '../../packages/core/src/domain/mobility.domain.js';
import { ROM_TESTS } from '../../packages/core/src/domain/mobility-library.domain.js';

const entry = (over: Partial<RomTestEntry> & { id: string; date: string }): RomTestEntry => ({
  testId: 'knee-to-wall',
  updatedAt: `${over.date}T08:00:00.000Z`,
  ...over,
});

const log = (
  id: string,
  routineId: string,
  doneAt: string,
  over: Partial<MobilityLogEntry> = {},
): MobilityLogEntry => ({
  id,
  routineId,
  version: 'courte',
  doneAt,
  durationSec: 600,
  stepsDone: 10,
  stepsTotal: 10,
  updatedAt: doneAt,
  ...over,
});

const NOW = new Date(2026, 11, 3, 12, 0, 0);

describe('saisies des tests d’amplitude', () => {
  it('normalise : entrées valides seulement, de la plus récente à la plus ancienne', () => {
    const raw = [
      entry({ id: 'a', date: '2026-11-01', left: 8, right: 9 }),
      { id: 'x', testId: 'knee-to-wall', date: '01/11/2026', value: 3 },
      { id: 'y', testId: 'knee-to-wall', date: '2026-11-02' },
      null,
      entry({ id: 'b', date: '2026-11-20', left: 10, right: 10 }),
    ];
    expect(normalizeRomEntries(raw).map((e) => e.id)).toEqual(['b', 'a']);
    expect(normalizeRomEntries('nope')).toEqual([]);
  });

  it('ajoute ou remplace par id, plafonné', () => {
    const a = entry({ id: 'a', date: '2026-11-01', value: 1 });
    const b = entry({ id: 'b', date: '2026-11-05', value: 2 });
    expect(appendRomEntry([a], b).map((e) => e.id)).toEqual(['b', 'a']);
    const a2 = { ...a, value: 5 };
    expect(appendRomEntry([a, b], a2).find((e) => e.id === 'a')!.value).toBe(5);
    expect(appendRomEntry([a], b, 1).map((e) => e.id)).toEqual(['b']);
    expect(ROM_ENTRIES_MAX).toBe(300);
  });

  it('valeur comparée : le côté le moins bon (plus haut = mieux), ou la valeur unique', () => {
    const k2w = getRomTest('knee-to-wall')!;
    expect(romValue(entry({ id: 'a', date: '2026-11-01', left: 8, right: 11 }), k2w)).toBe(8);
    const toe = getRomTest('toe-touch')!; // plus bas = mieux
    expect(
      romValue(entry({ id: 'b', testId: 'toe-touch', date: '2026-11-01', value: -4 }), toe),
    ).toBe(-4);
    expect(romValue(entry({ id: 'c', date: '2026-11-01', right: 12 }), k2w)).toBe(12);
  });

  it('écart gauche/droite signalé au-delà de 2 cm (genou au mur)', () => {
    expect(romAsymmetry(entry({ id: 'a', date: '2026-11-01', left: 8, right: 10.5 }))).toEqual({
      diff: 2.5,
      flagged: true,
    });
    expect(romAsymmetry(entry({ id: 'b', date: '2026-11-01', left: 9, right: 10 }))).toEqual({
      diff: 1,
      flagged: false,
    });
    expect(romAsymmetry(entry({ id: 'c', date: '2026-11-01', value: 2 }))).toBeNull();
  });

  it('tendance : ordre chronologique et sens de la variation', () => {
    const list = [
      entry({ id: 'b', date: '2026-11-20', left: 10, right: 11 }),
      entry({ id: 'a', date: '2026-11-01', left: 8, right: 9 }),
      entry({ id: 'z', testId: 'toe-touch', date: '2026-11-10', value: 5 }),
    ];
    const t = romTrend(list, 'knee-to-wall');
    expect(t.points.map((e) => e.id)).toEqual(['a', 'b']);
    expect(t.change).toBe(2);
    expect(t.direction).toBe('mieux');
    // Mains vers les pieds : plus bas = mieux.
    const toe = romTrend(
      [
        entry({ id: 'p', testId: 'toe-touch', date: '2026-11-01', value: 6 }),
        entry({ id: 'q', testId: 'toe-touch', date: '2026-11-15', value: 2 }),
      ],
      'toe-touch',
    );
    expect(toe).toMatchObject({ change: 4, direction: 'mieux' });
    expect(romTrend(list, 'toe-touch')).toMatchObject({ change: null, direction: null });
    const flat = romTrend(
      [
        entry({ id: 'm', date: '2026-11-01', value: 9 }),
        entry({ id: 'n', date: '2026-11-15', value: 9 }),
      ],
      'knee-to-wall',
    );
    expect(flat.direction).toBe('stable');
  });

  it('tendance : deux saisies le même jour, la plus récente (updatedAt) compte en dernier', () => {
    // Ordre du stockage : de la plus récente à la plus ancienne (normalizeRomEntries).
    const list = normalizeRomEntries([
      entry({ id: 'a', date: '2026-11-01', value: 7 }),
      entry({ id: 'b', date: '2026-12-03', value: 8, updatedAt: '2026-12-03T08:00:00.000Z' }),
      entry({ id: 'c', date: '2026-12-03', value: 9, updatedAt: '2026-12-03T09:00:00.000Z' }),
    ]);
    expect(list[0]!.id).toBe('c');
    const t = romTrend(list, 'knee-to-wall');
    expect(t.points.map((e) => e.id)).toEqual(['a', 'b', 'c']);
    expect(t.change).toBe(2);
    // Indépendant de l'ordre d'entrée.
    expect(romTrend([...list].reverse(), 'knee-to-wall').points.map((e) => e.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('retest : fenêtre de 14 à 28 jours, « à refaire » au-delà', () => {
    const at = (date: string) =>
      dueForRetest([entry({ id: 'a', date, value: 9 })], 'knee-to-wall', NOW);
    expect(at('2026-11-30')).toMatchObject({ days: 3, window: false, due: false });
    expect(at('2026-11-19')).toMatchObject({ days: 14, window: true, due: false });
    expect(at('2026-11-05')).toMatchObject({ days: 28, window: true, due: false });
    expect(at('2026-11-04')).toMatchObject({ days: 29, window: false, due: true });
    expect(dueForRetest([], 'knee-to-wall', NOW)).toEqual({
      last: null,
      days: null,
      window: false,
      due: false,
    });
  });

  it('« à travailler » : genou au mur < 10 cm, note sous la meilleure, sinon pas de repère', () => {
    const k2w = getRomTest('knee-to-wall')!;
    expect(romNeedsWork(entry({ id: 'a', date: '2026-11-01', left: 9, right: 12 }), k2w)).toBe(
      true,
    );
    expect(romNeedsWork(entry({ id: 'b', date: '2026-11-01', left: 10, right: 12 }), k2w)).toBe(
      false,
    );
    const squat = getRomTest('squat-profond')!;
    expect(
      romNeedsWork(
        entry({ id: 'c', testId: 'squat-profond', date: '2026-11-01', value: 1 }),
        squat,
      ),
    ).toBe(true);
    expect(
      romNeedsWork(
        entry({ id: 'd', testId: 'squat-profond', date: '2026-11-01', value: 2 }),
        squat,
      ),
    ).toBe(false);
    const toe = getRomTest('toe-touch')!;
    expect(
      romNeedsWork(entry({ id: 'e', testId: 'toe-touch', date: '2026-11-01', value: 10 }), toe),
    ).toBeNull();
  });

  it('articulations limitantes : dernier résultat « à travailler » ET schéma dans la séance', () => {
    const list = [
      entry({ id: 'old', date: '2026-10-01', left: 12, right: 12 }),
      entry({ id: 'new', date: '2026-11-20', left: 8, right: 9 }),
    ];
    expect(limitingJointsFrom(list, ['squat'])).toEqual(['cheville']);
    expect(limitingJointsFrom(list, ['poussee-h'])).toEqual([]);
    // La dernière saisie compte : remontée à 11 cm → plus limitante.
    const better = [...list, entry({ id: 'last', date: '2026-11-30', left: 11, right: 11 })];
    expect(limitingJointsFrom(better, ['squat'])).toEqual([]);
    const shoulder = [
      entry({ id: 's', testId: 'flexion-epaule-mur', date: '2026-11-20', left: 1, right: 2 }),
    ];
    expect(limitingJointsFrom(shoulder, ['poussee-v'])).toEqual(['epaule']);
  });

  it('chaque test a ses schémas de séance', () => {
    expect(Object.keys(ROM_TEST_PATTERNS).sort()).toEqual(ROM_TESTS.map((t) => t.id).sort());
  });
});

describe('minutes d’étirement par muscle', () => {
  it('compte les maintiens des routines faites sur 7 jours, par muscle', () => {
    const r = getMobilityRoutine('souplesse-bas')!;
    const holds = routineHoldSecByRegion(r, 'courte');
    const l = [
      log('a', 'souplesse-bas', new Date(2026, 11, 2, 18).toISOString()),
      log('b', 'souplesse-bas', new Date(2026, 10, 20, 18).toISOString()), // trop ancien
    ];
    const out = weeklyStretchMinutes(l, ['hamstrings', 'chest'], NOW);
    expect(out[0]).toEqual({
      region: 'hamstrings',
      minutes: Math.round((holds.get('hamstrings')! / 60) * 10) / 10,
      reached: false,
      beyond: false,
    });
    expect(out[1]).toMatchObject({ region: 'chest', minutes: 0 });
  });

  it('au prorata des étapes faites ; repère de 5 min atteint ; au-delà de 10 min signalé', () => {
    const at = (d: number) => new Date(2026, 11, d, 18).toISOString();
    const half = weeklyStretchMinutes(
      [log('a', 'souplesse-bas', at(2), { stepsDone: 5, stepsTotal: 10 })],
      ['hamstrings'],
      NOW,
    );
    // souplesse-bas : 2 × 60 s → 2 min par séance complète, 1 min à moitié.
    expect(half[0]!.minutes).toBe(1);
    const many = Array.from({ length: 6 }, (_, i) =>
      log(`x${i}`, 'souplesse-bas', new Date(2026, 10, 27 + i, 8).toISOString()),
    );
    const six = weeklyStretchMinutes(many, ['hamstrings'], NOW)[0]!;
    expect(six).toMatchObject({ minutes: 12, reached: true, beyond: true });
    expect(STRETCH_PLATEAU_NOTE).toContain('bénéfice supplémentaire faible');
  });

  it('sans muscle demandé : tous les muscles étirés, du plus au moins étiré ; échauffement = 0', () => {
    const l = [
      log('a', 'souplesse-haut', new Date(2026, 11, 2).toISOString()),
      log('b', 'echauffer-poussee-h', new Date(2026, 11, 2).toISOString()),
    ];
    const out = weeklyStretchMinutes(l, [], NOW);
    expect(out.length).toBeGreaterThan(0);
    for (let i = 1; i < out.length; i++) {
      expect(out[i - 1]!.minutes).toBeGreaterThanOrEqual(out[i]!.minutes);
    }
    expect(weeklyStretchMinutes([l[1]!], [], NOW)).toEqual([]);
  });
});

describe('programmes de plusieurs semaines', () => {
  it('deux programmes de 4 à 8 semaines, phases continues, sources connues', () => {
    expect(MOBILITY_PROGRAMS).toHaveLength(2);
    for (const p of MOBILITY_PROGRAMS) {
      expect(p.weeks).toBeGreaterThanOrEqual(4);
      expect(p.weeks).toBeLessThanOrEqual(8);
      let next = 1;
      for (const ph of p.phases) {
        expect(ph.weeks[0]).toBe(next);
        expect(ph.weeks[1]).toBeGreaterThanOrEqual(ph.weeks[0]);
        next = ph.weeks[1] + 1;
      }
      expect(next - 1).toBe(p.weeks);
      for (const id of p.routineIds) expect(getMobilityRoutine(id), id).not.toBeNull();
      for (const id of p.testIds) expect(getRomTest(id), id).not.toBeNull();
      for (const k of p.sources) expect(getMobilitySource(k), k).not.toBeNull();
      expect(p.phases.some((ph) => ph.retest)).toBe(true);
      // Proposé sous l'objectif de ses routines.
      for (const id of p.routineIds) {
        const goal = getMobilityRoutine(id)!.goal;
        expect(goal === p.goal || goal === 'calme', `${p.id} ${id}`).toBe(true);
      }
    }
    expect(MOBILITY_PROGRAMS.map((p) => p.goal)).toEqual(['souplesse', 'amplitude']);
  });

  it('message d’attente des gains : tolérance d’abord, 2 à 4 puis 6 à 12 semaines', () => {
    expect(ROM_PROGRESS_NOTE).toMatch(/tolérance à l’étirement/);
    expect(ROM_PROGRESS_NOTE).toMatch(/2 à 4 semaines/);
    expect(ROM_PROGRESS_NOTE).toMatch(/6 à 12/);
  });

  it('souplesse 8 semaines : 5 min puis jusqu’à 10 min par muscle, entretien signalé comme extrapolation', () => {
    const p = getMobilityProgram('souplesse-8-semaines')!;
    expect(p.phases.map((ph) => ph.minutes)).toEqual([
      [5, 5],
      [6, 8],
      [8, 10],
      [10, 10],
    ]);
    expect(p.phases[0]!.text).toContain('4 à 5 sur 10');
    expect(p.after).toContain('extrapolation');
    expect(p.sources).toEqual(
      expect.arrayContaining([
        'thomas2018',
        'ingram2025',
        'konrad2024',
        'konrad2025',
        'garber2011',
      ]),
    );
  });

  it('squat profond 6 semaines : amplitude-squat, retest en semaines 3 et 6', () => {
    const p = getMobilityProgram('squat-profond-6-semaines')!;
    expect(p.routineIds).toEqual(['amplitude-squat']);
    expect(p.phases.filter((ph) => ph.retest).map((ph) => ph.weeks[1])).toEqual([3, 6]);
  });

  it('état stocké : validé, sinon null', () => {
    expect(
      normalizeProgramState({
        programId: 'squat-profond-6-semaines',
        startedAt: '2026-11-20',
        updatedAt: 'x',
      }),
    ).toEqual({ programId: 'squat-profond-6-semaines', startedAt: '2026-11-20', updatedAt: 'x' });
    expect(normalizeProgramState({ programId: 'inconnu', startedAt: '2026-11-20' })).toBeNull();
    expect(normalizeProgramState({ programId: 'squat-profond-6-semaines' })).toBeNull();
    expect(normalizeProgramState(null)).toBeNull();
  });

  it('avancement : semaine depuis le début, séances du programme dans cette semaine', () => {
    const state = { programId: 'squat-profond-6-semaines', startedAt: '2026-11-19', updatedAt: '' };
    const l = [
      log('a', 'amplitude-squat', new Date(2026, 11, 3, 8).toISOString()),
      log('b', 'amplitude-squat', new Date(2026, 11, 1, 8).toISOString()),
      log('c', 'amplitude-squat', new Date(2026, 10, 30, 8).toISOString()), // semaine 2
      log('d', 'souplesse-bas', new Date(2026, 11, 2, 8).toISOString()), // hors programme
    ];
    const p = programProgress(state, l, NOW)!;
    // 19 nov. → 3 déc. : 14 jours → semaine 3, qui commence le 3 déc.
    expect(p.week).toBe(3);
    expect(p.done).toBe(1);
    expect(p.retestWeek).toBe(true);
    expect(p.finished).toBe(false);
    const later = programProgress(state, l, new Date(2027, 0, 20))!;
    expect(later).toMatchObject({ week: 6, finished: true });
    expect(programProgress({ ...state, programId: 'x' }, l, NOW)).toBeNull();
  });

  it('avancement : semaine en jours civils, même au passage à l’heure d’hiver', () => {
    const tz = process.env.TZ;
    process.env.TZ = 'Europe/Paris'; // heure d'hiver le 25 oct. 2026
    try {
      const state = {
        programId: 'squat-profond-6-semaines',
        startedAt: '2026-10-20',
        updatedAt: '',
      };
      // Lundi 26 oct., 23 h 30 : encore la semaine 1 (20 → 26 oct.).
      const late = log('a', 'amplitude-squat', new Date(2026, 9, 26, 23, 30).toISOString());
      const p = programProgress(state, [late], new Date(2026, 9, 26, 23, 45))!;
      expect(p.week).toBe(1);
      expect(p.done).toBe(1);
      // Mardi 27 oct., 0 h 30 : semaine 2, la routine de la veille n'y compte pas.
      const next = programProgress(state, [late], new Date(2026, 9, 27, 0, 30))!;
      expect(next.week).toBe(2);
      expect(next.done).toBe(0);
    } finally {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    }
  });
});
