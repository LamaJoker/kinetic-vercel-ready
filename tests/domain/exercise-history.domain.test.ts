import { describe, it, expect } from 'vitest';
import {
  exerciseHistory,
  historyDateLabel,
  previousSetAt,
  previousSetsFor,
} from '../../packages/core/src/index.js';

interface S {
  weightKg: number;
  reps: number;
  kind?: 'work' | 'warmup';
  durationSec?: number;
  distanceM?: number;
}
const w = (weightKg: number, reps: number, kind?: 'warmup'): S => ({
  weightKg,
  reps,
  ...(kind ? { kind } : {}),
});
const sess = (
  id: string,
  startedAt: string,
  entries: Array<{ exerciseId: string; sets: S[]; supersetId?: string }>,
) => ({ id, startedAt, entries });

describe('previousSetsFor', () => {
  // Ordre de stockage ≠ ordre des dates : « s0 » est une séance passée ajoutée après coup.
  const sessions = [
    sess('s1', '2026-11-10T10:00:00Z', [{ exerciseId: 'bp', sets: [w(75, 8), w(75, 8)] }]),
    sess('s2', '2026-11-20T10:00:00Z', [
      { exerciseId: 'bp', sets: [w(40, 10, 'warmup'), w(80, 8), w(80, 8), w(82.5, 6)] },
    ]),
    sess('s0', '2026-11-25T10:00:00Z', [{ exerciseId: 'sq', sets: [w(100, 5)] }]),
    sess('cur', '2026-11-29T10:00:00Z', [{ exerciseId: 'bp', sets: [w(85, 5)] }]),
  ];

  it('dernière séance par date, séance en cours exclue, échauffements retirés', () => {
    const prev = previousSetsFor(sessions, 'bp', { excludeSessionId: 'cur' });
    expect(prev.map((s) => s.weightKg)).toEqual([80, 80, 82.5]);
  });

  it('séance passée ajoutée récemment : prise selon sa date de séance', () => {
    const late = [
      ...sessions,
      sess('p', '2026-11-22T10:00:00Z', [{ exerciseId: 'bp', sets: [w(90, 3)] }]),
    ];
    expect(previousSetsFor(late, 'bp', { excludeSessionId: 'cur' })).toEqual([w(90, 3)]);
    // Avant une date (séance passée en cours de saisie) : seulement ce qui précède.
    expect(previousSetsFor(late, 'bp', { beforeMs: Date.parse('2026-11-15T00:00:00Z') })).toEqual([
      w(75, 8),
      w(75, 8),
    ]);
  });

  it('série n : rien si la dernière fois en avait moins', () => {
    const prev = previousSetsFor(sessions, 'bp', { excludeSessionId: 'cur' });
    expect(previousSetAt(prev, 2)).toEqual(w(82.5, 6));
    expect(previousSetAt(prev, 3)).toBeNull();
    expect(previousSetsFor(sessions, 'dl')).toEqual([]);
  });

  it('séance avec seulement des échauffements : ignorée', () => {
    const s = [
      ...sessions,
      sess('wu', '2026-11-28T10:00:00Z', [{ exerciseId: 'bp', sets: [w(40, 10, 'warmup')] }]),
    ];
    expect(previousSetsFor(s, 'bp', { excludeSessionId: 'cur' })).toHaveLength(3);
  });

  it('séance du jour déjà terminée : c’est elle « la dernière fois »', () => {
    const today = [
      ...sessions,
      sess('matin', '2026-11-29T07:00:00Z', [{ exerciseId: 'bp', sets: [w(60, 12)] }]),
    ];
    expect(previousSetsFor(today, 'bp', { excludeSessionId: 'cur' })).toEqual([w(60, 12)]);
  });

  it('superset / exercice en deux entrées : séries réunies', () => {
    const s = [
      sess('a', '2026-11-01T10:00:00Z', [
        { exerciseId: 'bp', sets: [w(60, 10)], supersetId: 'x' },
        { exerciseId: 'row', sets: [w(50, 10)], supersetId: 'x' },
        { exerciseId: 'bp', sets: [w(62.5, 8)] },
      ]),
    ];
    expect(previousSetsFor(s, 'bp')).toEqual([w(60, 10), w(62.5, 8)]);
  });
});

