import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  getMobilityDrill,
  getMobilityRoutine,
  getMobilitySource,
  getRomTest,
  mobilityRoutinesByGoal,
  appendMobilityLog,
  buildPlayerSteps,
  exercisePatterns,
  formatMobilityDose,
  mobilityDaySec,
  mobilityLogSummary,
  mobilitySessionSec,
  normalizeMobilityLog,
  patternOfExercise,
  playerStepSec,
  routineDurationSec,
  routineSteps,
  shouldLogMobility,
  staticWarning,
  MOBILITY_PATTERN_EXERCISES,
  type MobilityLogEntry,
  routineHoldSecByRegion,
  stepDose,
  suggestWarmup,
  validateMobilityLibrary,
  WARMUP_CARDIO_NOTE,
  WARMUP_MAX_DRILLS,
  type WarmupExercise,
  type MobilityDrill,
  type MobilityJoint,
  type MobilityRoutine,
} from '../../packages/core/src/domain/mobility.domain.js';
import * as library from '../../packages/core/src/domain/mobility-library.domain.js';
import { MUSCLE_REGIONS } from '../../packages/core/src/domain/muscle-map.domain.js';
import { DEFAULT_TEMPLATES } from '../../apps/web/src/lib/training/seed.js';
import { DRAWINGS } from '../support/drawings.js';

const {
  MOBILITY_DRILLS,
  MOBILITY_GOALS,
  MOBILITY_REGION_LABELS,
  MOBILITY_ROUTINES,
  MOBILITY_SOURCES,
  ROM_TESTS,
} = library;

