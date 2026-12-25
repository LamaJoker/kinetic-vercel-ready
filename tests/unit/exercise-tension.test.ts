/**
 * Étirement ou contraction : tout le catalogue est rangé, et ce qui ne l'est pas l'est exprès.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  TENSION_LABEL,
  exerciseTension,
  guessTension,
  isTension,
  otherSidesId,
  type Tension,
} from '@kinetic/core';
import { exerciseDisplayName } from '../../apps/web/src/lib/training/exercise-names-fr.js';

interface Entry {
  id: string;
  name: string;
  muscles: string[];
  measure?: 'reps' | 'time' | 'distance';
}
const CATALOG = JSON.parse(
  readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
) as Entry[];
const byId = new Map(CATALOG.map((e) => [e.id, e]));
const tension = (id: string) => exerciseTension(byId.get(id));

/** Maintiens, portés, cardio et mouvements du corps entier : ni l'un ni l'autre. */
const UNCLASSIFIED =
  'snatch powerclean farmerswalk db_snatch pallof bike rower treadmill elliptical box_jump jump_squat burpee ' +
  'sprint jumprope plank sideplan deadbug l_sit kb_snatch kb_thruster tgu med_slam tire_flip yoke_walk sandbag ' +
  'assault_bike battlerope sled wallsit hollow mountain birddog walk run_out bike_out swim stairs jacks ' +
  'highknees thruster_bb clean_jerk wallball';

describe('exerciseTension', () => {
  it('tout le catalogue est rangé, sauf ce qui ne se compte pas ainsi', () => {
    const none = CATALOG.filter((e) => !exerciseTension(e)).map((e) => e.id);
    expect(none.sort()).toEqual(UNCLASSIFIED.split(' ').sort());
  });

  it.each<[Tension, string]>([
    [
      'stretch',
      'bp ibp dbbp dip pushup db_fly sq legpress bss rdl dl lat pullup ohp ohtriext skull',
    ],
    ['stretch', 'inclinecurl preachercurl legcurl_seat calfraise cableleraise rear_cable pullover'],
    ['contraction', 'fly pecdeck row cableRow facepull shrug legext legcurl hipthrust seatedcalf'],
    ['contraction', 'latraise frontraise curl hammercurl triext tri_rope strpulldown crunch'],
  ])('%s : %s', (expected, list) => {
    for (const id of list.split(' ')) expect(tension(id), id).toBe(expected);
  });

  it('même geste, autre courbe : la poulie, le banc ou la position décident', () => {
    expect([tension('latraise'), tension('cableleraise')]).toEqual(['contraction', 'stretch']);
    expect([tension('curl'), tension('inclinecurl')]).toEqual(['contraction', 'stretch']);
    expect([tension('legcurl'), tension('legcurl_seat')]).toEqual(['contraction', 'stretch']);
    expect([tension('fly'), tension('db_fly')]).toEqual(['contraction', 'stretch']);
    expect([tension('calfraise'), tension('seatedcalf')]).toEqual(['stretch', 'contraction']);
  });

  it('les deux existent pour chaque muscle, sauf les trapèzes', () => {
    const sides = (tag: string) =>
      new Set(CATALOG.filter((e) => e.muscles[0] === tag).map((e) => exerciseTension(e)));
    const both = 'chest back shoulders rear_delts biceps triceps quads hamstrings glutes calves';
    for (const tag of `${both} core`.split(' ')) {
      expect(sides(tag).has('stretch'), `${tag} : étirement`).toBe(true);
      expect(sides(tag).has('contraction'), `${tag} : contraction`).toBe(true);
    }
    expect(sides('traps').has('stretch')).toBe(false);
  });

  it('un côté à la fois : comme des deux', () => {
    expect(exerciseTension({ id: otherSidesId('cableleraise') })).toBe('stretch');
    expect(exerciseTension({ id: otherSidesId('row') })).toBe('contraction');
  });

  it('exercice perso : la tension choisie, sinon celle de son nom ; un maintien, jamais', () => {
    const mine = { id: 'custom:curl', name: 'Curl machine' };
    expect(exerciseTension(mine)).toBe('contraction');
    expect(exerciseTension({ ...mine, tension: 'stretch' })).toBe('stretch');
    expect(exerciseTension({ ...mine, tension: 'autre' as Tension })).toBe('contraction');
    expect(exerciseTension({ ...mine, measure: 'time' })).toBeNull();
    expect(exerciseTension({ id: 'custom:x', name: 'Panatta 12' })).toBeNull();
    expect(exerciseTension(undefined)).toBeNull();
  });

  it('valeur stockée relue sans confiance', () => {
    expect([isTension('stretch'), isTension('contraction')]).toEqual([true, true]);
    expect([isTension('etirement'), isTension(1), isTension(null)]).toEqual([false, false, false]);
    expect(TENSION_LABEL).toEqual({ stretch: 'En étirement', contraction: 'En contraction' });
  });
});

describe('guessTension', () => {
  it.each<[Tension | null, string]>([
    ['stretch', 'Développé incliné Panatta | Presse à cuisses 45° | Fentes bulgares | Dips lestés'],
    [
      'stretch',
      'Curl pupitre machine | Curl incliné haltères | Extension nuque corde | Skullcrusher',
    ],
    ['stretch', 'Tractions prise large | Tirage vertical | Pull-over poulie | Mollets debout'],
    ['stretch', 'Leg curl assis | Élévations latérales poulie | Écarté haltères | Soulevé roumain'],
    ['contraction', 'Butterfly | Écarté machine | Rowing haltère | Tirage horizontal | Tirage bas'],
    [
      'contraction',
      'Élévations latérales | Oiseau machine | Curl marteau | Extension triceps corde',
    ],
    ['contraction', 'Leg extension | Leg curl allongé | Hip thrust | Mollets assis | Pont fessier'],
    [null, 'Machine 4 | Abc | Vélo elliptique'],
  ])('%s : %s', (expected, names) => {
    for (const name of names.split(' | ')) expect(guessTension(name), name).toBe(expected);
  });

  it('sur les noms du catalogue : le nom seul tombe presque toujours juste', () => {
    const names = CATALOG.flatMap((e) => {
      const real = exerciseTension(e);
      return real ? [[exerciseDisplayName(e.id, e.name), real] as const] : [];
    });
    const guessed = names.filter(([name]) => guessTension(name));
    const wrong = guessed.filter(([name, real]) => guessTension(name) !== real);
    expect(guessed.length / names.length).toBeGreaterThan(0.9);
    expect(wrong.map(([name]) => name).sort()).toEqual([
      'Abduction de hanche à la poulie',
      'Curl dos à la poulie',
      'Push press',
      'Relevés de jambes au sol',
      'Roue abdominale',
    ]);
  });
});