describe('exerciseHistory', () => {
  const sessions = [
    sess('s1', '2026-10-01T10:00:00Z', [{ exerciseId: 'bp', sets: [w(70, 8), w(70, 8)] }]),
    sess('s3', '2026-10-15T10:00:00Z', [{ exerciseId: 'bp', sets: [w(75, 8), w(72.5, 8)] }]),
    sess('s2', '2026-10-08T10:00:00Z', [
      { exerciseId: 'bp', sets: [w(90, 1, 'warmup'), w(75, 8)] },
    ]),
    sess('s4', '2026-10-22T10:00:00Z', [{ exerciseId: 'bp', sets: [w(75, 8)] }]),
    sess('s5', '2026-10-29T10:00:00Z', [{ exerciseId: 'bp', sets: [w(77.5, 6), w(77.5, 6)] }]),
    sess('s6', '2026-11-05T10:00:00Z', [{ exerciseId: 'bp', sets: [w(80, 5)] }]),
    sess('cur', '2026-11-29T10:00:00Z', [{ exerciseId: 'bp', sets: [w(120, 1)] }]),
  ];
  const h = exerciseHistory(sessions, 'bp', { excludeSessionId: 'cur' });

  it('records hors séance en cours et hors échauffements', () => {
    expect(h.timed).toBe(false);
    expect(h.count).toBe(6);
    // e1RM : 75×8 = 95 ; 80×5 ≈ 93,3 ; 77,5×6 = 93. L'échauffement à 90 kg ne compte pas.
    expect(h.best?.set).toEqual(w(75, 8));
    expect(h.best?.startedAt).toBe('2026-10-08T10:00:00Z'); // première fois à égalité
    expect(h.best?.e1rmKg).toBeCloseTo(95);
    expect(h.heaviest?.set.weightKg).toBe(80);
    expect(h.bestVolume).toEqual({ volumeKg: 1180, startedAt: '2026-10-15T10:00:00Z' });
  });

  it('5 dernières séances, de la plus récente, avec la variation', () => {
    expect(h.recent.map((r) => r.sessionId)).toEqual(['s6', 's5', 's4', 's3', 's2']);
    expect(h.recent[0]?.label).toBe('80×5');
    expect(h.recent[1]?.label).toBe('77,5×6 · 77,5×6');
    // s3 (75×8 · 72,5×8) bat s2 (75×8) : même meilleure série, une série de plus ;
    // s4 (75×8 seule) fait moins que s3.
    expect(h.recent.map((r) => r.trend)).toEqual(['up', 'down', 'down', 'up', 'up']);
    expect(h.recent[4]?.warmups).toBe(1);
    expect(exerciseHistory(sessions, 'bp', { limit: 2 }).recent).toHaveLength(2);
    // La plus ancienne de tout l'historique n'a pas de variation.
    expect(exerciseHistory(sessions, 'bp', { limit: 10 }).recent.at(-1)?.trend).toBeNull();
  });

  it('état vide', () => {
    const e = exerciseHistory(sessions, 'dl');
    expect(e).toEqual({
      timed: false,
      count: 0,
      best: null,
      heaviest: null,
      bestVolume: null,
      recent: [],
      workUnit: 'reps',
      week: null,
    });
  });

  it('chronométré : durée / distance, sans tonnage', () => {
    const t = [
      sess('a', '2026-11-01T10:00:00Z', [
        { exerciseId: 'plank', sets: [{ weightKg: 0, reps: 0, durationSec: 60 }] },
      ]),
      sess('b', '2026-11-08T10:00:00Z', [
        {
          exerciseId: 'plank',
          sets: [
            { weightKg: 10, reps: 0, durationSec: 45 },
            { weightKg: 0, reps: 0, durationSec: 90 },
          ],
        },
      ]),
    ];
    const r = exerciseHistory(t, 'plank');
    expect(r.timed).toBe(true);
    expect(r.best?.set.durationSec).toBe(90);
    expect(r.best?.e1rmKg).toBe(0);
    expect(r.heaviest?.set.weightKg).toBe(10);
    expect(r.bestVolume).toBeNull();
    expect(r.recent[0]?.label).toBe('10×0:45 · 1:30');
    expect(r.recent[0]?.trend).toBe('up');
    const walk = [
      sess('a', '2026-11-01T10:00:00Z', [
        { exerciseId: 'fw', sets: [{ weightKg: 32, reps: 0, distanceM: 40 }] },
      ]),
      sess('b', '2026-11-08T10:00:00Z', [
        { exerciseId: 'fw', sets: [{ weightKg: 32, reps: 0, distanceM: 30 }] },
      ]),
    ];
    const f = exerciseHistory(walk, 'fw');
    expect(f.best?.set.distanceM).toBe(40);
    expect(f.recent[0]?.trend).toBe('down');
  });

  it('poids du corps (0 kg) : meilleure série et variation aux reps', () => {
    const dips = [
      sess('a', '2026-11-01T10:00:00Z', [{ exerciseId: 'dips', sets: [w(0, 10), w(0, 9)] }]),
      sess('b', '2026-11-08T10:00:00Z', [{ exerciseId: 'dips', sets: [w(0, 12), w(0, 10)] }]),
      sess('c', '2026-11-15T10:00:00Z', [{ exerciseId: 'dips', sets: [w(0, 11)] }]),
    ];
    const d = exerciseHistory(dips, 'dips');
    expect(d.best?.set).toEqual(w(0, 12));
    expect(d.best?.startedAt).toBe('2026-11-08T10:00:00Z');
    expect(d.best?.e1rmKg).toBe(0);
    expect(d.heaviest).toBeNull();
    expect(d.bestVolume).toBeNull();
    expect(d.recent.map((r) => r.trend)).toEqual(['down', 'up', null]);
  });

  it('même meilleure série : le travail total départage (14×15·14×14·14×12 > 14×15·14×12·14×12)', () => {
    const lat = (id: string, at: string, reps: number[]) =>
      sess(id, at, [{ exerciseId: 'lat', sets: reps.map((r) => w(14, r)) }]);
    const h = exerciseHistory(
      [
        lat('a', '2026-12-05T10:00:00Z', [15, 12, 12]),
        lat('b', '2026-12-12T10:00:00Z', [15, 14, 12]),
        lat('c', '2026-12-14T10:00:00Z', [15, 14, 12]),
        lat('d', '2026-12-16T10:00:00Z', [15, 14]),
      ],
      'lat',
    );
    expect(h.recent.map((r) => [r.sessionId, r.trend])).toEqual([
      ['d', 'down'],
      ['c', 'same'],
      ['b', 'up'],
      ['a', null],
    ]);
    // Poids du corps : reps totales à meilleure série égale.
    const dips = exerciseHistory(
      [
        sess('x', '2026-12-01T10:00:00Z', [{ exerciseId: 'dips', sets: [w(0, 12), w(0, 8)] }]),
        sess('y', '2026-12-08T10:00:00Z', [{ exerciseId: 'dips', sets: [w(0, 12), w(0, 10)] }]),
      ],
      'dips',
    );
    expect(dips.recent[0]?.trend).toBe('up');
  });

  it('ignore les dates invalides', () => {
    const bad = [sess('x', 'pas une date', [{ exerciseId: 'bp', sets: [w(200, 1)] }])];
    expect(exerciseHistory(bad, 'bp').count).toBe(0);
  });
});

