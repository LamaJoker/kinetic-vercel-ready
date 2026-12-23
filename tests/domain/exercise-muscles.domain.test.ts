/**
 * Muscles d'un exercice : principal (muscles[0]) et secondaires — ordre, découpe,
 * normalisation de la saisie, rubrique du choix d'exercice en séance.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  MAX_EXERCISE_MUSCLES,
  MUSCLE_CATEGORIES,
  muscleCategory,
  normalizeCustomExercise,
  orderMuscles,
  splitMuscles,
} from '../../packages/core/src/domain/exercise-muscles.domain.js';
import { isKnownMuscleTag } from '../../packages/core/src/domain/muscle-map.domain.js';

const CATALOG = JSON.parse(
  readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
) as Array<{ id: string; muscles: string[] }>;

/**
 * Classement du catalogue figé AVANT la règle « muscle principal » : la nouvelle règle
 * en aurait déplacé 11 (Close Grip Bench → Triceps, Good Morning → Jambes…), au-delà
 * des 5 tolérés ; le catalogue garde donc la règle historique.
 */
const CATALOG_CATEGORIES: Record<string, string[]> = {
  Jambes: [
    'sq',
    'fsq',
    'box_sq',
    'pause_sq',
    'rdl',
    'sumo',
    'hipthrust',
    'lunges',
    'rev_lunge',
    'bss',
    'gobsquat',
    'stepup',
    'slrdl',
    'pull_through',
    'cable_glute',
    'legpress',
    'hacksquat',
    'legcurl',
    'legext',
    'calfraise',
    'seatedcalf',
    'abductor',
    'adductor',
    'glute_kick',
    'nordicham',
    'pistol',
    'box_jump',
    'jump_squat',
    'sled',
    'smith_sq',
    'beltsq',
    'pendulum',
    'legpress_h',
    'legpress_1',
    'sissy',
    'wallsit',
    'db_sq',
    'front_lunge',
    'side_lunge',
    'bb_lunge',
    'smith_lunge',
    'legcurl_seat',
    'legcurl_lie',
    'legcurl_stand',
    'db_rdl',
    'hipthrust_m',
    'hipthrust_db',
    'glute_bridge',
    'hip_abd_cable',
    'calf_press',
    'calf_smith',
    'calf_db',
    'tibialis',
    'stairs',
    'kettle_sq',
  ],
  Polyarticulaires: [
    'zercher',
    'dl',
    'rack_pull',
    'goodmorning',
    'snatch',
    'powerclean',
    'pullover',
    'farmerswalk',
    'db_snatch',
    'upright',
    'back_ext',
    'hyper_ext',
    'ghd',
    'muscleup',
    'l_sit',
    'trap_dl',
    'kettleswing',
    'kb_snatch',
    'kb_thruster',
    'tgu',
    'med_slam',
    'tire_flip',
    'yoke_walk',
    'sandbag',
    'sldl',
    'def_dl',
    'uprow_bb',
    'superman',
    'kettle_dl',
    'thruster_bb',
    'clean_jerk',
    'wallball',
  ],
  Pectoraux: [
    'bp',
    'ibp',
    'declinebp',
    'floor_press',
    'cgbp',
    'jm_press',
    'dbbp',
    'dbibp',
    'db_fly',
    'fly',
    'lowfly',
    'highfly',
    'chest_mach',
    'pecdeck',
    'dip',
    'ring_dip',
    'pushup',
    'landmine_p',
    'smith_bp',
    'smith_ibp',
    'ibp_mach',
    'dbp_mach',
    'db_dbp',
    'idb_fly',
    'dip_mach',
    'dip_assist',
    'pushup_dia',
    'pushup_inc',
    'pushup_dec',
    'pushup_wide',
  ],
  Triceps: [
    'skull',
    'ohtriext',
    'kickback',
    'triext',
    'dip_bench',
    'tri_rope',
    'tri_bar',
    'tri_oh_cable',
    'tri_1',
    'tri_mach',
    'skull_ez',
    'skull_db',
  ],
  Épaules: [
    'ohp',
    'pushpress',
    'db_ohp',
    'arnold',
    'latraise',
    'frontraise',
    'db_ext_rot',
    'cableleraise',
    'cable_ext',
    'machohp',
    'hspu',
    'kb_press',
    'log_press',
    'smith_ohp',
    'latraise_m',
    'latraise_cab1',
    'frontraise_c',
    'frontraise_d',
    'db_ohp_1',
    'ohp_seat',
  ],
  Dos: [
    'row',
    'pendlay',
    'tbrow',
    'rearraise',
    'shrug',
    'sarow',
    'lat',
    'cableRow',
    'strpulldown',
    'facepull',
    'chestRow',
    'pullup',
    'ctb',
    'invrow',
    'ring_row',
    'landmine_r',
    'lat_close',
    'lat_neutral',
    'lat_sup',
    'lat_mach',
    'chinup',
    'pullup_neutral',
    'pullup_assist',
    'row_mach',
    'row_db',
    'row_inc',
    'row_yates',
    'row_smith',
    'row_cable_1',
    'pullover_mach',
    'shrug_bb',
    'shrug_mach',
    'rear_mach',
    'rear_cable',
    'kettle_row',
    'band_pull',
  ],
  Biceps: [
    'curl',
    'hammercurl',
    'inclinecurl',
    'conccurl',
    'zottman',
    'rev_curl',
    'cablebicurl',
    'preachercurl',
    'curl_bb',
    'curl_ez',
    'curl_ez_pre',
    'curl_db_pre',
    'curl_spider',
    'curl_bayes',
    'curl_rope',
    'curl_mach',
    'curl_alt',
    'curl_wrist',
    'ext_wrist',
    'curl_rev_bb',
  ],
  'Abdos / Core': [
    'crunch',
    'woodchop',
    'pallof',
    'plank',
    'sideplan',
    'hangingLeg',
    'ttb',
    'dragon_flag',
    'abwheel',
    'deadbug',
    'rustwist',
    'crunch_bw',
    'crunch_mach',
    'crunch_rev',
    'crunch_dec',
    'crunch_bike',
    'situp',
    'legraise',
    'kneeraise',
    'hollow',
    'mountain',
    'twist_mach',
    'side_bend',
    'birddog',
  ],
  Cardio: [
    'bike',
    'rower',
    'treadmill',
    'elliptical',
    'burpee',
    'sprint',
    'jumprope',
    'assault_bike',
    'battlerope',
    'walk',
    'run_out',
    'bike_out',
    'swim',
    'jacks',
    'highknees',
  ],
};

