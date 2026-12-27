import { describe, it, expect } from 'vitest';
import {
  encodeWorkout,
  decodeWorkout,
  matchReceived,
  type SharedWorkout,
} from '../../packages/core/src/domain/workout-share.domain.js';

/** Jeton écrit à la main : ce qu'une app plus ancienne, ou un curieux, peut envoyer. */
const token = (wire: unknown): string =>
  `v1.${Buffer.from(JSON.stringify(wire)).toString('base64url')}`;
const CURL = {
  name: 'Curl marteau maison',
  muscles: ['biceps', 'forearms'],
  equipment: 'dumbbell',
  incrementKg: 1,
  measure: 'reps',
  tension: 'stretch',
} as const;

const sample = {
  name: 'Push A — Hypertrophie',
  exercises: [
    { exerciseId: 'bp', sets: 4, targetReps: 8, targetRpe: 8 },
    { exerciseId: 'ohp', sets: 3, targetReps: 10, targetRpe: 7.5 },
  ],
};

describe('encodeWorkout / decodeWorkout', () => {
  it('roundtrip identité', () => {
    const token = encodeWorkout(sample);
    const decoded = decodeWorkout(token);
    expect(decoded).not.toBeNull();
    expect(decoded!.name).toBe(sample.name);
    expect(decoded!.exercises).toEqual(sample.exercises);
  });

  it('produit un token compact préfixé v1.', () => {
    const token = encodeWorkout(sample);
    expect(token.startsWith('v1.')).toBe(true);
    expect(token.length).toBeLessThan(300);
  });

  it('décode null sur token sans préfixe', () => {
    expect(decodeWorkout('not-a-token')).toBeNull();
    expect(decodeWorkout('v2.abcd')).toBeNull();
  });

  it('décode null sur base64 corrompu', () => {
    expect(decodeWorkout('v1.!!!not-valid-base64!!!')).toBeNull();
  });

  it('décode null si JSON invalide', () => {
    // "abc" encodé en base64url
    const corrupt = `v1.${btoa('abc').replace(/\+/g, '-').replace(/\//g, '_')}`;
    expect(decodeWorkout(corrupt)).toBeNull();
  });

  it('clamp les valeurs aberrantes', () => {
    const naughty = encodeWorkout({
      name: 'Test',
      exercises: [{ exerciseId: 'bp', sets: 99, targetReps: 999, targetRpe: 42 }],
    });
    const decoded = decodeWorkout(naughty)!;
    expect(decoded.exercises[0]!.sets).toBeLessThanOrEqual(20);
    expect(decoded.exercises[0]!.targetReps).toBeLessThanOrEqual(50);
    expect(decoded.exercises[0]!.targetRpe).toBeLessThanOrEqual(10);
  });

  it('gère les caractères Unicode (accents, emoji)', () => {
    const utf = {
      name: 'Séance "Légende" 💪',
      exercises: [{ exerciseId: 'bp', sets: 3, targetReps: 8, targetRpe: 8 }],
    };
    const decoded = decodeWorkout(encodeWorkout(utf))!;
    expect(decoded.name).toBe(utf.name);
  });
});

