/**
 * Programme publié suivi : semaine en cours, charges de chaque séance, et ce qui les fait monter
 * ou attendre. Les chiffres attendus sont calculés à la main d'après les programmes d'origine.
 */
import { describe, expect, it } from 'vitest';
import {
  estimatedOneRms,
  programOutcome,
  programWeek,
  programWeekIndex,
  type FollowedProgram,
  type ProgramSessionLike,
  type ProgramWorkout,
} from '../../packages/core/src/domain/program-progress.domain.js';
import type { OneRepMaxes } from '../../packages/core/src/domain/programs-catalog.domain.js';

/** Lundi 5 octobre 2026, 18 h. */
const MONDAY = new Date(2026, 9, 5, 18, 0);
const later = (days: number, from = MONDAY): Date =>
  new Date(from.getFullYear(), from.getMonth(), from.getDate() + days, 18, 0);

interface Done {
  weightKg: number;
  reps: number;
}
/** Suit un programme, une séance après l'autre. */
class Athlete {
  sessions: ProgramSessionLike[] = [];
  followed: FollowedProgram;
  constructor(
    id: string,
    public oneRms: OneRepMaxes,
    weekIndex = 0,
  ) {
    this.followed = { id, weekIndex, selectedAt: MONDAY.toISOString() };
  }
  week(at: Date): ProgramWorkout[] {
    return programWeek({ ...this, now: at });
  }
  /** « 67,5×5 77,5×3 85×1+ » d'un exercice de la séance. */
  sets(at: Date, session: number, exerciseId: string): string {
    return this.line(at, session, exerciseId)
      .plan.map((p) => `${p.weightKg}×${p.reps}${p.max ? '+' : ''}`)
      .join(' ');
  }
  line(at: Date, session: number, exerciseId: string) {
    return this.week(at)[session]!.lines.find((l) => l.exerciseId === exerciseId)!;
  }
  top(at: Date, session: number, exerciseId: string): number {
    return Math.max(...this.line(at, session, exerciseId).plan.map((p) => p.weightKg));
  }
  /** Fait la séance telle qu'écrite ; `how` change une série (null : pas faite). */
  train(
    at: Date,
    session: number,
    how: (set: Done & { max?: true }, exerciseId: string, i: number) => Done | null = (s) => s,
    more: Partial<ProgramSessionLike> = {},
  ): ProgramSessionLike {
    const day = this.week(at)[session]!;
    const done: ProgramSessionLike = {
      startedAt: at.toISOString(),
      endedAt: new Date(at.getTime() + 3_600_000).toISOString(),
      ...(day.light && { lightened: true }),
      program: day.stamp,
      entries: day.lines.map((l) => ({
        exerciseId: l.exerciseId,
        sets: l.plan.flatMap((p, i) => how(p, l.exerciseId, i) ?? []),
      })),
      ...more,
    };
    this.sessions = [...this.sessions, done];
    return done;
  }
}

describe('semaine en cours', () => {
  const followed = (weekIndex: number, selectedAt = MONDAY): FollowedProgram => ({
    id: '531-bbb',
    weekIndex,
    selectedAt: selectedAt.toISOString(),
  });
  const done = (at: Date, id = '531-bbb'): ProgramSessionLike => ({
    startedAt: at.toISOString(),
    endedAt: at.toISOString(),
    program: { id, week: 0, session: 0, lifts: [] },
    entries: [{ exerciseId: 'sq', sets: [{ weightKg: 60, reps: 5 }] }],
  });

  it('avance le lundi qui suit une semaine d’entraînement, pas avant', () => {
    const sessions = [done(later(0)), done(later(1))];
    expect(programWeekIndex(followed(0), sessions, later(6))).toBe(0);
    expect(programWeekIndex(followed(0), sessions, later(7))).toBe(1);
  });

  it('une semaine sans séance ne compte pas ; quatre semaines faites : le cycle recommence', () => {
    const sessions = [done(later(0)), done(later(14)), done(later(21)), done(later(28))];
    expect(programWeekIndex(followed(0), sessions, later(14))).toBe(1);
    expect(programWeekIndex(followed(0), sessions, later(21))).toBe(2);
    expect(programWeekIndex(followed(0), sessions, later(28))).toBe(3);
    expect(programWeekIndex(followed(0), sessions, later(35))).toBe(0);
  });

  it('semaine choisie à la main : le compte repart d’elle', () => {
    const sessions = [done(later(0)), done(later(7))];
    // Choisie le mercredi : la séance du lundi de la même semaine compte pour lundi prochain.
    expect(programWeekIndex(followed(2, later(9)), sessions, later(10))).toBe(2);
    expect(programWeekIndex(followed(2, later(9)), sessions, later(14))).toBe(3);
  });

  it('séances d’avant la 10.15, d’un autre programme ou pas terminées : rien ne bouge', () => {
    const { program: _none, ...old } = done(later(0));
    const { endedAt: _open, ...running } = done(later(1));
    expect(programWeekIndex(followed(1), [old, running, done(later(2), 'gzclp')], later(7))).toBe(
      1,
    );
  });

  it('valeurs abîmées : la première semaine, jamais une erreur', () => {
    expect(programWeekIndex({ id: '531-bbb' }, [done(later(0))], later(7))).toBe(0);
    expect(programWeekIndex({ id: 'inconnu', weekIndex: 3 }, [], later(7))).toBe(0);
    expect(programWeekIndex(followed(99), [], later(0))).toBe(3);
    expect(programWeek({ followed: { id: 'x' }, oneRms: {}, sessions: [], now: MONDAY })).toEqual(
      [],
    );
  });
});