describe('historyDateLabel', () => {
  const now = new Date(2026, 10, 29, 18, 0);
  it('relatif puis date courte à la française', () => {
    expect(historyDateLabel(new Date(2026, 10, 29, 7).toISOString(), now)).toBe('Aujourd’hui');
    expect(historyDateLabel(new Date(2026, 10, 28, 23).toISOString(), now)).toBe('Hier');
    expect(historyDateLabel(new Date(2026, 10, 25, 9).toISOString(), now)).toBe('Il y a 4 j');
    expect(historyDateLabel(new Date(2026, 10, 12, 9).toISOString(), now)).toBe('12 nov.');
    expect(historyDateLabel(new Date(2025, 1, 3, 9).toISOString(), now)).toBe('3 févr. 2025');
    expect(historyDateLabel('nope', now)).toBe('');
  });
});

describe('exerciseHistory : séance d’origine (typeOf)', () => {
  const named = (id: string, startedAt: string, name: string, kg: number, reps: number) => ({
    ...sess(id, startedAt, [{ exerciseId: 'sq', sets: [w(kg, reps)] }]),
    name,
    templateId: name,
  });
  // Squat lourd en Legs A, léger en Legs B, en alternance.
  const sessions = [
    named('a1', '2026-11-02T10:00:00Z', 'Legs A', 100, 5),
    named('b1', '2026-11-05T10:00:00Z', 'Legs B', 60, 12),
    named('a2', '2026-11-09T10:00:00Z', 'Legs A', 102.5, 5),
    named('b2', '2026-11-12T10:00:00Z', 'Legs B', 60, 12),
  ];
  const typeOf = (s: { templateId?: string | undefined }) => ({
    key: `t:${s.templateId}`,
    label: s.templateId ?? '',
  });

  it('chaque passage porte son type, chaque record sa séance', () => {
    const h = exerciseHistory(sessions, 'sq', { typeOf });
    expect(h.recent.map((r) => [r.sessionId, r.typeKey, r.typeLabel])).toEqual([
      ['b2', 't:Legs B', 'Legs B'],
      ['a2', 't:Legs A', 'Legs A'],
      ['b1', 't:Legs B', 'Legs B'],
      ['a1', 't:Legs A', 'Legs A'],
    ]);
    expect(h.best).toMatchObject({ sessionId: 'a2', typeLabel: 'Legs A' });
    expect(h.heaviest).toMatchObject({ sessionId: 'a2', typeLabel: 'Legs A' });
    expect(h.bestVolume).toMatchObject({ sessionId: 'b1', typeLabel: 'Legs B' }); // 720 kg
  });

  it('filtré sur un type : pas de fausse baisse (B → B stable)', () => {
    const onlyB = sessions.filter((s) => s.name === 'Legs B');
    expect(exerciseHistory(sessions, 'sq').recent[0]!.trend).toBe('down');
    expect(exerciseHistory(onlyB, 'sq', { typeOf }).recent[0]!.trend).toBe('same');
  });

  it('« Toutes » avec typeOf : tendance comparée à la séance d’avant du même type', () => {
    const h = exerciseHistory(sessions, 'sq', { typeOf, limit: 3 });
    // b2 (60×12) contre b1 (60×12), pas contre a2 (102,5×5) : pas de fausse baisse.
    expect(h.recent.map((r) => [r.sessionId, r.trend])).toEqual([
      ['b2', 'same'],
      ['a2', 'up'],
      ['b1', null],
    ]);
  });

  it('sans typeOf : sortie inchangée (aucun champ ajouté)', () => {
    const h = exerciseHistory(sessions, 'sq', {
      limit: 2,
      now: Date.parse('2026-12-10T12:00:00Z'),
    });
    expect(h).toStrictEqual({
      timed: false,
      count: 4,
      best: {
        set: w(102.5, 5),
        e1rmKg: expect.closeTo(119.6, 1),
        startedAt: '2026-11-09T10:00:00Z',
      },
      heaviest: { set: w(102.5, 5), startedAt: '2026-11-09T10:00:00Z' },
      bestVolume: { volumeKg: 720, startedAt: '2026-11-05T10:00:00Z' },
      recent: [
        {
          sessionId: 'b2',
          startedAt: '2026-11-12T10:00:00Z',
          sets: [w(60, 12)],
          warmups: 0,
          label: '60×12',
          score: 84,
          trend: 'down',
          notes: [],
          work: 720,
        },
        {
          sessionId: 'a2',
          startedAt: '2026-11-09T10:00:00Z',
          sets: [w(102.5, 5)],
          warmups: 0,
          label: '102,5×5',
          score: expect.closeTo(119.6, 1),
          trend: 'up',
          notes: [],
          work: 512.5,
        },
      ],
      workUnit: 'kg',
      week: null,
    });
  });
});