describe('orderMuscles', () => {
  it('principal en tête, sans doublon, secondaires dans l’ordre du formulaire', () => {
    expect(orderMuscles('chest', ['shoulders', 'triceps', 'chest', 'triceps'])).toEqual([
      'chest',
      'shoulders',
      'triceps',
    ]);
    // Ordre stable quel que soit l'ordre des clics
    expect(orderMuscles('chest', ['triceps', 'shoulders'])).toEqual(
      orderMuscles('chest', ['shoulders', 'triceps']),
    );
  });

  it('garde les clés hors formulaire à la fin, dans leur ordre', () => {
    expect(orderMuscles('glutes', ['posterior', 'hamstrings', 'lats'])).toEqual([
      'glutes',
      'hamstrings',
      'posterior',
      'lats',
    ]);
  });

  it('sans principal : rien à stocker (un secondaire ne devient pas principal)', () => {
    expect(orderMuscles(null, ['triceps'])).toEqual([]);
    expect(orderMuscles('', ['triceps'])).toEqual([]);
  });
});

describe('splitMuscles', () => {
  it('liste vide, un seul muscle, plusieurs', () => {
    expect(splitMuscles([])).toEqual({ primary: null, secondaries: [] });
    expect(splitMuscles(['biceps'])).toEqual({ primary: 'biceps', secondaries: [] });
    expect(splitMuscles(['chest', 'triceps', 'shoulders'])).toEqual({
      primary: 'chest',
      secondaries: ['triceps', 'shoulders'],
    });
  });

  it('aller-retour avec orderMuscles', () => {
    const { primary, secondaries } = splitMuscles(['back', 'biceps', 'rear_delts']);
    expect(orderMuscles(primary, secondaries)).toEqual(['back', 'rear_delts', 'biceps']);
  });
});