describe('première séance : d’après le 1RM', () => {
  it('nSuns, 1RM de 100 kg au développé couché : base de 90 kg', () => {
    const a = new Athlete('nsuns-531-lp', { bench: 100 });
    expect(a.sets(MONDAY, 2, 'bp')).toBe(
      '67.5×5 77.5×3 85×1+ 80×3 77.5×5 72.5×3 67.5×5 62.5×3 57.5×5+',
    );
    expect(a.sets(MONDAY, 2, 'cgbp')).toBe('35×6 45×5 55×3 55×5 55×7 55×4 55×6 55×8');
    expect(a.line(MONDAY, 2, 'bp')).toMatchObject({
      base: 90,
      oneRm: 100,
      why: 'Calculé d’après ton 1RM (100 kg).',
    });
  });

  it('5/3/1 : les 5 × 10 suivent les séries lourdes, sur la même ligne', () => {
    const a = new Athlete('531-bbb', { squat: 120 });
    // Base 108 : 65 % = 70,2 ; 75 % = 81 ; 85 % = 91,8 ; 50 % = 54.
    expect(a.sets(MONDAY, 3, 'sq')).toBe('70×5 80×5 92.5×5+ 55×10 55×10 55×10 55×10 55×10');
    expect(a.week(MONDAY)[3]!.lines).toHaveLength(1);
    expect(a.week(MONDAY).map((d) => d.light)).toEqual([false, false, false, false]);
  });

  it('GZCLP : 5 × 3 à 85 % de ton maximum sur 5 répétitions, 3 × 10 plus légers', () => {
    const a = new Athlete('gzclp', { squat: 100, bench: 80 });
    // 100 × 0,85 × 0,85 = 72,25 ; 80 × 0,85 × 0,65 = 44,2.
    expect(a.sets(MONDAY, 0, 'sq')).toBe('72.5×3 72.5×3 72.5×3 72.5×3 72.5×3+');
    expect(a.sets(MONDAY, 0, 'bp')).toBe('45×10 45×10 45×10');
  });

  it('Madcow : ton 5RM (86 % du 1RM) en semaine 4, un peu moins avant', () => {
    const at = (week: number) =>
      new Athlete('madcow-5x5', { squat: 125 }, week).sets(MONDAY, 0, 'sq');
    // 5RM = 107,5. Semaine 1 : 107,5 / 1,025³ = 99,8.
    expect(at(0)).toBe('50×5 62.5×5 75×5 87.5×5 100×5');
    expect(at(3)).toBe('55×5 67.5×5 80×5 95×5 107.5×5');
    // Commencé (ou 1RM corrigé) en semaine 9 : jamais plus que ce que tu sais faire.
    expect(at(8)).toBe('55×5 67.5×5 80×5 95×5 107.5×5');
  });

  it('effort attendu : 9 sur une série au maximum, moins sur les séries de montée', () => {
    const a = new Athlete('madcow-5x5', { squat: 125 }, 3);
    expect(a.line(MONDAY, 0, 'sq').plan.map((p) => p.rpe)).toEqual([6, 6, 6, 6, 9]);
    const n = new Athlete('nsuns-531-lp', { bench: 100 });
    expect(n.line(MONDAY, 2, 'bp').plan[2]).toMatchObject({ reps: 1, rpe: 9, max: true });
  });

  it('sans 1RM ni historique : les répétitions, sans charge inventée', () => {
    const a = new Athlete('531-bbb', {});
    const line = a.line(MONDAY, 3, 'sq');
    expect(line.plan.every((p) => p.weightKg === 0)).toBe(true);
    expect(line).toMatchObject({ base: 0, oneRm: 0, why: '' });
    expect(line.plan.map((p) => p.reps)).toEqual([5, 5, 5, 10, 10, 10, 10, 10]);
  });
});