describe('exerciseHistory : volume par séance et semaine contre semaine (v9.68.0)', () => {
  // Mercredi 16 déc. 2026, midi (heure locale) : semaine du lundi 14.
  const now = new Date(2026, 11, 16, 12).getTime();
  const at = (d: number, h = 10) => new Date(2026, 11, d, h).toISOString();
  const s = (id: string, iso: string, sets: Array<[number, number]>) => ({
    id,
    startedAt: iso,
    entries: [{ exerciseId: 'ibp', sets: sets.map(([weightKg, reps]) => w(weightKg, reps)) }],
  });

  it('volume de chaque séance, puis cette semaine (lun. → maintenant) contre la précédente', () => {
    const h = exerciseHistory(
      [
        s('a', at(6), [
          [60, 10],
          [60, 10],
        ]), // semaine d'avant-avant : ignorée
        s('b', at(9), [
          [64, 10],
          [64, 8],
        ]), // semaine dernière : 1 152
        s('c', at(11), [
          [64, 10],
          [64, 10],
        ]), // semaine dernière : 1 280
        s('d', at(14), [
          [64, 10],
          [64, 10],
          [64, 9],
        ]), // cette semaine : 1 856
        s('e', at(17), [[70, 10]]), // demain : pas encore
      ],
      'ibp',
      { now },
    );
    expect(h.workUnit).toBe('kg');
    expect(h.recent.map((r) => r.work)).toEqual([700, 1856, 1280, 1152, 1200]);
    expect(h.week).toEqual({
      unit: 'kg',
      thisWeek: 1856,
      lastWeek: 2432,
      thisCount: 1,
      lastCount: 2,
    });
  });

  it('poids du corps : reps au total ; chronométré : rien', () => {
    const bw = exerciseHistory(
      [
        s('a', at(15), [
          [0, 12],
          [0, 10],
        ]),
      ],
      'ibp',
      { now },
    );
    expect(bw.workUnit).toBe('reps');
    expect(bw.recent[0]!.work).toBe(22);
    expect(bw.week).toMatchObject({ unit: 'reps', thisWeek: 22, lastWeek: 0 });
    const timed = exerciseHistory(
      [
        {
          id: 't',
          startedAt: at(15),
          entries: [
            { exerciseId: 'ibp', sets: [{ setIndex: 0, reps: 0, weightKg: 0, durationSec: 60 }] },
          ],
        },
      ],
      'ibp',
      { now },
    );
    expect(timed.workUnit).toBeNull();
    expect(timed.week).toBeNull();
    expect(timed.recent[0]!.work).toBe(0);
  });
});
