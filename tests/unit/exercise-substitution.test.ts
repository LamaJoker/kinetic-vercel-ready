/** Remplacer un exercice : propositions justes sur tout le catalogue réel, séries jamais déplacées. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  EXERCISE_MOVES,
  exerciseMeasure,
  exerciseMoves,
  exerciseTension,
  isTimedMeasure,
  otherSidesId,
  RARE_EXERCISE,
  replaceExercise,
  suggestSubstitutions,
  supersetBlocks,
  type ExerciseLike,
} from '@kinetic/core';

const CATALOG = JSON.parse(
  readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
) as Array<ExerciseLike & { equipment: string }>;
const byId = (id: string) => CATALOG.find((e) => e.id === id)!;
const ask = (id: string, extra: Partial<Parameters<typeof suggestSubstitutions>[0]> = {}) =>
  suggestSubstitutions({ target: byId(id), candidates: CATALOG, ...extra });
const ids = (id: string, extra = {}) => ask(id, extra).map((r) => r.exercise.id);

describe('gestes du catalogue', () => {
  it('chaque exercice du catalogue a son geste, sans identifiant inconnu', () => {
    const known = new Set(CATALOG.map((e) => e.id));
    expect(CATALOG.map((e) => e.id).filter((id) => exerciseMoves(id).length === 0)).toEqual([]);
    const lists = Object.values(EXERCISE_MOVES).map((l) => l.split(' '));
    expect(lists.flat().filter((id) => !known.has(id))).toEqual([]);
    for (const l of lists) expect(new Set(l).size).toBe(l.length);
    const rare = RARE_EXERCISE.source.replace('(.b_)?snatch', 'snatch|db_snatch|kb_snatch');
    expect(
      rare
        .slice(2, -2)
        .split('|')
        .filter((id) => !known.has(id)),
    ).toEqual([]);
  });

  it('le même exercice d’un côté garde son geste ; un exercice perso n’en a pas', () => {
    expect(exerciseMoves(otherSidesId('lat'))).toEqual(['vertical_pull']);
    expect(exerciseMoves('custom:mon-exo')).toEqual([]);
  });
});

describe('suggestSubstitutions', () => {
  it('au moins trois propositions sur tout le catalogue, sauf trois exercices sans équivalent', () => {
    // Adducteurs : seules les fentes latérales. Chaise et pointes relevées : rien de comparable.
    const least: Record<string, number> = { adductor: 1, wallsit: 0, tibialis: 0 };
    for (const e of CATALOG) {
      const r = ask(e.id);
      expect(r.length, e.id).toBeGreaterThanOrEqual(least[e.id] ?? 3);
      expect(r.length).toBeLessThanOrEqual(5);
      expect(r.map((x) => x.exercise.id)).not.toContain(e.id);
      expect(new Set(r.map((x) => x.exercise.id)).size).toBe(r.length);
    }
  });

  it('en tête, un vrai remplaçant (le bilan le propose dans les modèles)', () => {
    const first = {
      sq: 'fsq',
      dl: 'sumo',
      rdl: 'db_rdl',
      hipthrust: 'hipthrust_m',
      hacksquat: 'legpress',
      pushpress: 'ohp',
      machohp: 'arnold',
      ctb: 'pullup',
      muscleup: 'pullup',
      jm_press: 'cgbp',
      curl_rope: 'hammercurl',
      hammercurl: 'curl_rope',
      pallof: 'abwheel',
      walk: 'treadmill',
      run_out: 'treadmill',
      stairs: 'elliptical',
    };
    for (const [id, want] of Object.entries(first)) expect(ids(id)[0], id).toBe(want);
  });

  it('les solutions courantes sont là', () => {
    expect(ids('sq')).toEqual(expect.arrayContaining(['smith_sq', 'legpress', 'db_sq']));
    expect(ids('dl')).toEqual(expect.arrayContaining(['sumo', 'trap_dl', 'db_rdl']));
    expect(ids('sumo')).toContain('dl');
    expect(ids('row')).toContain('sarow');
    expect(ids('strpulldown')).toContain('lat_mach');
    expect(ids('shrug')).toEqual(expect.arrayContaining(['shrug_bb', 'uprow_bb']));
  });

  it('jamais d’absurdité : opposé, bien plus dur, ou sans rapport', () => {
    const never: Array<[string, string]> = [
      ['walk', 'sprint'],
      ['pullover', 'muscleup'],
      ['tgu', 'snatch'],
      ['med_slam', 'clean_jerk'],
      ['pallof', 'dragon_flag'],
      ['box_jump', 'legext'],
      ...['calfraise', 'seatedcalf', 'calf_press'].map((id): [string, string] => [id, 'tibialis']),
    ];
    for (const [id, bad] of never) expect(ids(id), id).not.toContain(bad);
    // Flexion et extension des poignets : mêmes muscles pour le catalogue, geste inverse.
    expect(ask('curl_wrist').find((r) => r.exercise.id === 'ext_wrist')!.rationale).toMatch(
      /^Mêmes muscles/,
    );
  });

  it('rare ou très dur (pendulum, pistol…) : seulement pour qui le fait déjà', () => {
    expect(ids('sq')).not.toContain('pendulum');
    expect(ids('hacksquat', { done: ['pendulum'] })[0]).toBe('pendulum');
    expect(ids('lunges')).not.toContain('pistol');
    expect(ids('lunges', { done: ['pistol'] })).toContain('pistol');
  });

  it('même geste d’abord : un développé n’est pas remplacé par un écarté', () => {
    for (const id of ids('bp')) expect(exerciseMoves(id), id).toContain('bench');
    for (const id of ids('lat')) expect(exerciseMoves(id), id).toContain('vertical_pull');
    for (const id of ids('curl')) expect(exerciseMoves(id), id).toContain('curl');
    for (const id of ids('legext')) expect(byId(id).muscles[0], id).toBe('quads');
  });

  it('les plus proches en tête', () => {
    expect(ids('bp').slice(0, 2).sort()).toEqual(['dbbp', 'smith_bp']);
    expect(ids('row_db')[0]).toMatch(/^(row_inc|sarow|kettle_row)$/);
    expect(ids('front_lunge')).toContain('rev_lunge');
  });

  it('matériel varié : si la barre est prise, il reste autre chose', () => {
    const equipment = new Set(ask('bp').map((r) => r.exercise.equipment));
    expect(equipment.size).toBeGreaterThanOrEqual(3);
  });

  it('déjà fait : devant à égalité, et annoncé', () => {
    const r = ask('curl_bb', { done: ['curl_mach'] });
    expect(r[0]!.exercise.id).toBe('curl_mach');
    expect(r[0]!.rationale).toBe('Même geste · Machine · En contraction · déjà fait');
  });

  it('même tension d’abord : la séance garde son étirement et sa contraction', () => {
    expect(ids('latraise')[0]).toBe('latraise_m');
    expect(ids('cableleraise')[0]).toBe('latraise_cab1');
    // Partout où un exercice courant du même geste charge au même endroit, il est en tête.
    for (const e of CATALOG) {
      const tension = exerciseTension(e);
      const [move] = exerciseMoves(e.id);
      const twin = CATALOG.some(
        (c) =>
          c.id !== e.id &&
          exerciseMoves(c.id)[0] === move &&
          exerciseTension(c) === tension &&
          !RARE_EXERCISE.test(c.id),
      );
      if (tension && twin) expect(exerciseTension(ask(e.id)[0]!.exercise), e.id).toBe(tension);
    }
  });

  it('écarte ceux de la séance, les masqués et l’autre façon de faire le même exercice', () => {
    expect(ids('bp', { exclude: ['dbbp'] })).not.toContain('dbbp');
    const candidates = [
      { ...byId('dbbp'), hidden: true },
      { ...byId('bp'), id: otherSidesId('bp') },
      byId('smith_bp'),
    ];
    expect(ids('bp', { candidates })).toEqual(['smith_bp']);
  });

  it('jamais une durée ou une distance à la place de répétitions, ni l’inverse', () => {
    const timed = (id: string) => isTimedMeasure(exerciseMeasure(byId(id)));
    for (const e of CATALOG) for (const id of ids(e.id)) expect(timed(id), id).toBe(timed(e.id));
    // Le stepper se compte en minutes, le tapis en kilomètres : le même effort.
    expect(ids('stairs')).toContain('treadmill');
  });

  it('exercice perso : par ses muscles, le principal devant être le même', () => {
    const target = { id: 'custom:x', name: 'Mon exo', muscles: ['biceps'], equipment: 'cable' };
    const r = suggestSubstitutions({ target, candidates: CATALOG });
    expect(r.length).toBe(5);
    for (const x of r) {
      expect(x.exercise.muscles[0]).toBe('biceps');
      expect(x.rationale).toMatch(/^Mêmes muscles/);
    }
  });
});

describe('replaceExercise', () => {
  const set = (kind?: 'warmup') => ({ weightKg: 80, reps: 8, ...(kind ? { kind } : {}) });
  const target = { sets: 4, reps: 8, rpe: 8, weightKg: 80 };

  it('rien de fait : simple échange, sans le poids visé de l’autre exercice', () => {
    const entries = [
      { exerciseId: 'bp', sets: [], target, group: 'g1' },
      { exerciseId: 'row', sets: [], group: 'g1' },
    ];
    expect(replaceExercise(entries, 'bp', 'dbbp')).toEqual([
      { exerciseId: 'dbbp', sets: [], target: { sets: 4, reps: 8, rpe: 8 }, group: 'g1' },
      { exerciseId: 'row', sets: [], group: 'g1' },
    ]);
    expect(entries[0]!.target).toEqual(target); // l'original n'est pas modifié
  });

  it('séries déjà faites : elles restent sur l’exercice fait, le reste passe au nouveau', () => {
    const sets = [set('warmup'), set(), set()];
    expect(
      replaceExercise([{ exerciseId: 'bp', sets, target, group: 'g1' }], 'bp', 'dbbp'),
    ).toEqual([
      { exerciseId: 'bp', sets, target: { ...target, sets: 2 } },
      { exerciseId: 'dbbp', sets: [], target: { sets: 2, reps: 8, rpe: 8 }, group: 'g1' },
    ]);
  });

  it('superset : il continue avec le nouvel exercice, quelle que soit sa place', () => {
    const trio = ['bp', 'row', 'curl'].map((exerciseId) => ({
      exerciseId,
      sets: [set()],
      group: 'g1',
    }));
    for (const old of ['bp', 'row', 'curl']) {
      const out = replaceExercise([{ exerciseId: 'sq', sets: [set()] }, ...trio], old, 'dbbp');
      const blocks = supersetBlocks(out).filter((b) => b.group);
      expect(
        blocks.map((b) => b.items.map((e) => e.exerciseId)),
        old,
      ).toEqual([['bp', 'row', 'curl'].map((id) => (id === old ? 'dbbp' : id))]);
      expect(out.map((e) => e.exerciseId).slice(0, 2), old).toEqual(['sq', old]);
    }
  });

  it('toutes les séries faites : il en reste au moins une ; échauffement seul : il suit', () => {
    const full = [set(), set(), set(), set()];
    expect(replaceExercise([{ exerciseId: 'bp', sets: full, target }], 'bp', 'dbbp')[1]).toEqual({
      exerciseId: 'dbbp',
      sets: [],
      target: { sets: 1, reps: 8, rpe: 8 },
    });
    const warm = [set('warmup')];
    expect(replaceExercise([{ exerciseId: 'bp', sets: warm }], 'bp', 'dbbp')).toEqual([
      { exerciseId: 'dbbp', sets: warm },
    ]);
  });
});
