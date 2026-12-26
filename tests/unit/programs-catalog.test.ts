import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import {
  LIFT_EXERCISES,
  LIFT_NAMES,
  PROGRAMS_CATALOG,
  findProgram,
  type OneRepMaxes,
  type ProgramExerciseSpec,
} from '../../packages/core/src/domain/programs-catalog.domain.js';
import { programWeek } from '../../packages/core/src/domain/program-progress.domain.js';
import { percentOf1RM } from '../../packages/core/src/domain/rpe-chart.domain.js';

vi.mock('../../apps/web/src/router', () => ({ navigate: vi.fn() }));

/** Séries écrites comme dans les programmes d'origine : « 95×1+ » = 95 % × 1 répétition ou plus. */
const written = (ex: ProgramExerciseSpec): string =>
  ex.sets
    .map((s) => `${Math.round(s.intensity * 1000) / 10}×${s.reps}${s.amrap ? '+' : ''}`)
    .join(' ');
/** Séance → « exercice : séries », dans l'ordre, compléments à la fin. */
const day = (id: string, session: number, week = 0): Record<string, string> => {
  const s = findProgram(id)!.weeks[week]!.sessions[session]!;
  return Object.fromEntries([
    ...s.exercises.map((e) => [e.exerciseId ?? LIFT_EXERCISES[e.liftRef], written(e)] as const),
    ...(s.extras ?? []).map(
      (x) => [x.exerciseId, `${x.sets} × ${x.reps}${x.amrap ? '+' : ''}`] as const,
    ),
  ]);
};

describe('page Programmes', () => {
  it('mouvements nommés en français, comme dans le catalogue d’exercices', async () => {
    const { programsPage } = await import('../../apps/web/src/pages/programs.page.js');
    const { EXERCISE_NAMES_FR } =
      await import('../../apps/web/src/lib/training/exercise-names-fr.js');
    const page = programsPage();
    page.selectedProgram = findProgram('starting-strength') ?? null;
    const names = page.requiredLifts.map((lift) => page.liftLabel(lift));
    expect(names).toEqual([
      'Squat',
      ...['bp', 'dl', 'ohp', 'row'].map((id) => EXERCISE_NAMES_FR[id]![1]),
    ]);
  });
});

describe('PROGRAMS_CATALOG', () => {
  it('contient les 5 programmes attendus', () => {
    const ids = PROGRAMS_CATALOG.map((p) => p.id);
    expect(ids).toContain('531-bbb');
    expect(ids).toContain('starting-strength');
    expect(ids).toContain('gzclp');
    expect(ids).toContain('madcow-5x5');
    expect(ids).toContain('nsuns-531-lp');
  });

  it('chaque programme a au moins une semaine et une séance, et un trainingMaxFactor cohérent', () => {
    for (const p of PROGRAMS_CATALOG) {
      expect(p.weeks.length).toBeGreaterThan(0);
      expect(p.weeks[0]!.sessions.length).toBeGreaterThan(0);
      expect(p.trainingMaxFactor).toBeGreaterThan(0);
      expect(p.trainingMaxFactor).toBeLessThanOrEqual(1);
    }
  });

  it('aucune série ne demande plus que ce qui est faisable à l’échec (charte RTS)', () => {
    // Madcow demandait 5 reps ou plus à 100 % du 1RM : ses pourcentages portent sur le 5RM. Il
    // l'atteint en semaine 4 ; les suivantes sont de nouveaux records, c'est son principe.
    for (const p of PROGRAMS_CATALOG)
      for (const w of p.id === 'madcow-5x5' ? p.weeks.slice(0, 4) : p.weeks)
        for (const s of w.sessions)
          for (const e of s.exercises)
            for (const set of e.sets)
              expect(
                set.intensity * p.trainingMaxFactor,
                `${p.id} ${w.label} ${s.name} : ${set.reps} reps`,
              ).toBeLessThanOrEqual(percentOf1RM(set.reps, 10));
  });

  it('5/3/1 BBB : 5×10 à 50 % du training max après les séries principales, sauf semaine allégée', () => {
    const weeks = findProgram('531-bbb')!.weeks;
    for (const w of weeks.slice(0, 3))
      for (const s of w.sessions) {
        expect(s.exercises).toHaveLength(2);
        const [main, bbb] = s.exercises;
        expect(bbb!.liftRef).toBe(main!.liftRef);
        expect(bbb!.sets.map((x) => [x.intensity, x.reps])).toEqual(Array(5).fill([0.5, 10]));
      }
    for (const s of weeks[3]!.sessions) expect(s.exercises).toHaveLength(1);
  });

  it('5/3/1 : la semaine 4, allégée, est strictement plus légère que la 3', () => {
    const program = findProgram('531-bbb')!;
    const week3 = program.weeks[2]!;
    const week4 = program.weeks[3]!;
    const max3 = Math.max(
      ...week3.sessions.flatMap((s) =>
        s.exercises.flatMap((e) => e.sets.map((set) => set.intensity)),
      ),
    );
    const max4 = Math.max(
      ...week4.sessions.flatMap((s) =>
        s.exercises.flatMap((e) => e.sets.map((set) => set.intensity)),
      ),
    );
    expect(max4).toBeLessThan(max3);
  });
});

