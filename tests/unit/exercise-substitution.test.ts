/** Remplacer un exercice : propositions justes sur tout le catalogue réel, séries jamais déplacées. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  EXERCISE_MOVES,
  exerciseMoves,
  otherSidesId,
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
    const listed = Object.values(EXERCISE_MOVES).flatMap((l) => l.split(' '));
    expect(listed.filter((id) => !known.has(id))).toEqual([]);
  });

  it('le même exercice d’un côté garde son geste ; un exercice perso n’en a pas', () => {
    expect(exerciseMoves(otherSidesId('lat'))).toEqual(['vertical_pull']);
    expect(exerciseMoves('custom:mon-exo')).toEqual([]);
  });
});

describe('suggestSubstitutions', () => {
  it('tout le catalogue a une proposition (sauf la chaise, seule tenue des cuisses), jamais lui-même', () => {
    for (const e of CATALOG) {
      const r = ask(e.id);
      expect(r.length, e.id).toBeGreaterThanOrEqual(e.id === 'wallsit' ? 0 : 1);
      expect(r.length).toBeLessThanOrEqual(5);
      expect(r.map((x) => x.exercise.id)).not.toContain(e.id);
      expect(new Set(r.map((x) => x.exercise.id)).size).toBe(r.length);
    }
  });

  it('même geste d’abord : un développé n’est pas remplacé par un écarté', () => {
    for (const id of ids('bp')) expect(exerciseMoves(id), id).toContain('bench');
    for (const id of ids('lat')) expect(exerciseMoves(id), id).toContain('vertical_pull');
    for (const id of ids('curl')) expect(exerciseMoves(id), id).toContain('curl');
    for (const id of ids('legext')) expect(byId(id).muscles[0], id).toBe('quads');
  });

  it('les plus proches en tête', () => {
    expect(ids('bp')[0]).toBe('smith_bp');
    expect(ids('bp')).toContain('dbbp');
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
    expect(r[0]!.rationale).toBe('Même geste · Machine · déjà fait');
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
    expect(ids('legext')).not.toContain('wallsit');
    expect(ids('run_out')).toContain('walk');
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