describe('1RM estimé', () => {
  const free = (days: number, sets: Done[], exerciseId = 'bp'): ProgramSessionLike => ({
    startedAt: later(days).toISOString(),
    endedAt: later(days).toISOString(),
    entries: [{ exerciseId, sets }],
  });

  it('d’après les séries de 10 répétitions au plus, des 90 derniers jours', () => {
    const sessions = [
      free(-120, [{ weightKg: 120, reps: 5 }]),
      free(-20, [{ weightKg: 60, reps: 10 }]), // 80
      free(-10, [{ weightKg: 75, reps: 3 }]), // 82,5
      free(-5, [{ weightKg: 60, reps: 20 }]), // trop long pour en tirer un maximum
      free(-5, [{ weightKg: 90, reps: 1 }], 'sq'), // une répétition : le poids lui-même
    ];
    expect(estimatedOneRms(sessions, MONDAY)).toEqual({ bench: 83, squat: 90 });
  });

  it('il donne les charges tant que rien n’est saisi, puis le 1RM saisi prend sa place', () => {
    const a = new Athlete('gzclp', {});
    a.sessions = [free(-3, [{ weightKg: 60, reps: 10 }])]; // 80
    expect(a.sets(MONDAY, 2, 'bp')).toBe('57.5×3 57.5×3 57.5×3 57.5×3 57.5×3+');
    expect(a.line(MONDAY, 2, 'bp').why).toBe('Calculé d’après ton 1RM estimé (80 kg).');
    a.train(later(3), 2);
    // Réussi : la suite part de ce qui a été fait, pas d'une nouvelle estimation.
    expect(a.top(later(10), 2, 'bp')).toBe(60);
    a.oneRms = { bench: 100 };
    expect(a.top(later(10), 2, 'bp')).toBe(72.5);
    expect(a.line(later(10), 2, 'bp').why).toBe('Calculé d’après ton 1RM (100 kg).');
  });
});

describe('Starting Strength', () => {
  const plan = [0, 2, 4, 7, 9, 11, 14, 16, 18];
  /** Séance de chaque date : A, B, A, puis B, A, B, etc. ; toujours la bonne case. */
  const slot = (i: number) => i % 3;

  it('réussi : +2,5 kg à chaque séance, mouvement par mouvement', () => {
    const a = new Athlete('starting-strength', { squat: 100, deadlift: 120, bench: 80 });
    expect(a.sets(MONDAY, 0, 'sq')).toBe('80×5 80×5 80×5');
    expect(a.sets(MONDAY, 0, 'dl')).toBe('97.5×5'); // 120 × 0,82 = 98,4
    const squats = plan.map((d, i) => {
      const kg = a.top(later(d), slot(i), 'sq');
      a.train(later(d), slot(i));
      return kg;
    });
    expect(squats).toEqual([80, 82.5, 85, 87.5, 90, 92.5, 95, 97.5, 100]);
    // Soulevé : seulement aux séances A, 5 fois en 9 séances.
    expect(a.sets(later(23), 1, 'dl')).toBe('110×5');
  });

  it('répétitions manquées : même charge ; deux fois de suite : −10 %, puis ça remonte', () => {
    const a = new Athlete('starting-strength', { squat: 100 });
    const miss = (s: Done, id: string, i: number) =>
      id === 'sq' && i === 2 ? { ...s, reps: 4 } : s;
    a.train(later(0), 0, miss);
    expect(a.line(later(2), 1, 'sq')).toMatchObject({
      why: 'Répétitions manquées à 80 kg : même charge.',
    });
    expect(a.top(later(2), 1, 'sq')).toBe(80);
    a.train(later(2), 1, miss);
    expect(a.top(later(4), 2, 'sq')).toBe(72.5);
    expect(a.line(later(4), 2, 'sq').why).toMatch(/^Deux séances ratées à 80 kg : −10 %/);
    a.train(later(4), 2);
    expect(a.top(later(7), 0, 'sq')).toBe(75);
    // Ratée une fois, réussie, ratée une fois : jamais deux de suite, la charge ne baisse pas.
    a.train(later(7), 0, miss);
    expect(a.top(later(9), 1, 'sq')).toBe(75);
    a.train(later(9), 1);
    a.train(later(11), 2, miss);
    expect(a.top(later(14), 0, 'sq')).toBe(77.5);
  });

  it('autre charge que prévu : la suite repart de celle qui a été faite', () => {
    const lighter = new Athlete('starting-strength', { squat: 100 });
    lighter.train(later(0), 0, (s) => ({ ...s, weightKg: 70 }));
    expect(lighter.top(later(2), 1, 'sq')).toBe(72.5);
    const heavier = new Athlete('starting-strength', { squat: 100 });
    heavier.train(later(0), 0, (s) => ({ ...s, weightKg: 90 }));
    expect(heavier.top(later(2), 1, 'sq')).toBe(92.5);
    // Une série de plus, plus lourde, pour essayer : ce n'est pas la charge des trois séries.
    const single = new Athlete('starting-strength', { squat: 100 });
    const s = single.train(later(0), 0);
    (s.entries[0]!.sets as Done[]).push({ weightKg: 100, reps: 1 });
    expect(single.top(later(2), 1, 'sq')).toBe(82.5);
  });

  it('exercice sauté : sa charge ne bouge pas', () => {
    const a = new Athlete('starting-strength', { squat: 100, bench: 80 });
    a.train(later(0), 0, (s, id) => (id === 'bp' ? null : s));
    expect(a.top(later(4), 2, 'bp')).toBe(65); // 80 × 0,8 = 64
    expect(a.top(later(4), 2, 'sq')).toBe(82.5);
  });
});