/**
 * Page d'origine de Madcow : https://www.oocities.org/elitemadcow1/5x5_Program/Linear_5x5.htm
 * Pourcentages de la série de 5 la plus lourde du lundi (« Ramping weight to top set of 5 »,
 * sauts de 12,5 %). Semaine 4 : le 5RM du moment, donc 100 %.
 */
describe('Madcow 5x5, comme l’original', () => {
  const MONDAY = '50×5 62.5×5 75×5 87.5×5 100×5';
  const FRIDAY = '50×5 62.5×5 75×5 87.5×5 102.5×3 75×8';

  it('lundi : squat, développé couché et rowing en 5 × 5 montant, sans série au maximum', () => {
    expect(day('madcow-5x5', 0, 3)).toEqual({
      sq: MONDAY,
      bp: MONDAY,
      row: MONDAY,
      hyper_ext: '2 × 10',
      situp: '4 × 10',
    });
  });

  it('mercredi : squat léger, puis militaire et soulevé de terre en 4 × 5 montant', () => {
    expect(day('madcow-5x5', 1, 3)).toEqual({
      sq: '50×5 62.5×5 75×5 75×5',
      ohp: '62.5×5 75×5 87.5×5 100×5',
      dl: '62.5×5 75×5 87.5×5 100×5',
      situp: '3 × 10',
    });
  });

  it('vendredi : 4 × 5, un triple à +2,5 %, puis 8 répétitions, et du rowing (pas de soulevé)', () => {
    expect(day('madcow-5x5', 2, 3)).toEqual({
      sq: FRIDAY,
      bp: FRIDAY,
      row: FRIDAY,
      dip: '3 × 8',
      curl_bb: '3 × 8',
      skull: '3 × 8',
    });
  });

  it('+2,5 % par semaine : le triple du vendredi est la série de 5 du lundi suivant', () => {
    const weeks = findProgram('madcow-5x5')!.weeks;
    const top = (week: number, session: number, set: number) =>
      weeks[week]!.sessions[session]!.exercises[0]!.sets[set]!;
    expect(top(3, 0, 4).intensity).toBe(1);
    for (let w = 1; w < weeks.length; w++) {
      expect(top(w - 1, 2, 4)).toMatchObject({ reps: 3 });
      expect(top(w, 0, 4)).toMatchObject({ reps: 5 });
      expect(top(w, 0, 4).intensity).toBeCloseTo(top(w - 1, 2, 4).intensity, 10);
      expect(top(w, 0, 4).intensity / top(w - 1, 0, 4).intensity).toBeCloseTo(1.025, 10);
    }
  });
});

/**
 * Feuille d'origine de nSuns, 4 jours :
 * https://docs.google.com/spreadsheets/d/1O0scKzbV22jNs3yYcNYymon4fsY7b7PQbWPjstorM4o/edit
 * Pourcentages du « training max » (90 % du 1RM) du mouvement indiqué.
 */
