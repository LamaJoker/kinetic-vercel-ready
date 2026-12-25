import { describe, it, expect } from 'vitest';
import {
  PROGRAMS_CATALOG,
  findProgram,
  resolveProgramSession,
} from '../../packages/core/src/domain/programs-catalog.domain.js';
import { percentOf1RM } from '../../packages/core/src/domain/rpe-chart.domain.js';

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
    // Madcow demandait 5 reps ou plus à 100 % du 1RM : ses pourcentages portent sur le 5RM.
    for (const p of PROGRAMS_CATALOG)
      for (const w of p.weeks)
        for (const s of w.sessions)
          for (const e of s.exercises)
            for (const set of e.sets)
              expect(
                set.intensity * p.trainingMaxFactor,
                `${p.id} ${w.label} ${s.name} : ${set.reps} reps`,
              ).toBeLessThanOrEqual(percentOf1RM(set.reps, 10));
  });

  it('5/3/1 BBB : 5×10 à 50 % du training max après les séries principales, sauf en deload', () => {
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

  it('5/3/1 deload semaine 4 est strictement plus léger que semaine 3', () => {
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

describe('findProgram', () => {
  it('retourne null pour un id inconnu', () => {
    expect(findProgram('xxx')).toBeNull();
  });

  it("retourne l'entrée pour un id valide", () => {
    expect(findProgram('531-bbb')?.id).toBe('531-bbb');
  });
});

describe('resolveProgramSession', () => {
  it("calcule des charges multiples de l'incrément à partir du 1RM", () => {
    const program = findProgram('531-bbb')!;
    const session = program.weeks[0]!.sessions[0]!; // press day
    const resolved = resolveProgramSession(
      session,
      { overhead_press: 60 },
      program.trainingMaxFactor,
      2.5,
    );
    expect(resolved.exercises.length).toBeGreaterThan(0);
    for (const ex of resolved.exercises) {
      for (const set of ex.sets) {
        expect(set.weightKg % 2.5).toBe(0);
      }
    }
  });

  it('met 0 kg si le 1RM manque pour la lift référencée', () => {
    const program = findProgram('531-bbb')!;
    const session = program.weeks[0]!.sessions[1]!; // deadlift day
    const resolved = resolveProgramSession(session, {}, 0.9, 2.5);
    expect(resolved.exercises[0]!.sets[0]!.weightKg).toBe(0);
  });

  it('garde le flag amrap sur le dernier set principal', () => {
    const program = findProgram('531-bbb')!;
    const session = program.weeks[0]!.sessions[0]!;
    const resolved = resolveProgramSession(session, { overhead_press: 80 }, 0.9, 2.5);
    const lastSet = resolved.exercises[0]!.sets.at(-1)!;
    expect(lastSet.amrap).toBe(true);
  });
});