describe('GZCLP', () => {
  it('chaque mouvement a deux charges, lourde et modérée, qui montent séparément', () => {
    const a = new Athlete('gzclp', { squat: 100, bench: 80 });
    a.train(later(0), 0); // squat lourd 72,5, développé couché modéré 45
    a.train(later(3), 2); // développé couché lourd 57,5, squat modéré 55
    expect(a.top(later(7), 0, 'sq')).toBe(77.5);
    expect(a.top(later(7), 0, 'bp')).toBe(47.5);
    expect(a.top(later(7), 2, 'bp')).toBe(60);
    expect(a.top(later(7), 2, 'sq')).toBe(60);
    expect(a.line(later(7), 0, 'sq').why).toBe('Réussi à 72,5 kg : +5 kg.');
  });

  it('lourd : 5 × 3, puis 6 × 2, puis 10 × 1 à la même charge, et on repart plus léger', () => {
    const a = new Athlete('gzclp', { squat: 100 });
    const less = (total: number) => (s: Done, _id: string, i: number) => (i < total ? s : null);
    a.train(later(0), 0, less(4)); // 12 répétitions sur 15
    expect(a.sets(later(7), 0, 'sq')).toBe('72.5×2 72.5×2 72.5×2 72.5×2 72.5×2 72.5×2+');
    expect(a.line(later(7), 0, 'sq').why).toBe(
      '12 répétitions sur 15 à 72,5 kg : même charge, en 6 × 2.',
    );
    a.train(later(7), 0); // réussi : la charge remonte, toujours en 6 × 2
    expect(a.sets(later(14), 0, 'sq')).toBe('77.5×2 77.5×2 77.5×2 77.5×2 77.5×2 77.5×2+');
    a.train(later(14), 0, less(5));
    expect(a.sets(later(21), 0, 'sq').split(' ')).toHaveLength(10);
    expect(a.top(later(21), 0, 'sq')).toBe(77.5);
    a.train(later(21), 0, (s, _id, i) => (i < 9 ? { ...s, reps: 1 } : null));
    // Une répétition à 77,5 kg : 80,1 kg de 1RM estimé, 72 % : 57,9.
    expect(a.sets(later(28), 0, 'sq')).toBe('57.5×3 57.5×3 57.5×3 57.5×3 57.5×3+');
  });

  it('modéré : 3 × 10, 3 × 8, 3 × 6, puis 3 × 10 à 7,5 kg de plus que la dernière fois', () => {
    const a = new Athlete('gzclp', { bench: 100 });
    const short = (s: Done, id: string, i: number) =>
      id === 'bp' && i === 2 ? { ...s, reps: s.reps - 2 } : s;
    expect(a.sets(later(0), 0, 'bp')).toBe('55×10 55×10 55×10'); // 100 × 0,85 × 0,65 = 55,25
    a.train(later(0), 0, short);
    expect(a.sets(later(7), 0, 'bp')).toBe('55×8 55×8 55×8');
    for (const d of [7, 14, 21, 28]) a.train(later(d), 0); // 55, 57,5, 60, 62,5
    expect(a.sets(later(35), 0, 'bp')).toBe('65×8 65×8 65×8');
    a.train(later(35), 0, short);
    for (const d of [42, 49]) a.train(later(d), 0); // 3 × 6 à 65, 67,5
    expect(a.sets(later(56), 0, 'bp')).toBe('70×6 70×6 70×6');
    a.train(later(56), 0, short);
    expect(a.sets(later(63), 0, 'bp')).toBe('62.5×10 62.5×10 62.5×10');
  });

  it('répétitions de la série au maximum comptées : 3, 3, 3, 2 et 4 font bien 15', () => {
    const a = new Athlete('gzclp', { squat: 100 });
    a.train(later(0), 0, (s, id, i) => (id === 'sq' ? { ...s, reps: [3, 3, 3, 2, 4][i]! } : s));
    expect(a.top(later(7), 0, 'sq')).toBe(77.5);
  });
});

