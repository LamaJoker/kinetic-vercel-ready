import { describe, it, expect } from 'vitest';
import {
  encodeWorkout,
  decodeWorkout,
  matchReceived,
  type SharedWorkout,
} from '../../packages/core/src/domain/workout-share.domain.js';

/** Jetons écrits à la main : ce qu'une app plus ancienne, ou un curieux, peut envoyer. */
const b64 = (wire: unknown): string => Buffer.from(JSON.stringify(wire)).toString('base64url');
const token = (wire: unknown): string => `v1.${b64(wire)}`;
const short = (...fields: Array<string | number>): string => `v2.${fields.join('.')}.z`;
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

  it('produit un token compact préfixé v2., lisible à l’œil', () => {
    expect(encodeWorkout(sample)).toBe(`v2.-${b64(sample.name)}.bp.4.8.8.ohp.3.10.7_5.z`);
  });

  it('décode null sur token sans préfixe', () => {
    expect(decodeWorkout('not-a-token')).toBeNull();
    expect(decodeWorkout('v2.abcd')).toBeNull();
  });

  it('décode null sur base64 corrompu', () => {
    expect(decodeWorkout('v1.!!!not-valid-base64!!!')).toBeNull();
    expect(decodeWorkout('v2.-!!!.bp.3.8.8.z')).toBeNull();
  });

  it('coupé par la messagerie, où que ce soit : refusé, jamais une séance incomplète', () => {
    // « z » ferme le lien : un nom qui commence par z, coupé juste après, ne trompe pas.
    const line = { sets: 3, targetReps: 8, targetRpe: 8 };
    const zed = {
      name: 'zone',
      exercises: ['zercher', 'bp', 'z'].map((exerciseId) => ({ exerciseId, ...line })),
    };
    for (const workout of [sample, zed]) {
      const whole = encodeWorkout(workout);
      expect(decodeWorkout(whole)).toMatchObject(workout);
      for (let n = 0; n < whole.length; n++) expect(decodeWorkout(whole.slice(0, n))).toBeNull();
    }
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
    expect(plain).toBe('v2.X.bp.3.10.8.z');
  });

  it('options : seulement jusqu’à la dernière qui sert', () => {
    const write = (more: object): string =>
      encodeWorkout({ name: 'X', exercises: [{ ...line, exerciseId: 'bp', ...more }] });
    expect(write({ targetWeightKg: 42.5 })).toBe('v2.X.bp.3.10.8.0.42_5.z');
    expect(write({ rpeChosen: true })).toBe('v2.X.bp.3.10.8.1.z');
    expect(write({ rpeChosen: false, group: '' })).toBe('v2.X.bp.3.10.8.z');
    expect(write({ rpeChosen: true, group: 'ss7', targetWeightKg: 80 })).toBe(
      'v2.X.bp.3.10.8.3.80.z',
    );
  });

  it('0 kg visé (poids du corps) n’est pas « aucun poids »', () => {
    const exercises = [
      { ...line, exerciseId: 'pullup', targetWeightKg: 0 },
      { ...line, exerciseId: 'dips' },
    ];
    expect(decodeWorkout(encodeWorkout({ name: 'X', exercises }))!.exercises).toEqual(exercises);
  });

  it('identifiant qui n’est pas un simple mot : gardé', () => {
    for (const exerciseId of ['7e57-uuid', 'a.b:c', '42']) {
      const back = decodeWorkout(
        encodeWorkout({ name: 'X', exercises: [{ ...line, exerciseId }] }),
      );
      expect(back!.exercises).toEqual([{ ...line, exerciseId }]);
    }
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
        ],
      }),
    )!;
    expect(back.name).toBe('Push A');
    expect(back.exercises).toEqual([{ exerciseId: 'bp', sets: 1, targetReps: 50, targetRpe: 8 }]);
  });

  it('jeton court piégé : pareil', () => {
    const back = decodeWorkout(
      short(
        `-${b64('  Push\u202e\u0000\n\t A ')}`,
        ...[9, `-${b64(['perdu'])}`], // avant tout exercice
        ...['constructor', 3, 10, 8, 'bp', 0, 1e9, 99, 7, 12000, 5],
        ...['custom-a', `-${b64([' A\nB ', ['biceps', 7, '<b>'], 'laser', 1e9, 'x', 3])}`],
        ...['custom-b', `-${b64(['', 'biceps'])}`, 'custom-c', `-${b64({ n: 'objet' })}`, '-!!!'],
        `-${b64('<img src=x>')}`,
      ),
    )!;
    expect(back.name).toBe('Push A');
    const made = { muscles: ['biceps'], equipment: 'other', incrementKg: 50 };
    expect(back.exercises).toEqual([
      {
        ...{ exerciseId: 'bp', sets: 1, targetReps: 50, targetRpe: 10 },
        ...{ rpeChosen: true, targetWeightKg: 1000 }, // superset 3, seul : dissous
      },
      { exerciseId: 'custom-a', ...line, own: { name: 'A B', ...made } },
      { exerciseId: 'custom-b', ...line },
      { exerciseId: 'custom-c', ...line },
    ]);
  });

  it('jamais plus de 40 exercices ; aucun exercice lisible : lien refusé', () => {
    const many = Array.from({ length: 90 }, (_, i) => ({ i: `ex${i}`, s: 3, r: 10, p: 8 }));
    expect(decodeWorkout(token({ n: 'Long', e: many }))!.exercises).toHaveLength(40);
    for (const e of [[], [null], [{ i: '' }], 'bp', {}]) {
      expect(decodeWorkout(token({ n: 'Vide', e }))).toBeNull();
    }
    for (const wire of [[1, 2], 'texte', 7, null]) expect(decodeWorkout(token(wire))).toBeNull();
    for (const bad of [short(), short('Vide'), short(3, 'bp', 3, 10, 8), 'v2.z'])
      expect(decodeWorkout(bad)).toBeNull();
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