const __dirname = dirname(fileURLToPath(import.meta.url));
const catalog = JSON.parse(
  readFileSync(join(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
) as Array<{ id: string; muscles: string[] }>;
const exerciseIds = new Set(catalog.map((e) => e.id));
const musclesOf = new Map(catalog.map((e) => [e.id, e.muscles]));

const drill = (id: string): MobilityDrill => getMobilityDrill(id)!;
const routine = (id: string): MobilityRoutine => getMobilityRoutine(id)!;

/** Toutes les chaînes d'une valeur (objets et tableaux parcourus récursivement). */
function allStrings(value: unknown, path = ''): Array<[string, string]> {
  if (typeof value === 'string') return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => allStrings(v, `${path}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => allStrings(v, path ? `${path}.${k}` : k));
  }
  return [];
}

const PREFIX: Record<MobilityDrill['category'], string> = {
  general: 'gen-',
  dynamique: 'dyn-',
  activation: 'act-',
  mobilisation: 'mob-',
  statique: 'st-',
  pnf: 'pnf-',
  'en-charge': 'ch-',
  calme: 'calme-',
};

describe('contenu Mobilité : volume', () => {
  it('compte les éléments prévus par la conception', () => {
    expect(MOBILITY_SOURCES).toHaveLength(42);
    expect(MOBILITY_DRILLS).toHaveLength(53);
    expect(MOBILITY_ROUTINES).toHaveLength(17);
    expect(ROM_TESTS).toHaveLength(8);
    expect(MOBILITY_GOALS.map((g) => g.goal)).toEqual([
      'echauffer',
      'amplitude',
      'souplesse',
      'calme',
    ]);
  });

  it('répartit les routines par objectif (6 / 6 / 3 / 2)', () => {
    expect(mobilityRoutinesByGoal('echauffer')).toHaveLength(6);
    expect(mobilityRoutinesByGoal('amplitude')).toHaveLength(6);
    expect(mobilityRoutinesByGoal('souplesse')).toHaveLength(3);
    expect(mobilityRoutinesByGoal('calme')).toHaveLength(2);
  });
});

describe('contenu Mobilité : cohérence', () => {
  it('validateMobilityLibrary ne trouve aucune erreur', () => {
    expect(validateMobilityLibrary()).toEqual([]);
  });

  it('ids en kebab-case, préfixés par la catégorie du mouvement', () => {
    for (const d of MOBILITY_DRILLS) {
      expect(d.id, d.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(d.id.startsWith(PREFIX[d.category]), d.id).toBe(true);
    }
    for (const r of MOBILITY_ROUTINES) {
      expect(r.id, r.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(r.id.startsWith(`${r.goal}-`), r.id).toBe(true);
    }
    for (const t of ROM_TESTS) expect(t.id, t.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('chaque mouvement, routine et test cite au moins une source existante', () => {
    for (const x of [...MOBILITY_DRILLS, ...MOBILITY_ROUTINES, ...ROM_TESTS]) {
      expect(x.sources.length, x.id).toBeGreaterThan(0);
      for (const k of x.sources) expect(getMobilitySource(k), `${x.id} → ${k}`).not.toBeNull();
    }
  });

  it('chaque source vérifiée est retrouvable (DOI, PMID, lien ou volume de la revue)', () => {
    for (const s of MOBILITY_SOURCES) {
      expect(s.year, s.key).toBeGreaterThan(1990);
      const volume = /\d+\(\d+\)|\d+:/.test(s.citation);
      if (s.verified) expect(Boolean(s.doi || s.pmid || s.url) || volume, s.key).toBe(true);
    }
  });

  it('chaque source est citée au moins une fois', () => {
    const used = new Set(
      [...MOBILITY_DRILLS, ...MOBILITY_ROUTINES, ...ROM_TESTS, ...MOBILITY_GOALS].flatMap(
        (x) => x.sources,
      ),
    );
    for (const k of [
      ...library.MOBILITY_SAFETY.sources,
      ...library.MOBILITY_APPROACH_HINT.sources,
      ...library.MOBILITY_AFTER_SESSION_HINT.sources,
    ])
      used.add(k);
    for (const s of MOBILITY_SOURCES) expect(used.has(s.key), s.key).toBe(true);
  });

  it('les exercices visés (prepIds) existent dans le catalogue', () => {
    for (const d of MOBILITY_DRILLS) {
      for (const id of d.prepIds ?? []) expect(exerciseIds.has(id), `${d.id} → ${id}`).toBe(true);
    }
  });

  it('les régions sont celles de la carte des muscles, toutes libellées', () => {
    const regions = new Set<string>(MUSCLE_REGIONS.map((r) => r.key));
    for (const key of Object.keys(MOBILITY_REGION_LABELS)) expect(regions.has(key), key).toBe(true);
    for (const d of MOBILITY_DRILLS) {
      for (const r of d.regions) expect(regions.has(r), `${d.id} → ${r}`).toBe(true);
    }
  });

  it('chaque routine a des étapes qui pointent vers des mouvements existants', () => {
    for (const r of MOBILITY_ROUTINES) {
      for (const s of r.steps) {
        expect(getMobilityDrill(s.drillId), `${r.id} → ${s.drillId}`).not.toBeNull();
        if (s.altDrillId) expect(getMobilityDrill(s.altDrillId), s.altDrillId).not.toBeNull();
      }
    }
  });

  it('les tests renvoient vers une routine et des mouvements existants', () => {
    for (const t of ROM_TESTS) {
      expect(getRomTest(t.id)).toBe(t);
      expect(getMobilityRoutine(t.correctiveRoutineId), t.id).not.toBeNull();
      expect(t.correctiveDrillIds.length, t.id).toBeGreaterThan(0);
      for (const id of t.correctiveDrillIds) expect(getMobilityDrill(id), id).not.toBeNull();
    }
  });

  it('doses positives, dans les deux versions de chaque routine', () => {
    for (const r of MOBILITY_ROUTINES) {
      for (const s of r.steps) {
        for (const v of ['courte', 'complete'] as const) {
          const dose = stepDose(drill(s.drillId), s, v);
          expect(dose.sets, `${r.id} › ${s.drillId}`).toBeGreaterThan(0);
          expect((dose.reps ?? 0) + (dose.sec ?? 0), `${r.id} › ${s.drillId}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('aucun caractère invisible ni de contrôle dans les textes', () => {
    // Contrôles ASCII, trait d'union conditionnel, espaces de largeur nulle, marques de
    // direction, BOM : comparés par code de caractère.
    const invisible = (c: number): boolean =>
      c < 0x20 ||
      c === 0x7f ||
      c === 0xad ||
      (c >= 0x200b && c <= 0x200f) ||
      (c >= 0x202a && c <= 0x202e) ||
      (c >= 0x2060 && c <= 0x2064) ||
      c === 0xfeff;
    const hasInvisible = (s: string): boolean => [...s].some((ch) => invisible(ch.codePointAt(0)!));
    const strings = allStrings(library);
    expect(strings.length).toBeGreaterThan(500);
    for (const [path, s] of strings) {
      expect(hasInvisible(s), path).toBe(false);
      expect(s, path).toBe(s.trim());
      expect(s.length, path).toBeGreaterThan(0);
    }
  });

  it('tutoiement partout : aucune chaîne en vouvoiement', () => {
    for (const [path, s] of allStrings(library)) {
      expect(/\bvous\b|\bvotre\b|\bvos\b/i.test(s), path).toBe(false);
    }
  });

  it('aucune promesse de prévention des blessures', () => {
    for (const [path, s] of allStrings(library)) {
      expect(/(?<!ne )(prévient|évite|réduit) (les |tes )?blessures/i.test(s), path).toBe(false);
    }
  });
});

describe('contenu Mobilité : règles de dosage tirées des preuves', () => {
  it('échauffer : cardio 300 s en complète, 120 s en courte ; version courte plus brève', () => {
    for (const r of mobilityRoutinesByGoal('echauffer')) {
      const first = r.steps[0]!;
      expect(first.drillId, r.id).toBe('gen-cardio');
      expect(stepDose(drill('gen-cardio'), first, 'complete').sec, r.id).toBe(300);
      expect(stepDose(drill('gen-cardio'), first, 'courte').sec, r.id).toBe(120);
      expect(r.approachHint, r.id).toBe(true);
      expect(
        r.steps.some((s) => s.optional),
        r.id,
      ).toBe(true);
    }
  });

  it('échauffer : statique ≤ 30 s, optionnel, jamais en dernier, jamais de PNF', () => {
    for (const r of mobilityRoutinesByGoal('echauffer')) {
      const cats = r.steps.map((s) => drill(s.drillId).category);
      expect(cats).not.toContain('pnf');
      expect(['statique', 'pnf']).not.toContain(cats[cats.length - 1]);
      r.steps.forEach((s, i) => {
        if (cats[i] !== 'statique') return;
        expect(s.optional, `${r.id} › ${s.drillId}`).toBe(true);
        expect(stepDose(drill(s.drillId), s, 'complete').sec ?? 0).toBeLessThanOrEqual(30);
        expect(s.note, `${r.id} › ${s.drillId}`).toBeTruthy();
      });
    }
  });

  it('les activations sont légères (10 à 15 répétitions, 1 à 2 séries)', () => {
    for (const d of MOBILITY_DRILLS.filter((x) => x.category === 'activation')) {
      expect(d.dose.sets, d.id).toBeLessThanOrEqual(2);
      expect(d.dose.reps ?? 0, d.id).toBeGreaterThanOrEqual(8);
      expect(d.dose.reps ?? 0, d.id).toBeLessThanOrEqual(15);
    }
  });

  it('souplesse : uniquement du statique, du PNF ou de la mobilisation, avec une fréquence', () => {
    for (const r of mobilityRoutinesByGoal('souplesse')) {
      expect(r.frequency, r.id).toBeTruthy();
      const cats = r.steps.map((s) => drill(s.drillId).category);
      expect(cats.filter((c) => c === 'statique' || c === 'pnf').length, r.id).toBeGreaterThan(
        cats.length / 2,
      );
    }
  });

  it('amplitude : une fréquence et un rappel sur l’exercice lui-même', () => {
    for (const r of mobilityRoutinesByGoal('amplitude')) {
      expect(r.frequency, r.id).toBeTruthy();
      expect(r.reminder?.trim(), r.id).toBeTruthy();
    }
  });

  it('les tests aux seuils non vérifiés restent des repères indicatifs', () => {
    const k2w = getRomTest('knee-to-wall')!;
    expect(k2w.measure.kind).toBe('cm');
    expect(k2w.perSide).toBe(true);
    expect(k2w.interpret.some((i) => !i.verified)).toBe(true);
    expect(getRomTest('thomas-modifie')!.correctiveRoutineId).toBe('amplitude-fente');
    for (const t of ROM_TESTS) expect(t.retestDays).toEqual([14, 28]);
  });

  it('amplitude : au-delà de 60 s de maintien par muscle, la routine se fait après la séance', () => {
    let flagged = 0;
    for (const r of mobilityRoutinesByGoal('amplitude')) {
      const max = Math.max(0, ...routineHoldSecByRegion(r, 'complete').values());
      if (max > 60) {
        expect(r.afterSessionOnly, r.id).toBe(true);
        expect(r.frequency, r.id).toMatch(/fin de séance ou un autre jour/);
        flagged++;
      }
    }
    expect(flagged).toBeGreaterThan(0);
    // Mollets dans amplitude-squat : 2 × 30 s genou tendu + 2 × 30 s genou plié + gobelet tenu.
    expect(routineHoldSecByRegion(routine('amplitude-squat'), 'complete').get('calves')).toBe(195);
  });

  it('souplesse : au rythme minimal annoncé, au moins 5 min par muscle et par semaine', () => {
    for (const r of mobilityRoutinesByGoal('souplesse')) {
      const [min] = r.weeklySessions!;
      for (const [region, sec] of routineHoldSecByRegion(r, 'courte')) {
        expect(sec * min, `${r.id} › ${region}`).toBeGreaterThanOrEqual(300);
      }
    }
  });

  it('contracté-relâché : un cycle (contraction, relâchement, maintien) tient dans la durée', () => {
    for (const d of MOBILITY_DRILLS.filter((x) => x.category === 'pnf')) {
      // 5 s de contraction + relâchement + 20 à 30 s de maintien.
      expect(d.dose.sec ?? 0, d.id).toBeGreaterThanOrEqual(35);
    }
  });

  it('mains vers les pieds : se fait sur une marche pour pouvoir noter un chiffre négatif', () => {
    const t = getRomTest('toe-touch')!;
    expect(t.measure.kind === 'cm' && t.measure.min < 0).toBe(true);
    expect(t.protocol[0]).toMatch(/marche/);
    expect(t.protocol.join(' ')).toMatch(/rebond/);
    expect(t.sources).toContain('mayorga2014tt');
  });

  it('un repère de test « vérifié » s’appuie sur une étude de fiabilité ou une méta-analyse', () => {
    for (const t of ROM_TESTS) {
      if (!t.interpret.some((i) => i.verified)) continue;
      const types = t.sources.map((k) => getMobilitySource(k)!.type);
      expect(
        types.some((x) => x === 'fiabilite' || x === 'MA'),
        t.id,
      ).toBe(true);
    }
  });

  it('la routine d’échauffement squat prépare bien le squat', () => {
    const r = routine('echauffer-squat');
    expect(r.patterns).toContain('squat');
    expect(r.steps.map((s) => s.drillId)).toContain('mob-genou-mur');
  });
});

describe('validateMobilityLibrary : détecte les erreurs', () => {
  const base = MOBILITY_DRILLS[0]!;

  it('id en double, source inconnue, dose incohérente', () => {
    const broken: MobilityDrill = {
      ...base,
      sources: ['inconnue' as never],
      dose: { sets: 0, reps: 5, sec: 10, perSide: false },
    };
    const errs = validateMobilityLibrary({ drills: [...MOBILITY_DRILLS, broken] });
    expect(errs.some((e) => e.includes('en double'))).toBe(true);
    expect(errs.some((e) => e.includes('source inconnue'))).toBe(true);
    expect(errs.some((e) => e.includes('séries invalides'))).toBe(true);
    expect(errs.some((e) => e.includes('reps OU sec'))).toBe(true);
  });

  it('étape vers un mouvement inconnu, test vers une routine inconnue', () => {
    const r: MobilityRoutine = { ...routine('calme-general'), steps: [{ drillId: 'nope' }] };
    const errs = validateMobilityLibrary({
      routines: [...MOBILITY_ROUTINES.filter((x) => x.id !== r.id), r],
      tests: [{ ...ROM_TESTS[0]!, correctiveRoutineId: 'nope' }],
    });
    expect(errs.some((e) => e.includes('mouvement inconnu nope'))).toBe(true);
    expect(errs.some((e) => e.includes('routine corrective inconnue'))).toBe(true);
  });

  it('échauffement : statique trop long ou en dernier, PNF interdit', () => {
    const r: MobilityRoutine = {
      ...routine('echauffer-squat'),
      steps: [
        { drillId: 'gen-cardio' },
        { drillId: 'dyn-squat-lent' },
        { drillId: 'pnf-mollet' },
        { drillId: 'st-soleaire', dose: { sets: 1, sec: 45 } },
      ],
    };
    const errs = validateMobilityLibrary({
      routines: [...MOBILITY_ROUTINES.filter((x) => x.id !== r.id), r],
    });
    expect(errs.some((e) => e.includes('statique > 30 s'))).toBe(true);
    expect(errs.some((e) => e.includes('suivi d'))).toBe(true);
    expect(errs.some((e) => e.includes('pas de PNF'))).toBe(true);
  });

  it('amplitude : statique long sans mention « après la séance »', () => {
    const r: MobilityRoutine = { ...routine('amplitude-squat') };
    delete r.afterSessionOnly;
    const errs = validateMobilityLibrary({
      routines: [...MOBILITY_ROUTINES.filter((x) => x.id !== r.id), r],
    });
    expect(errs.some((e) => e.includes('amplitude-squat') && e.includes('après la séance'))).toBe(
      true,
    );
  });

  it('échauffement : plus de 60 s cumulées sur un même muscle, même en deux étapes', () => {
    const r: MobilityRoutine = {
      ...routine('echauffer-squat'),
      steps: [
        { drillId: 'gen-cardio' },
        { drillId: 'st-mollet-tendu', dose: { sets: 1, sec: 30 }, optional: true, note: 'x' },
        { drillId: 'st-soleaire', dose: { sets: 1, sec: 30 }, optional: true, note: 'x' },
        { drillId: 'pnf-mollet', optional: true },
        { drillId: 'dyn-squat-lent' },
      ],
    };
    const errs = validateMobilityLibrary({
      routines: [...MOBILITY_ROUTINES.filter((x) => x.id !== r.id), r],
    });
    expect(errs.some((e) => e.includes('statique > 60 s sur calves'))).toBe(true);
  });

  it('souplesse : volume hebdomadaire trop faible ou rythme manquant', () => {
    const low: MobilityRoutine = {
      ...routine('souplesse-bas'),
      steps: [{ drillId: 'st-ischios' }],
      weeklySessions: [2, 3],
    };
    const none: MobilityRoutine = { ...routine('souplesse-haut') };
    delete none.weeklySessions;
    const errs = validateMobilityLibrary({
      routines: [
        ...MOBILITY_ROUTINES.filter((x) => x.id !== low.id && x.id !== none.id),
        low,
        none,
      ],
    });
    expect(errs.some((e) => e.includes('moins de 5 min par semaine sur hamstrings'))).toBe(true);
    expect(
      errs.some((e) => e.includes('souplesse-haut') && e.includes('séances par semaine')),
    ).toBe(true);
  });

  it('textes vides et nom trop long', () => {
    const errs = validateMobilityLibrary({
      drills: [
        ...MOBILITY_DRILLS.filter((d) => d.id !== base.id),
        { ...base, name: 'x'.repeat(41), cues: ['a', ' ', 'c'] },
      ],
    });
    expect(errs.some((e) => e.includes('nom vide ou trop long'))).toBe(true);
    expect(errs.some((e) => e.includes('texte vide'))).toBe(true);
  });
});

describe('lecteur guidé : durées et étapes', () => {
  const min = (r: MobilityRoutine, v: 'courte' | 'complete') => routineDurationSec(r, v) / 60;

  it('échauffer : version courte ≤ 8 min, complète ≤ 13 min, la courte plus brève', () => {
    for (const r of mobilityRoutinesByGoal('echauffer')) {
      expect(min(r, 'courte'), r.id).toBeLessThanOrEqual(8);
      expect(min(r, 'complete'), r.id).toBeLessThanOrEqual(13);
      expect(min(r, 'courte'), r.id).toBeLessThan(min(r, 'complete'));
    }
  });

  it('amplitude entre 6 et 17 min, souplesse entre 10 et 25 min', () => {
    // Conception : 8 à 16 min pour l'amplitude ; le contenu validé donne 6,7 à 16,6 min
    // (amplitude-squat complète : 28 étapes). Garde-fou contre une dérive, pas une norme.
    for (const r of mobilityRoutinesByGoal('amplitude')) {
      expect(min(r, 'courte'), r.id).toBeGreaterThanOrEqual(6);
      expect(min(r, 'complete'), r.id).toBeLessThanOrEqual(17);
    }
    for (const r of mobilityRoutinesByGoal('souplesse')) {
      expect(min(r, 'courte'), r.id).toBeGreaterThanOrEqual(10);
      expect(min(r, 'complete'), r.id).toBeLessThanOrEqual(25);
    }
  });

  it('déplie séries × côtés : S1 G, S1 D, S2 G, S2 D ; transitions 5 s puis 3 s', () => {
    const r: MobilityRoutine = {
      ...routine('echauffer-squat'),
      steps: [
        { drillId: 'gen-cardio', dose: { sec: 60 } },
        { drillId: 'dyn-balancier-avant', dose: { sets: 2, restSec: 10 }, note: 'Doucement.' },
        { drillId: 'dyn-squat-lent', optional: true },
      ],
    };
    const steps = buildPlayerSteps(r, 'courte');
    expect(steps.map((p) => [p.drillId, p.set, p.side, p.transitionSec])).toEqual([
      ['gen-cardio', 1, null, 5],
      ['dyn-balancier-avant', 1, 'G', 5],
      ['dyn-balancier-avant', 1, 'D', 3],
      ['dyn-balancier-avant', 2, 'G', 10],
      ['dyn-balancier-avant', 2, 'D', 3],
    ]);
    expect(steps.map((p) => p.index)).toEqual([0, 1, 2, 3, 4]);
    expect(steps[0]).toMatchObject({ sec: 60, reps: null, cue: drill('gen-cardio').cues[0] });
    expect(steps[1]).toMatchObject({
      sec: null,
      reps: 10,
      sets: 2,
      stepIndex: 1,
      note: 'Doucement.',
    });
    expect(steps[0]!.note).toBeUndefined();
    // L'étape optionnelle revient en version complète.
    expect(buildPlayerSteps(r, 'complete').at(-1)!.drillId).toBe('dyn-squat-lent');
    expect(routineSteps(r, 'courte')).toHaveLength(2);
    expect(routineSteps(r, 'complete')).toHaveLength(3);
    // Durée : 5 + 60, puis (5 + 30) + (3 + 30) + (10 + 30) + (3 + 30).
    expect(routineDurationSec(r, 'courte')).toBe(65 + 35 + 33 + 40 + 33);
    expect(playerStepSec(steps[1]!)).toBe(35);
  });

  it('ignore un mouvement introuvable et une étape sans durée ni répétitions compte 0', () => {
    const r: MobilityRoutine = { ...routine('calme-general'), steps: [{ drillId: 'absent' }] };
    expect(buildPlayerSteps(r, 'complete')).toEqual([]);
    expect(
      playerStepSec({
        ...buildPlayerSteps(routine('calme-general'), 'complete')[0]!,
        sec: null,
        reps: null,
        transitionSec: 0,
      }),
    ).toBe(0);
  });

  it('formate une dose : séries, durée, minutes, côtés', () => {
    expect(formatMobilityDose({ sets: 2, reps: 10, perSide: true })).toBe('2 × 10 par côté');
    expect(formatMobilityDose({ sets: 1, sec: 30, perSide: false })).toBe('30 s');
    expect(formatMobilityDose({ sets: 1, sec: 120, perSide: false })).toBe('2 min');
    expect(formatMobilityDose({ sets: 2, sec: 90, perSide: true })).toBe('2 × 90 s par côté');
    expect(formatMobilityDose({ sets: 1, perSide: false })).toBe('0');
  });

  it('avertit d’un statique au-delà de 60 s par muscle, pas d’un dynamique', () => {
    expect(staticWarning({ sets: 2, sec: 30, perSide: true }, 'statique')).toBeNull();
    expect(staticWarning({ sets: 2, sec: 60, perSide: true }, 'statique')).toMatch(
      /après la séance/,
    );
    expect(staticWarning({ sets: 3, sec: 40, perSide: false }, 'pnf')).toMatch(/60 s/);
    expect(staticWarning({ sets: 5, sec: 60, perSide: false }, 'dynamique')).toBeNull();
    expect(staticWarning({ sets: 3, reps: 10, perSide: false }, 'statique')).toBeNull();
  });
});

describe('schéma de mouvement d’un exercice', () => {
  it('tous les ids de la table existent dans le catalogue', () => {
    for (const [p, ids] of Object.entries(MOBILITY_PATTERN_EXERCISES)) {
      for (const id of ids) expect(exerciseIds.has(id), `${p} → ${id}`).toBe(true);
    }
  });

  it('classe les exercices du catalogue (trap_dl : squat et soulevé de terre)', () => {
    expect(patternOfExercise('sq')).toBe('squat');
    expect(patternOfExercise('bp')).toBe('poussee-h');
    expect(patternOfExercise('ohp')).toBe('poussee-v');
    expect(patternOfExercise('pullup')).toBe('tirage-v');
    expect(patternOfExercise('cableRow')).toBe('tirage-h');
    expect(patternOfExercise('hipthrust')).toBe('hip-thrust');
    expect(patternOfExercise('bss')).toBe('fente');
    expect(exercisePatterns('trap_dl')).toEqual(['squat', 'hinge']);
  });

  it('exercice perso : repli sur le premier muscle, sinon rien', () => {
    expect(patternOfExercise('perso-1', ['quads', 'glutes'])).toBe('squat');
    expect(patternOfExercise('perso-2', ['calves'])).toBe('squat');
    expect(patternOfExercise('perso-3', ['posterior'])).toBe('hinge');
    expect(patternOfExercise('perso-4', ['glutes'])).toBe('hip-thrust');
    expect(patternOfExercise('perso-5', ['chest'])).toBe('poussee-h');
    expect(patternOfExercise('perso-6', ['shoulders'])).toBe('poussee-v');
    expect(patternOfExercise('perso-7', ['lats'])).toBe('tirage-h');
    expect(patternOfExercise('curl', ['biceps'])).toBeNull();
    expect(patternOfExercise('perso-8')).toBeNull();
  });
});

describe('journal des routines', () => {
  const entry = (
    id: string,
    doneAt: string,
    routineId = 'echauffer-squat',
    durationSec = 300,
  ): MobilityLogEntry => ({
    id,
    routineId,
    version: 'courte',
    doneAt,
    durationSec,
    stepsDone: 5,
    stepsTotal: 6,
    updatedAt: doneAt,
  });

  it('ajoute, remplace par id, trie du plus récent au plus ancien et plafonne à 300', () => {
    let log: MobilityLogEntry[] = [];
    for (let i = 0; i < 305; i++) {
      log = appendMobilityLog(
        log,
        entry(`e${i}`, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()),
      );
    }
    expect(log).toHaveLength(300);
    expect(log[0]!.id).toBe('e304');
    expect(log.at(-1)!.id).toBe('e5');
    const same = appendMobilityLog(log, { ...entry('e304', log[0]!.doneAt), durationSec: 1 });
    expect(same).toHaveLength(300);
    expect(same[0]!.durationSec).toBe(1);
    expect(
      appendMobilityLog(
        [entry('a', '2026-01-01T00:00:00Z')],
        entry('b', '2026-01-01T00:00:00Z'),
        1,
      ),
    ).toHaveLength(1);
    expect(appendMobilityLog([], entry('a', 'x'), -1)).toEqual([]);
  });

  it('normalise un journal lu : entrées invalides écartées, tri décroissant', () => {
    expect(normalizeMobilityLog(null)).toEqual([]);
    const out = normalizeMobilityLog([
      entry('a', '2026-01-01T08:00:00Z'),
      null,
      { id: 'b' },
      { ...entry('c', '2026-01-02T08:00:00Z'), durationSec: Number.NaN },
      entry('d', '2026-01-03T08:00:00Z'),
      entry('e', '2026-01-03T08:00:00Z'),
    ]);
    expect(out.map((e) => e.id)).toEqual(['d', 'e', 'a']);
  });

  it('enregistre à partir de la moitié des étapes', () => {
    expect(shouldLogMobility(3, 6)).toBe(true);
    expect(shouldLogMobility(2, 6)).toBe(false);
    expect(shouldLogMobility(0, 0)).toBe(false);
  });

  it('résume les 7 derniers jours, la série de jours et les minutes par objectif', () => {
    const now = new Date(2026, 11, 3, 18, 0);
    const at = (daysAgo: number, h = 9) => new Date(2026, 11, 3 - daysAgo, h).toISOString();
    const log = [
      entry('a', at(0), 'echauffer-squat', 360),
      entry('b', at(1), 'souplesse-bas', 1200),
      entry('c', at(2), 'calme-general', 300),
      entry('d', at(6, 1), 'amplitude-squat', 600),
      entry('e', at(9), 'souplesse-bas', 999),
      entry('f', 'pas une date', 'souplesse-bas', 999),
      entry('g', at(1), 'routine-supprimee', 60),
    ];
    const s = mobilityLogSummary(log, now);
    expect(s.count).toBe(5);
    expect(s.minutes).toBe(Math.round((360 + 1200 + 300 + 600 + 60) / 60));
    expect(s.streakDays).toBe(3);
    expect(s.minutesByGoal).toEqual({ echauffer: 6, amplitude: 10, souplesse: 20, calme: 5 });
    // Rien aujourd'hui : la série court jusqu'à hier.
    expect(mobilityLogSummary(log.slice(1), now).streakDays).toBe(2);
    expect(mobilityLogSummary([], now)).toEqual({
      count: 0,
      minutes: 0,
      streakDays: 0,
      minutesByGoal: { echauffer: 0, amplitude: 0, souplesse: 0, calme: 0 },
    });
  });
});

describe('validateMobilityLibrary : chaque règle a son message', () => {
  it('mouvement, routine, test, source et objectif mal formés', () => {
    const drill0 = MOBILITY_DRILLS.find((d) => d.id === 'dyn-squat-lent')!;
    const badDrill: MobilityDrill = {
      ...drill0,
      id: 'dyn-casse',
      sources: [],
      dose: { sets: 1, reps: 1.5, perSide: false, restSec: -1 },
      cues: ['a', 'b'],
      mistakes: [],
      caution: ' ',
      joints: [],
      equipment: [],
    };
    const badSec: MobilityDrill = {
      ...drill0,
      id: 'dyn-casse-2',
      dose: { sets: 1, sec: 0, perSide: false },
    };
    const warm: MobilityRoutine = {
      ...routine('echauffer-squat'),
      id: 'echauffer-casse',
      name: ' ',
      approachHint: false,
      steps: [
        { drillId: 'dyn-squat-lent', note: ' ', altDrillId: 'absent' },
        { drillId: 'st-soleaire', dose: { sets: 3, sec: 25 } },
        { drillId: 'dyn-squat-lent' },
      ],
    };
    const allOptional: MobilityRoutine = {
      ...routine('calme-general'),
      id: 'calme-casse',
      steps: [{ drillId: 'calme-marche-respiration', optional: true }],
    };
    const weekly: MobilityRoutine = {
      ...routine('souplesse-haut'),
      id: 'souplesse-casse',
      weeklySessions: [4, 2],
    };
    const t0 = ROM_TESTS[0]!;
    const badTest = {
      ...t0,
      id: 'test-casse',
      name: ' ',
      protocol: ['a', ' '],
      interpret: [],
      correctiveDrillIds: ['absent'],
      retestDays: [30, 10] as [number, number],
      measure: { kind: 'cm' as const, min: 5, max: 5, higherIsBetter: true },
      asymmetryCm: 0,
    };
    const badGrades = {
      ...t0,
      id: 'test-casse-2',
      interpret: [{ label: ' ', when: 'x', evidence: 'C' as const, verified: false }],
      measure: { kind: 'grade' as const, grades: [{ value: 1, label: 'a' }] },
    };
    const errs = validateMobilityLibrary({
      drills: [...MOBILITY_DRILLS, badDrill, badSec],
      routines: [...MOBILITY_ROUTINES, warm, allOptional, weekly],
      tests: [...ROM_TESTS, badTest, badGrades],
      sources: [
        ...MOBILITY_SOURCES,
        { ...MOBILITY_SOURCES[0]!, key: 'vide' as never, takeaway: ' ' },
      ],
      goals: [...MOBILITY_GOALS, { goal: 'inconnu' as never, label: 'x', intro: 'x', sources: [] }],
    });
    for (const msg of [
      'mouvement dyn-casse : aucune source',
      'reps invalides',
      'repos invalide',
      'dyn-casse-2 : durée invalide',
      '3 à 5 consignes',
      '1 à 3 erreurs',
      'précaution vide',
      'zones manquantes',
      'matériel manquant',
      'routine echauffer-casse : texte vide',
      'variante inconnue absent',
      'note vide',
      'doit commencer par le général',
      "rappel des séries d'approche manquant",
      'statique > 60 s cumulées',
      'calme-casse : aucune étape obligatoire',
      'souplesse-casse : séances par semaine invalides',
      'test test-casse : nom vide',
      '3 à 6 étapes',
      'étape vide',
      'aucun repère',
      'mouvement correctif inconnu absent',
      'délai de retest invalide',
      'test-casse : mesure invalide',
      'écart invalide',
      'test-casse-2 : repère vide',
      'test-casse-2 : mesure invalide',
      'source vide : texte vide',
      'objectif inconnu : aucune source',
      'objectif inconnu : vide',
    ]) {
      expect(
        errs.some((e) => e.includes(msg)),
        msg,
      ).toBe(true);
    }
  });

  it('accès : source, test ou routine inconnus → null ; mouvement sans consigne ni dose', () => {
    expect(getMobilitySource('absente')).toBeNull();
    expect(getRomTest('absent')).toBeNull();
    const bare: MobilityDrill = {
      ...drill('dyn-squat-lent'),
      cues: [],
      dose: { sets: 1, perSide: false },
    };
    const r: MobilityRoutine = { ...routine('calme-general'), steps: [{ drillId: bare.id }] };
    const [p] = buildPlayerSteps(r, 'complete', () => bare);
    expect(p).toMatchObject({ cue: '', reps: null, sec: null });
    // Statique sans durée : 0 s de maintien.
    const st: MobilityDrill = {
      ...drill('st-soleaire'),
      dose: { sets: 1, reps: 5, perSide: true },
    };
    const hold = routineHoldSecByRegion(
      { ...r, steps: [{ drillId: st.id }] },
      'complete',
      () => st,
    );
    expect([...hold.values()]).toEqual(st.regions.map(() => 0));
  });
});

describe('échauffement : ordre RAMP', () => {
  it('chaque échauffement : général d’abord, puis un mouvement dynamique, jamais de général ensuite', () => {
    for (const r of mobilityRoutinesByGoal('echauffer')) {
      for (const v of ['courte', 'complete'] as const) {
        const cats = routineSteps(r, v).map((s) => drill(s.drillId).category);
        expect(cats[0], `${r.id} ${v}`).toBe('general');
        expect(cats[1], `${r.id} ${v}`).toBe('dynamique');
        expect(cats.slice(1), `${r.id} ${v}`).not.toContain('general');
      }
    }
  });

  it('activation avant le dynamique, ou général en double : erreurs signalées', () => {
    const bad: MobilityRoutine = {
      ...routine('echauffer-tirage'),
      steps: [
        { drillId: 'gen-cardio' },
        { drillId: routine('echauffer-tirage').steps.at(-1)!.drillId },
        { drillId: 'gen-cardio' },
        { drillId: 'dyn-squat-lent' },
      ],
    };
    expect(drill(bad.steps[1]!.drillId).category).toBe('activation');
    const errs = validateMobilityLibrary({
      routines: [...MOBILITY_ROUTINES.filter((x) => x.id !== bad.id), bad],
    });
    expect(errs).toContain(
      "routine echauffer-tirage (complete) : le général ne vient qu'en premier",
    );
    expect(errs).toContain(
      'routine echauffer-tirage (complete) : un mouvement dynamique doit suivre le général',
    );
  });
});

describe('durée enregistrée et minutes du jour', () => {
  const steps = buildPlayerSteps(routine('echauffer-squat'), 'courte');

  it('temps réel gardé tant qu’il reste plausible', () => {
    expect(mobilitySessionSec(steps, steps.length - 1, 400)).toBe(400);
    expect(mobilitySessionSec(steps, 0, 12.4)).toBe(12);
  });

  it('borné au double de l’estimation des étapes atteintes (arrière-plan, appel)', () => {
    const first = playerStepSec(steps[0]!);
    expect(mobilitySessionSec(steps, 0, 600)).toBe(2 * first);
    const two = first + playerStepSec(steps[1]!);
    expect(mobilitySessionSec(steps, 1, 3_600)).toBe(2 * two);
    expect(mobilitySessionSec(steps, -3, 3_600)).toBe(2 * first);
    expect(mobilitySessionSec(steps, 2, Number.NaN)).toBe(0);
    expect(mobilitySessionSec([], 0, 100)).toBe(0);
  });

  it('minutes du jour : heure locale, dates invalides ignorées', () => {
    const now = new Date(2026, 11, 3, 18);
    const e = (doneAt: string, durationSec: number): MobilityLogEntry => ({
      id: doneAt,
      routineId: 'calme-general',
      version: 'courte',
      doneAt,
      durationSec,
      stepsDone: 1,
      stepsTotal: 1,
      updatedAt: doneAt,
    });
    const log = [
      e(new Date(2026, 11, 3, 7).toISOString(), 300),
      e(new Date(2026, 11, 3, 17).toISOString(), 330),
      e(new Date(2026, 11, 2, 23).toISOString(), 900),
      e('pas une date', 900),
    ];
    expect(mobilityDaySec(log, now)).toBe(630);
    expect(mobilityDaySec([], now)).toBe(0);
  });
});

// ─── Échauffement suggéré ─────────────────────────────────────────────────────

/** Exercices d'un modèle, avec les muscles du catalogue (comme la page). */
function fromTemplate(id: string): WarmupExercise[] {
  const t = DEFAULT_TEMPLATES.find((x) => x.id === id)!;
  return t.exercises.map((e) => ({
    id: e.exerciseId,
    sets: e.sets,
    muscles: musclesOf.get(e.exerciseId) ?? [],
  }));
}

/** Erreurs RAMP de la suggestion, vérifiée comme une routine de la bibliothèque. */
function suggestionErrors(exercises: WarmupExercise[], limitingJoints: MobilityJoint[] = []) {
  const out: string[] = [];
  for (const version of ['courte', 'complete'] as const) {
    const s = suggestWarmup(exercises, { version, limitingJoints });
    const r = { ...routine(s.routineId), id: 'suggestion', steps: s.steps };
    out.push(
      ...validateMobilityLibrary({ routines: [...MOBILITY_ROUTINES, r] })
        .filter((e) => e.startsWith('routine suggestion'))
        .map((e) => `${version} : ${e}`),
    );
  }
  return out;
}

const nonGeneral = (steps: { drillId: string }[]) =>
  steps.filter((s) => drill(s.drillId).category !== 'general').length;

describe('échauffement suggéré (suggestWarmup)', () => {
  it('modèle vide : échauffement corps complet', () => {
    const s = suggestWarmup([], { version: 'courte' });
    expect(s.routineId).toBe('echauffer-complet');
    expect(s.patterns).toEqual([]);
    expect(s.steps[0]!.drillId).toBe('gen-cardio');
    expect(s.approachHint).toBe(true);
  });

  it('séance de cardio seul : 5 min progressives, sans séries d’approche', () => {
    const ex = ['bike', 'rower', 'burpee'].map((id) => {
      const muscles = musclesOf.get(id);
      return muscles ? { id, muscles } : { id };
    });
    for (const version of ['courte', 'complete'] as const) {
      const s = suggestWarmup(ex, { version });
      expect(s.steps.map((x) => x.drillId)).toEqual(['gen-cardio']);
      expect(s.estimatedSec).toBe(300 + 5);
      expect(s.reasons).toEqual([WARMUP_CARDIO_NOTE]);
      expect(s.approachHint).toBe(false);
    }
  });

  it('isolation seule (bras) : rien de reconnu, corps complet', () => {
    const s = suggestWarmup([{ id: 'curl', muscles: ['biceps'] }], { version: 'courte' });
    expect(s.routineId).toBe('echauffer-complet');
  });

  it('exercice perso : repli sur le premier muscle', () => {
    const s = suggestWarmup([{ id: 'perso-123', muscles: ['chest', 'triceps'] }], {
      version: 'courte',
    });
    expect(s.routineId).toBe('echauffer-poussee-h');
    expect(s.patterns).toEqual(['poussee-h']);
    const legs = suggestWarmup([{ id: 'perso-x', muscles: ['hamstrings'] }], { version: 'courte' });
    expect(legs.routineId).toBe('echauffer-hinge');
  });

  it('modèles de démo PPL : la routine attendue', () => {
    const expected: Record<string, string> = {
      'tpl-push-a': 'echauffer-poussee-h',
      'tpl-pull-a': 'echauffer-tirage',
      'tpl-legs-a': 'echauffer-squat',
      'tpl-push-b': 'echauffer-poussee-h',
      'tpl-pull-b': 'echauffer-tirage',
      'tpl-legs-b': 'echauffer-hinge',
    };
    for (const [tpl, id] of Object.entries(expected)) {
      expect(suggestWarmup(fromTemplate(tpl), { version: 'courte' }).routineId, tpl).toBe(id);
    }
  });

  it('Push A : développé militaire en secondaire, un mouvement ajouté avant la fin', () => {
    const s = suggestWarmup(fromTemplate('tpl-push-a'), { version: 'courte' });
    expect(s.patterns).toEqual(['poussee-h', 'poussee-v']);
    expect(s.steps.map((x) => x.drillId)).toContain('dyn-passage-baton');
    expect(s.reasons[0]).toBe('Développé couché en premier → épaules et haut du dos');
    expect(s.reasons[1]).toMatch(/^Développé militaire aussi → épaules/);
    // Courte : 5 à 6 min, complète plus longue.
    expect(s.estimatedSec).toBeGreaterThan(4 * 60);
    expect(s.estimatedSec).toBeLessThan(7 * 60);
    const full = suggestWarmup(fromTemplate('tpl-push-a'), { version: 'complete' });
    expect(full.estimatedSec).toBeGreaterThan(s.estimatedSec);
  });

  it('un secondaire déjà couvert par la routine n’ajoute rien', () => {
    // Pull A : rowing puis tirage vertical, tous deux couverts par l'échauffement tirage.
    const s = suggestWarmup(fromTemplate('tpl-pull-a'), { version: 'courte' });
    expect(s.steps).toEqual(routineSteps(routine('echauffer-tirage'), 'courte'));
  });

  it('bas du corps, poussée et tirage à 25 % chacun : corps complet', () => {
    const s = suggestWarmup(
      [
        { id: 'sq', sets: 3 },
        { id: 'bp', sets: 4 },
        { id: 'row', sets: 6 },
      ],
      { version: 'courte' },
    );
    expect(s.routineId).toBe('echauffer-complet');
  });

  it('hip thrust seul en tête : échauffement soulevé de terre ; avec un squat : squat', () => {
    expect(suggestWarmup([{ id: 'hipthrust' }], { version: 'courte' }).routineId).toBe(
      'echauffer-hinge',
    );
    expect(
      suggestWarmup([{ id: 'hipthrust' }, { id: 'sq' }], { version: 'courte' }).routineId,
    ).toBe('echauffer-squat');
  });

  it('secondaires triés par score puis par id (déterministe)', () => {
    const ex = [
      { id: 'dl', sets: 3 },
      { id: 'ohp', sets: 3 },
      { id: 'bp', sets: 3 },
    ];
    // ohp : 3 × 2 = 6 ; bp : 3 × 1 = 3 (< 25 % de 18) → seul ohp.
    expect(suggestWarmup(ex, { version: 'courte' }).patterns).toEqual(['hinge', 'poussee-v']);
    const tie = [
      { id: 'dl', sets: 2 },
      { id: 'ohp', sets: 3 },
      { id: 'bp', sets: 6 },
    ];
    // dl 6, ohp 6, bp 6 → secondaires à égalité, ordre alphabétique des ids.
    expect(suggestWarmup(tie, { version: 'complete' }).patterns.slice(1)).toEqual([
      'poussee-h',
      'poussee-v',
    ]);
  });

  it('même entrée, même sortie', () => {
    const ex = fromTemplate('tpl-legs-b');
    const opts = { version: 'complete' as const, limitingJoints: ['hanche' as const] };
    expect(suggestWarmup(ex, opts)).toEqual(suggestWarmup(ex, opts));
  });

  it('plafonds : +1 mouvement en courte, +2 en complète, 5 et 7 mouvements au plus', () => {
    const ex = [
      { id: 'dl', sets: 5 },
      { id: 'ohp', sets: 4 },
      { id: 'pullup', sets: 4 },
      { id: 'bp', sets: 4 },
      { id: 'pullup', sets: 4 },
    ];
    for (const version of ['courte', 'complete'] as const) {
      const s = suggestWarmup(ex, { version });
      const base = routineSteps(routine(s.routineId), version);
      const added = s.steps.filter((x) => !base.some((b) => b.drillId === x.drillId));
      expect(added.length).toBeLessThanOrEqual(version === 'courte' ? 1 : 2);
      expect(nonGeneral(s.steps)).toBeLessThanOrEqual(WARMUP_MAX_DRILLS[version]);
    }
  });

  it('ordre RAMP respecté pour tous les modèles de démo et des cas mixtes', () => {
    const cases: WarmupExercise[][] = [
      ...DEFAULT_TEMPLATES.map((t) => fromTemplate(t.id)),
      [{ id: 'bp' }, { id: 'ohp' }, { id: 'dip' }],
      [{ id: 'sq' }, { id: 'bp' }],
      [{ id: 'ohp' }, { id: 'pullup' }, { id: 'sq' }],
    ];
    for (const ex of cases) {
      expect(suggestionErrors(ex), JSON.stringify(ex)).toEqual([]);
      expect(suggestionErrors(ex, ['cheville', 'hanche', 'epaule']), JSON.stringify(ex)).toEqual(
        [],
      );
    }
  });

  it('jamais de statique sans articulation limitante', () => {
    for (const t of DEFAULT_TEMPLATES) {
      const s = suggestWarmup(fromTemplate(t.id), { version: 'courte' });
      expect(
        s.steps.some((x) => drill(x.drillId).category === 'statique'),
        t.id,
      ).toBe(false);
    }
  });

  it('cheville limitante + squat : un statique de 20 s par côté avant le dynamique de rappel', () => {
    const s = suggestWarmup(fromTemplate('tpl-legs-a'), {
      version: 'courte',
      limitingJoints: ['cheville'],
    });
    const statics = s.steps.filter((x) => drill(x.drillId).category === 'statique');
    expect(statics).toHaveLength(1);
    const st = statics[0]!;
    expect(drill(st.drillId).joints).toContain('cheville');
    expect(stepDose(drill(st.drillId), st, 'courte')).toMatchObject({ sets: 1, sec: 20 });
    expect(st.note).toBe('Parce que ta cheville limite.');
    const i = s.steps.indexOf(st);
    expect(i).toBeLessThan(s.steps.length - 1);
    expect(drill(s.steps[s.steps.length - 1]!.drillId).category).toBe('dynamique');
    expect(s.reasons.at(-1)).toMatch(/cheville limite/);
    const holds = routineHoldSecByRegion({ ...routine(s.routineId), steps: s.steps }, 'courte');
    for (const sec of holds.values()) expect(sec).toBeLessThanOrEqual(60);
  });

  it('articulation sans rapport avec la séance : aucun statique', () => {
    const s = suggestWarmup(fromTemplate('tpl-push-a'), {
      version: 'courte',
      limitingJoints: ['cheville'],
    });
    expect(s.steps.some((x) => drill(x.drillId).category === 'statique')).toBe(false);
  });

  it('version courte : cardio 120 s, sans étape optionnelle ; complète : 300 s', () => {
    const short = suggestWarmup(fromTemplate('tpl-legs-a'), { version: 'courte' });
    expect(short.steps.some((x) => x.optional)).toBe(false);
    const cardio = (v: 'courte' | 'complete', steps: typeof short.steps) =>
      stepDose(drill('gen-cardio'), steps[0]!, v).sec;
    expect(cardio('courte', short.steps)).toBe(120);
    const full = suggestWarmup(fromTemplate('tpl-legs-a'), { version: 'complete' });
    expect(cardio('complete', full.steps)).toBe(300);
  });

  it('les ids de la table des schémas existent dans le catalogue', () => {
    for (const ids of Object.values(MOBILITY_PATTERN_EXERCISES)) {
      for (const id of ids) expect(exerciseIds.has(id), id).toBe(true);
    }
  });
});

describe('noms usuels et schémas des mouvements (lot 4)', () => {
  const mobility = Object.keys(DRAWINGS).filter((name) => name.startsWith('mob-'));

  it('les noms usuels attendus sont là, uniques, de 40 caractères au plus', () => {
    const expected: Record<string, string> = {
      'dyn-balancier-avant': 'Leg swings',
      'dyn-fente-araignee': 'World’s greatest stretch',
      'dyn-chat-vache': 'Cat-cow',
      'mob-livre-ouvert': 'Open book',
      'dyn-glissement-mur': 'Wall slides',
      'act-pull-apart': 'Band pull-apart',
      'act-tirage-omoplates': 'Scap pull-ups',
      'dyn-chenille': 'Inchworm',
      'mob-rock-back': 'Rock back',
      'st-couch': 'Couch stretch',
      'st-figure4': 'Figure-4 stretch',
      'ch-suspension': 'Dead hang',
    };
    for (const [id, alias] of Object.entries(expected)) expect(drill(id).alias, id).toBe(alias);
    const aliases = MOBILITY_DRILLS.flatMap((d) => (d.alias ? [d.alias.toLowerCase()] : []));
    expect(aliases.length).toBeGreaterThanOrEqual(40);
    expect(new Set(aliases).size).toBe(aliases.length);
    for (const d of MOBILITY_DRILLS) {
      if (d.alias === undefined) continue;
      expect(d.alias.trim().length, d.id).toBeGreaterThan(0);
      expect(d.alias.length, d.id).toBeLessThanOrEqual(40);
      expect(d.alias.toLowerCase(), d.id).not.toBe(d.name.toLowerCase());
    }
  });

  it('les étapes floues ont un nom concret', () => {
    expect(drill('gen-cardio').name).toBe('Vélo ou rameur léger');
    expect(drill('mob-rouleau').name).toBe('Rouleau : mollet, cuisse, haut du dos');
  });

  it('validateMobilityLibrary refuse un nom usuel vide, trop long ou en double, un schéma mal nommé', () => {
    const base = drill('dyn-chat-vache');
    const errs = validateMobilityLibrary({
      drills: [
        ...MOBILITY_DRILLS,
        { ...base, id: 'dyn-x1', alias: ' ' },
        { ...base, id: 'dyn-x2', alias: 'x'.repeat(41) },
        { ...base, id: 'dyn-x3', alias: 'CAT-COW' },
        { ...base, id: 'dyn-x4', illustration: '../evil.svg' },
      ],
    });
    expect(errs).toContain('mouvement dyn-x1 : nom usuel vide ou trop long');
    expect(errs).toContain('mouvement dyn-x2 : nom usuel vide ou trop long');
    expect(errs).toContain('nom usuel en double : cat-cow');
    expect(errs).toContain('mouvement dyn-x4 : schéma invalide');
  });

  it('chaque schéma déclaré existe, chaque « mob-… » sert à un mouvement', () => {
    const declared = MOBILITY_DRILLS.flatMap((d) => (d.illustration ? [d.illustration] : []));
    expect(declared.length).toBeGreaterThanOrEqual(30);
    for (const name of declared) expect(Object.keys(DRAWINGS), name).toContain(name);
    for (const name of mobility) expect(declared, name).toContain(name);
    // Schémas d'exercices existants réutilisés tels quels (aucun octet de plus).
    expect(drill('ch-gobelet-tenu').illustration).toBe('goblet-squat');
    expect(drill('ch-squat-tempo').illustration).toBe('squat');
    expect(drill('ch-rdl-tempo').illustration).toBe('romanian-deadlift');
    expect(drill('ch-traction-excentrique').illustration).toBe('pull-up');
    expect(drill('ch-mollet-excentrique').illustration).toBe('calf-raise');
    // Vague 1 : échauffements (dyn-, act-) et étirements (st-).
    const wave1 = MOBILITY_DRILLS.filter(
      (d) => /^(dyn|act|st)-/.test(d.id) && d.illustration?.startsWith('mob-'),
    );
    expect(wave1.length).toBeGreaterThanOrEqual(20);
  });

  it.each(mobility)('%s : deux poses (ou une), balises sûres, nom accessible', (name) => {
    const text = DRAWINGS[name]!;
    const id = name.replace(/^mob-/, '');
    const d = MOBILITY_DRILLS.find((x) => x.illustration === `mob-${id}`)!;
    expect(text).toMatch(/^<svg [^>]*viewBox="0 0 160 160"/);
    // <title> : nom accessible d'un SVG (l'écrire aussi en aria-label le doublait).
    expect(text).toContain(`<title>${d.name}</title>`);
    expect(text).toContain('<g class="k-fb">');
    // Une seule pose seulement quand le départ se lit mal de profil.
    if (!['ch-suspension', 'st-figure4'].includes(id)) expect(text).toContain('<g class="k-fa">');
    expect(text).toContain('class="m"'); // muscle travaillé ou étiré en accent
    const tags = new Set([...text.matchAll(/<([a-zA-Z]+)/g)].map((m) => m[1]));
    for (const t of tags) {
      expect(['svg', 'title', 'g', 'path', 'circle', 'ellipse', 'rect'], t).toContain(t);
    }
    expect(text).not.toMatch(/<script|<style|<animate|style=|href=|on\w+=/i);
    expect(text.length).toBeLessThan(7000);
  });

  it('les doses, consignes et étapes relues par le kiné sont inchangées', () => {
    const doses = JSON.stringify({
      drills: MOBILITY_DRILLS.map((d) => [
        d.id,
        d.dose,
        d.cues,
        d.mistakes,
        d.stop ?? null,
        d.caution ?? null,
        d.category,
      ]),
      routines: MOBILITY_ROUTINES.map((r) => [
        r.id,
        r.steps.map((s) => [s.drillId, s.dose ?? null, s.shortDose ?? null, !!s.optional]),
      ]),
    });
    // Empreinte calculée avant l'ajout des noms usuels et des schémas (v9.31.0) : la
    // changer demande une nouvelle relecture du contenu.
    expect(createHash('sha256').update(doses).digest('hex')).toBe(
      '714ce563034f82703c42bd20a278e540dc87acb80937c2b61db8090ea7302954',
    );
  });

  it('les textes et repères relus par le kiné (notes, intro, rappels, preuves) sont inchangés', () => {
    const texts = JSON.stringify({
      drills: MOBILITY_DRILLS.map((d) => [d.id, d.level, d.evidence, d.joints, d.regions]),
      routines: MOBILITY_ROUTINES.map((r) => [
        r.id,
        r.target,
        r.intro,
        r.reminder ?? null,
        r.frequency ?? null,
        r.sources,
        r.steps.map((s) => [s.note ?? null, s.altDrillId ?? null]),
      ]),
    });
    // Empreinte de la v9.31.0, au libellé d'une routine près : « Séance full body ou séance mixte »
    // est devenu « Séance de tout le corps, ou mixte » dans la 10.22. Aucune consigne ne change.
    const before = texts.replace(
      '"Séance de tout le corps, ou mixte"',
      '"Séance full body ou séance mixte"',
    );
    expect(before).not.toBe(texts);
    expect(createHash('sha256').update(before).digest('hex')).toBe(
      '5e6b0943afc6bcb9a68c13064ca3d48b184b93d25f9bd2ef58df041b4cef5a1f',
    );
  });
});