describe('Madcow', () => {
  it('douze semaines réussies : +2,5 % chaque semaine, puis un nouveau cycle depuis le record', () => {
    const a = new Athlete('madcow-5x5', { squat: 125, bench: 100, row: 80, deadlift: 150 });
    const mondays: number[] = [];
    const triples: number[] = [];
    for (let w = 0; w < 12; w++) {
      mondays.push(a.top(later(w * 7), 0, 'sq'));
      a.train(later(w * 7), 0);
      a.train(later(w * 7 + 2), 1);
      triples.push(a.top(later(w * 7 + 4), 2, 'sq'));
      a.train(later(w * 7 + 4), 2);
    }
    // 107,5 × 1,025 ^ (semaine − 4), au disque de 2,5 kg le plus proche.
    expect(mondays).toEqual([
      100, 102.5, 105, 107.5, 110, 112.5, 115, 117.5, 122.5, 125, 127.5, 130,
    ]);
    // « The Friday triple is always the next week's Monday set of 5 ».
    expect(triples.slice(0, -1)).toEqual(mondays.slice(1));
    // Nouveau cycle : 107,5 × 1,025 ^ 8 = 131 au record ; semaine 1 à 131 / 1,025³ = 121,6.
    expect(a.top(later(84), 0, 'sq')).toBe(122.5);
    expect(a.line(later(84), 0, 'sq').why).toBe(
      'Nouveau cycle, d’après ta meilleure série de 5 (130 kg).',
    );
  });

  it('répétitions manquées : la charge attend, puis reprend sa montée', () => {
    const a = new Athlete('madcow-5x5', { squat: 125, bench: 100 }, 3);
    a.train(later(0), 0, (s, id, i) => (id === 'sq' && i === 4 ? { ...s, reps: 3 } : s));
    a.train(later(2), 1);
    a.train(later(4), 2);
    expect(a.top(later(7), 0, 'sq')).toBe(107.5);
    expect(a.line(later(7), 0, 'sq').why).toBe(
      'Répétitions manquées : même charge d’une semaine à l’autre.',
    );
    // Le développé couché, lui, a réussi : 86 × 1,025 = 88,2.
    expect(a.top(later(7), 0, 'bp')).toBe(87.5);
    a.train(later(7), 0);
    a.train(later(11), 2);
    expect(a.top(later(14), 0, 'sq')).toBe(110);
  });

  it('triple du vendredi manqué : lundi reste à la charge de la semaine passée', () => {
    const a = new Athlete('madcow-5x5', { squat: 125 }, 3);
    a.train(later(0), 0);
    a.train(later(4), 2, (s, id, i) => (id === 'sq' && i === 4 ? { ...s, reps: 2 } : s));
    expect(a.top(later(7), 0, 'sq')).toBe(107.5);
  });

  it('série la plus lourde sautée : la charge attend ; faite plus léger : elle repart de là', () => {
    const skipped = new Athlete('madcow-5x5', { squat: 125 }, 3);
    skipped.train(later(0), 0, (s, _id, i) => (i === 4 ? null : s));
    expect(skipped.top(later(7), 0, 'sq')).toBe(107.5);
    const lighter = new Athlete('madcow-5x5', { squat: 125 }, 3);
    lighter.train(later(0), 0, (s, _id, i) => (i === 4 ? { ...s, weightKg: 100 } : s));
    expect(lighter.top(later(7), 0, 'sq')).toBe(102.5);
  });

  it('jour léger : le squat à 75 % ne passe pas pour un recul', () => {
    const a = new Athlete('madcow-5x5', { squat: 125 }, 3);
    a.train(later(0), 0);
    a.train(later(2), 1);
    expect(a.top(later(7), 0, 'sq')).toBe(110);
  });

  it('revenir en arrière à la main allège, sans perdre la base', () => {
    const a = new Athlete('madcow-5x5', { squat: 125 }, 3);
    for (const w of [0, 7, 14]) a.train(later(w), 0);
    expect(a.top(later(21), 0, 'sq')).toBe(115); // semaine 7 : 115,8
    a.followed = { ...a.followed, weekIndex: 2, selectedAt: later(21).toISOString() };
    expect(a.top(later(21), 0, 'sq')).toBe(105);
  });

  it('1RM corrigé en semaine 8 : la semaine repart du vrai maximum, pas de 10 % au-dessus', () => {
    const a = new Athlete('madcow-5x5', { squat: 125 }, 6);
    a.train(later(0), 0);
    a.oneRms = { squat: 140 };
    expect(a.top(later(7), 0, 'sq')).toBe(120); // 140 × 0,86 = 120,4
    a.train(later(7), 0);
    expect(a.top(later(14), 0, 'sq')).toBe(122.5); // 123,4
  });
});