describe('normalizeCustomExercise : muscles', () => {
  const base = { name: 'Rowing', equipment: 'barbell' as const, incrementKg: 2.5 };

  it('garde les clés de la carte (posterior, lats), dans l’ordre', () => {
    expect(
      normalizeCustomExercise({ ...base, muscles: ['posterior', 'lats', 'glutes'] }).muscles,
    ).toEqual(['posterior', 'lats', 'glutes']);
  });

  it('rejette les clés inconnues et héritées (toString, constructor)', () => {
    expect(
      normalizeCustomExercise({
        ...base,
        muscles: ['back', 'toString', 'constructor', '__proto__', 'inconnu'],
      }).muscles,
    ).toEqual(['back']);
    expect(isKnownMuscleTag('toString')).toBe(false);
    expect(isKnownMuscleTag('constructor')).toBe(false);
    expect(isKnownMuscleTag('lats')).toBe(true);
    expect(isKnownMuscleTag(42)).toBe(false);
  });

  // Comportement changé après relecture : le plafond de 6 coupait en silence les
  // muscles d'un exercice créé avant (l'ancien formulaire n'avait pas de limite).
  // Le plafond (MAX_EXERCISE_MUSCLES) ne s'applique plus qu'à l'ajout dans le formulaire.
  it(`ne coupe pas au-delà de ${MAX_EXERCISE_MUSCLES} les muscles déjà stockés`, () => {
    const muscles = ['quads', 'chest', 'shoulders', 'triceps', 'core', 'glutes', 'hamstrings'];
    expect(normalizeCustomExercise({ ...base, muscles: [...muscles, 'calves'] }).muscles).toEqual([
      ...muscles,
      'calves',
    ]);
    expect(
      normalizeCustomExercise({ ...base, muscles: ['quads', 'lower_back', 'full_body', 'quads'] })
        .muscles,
    ).toEqual(['quads', 'lower_back', 'full_body']);
  });

  it('principal inconnu : aucun secondaire ne devient principal', () => {
    expect(normalizeCustomExercise({ ...base, muscles: ['Pecs', 'triceps'] }).muscles).toEqual([]);
    expect(normalizeCustomExercise({ ...base, muscles: ['toString', 'back'] }).muscles).toEqual([]);
    expect(normalizeCustomExercise({ ...base, muscles: ['posterior', 'Pecs'] }).muscles).toEqual([
      'posterior',
    ]);
  });

  it('incrément borné et arrondi au quart de kg, 2,5 si illisible', () => {
    expect(normalizeCustomExercise({ ...base, muscles: [], incrementKg: 0.1 }).incrementKg).toBe(
      0.25,
    );
    expect(normalizeCustomExercise({ ...base, muscles: [], incrementKg: 99 }).incrementKg).toBe(50);
    expect(
      normalizeCustomExercise({ ...base, muscles: [], incrementKg: Number.NaN }).incrementKg,
    ).toBe(2.5);
  });
});

describe('muscleCategory : catalogue', () => {
  it(`classe les ${CATALOG.length} exercices du catalogue comme avant`, () => {
    expect(CATALOG).toHaveLength(244);
    const got: Record<string, string[]> = {};
    for (const e of CATALOG) (got[muscleCategory(e.muscles)] ??= []).push(e.id);
    expect(got).toEqual(CATALOG_CATEGORIES);
  });

  it('rubriques connues, dans l’ordre d’affichage', () => {
    expect(MUSCLE_CATEGORIES[0]).toBe('Polyarticulaires');
    expect(MUSCLE_CATEGORIES.at(-1)).toBe('Autre');
    expect(muscleCategory([])).toBe('Autre');
  });
});

describe('muscleCategory : exercices perso (muscle principal)', () => {
  it('rubrique du principal, même avec un secondaire d’un autre groupe', () => {
    expect(muscleCategory(['triceps', 'chest'], true)).toBe('Triceps');
    expect(muscleCategory(['chest', 'triceps', 'shoulders'], true)).toBe('Pectoraux');
    expect(muscleCategory(['hamstrings', 'back'], true)).toBe('Jambes');
    expect(muscleCategory(['core', 'hip_flexors'], true)).toBe('Abdos / Core');
    expect(muscleCategory(['conditioning'], true)).toBe('Cardio');
  });

  it('Polyarticulaires : 2 secondaires d’un autre grand groupe, ou corps entier', () => {
    expect(muscleCategory(['quads', 'glutes', 'core', 'back'], true)).toBe('Polyarticulaires');
    expect(muscleCategory(['quads', 'glutes', 'hamstrings', 'core'], true)).toBe('Jambes');
    expect(muscleCategory(['full_body'], true)).toBe('Polyarticulaires');
    expect(muscleCategory(['posterior', 'traps'], true)).toBe('Polyarticulaires');
  });

  it('principal sans grand groupe (Cardio, Avant-bras) : les secondaires ne comptent pas', () => {
    expect(muscleCategory(['conditioning', 'quads'], true)).toBe('Cardio');
    expect(muscleCategory(['conditioning', 'quads', 'calves'], true)).toBe('Cardio');
    expect(muscleCategory(['forearms', 'biceps', 'back'], true)).toBe('Biceps');
    expect(muscleCategory(['forearms', 'chest', 'quads'], true)).toBe('Biceps');
  });

  it('sans muscle : Autre ; clé inconnue en principal : Autre', () => {
    expect(muscleCategory([], true)).toBe('Autre');
    expect(muscleCategory(['inconnu', 'chest'], true)).toBe('Autre');
  });
});