describe('nSuns 5/3/1 LP 4 jours, comme l’original', () => {
  it('un second exercice chaque jour, et deux jours de développé couché', () => {
    expect([0, 1, 2, 3].map((i) => day('nsuns-531-lp', i))).toEqual([
      {
        bp: '65×8 75×6 85×4 85×4 85×4 80×5 75×6 70×7 65×8+',
        ohp: '50×6 60×5 70×3 70×5 70×7 70×4 70×6 70×8',
      },
      {
        sq: '75×5 85×3 95×1+ 90×3 85×3 80×3 75×5 70×5 65×5+',
        sumo: '50×5 60×5 70×3 70×5 70×7 70×4 70×6 70×8',
      },
      {
        bp: '75×5 85×3 95×1+ 90×3 85×5 80×3 75×5 70×3 65×5+',
        cgbp: '40×6 50×5 60×3 60×5 60×7 60×4 60×6 60×8',
      },
      {
        dl: '75×5 85×3 95×1+ 90×3 85×3 80×3 75×3 70×3 65×3+',
        fsq: '35×5 45×5 55×3 55×5 55×7 55×4 55×6 55×8',
      },
    ]);
  });

  it('les seconds exercices se calculent sur le bon mouvement', () => {
    const refs = findProgram('nsuns-531-lp')!.weeks[0]!.sessions.map((s) => s.exercises[1]!);
    expect(refs.map((e) => [e.exerciseId ?? LIFT_EXERCISES[e.liftRef], e.liftRef])).toEqual([
      ['ohp', 'overhead_press'],
      ['sumo', 'deadlift'],
      ['cgbp', 'bench'],
      ['fsq', 'squat'],
    ]);
  });
});

/** Compléments : 5/3/1 « Boring But Big » (jimwendler.com), GZCLP (thefitness.wiki). */
describe('compléments des autres programmes', () => {
  const extras = (id: string, week = 0) =>
    findProgram(id)!.weeks[week]!.sessions.map((s) =>
      (s.extras ?? []).map((x) => `${x.exerciseId} ${x.sets} × ${x.reps}${x.amrap ? '+' : ''}`),
    );

  it('5/3/1 BBB : tirage les jours de développé, abdominaux les autres ; rien en semaine allégée', () => {
    expect(extras('531-bbb')).toEqual([
      ['lat 5 × 10'],
      ['situp 5 × 10'],
      ['lat 5 × 10'],
      ['situp 5 × 10'],
    ]);
    expect(extras('531-bbb', 3)).toEqual([[], [], [], []]);
  });

  it('GZCLP : un tirage léger à chaque séance, tirage vertical et rowing haltères en alternance', () => {
    expect(extras('gzclp')).toEqual([
      ['lat 3 × 15+'],
      ['row_db 3 × 15+'],
      ['lat 3 × 15+'],
      ['row_db 3 × 15+'],
    ]);
  });
});

describe('exercices des programmes', () => {
  const catalog = JSON.parse(
    readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
  ) as { id: string; equipment?: string }[];

  // Avec des haltères, « un côté à la fois » changerait l'exercice sans changer sa charge.
  it('à charge calculée : toujours à la barre', () => {
    const ids = PROGRAMS_CATALOG.flatMap((p) => p.weeks)
      .flatMap((w) => w.sessions)
      .flatMap((s) => s.exercises.map((e) => e.exerciseId ?? LIFT_EXERCISES[e.liftRef]));
    for (const id of new Set(ids))
      expect(catalog.find((e) => e.id === id)?.equipment, id).toBe('barbell');
  });

  it('chaque exercice existe au catalogue', () => {
    const used = new Set(
      PROGRAMS_CATALOG.flatMap((p) => p.weeks)
        .flatMap((w) => w.sessions)
        .flatMap((s) => [
          ...s.exercises.map((e) => e.exerciseId ?? LIFT_EXERCISES[e.liftRef]),
          ...(s.extras ?? []).map((x) => x.exerciseId),
        ]),
    );
    const known = new Set(catalog.map((e) => e.id));
    for (const id of used) expect(known.has(id), id).toBe(true);
    expect(Object.keys(LIFT_EXERCISES)).toEqual(Object.keys(LIFT_NAMES));
  });

  it('un complément n’est jamais aussi un mouvement calculé de la même séance', () => {
    for (const p of PROGRAMS_CATALOG)
      for (const s of p.weeks.flatMap((w) => w.sessions)) {
        const main = s.exercises.map((e) => e.exerciseId ?? LIFT_EXERCISES[e.liftRef]);
        for (const x of s.extras ?? []) expect(main).not.toContain(x.exerciseId);
      }
  });
});