describe('5/3/1', () => {
  const cycle = (a: Athlete, from: number, how?: Parameters<Athlete['train']>[2]) => {
    for (let w = 0; w < 4; w++)
      [0, 1, 3, 4].forEach((d, i) => a.train(later(from + w * 7 + d), i, w < 3 ? how : undefined));
  };

  it('un cycle réussi : +5 kg de base au squat, +2,5 kg au développé, rien pendant le cycle', () => {
    const a = new Athlete('531-bbb', { squat: 120, overhead_press: 60 });
    expect(a.line(later(4), 3, 'sq').base).toBe(108);
    cycle(a, 0);
    expect(new Set(a.sessions.flatMap((s) => s.program!.lifts.map((l) => l.base)))).toEqual(
      new Set([54, 0, 108]),
    );
    expect(a.line(later(28), 3, 'sq').base).toBe(113);
    expect(a.line(later(28), 0, 'ohp').base).toBe(56.5);
    expect(a.line(later(28), 3, 'sq').why).toBe(
      'Série au maximum réussie : base à +5 kg d’un cycle à l’autre.',
    );
    cycle(a, 28);
    expect(a.line(later(56), 3, 'sq').base).toBe(118);
  });

  it('la semaine 4 est allégée, et marquée comme telle', () => {
    const a = new Athlete('531-bbb', { squat: 120 }, 3);
    expect(a.week(MONDAY).every((d) => d.light)).toBe(true);
    expect(a.sets(MONDAY, 3, 'sq')).toBe('42.5×5 55×5 65×5');
    expect(a.train(MONDAY, 3).lightened).toBe(true);
  });

  it('série au maximum ratée : la base redescend au cycle d’après, d’après ce qui a été fait', () => {
    const a = new Athlete('531-bbb', { squat: 120 });
    // Semaine 1 : 3 répétitions au lieu de 5 à 92,5 kg, soit 101,8 kg de 1RM ; 90 % = 91,6.
    a.train(later(4), 3, (s, _id, i) => (i === 2 ? { ...s, reps: 3 } : s));
    a.train(later(11), 3);
    a.train(later(18), 3);
    a.train(later(25), 3);
    expect(a.line(later(32), 3, 'sq').base).toBeCloseTo(91.58, 1);
    expect(a.line(later(32), 3, 'sq').why).toBe(
      '3 répétitions sur 5 à 92,5 kg : base revue à la baisse.',
    );
  });

  it('dernière série au maximum pas faite : même base, sans punition', () => {
    const a = new Athlete('531-bbb', { squat: 120 });
    a.train(later(18), 3); // semaine 1
    a.train(later(25), 3);
    a.train(later(32), 3, (s, _id, i) => (i === 2 ? null : s));
    a.train(later(39), 3);
    expect(a.line(later(46), 3, 'sq')).toMatchObject({
      base: 108,
      why: 'Série au maximum pas faite : même base.',
    });
  });

  it('refaire une semaine à la main n’est pas un nouveau cycle ; revenir à la première, si', () => {
    const a = new Athlete('531-bbb', { squat: 120 });
    for (const d of [4, 11, 18]) a.train(later(d), 3);
    a.followed = { ...a.followed, weekIndex: 1, selectedAt: later(20).toISOString() };
    expect(a.line(later(20), 3, 'sq').base).toBe(108);
    a.followed = { ...a.followed, weekIndex: 0, selectedAt: later(20).toISOString() };
    expect(a.line(later(20), 3, 'sq').base).toBe(113);
  });
});

describe('nSuns', () => {
  const reps = (n: number) => (s: Done & { max?: true }) =>
    s.max && s.reps === 1 ? { ...s, reps: n } : s;
  const after = (n: number, exerciseId: string, session: number, d: number) => {
    const a = new Athlete('nsuns-531-lp', { bench: 100, squat: 120, deadlift: 150 });
    a.train(later(d), session, reps(n));
    return a.line(later(7 + d), session, exerciseId);
  };

  it('la série à 95 % règle la semaine suivante', () => {
    expect([1, 2, 3, 4, 5, 6, 9].map((n) => after(n, 'bp', 2, 3).base)).toEqual([
      90, 92.5, 92.5, 92.5, 92.5, 95, 95,
    ]);
    expect([1, 2, 3, 4, 5, 6, 9].map((n) => after(n, 'sq', 1, 1).base)).toEqual([
      108, 110.5, 110.5, 113, 113, 115.5, 115.5,
    ]);
    expect(after(4, 'dl', 3, 4)).toMatchObject({
      base: 140,
      why: '4 répétitions à 95 % : base à +5 kg d’une semaine à l’autre.',
    });
    expect(after(1, 'bp', 2, 3).why).toBe(
      '1 répétition à 95 % : même base d’une semaine à l’autre.',
    );
  });

  it('jour de volume et second exercice suivent la même base, la même semaine', () => {
    const a = new Athlete('nsuns-531-lp', { bench: 100, squat: 120, deadlift: 150 });
    a.train(later(0), 0, reps(9)); // lundi : séries au maximum, mais pas à 95 %
    expect(a.line(later(3), 2, 'bp').base).toBe(90);
    a.train(later(1), 1, reps(6));
    // Vendredi : squat avant d'après le squat, encore à la base de la semaine.
    expect(a.line(later(4), 3, 'fsq').base).toBe(108);
    a.train(later(3), 2, reps(6));
    a.train(later(4), 3, reps(2));
    expect(a.line(later(7), 0, 'bp').base).toBe(95);
    expect(a.line(later(10), 2, 'cgbp').base).toBe(95);
    expect(a.line(later(8), 1, 'sumo').base).toBe(137.5);
    expect(a.line(later(11), 3, 'fsq').base).toBe(115.5);
  });

  it('développé militaire, toujours second : +2,5 kg si toutes les répétitions y sont', () => {
    const ok = new Athlete('nsuns-531-lp', { overhead_press: 60 });
    ok.train(later(0), 0);
    expect(ok.line(later(7), 0, 'ohp').base).toBe(56.5);
    const miss = new Athlete('nsuns-531-lp', { overhead_press: 60 });
    miss.train(later(0), 0, (s, id, i) => (id === 'ohp' && i === 7 ? { ...s, reps: 5 } : s));
    expect(miss.line(later(7), 0, 'ohp').base).toBe(54);
  });

  it('série à 95 % faite plus léger : elle ne compte pas comme des répétitions en plus', () => {
    const a = new Athlete('nsuns-531-lp', { bench: 100 });
    a.train(later(3), 2, (s) => (s.max && s.reps === 1 ? { weightKg: 60, reps: 12 } : s));
    // 80 kg × 3, l'écrite juste en dessous, devient la plus lourde : la base ne bouge pas.
    expect(a.line(later(10), 2, 'bp').base).toBe(90);
  });
});

