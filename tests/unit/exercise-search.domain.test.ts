/** Choisir un exercice ou un aliment : recherche tolérante, filtres, proposition de création. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { foldText, searchByText } from '../../packages/core/src/domain/text-search.domain.js';
import {
  PICK_GROUPS,
  exerciseMeta,
  guessExercise,
  pickExercises,
  recentExerciseIds,
  usualIncrement,
} from '../../packages/core/src/domain/exercise-search.domain.js';
import { exerciseTension } from '../../packages/core/src/domain/exercise-tension.domain.js';
import { localizeExercises } from '../../apps/web/src/lib/training/exercise-names-fr.js';
import type { Exercise } from '../../apps/web/src/lib/training/types.js';

const read = (f: string) =>
  JSON.parse(readFileSync(resolve(__dirname, '../../apps/web/public', f), 'utf8'));
const catalog = localizeExercises(read('exercises.v1.json') as Exercise[]);
const ids = (q: string, group = '') => pickExercises(catalog, q, { group }).map((e) => e.id);

describe('searchByText', () => {
  const list = ['Pommes de terre', 'Pomme', 'Œuf dur', 'Tarte aux pommes', 'Avocat'];
  const find = (q: string) => searchByText(list, q, (name) => ({ name }));

  it('accents, ligatures, pluriel et ordre des mots ignorés', () => {
    expect(foldText('Œufs à la coque (n° 1)')).toBe('oeufs a la coque n 1');
    expect(find('OEUFS')).toEqual(['Œuf dur']);
    expect(find('terre pomme')).toEqual(['Pommes de terre']);
  });

  it('nom exact, puis début du nom, puis le reste', () => {
    expect(find('pomme')).toEqual(['Pomme', 'Pommes de terre', 'Tarte aux pommes']);
  });

  it('faute de frappe tolérée seulement si rien ne correspond exactement', () => {
    expect(find('avocta')).toEqual(['Avocat']);
    expect(find('pome')).toContain('Pomme');
    expect(find('zzzz')).toEqual([]);
  });

  it('recherche vide : toute la liste, dans son ordre ; seuls petits mots : pas d’erreur', () => {
    expect(find('  ')).toEqual(list);
    expect(find('de')).toContain('Pommes de terre');
  });
});

describe('pickExercises sur le vrai catalogue', () => {
  it.each([
    ['dc haltere', 'dbbp'],
    ['curl barre ez', 'curl_ez'],
    ['tirage poitrine', 'lat'],
    ['hip thrust machine', 'hipthrust_m'],
    ['crunch', 'crunch_bw'],
    ['traction supination', 'chinup'],
    ['leg press', 'legpress'],
    ['deadlift', 'dl'],
    ['lat pulldown', 'lat'],
    ['sdt', 'dl'],
    ['devloppe couche', 'bp'],
  ])('« %s » propose %s parmi les trois premiers', (q, id) => {
    expect(ids(q).slice(0, 3)).toContain(id);
  });

  it('chaque exercice est dans au moins un filtre de muscle', () => {
    const all = new Set(PICK_GROUPS.flatMap((g) => ids('', g.key)));
    expect(catalog.filter((e) => !all.has(e.id)).map((e) => e.id)).toEqual([]);
  });

  it('chaque exercice se trouve en premier par son propre nom', () => {
    expect(catalog.filter((e) => ids(e.name)[0] !== e.id).map((e) => e.name)).toEqual([]);
  });

  it('la tension se cherche aussi : « biceps étirement », « triceps contraction »', () => {
    for (const [q, muscle, tension] of [
      ['biceps étirement', 'biceps', 'stretch'],
      ['triceps contraction', 'triceps', 'contraction'],
    ] as const) {
      const found = pickExercises(catalog, q);
      expect(found[0]!.muscles[0], q).toBe(muscle);
      expect(
        found.filter((e) => !e.muscles.includes(muscle) || exerciseTension(e) !== tension),
        q,
      ).toEqual([]);
    }
  });

  it('déjà faits d’abord, déjà présents jamais proposés', () => {
    const rows = pickExercises(catalog, '', { recent: ['hollow', 'sq'], exclude: ['sq'] });
    expect(rows[0]!.id).toBe('hollow');
    expect(rows.some((e) => e.id === 'sq')).toBe(false);
  });

  it('exercices déjà faits : du plus récent au plus ancien, sans doublon', () => {
    const at = (startedAt: string, ...list: string[]) => ({
      startedAt,
      entries: list.map((exerciseId) => ({ exerciseId })),
    });
    expect(recentExerciseIds([at('2026-01-01', 'a', 'b'), at('2026-01-03', 'c', 'a')])).toEqual([
      'c',
      'a',
      'b',
    ]);
  });
});

describe('création rapide', () => {
  it.each([
    ['Presse mollets machine', 'calves', 'machine'],
    ['Curl haltères pupitre', 'biceps', 'dumbbell'],
    ['Tirage poulie corde', 'back', 'cable'],
    ['Développé couché barre', 'chest', 'barbell'],
    ['Truc inconnu', '', 'other'],
  ])('« %s » : %s, %s', (name, muscle, equipment) => {
    expect(guessExercise(name)).toEqual({ muscle, equipment });
  });

  it('palier et ligne de description', () => {
    expect(usualIncrement('dumbbell')).toBe(2);
    expect(usualIncrement('machine')).toBe(2.5);
    expect(exerciseMeta({ id: 'x', name: 'X', muscles: ['back'], equipment: 'cable' })).toBe(
      'Dos · Poulie',
    );
    expect(exerciseMeta({ id: 'x', name: 'X', muscles: [], equipment: 'other' })).toBe('');
    expect(exerciseMeta(catalog.find((e) => e.id === 'lat')!)).toBe('Dos · Poulie · En étirement');
  });
});