describe('noms des séances', () => {
  const names = (id: string, week = 0) => findProgram(id)!.weeks[week]!.sessions.map((s) => s.name);

  it('en français, chacune d’après ce qu’elle travaille', () => {
    expect(names('531-bbb')).toEqual([
      'Développé militaire',
      'Soulevé de terre',
      'Développé couché',
      'Squat',
    ]);
    expect(names('starting-strength')).toEqual([
      'Corps entier A',
      'Corps entier B',
      'Corps entier A',
    ]);
    expect(names('starting-strength', 1)).toEqual([
      'Corps entier B',
      'Corps entier A',
      'Corps entier B',
    ]);
    expect(names('gzclp')).toEqual([
      'Squat lourd',
      'Développé militaire lourd',
      'Développé couché lourd',
      'Soulevé de terre lourd',
    ]);
    expect(names('madcow-5x5')).toEqual(['Jour lourd', 'Jour léger', 'Jour de record']);
    expect(names('nsuns-531-lp')).toEqual([
      'Développé couché volume',
      'Squat',
      'Développé couché lourd',
      'Soulevé de terre',
    ]);
    expect(findProgram('531-bbb')!.weeks[3]!.label).toBe('Semaine 4 — Allégée');
  });

  it('ni mot anglais dans les textes, ni jour de la semaine dans un nom : le planning le déplace', () => {
    for (const p of PROGRAMS_CATALOG) {
      const sessions = p.weeks.flatMap((w) => w.sessions.map((s) => s.name));
      for (const text of [p.summary, p.description, ...p.weeks.map((w) => w.label), ...sessions])
        expect(text, p.id).not.toMatch(
          /\b(day|press|bench|deadlift|ohp|pr|deload|amrap|upper|lower|t[123])\b/i,
        );
      for (const name of sessions) expect(name).not.toMatch(/(lun|mar|mercre|jeu|vendre)di/i);
    }
  });
});

describe('findProgram', () => {
  it('retourne null pour un id inconnu', () => {
    expect(findProgram('xxx')).toBeNull();
  });

  it("retourne l'entrée pour un id valide", () => {
    expect(findProgram('531-bbb')?.id).toBe('531-bbb');
  });
});

describe('charges calculées à partir du 1RM', () => {
  const now = new Date(2026, 11, 14, 12);
  const week = (oneRms: OneRepMaxes) =>
    programWeek({ followed: { id: '531-bbb' }, oneRms, sessions: [], now });

  it('des multiples de 2,5 kg, sur 90 % du 1RM', () => {
    const [press] = week({ overhead_press: 60 });
    const { plan } = press!.lines[0]!;
    for (const set of plan) expect(set.weightKg % 2.5).toBe(0);
    // 60 × 0,9 = 54 : 35,1 · 40,5 · 45,9, puis 27.
    expect(plan.map((s) => s.weightKg)).toEqual([35, 40, 45, 27.5, 27.5, 27.5, 27.5, 27.5]);
  });

  it('1RM inconnu : le mouvement reste, sans charge', () => {
    const { plan, verdict } = week({})[1]!.lines[0]!; // soulevé de terre
    expect(plan).toHaveLength(8);
    expect(plan.every((s) => s.weightKg === 0)).toBe(true);
    expect(verdict).toBe('demarrer');
  });

  it('« + » : seulement la dernière série lourde', () => {
    const { plan } = week({ overhead_press: 80 })[0]!.lines[0]!;
    expect(plan.map((s) => !!s.max)).toEqual([
      false,
      false,
      true,
      ...Array.from({ length: 5 }, () => false),
    ]);
  });
});