describe('séances qui ne comptent pas', () => {
  it('allégée ou adaptée : ni hausse ni baisse, la suite reprend la séance d’avant', () => {
    for (const more of [{ lightened: true }, { adapted: 'moins_une_serie' }]) {
      const a = new Athlete('starting-strength', { squat: 100 });
      a.train(later(0), 0);
      a.train(later(2), 1, (s, _id, i) => (i < 1 ? { ...s, weightKg: 70 } : null), more);
      expect(a.top(later(4), 2, 'sq')).toBe(82.5);
    }
    const normal = new Athlete('starting-strength', { squat: 100 });
    normal.train(later(0), 0, undefined, { adapted: 'normal' });
    expect(normal.top(later(2), 1, 'sq')).toBe(82.5);
  });

  it('pas de séance depuis 10 jours : −10 %, puis retour direct à la charge d’avant', () => {
    const a = new Athlete('starting-strength', { squat: 100 });
    a.train(later(0), 0);
    a.train(later(2), 1);
    expect(a.top(later(11), 0, 'sq')).toBe(85); // 9 jours : rien
    expect(a.line(later(12), 0, 'sq')).toMatchObject({
      cut: 0.1,
      why: 'Reprise après 10 jours : −10 % aujourd’hui, puis retour à ta charge.',
    });
    expect(a.top(later(12), 0, 'sq')).toBe(77.5); // 85 × 0,9 = 76,5
    a.train(later(12), 0);
    expect(a.top(later(14), 1, 'sq')).toBe(85);
  });

  it('reprise ratée : on y reste une fois de plus ; un mois sans rien : −15 %', () => {
    const a = new Athlete('starting-strength', { squat: 100 });
    a.train(later(0), 0);
    a.train(later(12), 1, (s) => ({ ...s, reps: 3 }));
    expect(a.top(later(14), 2, 'sq')).toBe(75); // 82,5 × 0,9 = 74,25
    const b = new Athlete('starting-strength', { squat: 100 });
    b.train(later(0), 0);
    expect(b.top(later(35), 0, 'sq')).toBe(70); // 82,5 × 0,85 = 70,1
  });

  it('une seule séance sautée : la semaine suivante repart normalement', () => {
    const a = new Athlete('531-bbb', { squat: 120, bench: 100, deadlift: 150, overhead_press: 60 });
    a.train(later(4), 3); // squat du vendredi
    a.train(later(7), 0); // la semaine d'après, tout sauf le squat
    a.train(later(8), 1);
    a.train(later(10), 2);
    a.train(later(14), 0);
    expect(a.line(later(18), 3, 'sq').cut).toBeUndefined();
    // Trois semaines sans squat, en s'entraînant : là, c'est une vraie reprise.
    a.train(later(21), 0);
    expect(a.line(later(25), 3, 'sq').cut).toBe(0.1);
  });

  it('1RM qu’on vient de saisir après une pause : il est à jour, pas de baisse en plus', () => {
    const a = new Athlete('starting-strength', { squat: 100 });
    a.train(later(0), 0);
    a.oneRms = { squat: 95 };
    expect(a.top(later(30), 0, 'sq')).toBe(75); // 95 × 0,8 = 76
  });
});