describe('séance entière dans le lien (10.15.1)', () => {
  const line = { sets: 3, targetReps: 10, targetRpe: 8 };

  it('supersets, effort et poids choisis, exercice créé à la main : tout revient', () => {
    const workout: SharedWorkout = {
      name: 'Bras',
      exercises: [
        { ...line, exerciseId: 'custom-curl-marteau-maison', group: 'ss4', own: CURL },
        { ...line, exerciseId: 'pushdown', group: 'ss4', targetWeightKg: 27.5 },
        { ...line, exerciseId: 'plank', targetRpe: 9, rpeChosen: true },
      ],
    };
    const back = decodeWorkout(encodeWorkout(workout))!;
    expect(back.exercises).toEqual([
      { ...workout.exercises[0], group: 'ss1' },
      { ...workout.exercises[1], group: 'ss1' },
      workout.exercises[2],
    ]);
  });

  it('un exercice du catalogue n’alourdit pas le lien', () => {
    const plain = encodeWorkout({ name: 'X', exercises: [{ ...line, exerciseId: 'bp' }] });
    expect(JSON.parse(Buffer.from(plain.slice(3), 'base64url').toString())).toEqual({
      n: 'X',
      e: [{ i: 'bp', s: 3, r: 10, p: 8 }],
    });
  });

  it('lien d’avant : lu comme avant', () => {
    expect(
      decodeWorkout(token({ n: 'Lien', e: [{ i: 'bp', s: 4, r: 6, p: 8, w: 97.5 }] })),
    ).toEqual({
      name: 'Lien',
      exercises: [{ exerciseId: 'bp', sets: 4, targetReps: 6, targetRpe: 8, targetWeightKg: 97.5 }],
    });
  });

  it('contenu piégé : écarté ou ramené à des valeurs possibles', () => {
    const back = decodeWorkout(
      token({
        n: '  Push\u202e\u0000\n\t A ',
        e: [
          null,
          'bp',
          { i: '<img src=x>' },
          { i: '__proto__' },
          { i: 'constructor' },
          { i: 'x'.repeat(151) },
          { i: 'bp', s: -4, r: 1e9, p: 'dix', w: -20, g: { a: 1 } },
          {
            i: 'custom-a',
            x: { n: ' A\nB ', m: ['biceps', 7, '<b>'], q: 'laser', c: 1e9, u: 'x', t: 3 },
          },
          { i: 'custom-b', x: { n: '', m: 'biceps' } },
        ],
      }),
    )!;
    expect(back.name).toBe('Push A');
    expect(back.exercises).toEqual([
      { exerciseId: 'bp', sets: 1, targetReps: 50, targetRpe: 8 },
      {
        exerciseId: 'custom-a',
        ...line,
        own: { name: 'A B', muscles: ['biceps'], equipment: 'other', incrementKg: 50 },
      },
      { exerciseId: 'custom-b', ...line },
    ]);
  });

  it('jamais plus de 40 exercices ; aucun exercice lisible : lien refusé', () => {
    const many = Array.from({ length: 90 }, (_, i) => ({ i: `ex${i}`, s: 3, r: 10, p: 8 }));
    expect(decodeWorkout(token({ n: 'Long', e: many }))!.exercises).toHaveLength(40);
    for (const e of [[], [null], [{ i: '' }], 'bp', {}]) {
      expect(decodeWorkout(token({ n: 'Vide', e }))).toBeNull();
    }
    expect(decodeWorkout(token([1, 2]))).toBeNull();
  });
});

describe('matchReceived : les exercices de la personne qui reçoit', () => {
  const line = { sets: 3, targetReps: 10, targetRpe: 8 };
  const catalog = [
    { id: 'bp', name: 'Développé couché' },
    { id: 'squat', name: 'Squat' },
  ];
  const receive = (exercises: SharedWorkout['exercises'], known = catalog) =>
    matchReceived({ name: 'X', exercises }, known);
  const own = { ...line, exerciseId: 'custom-curl-marteau-maison', own: CURL };

  it('catalogue : retrouvé par son identifiant, avec son nom', () => {
    expect(receive([{ ...line, exerciseId: 'bp' }])).toEqual({
      lines: [{ ...line, exerciseId: 'bp' }],
      names: ['Développé couché'],
      missing: [],
    });
  });

  it('exercice créé par l’autre : à créer ici, une seule fois', () => {
    const got = receive([own, { ...line, exerciseId: 'squat' }, own]);
    expect(got.missing).toEqual([{ ...CURL, id: 'custom-curl-marteau-maison' }]);
    expect(got.names).toEqual([CURL.name, 'Squat', CURL.name]);
    expect(got.lines.map((l) => l.exerciseId)).toEqual([own.exerciseId, 'squat', own.exerciseId]);
    expect(got.lines[0]).not.toHaveProperty('own');
  });

  it('déjà le même, ou un exercice du même nom : rien à créer', () => {
    const mine = { id: own.exerciseId, name: 'Curl Marteau  maison' };
    expect(receive([own], [...catalog, mine]).missing).toEqual([]);
    const renamed = { id: 'custom-mon-curl', name: 'curl marteau maison' };
    expect(receive([own], [...catalog, renamed]).lines[0]!.exerciseId).toBe('custom-mon-curl');
  });

  it('même identifiant pour un autre exercice : le mien n’est pas remplacé', () => {
    const mine = { id: own.exerciseId, name: 'Curl renommé par moi' };
    const got = receive([own, own], [...catalog, mine]);
    expect(got.missing.map((e) => e.id)).toEqual(['custom-curl-marteau-maison-2']);
    expect(got.lines.map((l) => l.exerciseId)).toEqual(Array(2).fill(got.missing[0]!.id));
  });

  it('lien d’avant : un nom lisible au lieu de l’identifiant', () => {
    const got = receive([
      { ...line, exerciseId: 'custom-curl-marteau-maison' },
      { ...line, exerciseId: 'inconnu_ici' },
    ]);
    expect(got.names).toEqual(['Curl marteau maison', 'Inconnu ici']);
    // Du catalogue d'une app plus récente : pas créé, il arrivera avec la mise à jour.
    expect(got.missing.map((e) => e.name)).toEqual(['Curl marteau maison']);
    expect(got.lines[1]!.exerciseId).toBe('inconnu_ici');
  });
});