describe('fin de séance : ce qu’elle change', () => {
  it('Starting Strength et GZCLP : par exercice, réussi ou non', () => {
    const a = new Athlete('starting-strength', { squat: 100, bench: 80, deadlift: 120 });
    const s = a.train(later(0), 0, (x, id, i) => (id === 'bp' && i === 2 ? { ...x, reps: 3 } : x));
    expect(programOutcome(s, a.sessions)).toEqual({
      sq: { trend: 'premier', change: 'Objectif atteint', next: 'Réussi à 80 kg : +2,5 kg.' },
      bp: {
        trend: 'moins',
        change: '13 sur 15 reps',
        next: 'Répétitions manquées à 65 kg : même charge.',
      },
      dl: { trend: 'premier', change: 'Objectif atteint', next: 'Réussi à 97,5 kg : +2,5 kg.' },
    });
    // Séance suivante : plus lourd et réussi, c'est un progrès.
    const next = a.train(later(2), 1);
    expect(programOutcome(next, a.sessions).sq).toEqual({
      trend: 'mieux',
      change: 'Objectif atteint',
      next: 'Réussi à 82,5 kg : +2,5 kg.',
    });
    const again = a.train(later(4), 2);
    // Développé couché : même charge que lundi, mais cette fois toutes les répétitions.
    expect(programOutcome(again, a.sessions).bp?.trend).toBe('mieux');
  });

  it('nSuns : seul le mouvement du jour à 95 % décide, le reste ne dit rien', () => {
    const a = new Athlete('nsuns-531-lp', { bench: 100, squat: 120, deadlift: 150 });
    const monday = a.train(later(0), 0);
    // Développé militaire sans 1RM : fait à vide, rien à en dire.
    expect(programOutcome(monday, a.sessions)).toEqual({
      bp: { trend: 'premier', change: 'Objectif atteint', next: '' },
    });
    const thursday = a.train(later(3), 2, (s) => (s.max && s.reps === 1 ? { ...s, reps: 5 } : s));
    const out = programOutcome(thursday, a.sessions);
    expect(out.bp!.next).toBe('5 répétitions à 95 % : base à +2,5 kg d’une semaine à l’autre.');
    expect(out.cgbp!.next).toBe('');
  });

  it('5/3/1 : le verdict tombe à la dernière semaine lourde ; Madcow : pas le jour léger', () => {
    const a = new Athlete('531-bbb', { squat: 120 });
    const [first, , third] = [4, 11, 18].map((d) => a.train(later(d), 3));
    expect(programOutcome(first!, a.sessions).sq!.next).toBe('');
    expect(programOutcome(third!, a.sessions).sq).toEqual({
      trend: 'mieux',
      change: 'Objectif atteint',
      next: 'Série au maximum réussie : base à +5 kg d’un cycle à l’autre.',
    });
    const m = new Athlete('madcow-5x5', { squat: 125, deadlift: 150, overhead_press: 60 });
    m.train(later(0), 0);
    const light = m.train(later(2), 1);
    const out = programOutcome(light, m.sessions);
    expect(out.sq!.next).toBe('');
    for (const id of ['ohp', 'dl'])
      expect(out[id]!.next).toBe('Répétitions faites : +2,5 % d’une semaine à l’autre.');
  });

  it('séance allégée, arrêtée avant la série lourde, ou d’un programme inconnu', () => {
    const a = new Athlete('starting-strength', { squat: 100 });
    const light = a.train(later(0), 0, undefined, { lightened: true });
    expect(programOutcome(light, a.sessions)).toEqual({
      sq: { trend: 'pareil', change: 'Séance allégée', next: '' },
    });
    const lighter = a.train(later(2), 1, (s) => ({ ...s, weightKg: s.weightKg * 0.8 }));
    expect(programOutcome(lighter, a.sessions).sq).toMatchObject({
      trend: 'moins',
      change: 'Pas à la charge prévue',
    });
    const { program: _none, ...free } = light;
    expect(programOutcome(free, a.sessions)).toEqual({});
    expect(
      programOutcome({ ...light, program: { ...light.program!, id: 'x' } }, a.sessions),
    ).toEqual({});
  });

  it('sans 1RM : la première séance sert de repère, et la suivante en part', () => {
    const a = new Athlete('starting-strength', {});
    const s = a.train(later(0), 0, (x) => ({ ...x, weightKg: 60 }));
    expect(programOutcome(s, a.sessions).sq).toEqual({
      trend: 'premier',
      change: 'Premier repère',
      next: 'La prochaine fois, charge calculée d’après cette séance.',
    });
    expect(a.line(later(2), 1, 'sq').why).toBe('Calculé d’après ton 1RM estimé (70 kg).');
    expect(a.top(later(2), 1, 'sq')).toBe(55); // 70 × 0,8 = 56
  });
});

describe('avis du jour : la charge comparée à la dernière fois', () => {
  const verdicts = (a: Athlete, at: Date, session: number) =>
    Object.fromEntries(a.week(at)[session]!.lines.map((l) => [l.exerciseId, l.verdict]));

  it('sans 1RM : à découvrir ; première séance : ni plus ni moins ; puis selon le résultat', () => {
    const a = new Athlete('starting-strength', { squat: 100, bench: 80 });
    expect(verdicts(a, later(0), 0)).toEqual({ sq: 'garder', bp: 'garder', dl: 'demarrer' });
    a.train(later(0), 0, (s, id) => (id === 'bp' ? { ...s, reps: 3 } : s));
    expect(verdicts(a, later(4), 2)).toMatchObject({ sq: 'monter', bp: 'garder' });
    expect(verdicts(a, later(20), 0).sq).toBe('reprendre');
  });

  it('5/3/1 : plus lourd chaque semaine, plus léger la quatrième', () => {
    const a = new Athlete('531-bbb', { squat: 120 });
    const seen = [4, 11, 18, 25, 32].map((d) => {
      const { verdict } = a.line(later(d), 3, 'sq');
      a.train(later(d), 3);
      return verdict;
    });
    expect(seen).toEqual(['garder', 'monter', 'monter', 'alleger', 'monter']);
  });

  it('Madcow : chaque jour comparé au même jour, pas au jour lourd d’avant', () => {
    const a = new Athlete('madcow-5x5', { squat: 125 });
    for (const [d, session] of [
      [0, 0],
      [2, 1],
      [4, 2],
    ] as const)
      a.train(later(d), session);
    expect(verdicts(a, later(9), 1).sq).toBe('monter');
  });
});
