/**
 * Programme publié suivi : la semaine en cours, ses séances et leurs charges.
 *
 * Rien n'est mémorisé à part. Chaque séance lancée garde sa marque (`ProgramStamp` : semaine et
 * base de chaque mouvement) et la suite se déduit des séances faites : en corriger ou en
 * supprimer une corrige la suite, et deux appareils synchronisés trouvent la même.
 *
 * Ce qui fait monter la charge (sources : programs-catalog.domain) :
 *  - 5/3/1 : +2,5 kg (développés) ou +5 kg de base à chaque nouveau cycle ; série au maximum
 *    ratée, base recalculée d'après ce qui a été fait ;
 *  - Starting Strength : +2,5 kg à chaque séance réussie, soulevé de terre compris ; ratée, même
 *    charge ; deux ratées de suite, −10 % ;
 *  - GZCLP : un pas de plus si toutes les répétitions y sont ; sinon même charge à l'étape
 *    suivante (5 × 3, 6 × 2, 10 × 1 ; 3 × 10, 3 × 8, 3 × 6), et on repart plus léger après la
 *    dernière ;
 *  - Madcow : +2,5 % par semaine, écrits dans le catalogue ; répétitions manquées, la charge
 *    attend ;
 *  - nSuns : d'après les répétitions de la série à 95 %.
 * Une séance allégée ou de reprise ne fait ni monter ni baisser.
 *
 * Pur, déterministe (`now` en paramètre), aucune I/O.
 */
import type { ExerciseVerdict } from './exercise-decision.domain.js';
import { loadSetsOf } from './exercise-measure.domain.js';
import type { PlannedSet } from './exercise-target.domain.js';
import { COMEBACK_LONG_DAYS, COMEBACK_MIN_DAYS } from './load-progression.domain.js';
import {
  LIFT_EXERCISES,
  findProgram,
  type LiftKey,
  type OneRepMaxes,
  type ProgramCatalogEntry,
  type ProgramExtraSpec,
  type ProgramSetSpec,
} from './programs-catalog.domain.js';
import { e1rm } from './progression.domain.js';
import { percentOf1RM } from './rpe-chart.domain.js';
import type { WrapRow } from './session-wrap.domain.js';
import { isIntensitySet, type SetKind } from './workout-sets.domain.js';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Mouvement calculé d'une séance lancée depuis un programme. */
export interface StampedLift {
  ref: LiftKey;
  /** GZCLP : 0 le mouvement lourd, 1 le modéré, qui progressent chacun de leur côté. */
  role: number;
  exerciseId: string;
  /** Ce que valent 100 % (kg). */
  base: number;
  /** 1RM saisi dont elle part ; 0 : estimé d'après l'historique. */
  oneRm: number;
  /** GZCLP : étape atteinte. */
  stage?: number;
  /** Reprise après une pause : part retirée ce jour-là. */
  cut?: number;
}

/** Marque gardée dans la séance. */
export interface ProgramStamp {
  id: string;
  /** Semaine du programme et séance de la semaine (0 = la première). */
  week: number;
  session: number;
  lifts: readonly StampedLift[];
}

interface SetLike {
  weightKg: number;
  reps: number;
  kind?: SetKind;
}
export interface ProgramSessionLike {
  startedAt: string;
  endedAt?: string | undefined;
  lightened?: boolean | undefined;
  adapted?: string | undefined;
  program?: ProgramStamp | undefined;
  entries: ReadonlyArray<{ exerciseId: string; sets: readonly SetLike[] }>;
}

/** Programme suivi, tel qu'enregistré (ACTIVE_PROGRAM). */
export interface FollowedProgram {
  id?: string;
  weekIndex?: number;
  selectedAt?: string;
}

export interface ProgramLine extends StampedLift {
  plan: PlannedSet[];
  /** D'où vient la charge : « Réussi à 80 kg : +2,5 kg. » */
  why: string;
  /** Charge du jour comparée à la dernière fois, pour l'avis du coach. */
  verdict: ExerciseVerdict;
}
export interface ProgramWorkout {
  name: string;
  /** À garder dans la séance lancée. */
  stamp: ProgramStamp;
  lines: ProgramLine[];
  extras: readonly ProgramExtraSpec[];
  /** Semaine de récupération : séance à marquer `lightened`. */
  light: boolean;
}

/** Ligne du résumé de fin de séance (session-wrap.domain). */
export type LiftOutcome = Pick<WrapRow, 'trend' | 'change' | 'next'>;

// ─── Semaine en cours ────────────────────────────────────────────────────────

/** Lundi (heure locale) de la semaine d'un instant, en jours entiers. */
function mondayOf(at: Date): number {
  const day = Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / 86_400_000;
  return day - ((at.getDay() + 6) % 7);
}

const isDone = (s: ProgramSessionLike): boolean =>
  !!s.endedAt && s.entries.some((e) => e.sets.length > 0);

/**
 * Semaine du programme (0 = la première). Elle avance le lundi, si une séance du programme a
 * été faite la semaine passée : une semaine sans entraînement ne compte pas. Après la dernière,
 * le programme recommence.
 */
export function programWeekIndex(
  followed: FollowedProgram,
  sessions: readonly ProgramSessionLike[],
  now: Date,
): number {
  const count = findProgram(followed.id ?? '')?.weeks.length ?? 1;
  const start = Math.min(Math.max(0, Math.floor(Number(followed.weekIndex)) || 0), count - 1);
  const since = Date.parse(followed.selectedAt ?? '');
  if (!Number.isFinite(since)) return start;
  const from = mondayOf(new Date(since));
  const until = mondayOf(now);
  const weeks = new Set(
    sessions
      .filter((s) => s.program?.id === followed.id && isDone(s))
      .map((s) => mondayOf(new Date(s.startedAt)))
      .filter((monday) => monday >= from && monday < until),
  );
  return (start + weeks.size) % count;
}

// ─── Charges ─────────────────────────────────────────────────────────────────

const STEP = 2.5;
const kg = (v: number): string => String(Math.round(v * 100) / 100).replace('.', ',');
const round = (v: number): number => Math.max(0, Math.round(v / STEP) * STEP);
const sum = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0);
/** Squat et soulevé de terre montent par pas plus grands que le haut du corps. */
const isLower = (ref: LiftKey): boolean => ref === 'squat' || ref === 'deadlift';
/** Charge prescrite tenue, au disque près. */
const HELD = 0.97;

interface Line {
  ref: LiftKey;
  role: number;
  exerciseId: string;
  sets: readonly ProgramSetSpec[];
}

/** Mouvements d'une séance. Le même deux fois (5/3/1 puis 5 × 10) : une seule ligne. */
function linesOf(entry: ProgramCatalogEntry, week: number, session: number): Line[] {
  const lines: Line[] = [];
  entry.weeks[week]?.sessions[session]?.exercises.forEach((e, i) => {
    const exerciseId = e.exerciseId ?? LIFT_EXERCISES[e.liftRef];
    const same = lines.find((l) => l.exerciseId === exerciseId);
    if (same) same.sets = [...same.sets, ...e.sets];
    else
      lines.push({ ref: e.liftRef, role: entry.id === 'gzclp' ? i : 0, exerciseId, sets: e.sets });
  });
  return lines;
}

/** GZCLP : [séries, répétitions] de chaque étape, mouvement lourd puis modéré. */
const STAGES = [
  [
    [5, 3],
    [6, 2],
    [10, 1],
  ],
  [
    [3, 10],
    [3, 8],
    [3, 6],
  ],
] as const;

function stagedSets(line: Line, stage: number): readonly ProgramSetSpec[] {
  const step = stage > 0 ? STAGES[line.role]?.[stage] : undefined;
  if (!step) return line.sets;
  const [count, reps] = step;
  const { intensity } = line.sets[0]!;
  return Array.from({ length: count }, (_, i) => ({
    intensity,
    reps,
    ...(line.role === 0 && i === count - 1 && { amrap: true }),
  }));
}

/** Effort attendu (table RPE) : 6 à 9, et 9 pour une série au maximum. */
function effort(share: number, reps: number, max: boolean): number {
  if (max || !(share > 0)) return max ? 9 : 8;
  for (let rpe = 9; rpe > 6; rpe -= 0.5) if (percentOf1RM(reps, rpe) <= share + 0.005) return rpe;
  return 6;
}

/** `part` : ce que vaut la base, en part de la force du moment (pour l'effort attendu). */
function planOf(sets: readonly ProgramSetSpec[], base: number, part: number): PlannedSet[] {
  return sets.map(({ intensity, reps, amrap }) => {
    const weightKg = round(base * intensity);
    const share = base > 0 ? weightKg / base : intensity;
    return {
      weightKg,
      reps,
      rpe: effort(share * part, reps, !!amrap),
      ...(amrap && { max: true }),
      ...(!(base > 0) && { share: intensity }),
    };
  });
}

// ─── Séances déjà faites ─────────────────────────────────────────────────────

/** Une séance du programme, vue d'un mouvement : ce qui était écrit, ce qui a été fait. */
interface Log {
  at: string;
  week: number;
  session: number;
  lift: StampedLift;
  sets: readonly ProgramSetSpec[];
  plan: readonly PlannedSet[];
  done: readonly SetLike[];
  /** Allégée ou de reprise : ni réussite ni échec. */
  light: boolean;
}

function logsOf(
  entry: ProgramCatalogEntry,
  sessions: readonly ProgramSessionLike[],
  ref: LiftKey,
  role: number,
): Log[] {
  return sessions
    .filter((s) => s.program?.id === entry.id && isDone(s))
    .flatMap((s) => {
      const { week, session, lifts } = s.program!;
      return linesOf(entry, week, session).flatMap((line) => {
        const lift = lifts.find((l) => l.exerciseId === line.exerciseId);
        const done = setsOf(s, line.exerciseId);
        if (line.ref !== ref || line.role !== role || !lift || !(lift.base > 0) || !done.length)
          return [];
        const sets = stagedSets(line, lift.stage ?? 0);
        return [
          {
            at: s.startedAt,
            week,
            session,
            lift,
            sets,
            plan: planOf(sets, lift.base * (1 - (lift.cut ?? 0)), 1),
            done,
            light: !!s.lightened || !!lift.cut || (!!s.adapted && s.adapted !== 'normal'),
          },
        ];
      });
    })
    .sort((a, b) => a.at.localeCompare(b.at));
}

const setsOf = (s: ProgramSessionLike, exerciseId: string): SetLike[] =>
  s.entries
    .filter((e) => e.exerciseId === exerciseId)
    .flatMap((e) => loadSetsOf(e.sets))
    .filter((x) => !isIntensitySet(x) && x.weightKg > 0);

interface Result {
  /** Charge des séries les plus lourdes, telle que faite. */
  kg: number;
  /** Rapport avec la charge écrite. */
  ratio: number;
  /** Répétitions faites à cette charge, voulues, et la meilleure série. */
  reps: number;
  need: number;
  best: number;
  ok: boolean;
  /** La charge écrite a été tentée. */
  tried: boolean;
}

/** Ce qu'ont donné les séries les plus lourdes. */
function resultOf({ plan, done }: Pick<Log, 'plan' | 'done'>): Result {
  const top = heaviest(plan);
  const heads = plan.filter((p) => p.weightKg === top);
  const held = done.filter((d) => d.weightKg >= top * HELD);
  const most = Math.max(...done.map((d) => d.weightKg));
  const used = (held.length ? held : done.filter((d) => d.weightKg === most)).sort(
    (a, b) => b.weightKg - a.weightKg,
  );
  const load = used[Math.min(heads.length, used.length) - 1]!.weightKg;
  const reps = sum(used.map((d) => d.reps));
  const need = sum(heads.map((p) => p.reps));
  // Arrêté à une série de montée : la plus lourde a été sautée, pas faite plus léger.
  const skipped =
    !held.length &&
    plan.some((p) => p.weightKg < top && Math.abs(p.weightKg / most - 1) < 1 - HELD);
  return {
    kg: load,
    ratio: skipped ? 1 : Math.min(1.2, Math.max(0.5, load / top)),
    reps,
    need,
    best: Math.max(...used.map((d) => d.reps)),
    ok: !skipped && reps >= need,
    tried: held.length > 0,
  };
}

/** Tentée à la charge écrite, et pas toutes les répétitions. */
const failed = (r: Result): boolean => r.tried && !r.ok;

// ─── Progression de chaque programme ─────────────────────────────────────────

interface State {
  base: number;
  stage?: number;
  why: string;
  /** Séance d'où vient la décision. */
  by: Log;
}
interface RuleInput {
  entry: ProgramCatalogEntry;
  ref: LiftKey;
  role: number;
  /** Séances du mouvement, sans les allégées ; jamais vide. */
  logs: readonly Log[];
  last: Log;
  week: number;
  /** La semaine a avancé toute seule depuis la dernière séance (pas choisie à la main). */
  auto: boolean;
}

const keep = (by: Log, why = ''): State => ({
  base: by.lift.base,
  ...(by.lift.stage && { stage: by.lift.stage }),
  why,
  by,
});
/** Part de la base que représentent les séries les plus lourdes. */
const topShare = (log: Log): number => Math.max(...log.sets.map((s) => s.intensity));
const times = (n: number, one: string): string => `${n} ${one}${n > 1 ? 's' : ''}`;

/** D'une semaine (ou d'un cycle) à l'autre : chaque phrase vaut le jour même et la fois d'après. */
const RULES: Readonly<Record<string, (r: RuleInput) => State>> = {
  '531-bbb': ({ entry, ref, logs, last, week, auto }) => {
    const again = week < last.week && (auto || (week === 0 && last.week === 2));
    if (!again) return keep(last);
    // Série au maximum tentée et ratée pendant ce cycle : la base était trop haute.
    const miss = logs.filter((l) => l.lift.base === last.lift.base && failed(resultOf(l))).at(-1);
    if (miss) {
      const r = resultOf(miss);
      return {
        base: Math.min(last.lift.base, entry.trainingMaxFactor * e1rm(r.kg, r.best)),
        why: `${times(r.best, 'répétition')} sur ${r.need} à ${kg(r.kg)} kg : base revue à la baisse.`,
        by: miss,
      };
    }
    const r = resultOf(last);
    if (!r.ok || !r.tried) return keep(last, 'Série au maximum pas faite : même base.');
    const step = isLower(ref) ? 5 : 2.5;
    return {
      base: last.lift.base + step,
      why: `Série au maximum réussie : base à +${kg(step)} kg d’un cycle à l’autre.`,
      by: last,
    };
  },

  'starting-strength': ({ logs, last }) => {
    const r = resultOf(last);
    const at = (load: number, why: string): State => ({
      base: load / topShare(last),
      why,
      by: last,
    });
    if (r.ok) return at(r.kg + 2.5, `Réussi à ${kg(r.kg)} kg : +2,5 kg.`);
    const tries = logs.slice(-2).map(resultOf);
    if (tries.length === 2 && tries.every((t) => !t.ok && t.kg === r.kg))
      return at(r.kg * 0.9, `Deux séances ratées à ${kg(r.kg)} kg : −10 %, puis ça remonte.`);
    return at(r.kg, `Répétitions manquées à ${kg(r.kg)} kg : même charge.`);
  },

  gzclp: ({ entry, ref, role, logs, last }) => {
    const r = resultOf(last);
    const stage = last.lift.stage ?? 0;
    const at = (load: number, next: number, why: string): State => ({
      base: load / topShare(last),
      ...(next && { stage: next }),
      why,
      by: last,
    });
    if (r.ok) {
      const step = isLower(ref) ? 5 : 2.5;
      return at(r.kg + step, stage, `Réussi à ${kg(r.kg)} kg : +${kg(step)} kg.`);
    }
    const missed = `${times(r.reps, 'répétition')} sur ${r.need} à ${kg(r.kg)} kg`;
    const stages = STAGES[role]!;
    const next = stages[stage + 1];
    if (next) return at(r.kg, stage + 1, `${missed} : même charge, en ${next[0]} × ${next[1]}.`);
    const why = `${missed} : retour en ${stages[0][0]} × ${stages[0][1]}, plus léger.`;
    // Lourd : comme au départ, d'après ce qui vient d'être fait.
    if (role === 0)
      return at(entry.trainingMaxFactor * e1rm(r.kg, r.best) * topShare(last), 0, why);
    // Modéré : la dernière charge faite en 3 × 10, plus 7,5 kg (15 à 20 livres).
    const first = logs.filter((l) => !l.lift.stage).at(-1);
    return at(Math.min(r.kg * 0.9, first ? resultOf(first).kg + 7.5 : Infinity), 0, why);
  },

  'madcow-5x5': ({ entry, logs, last, week, auto }) => {
    const growth = (w: number): number => entry.weeks[w]?.growth ?? 1;
    // Le jour léger ne dit rien du squat : sa série la plus lourde s'arrête à 75 %.
    const tops = logs.filter((l) => topShare(l) > growth(l.week) * 0.99);
    const top = tops.at(-1);
    if (!top) return keep(last);
    if (week === top.week || !auto) return keep(top);
    const r = resultOf(top);
    /** Série de 5 la plus lourde de cette semaine-là. */
    const five = top.lift.base * growth(top.week) * r.ratio;
    const miss = tops.filter(
      (l) => l.week === top.week && l.lift.base === top.lift.base && !resultOf(l).ok,
    );
    const by = miss.at(-1) ?? top;
    if (week < top.week) {
      const best = miss.length ? five / 1.025 : five;
      const why = `Nouveau cycle, d’après ta meilleure série de 5 (${kg(round(best))} kg).`;
      return { base: best, why, by };
    }
    return miss.length
      ? {
          base: five / growth(week),
          why: 'Répétitions manquées : même charge d’une semaine à l’autre.',
          by,
        }
      : {
          base: top.lift.base * r.ratio,
          why: 'Répétitions faites : +2,5 % d’une semaine à l’autre.',
          by,
        };
  },

  'nsuns-531-lp': ({ ref, logs, last, week }) => {
    const up = (by: Log, step: number, why: string): State => ({
      base: by.lift.base + step,
      why: `${why} : ${step ? `base à +${kg(step)} kg` : 'même base'} d’une semaine à l’autre.`,
      by,
    });
    if (ref === 'overhead_press') {
      // Jamais le mouvement du jour : il suit ses propres répétitions.
      const reps = (l: ReadonlyArray<{ reps: number }>): number => sum(l.map((x) => x.reps));
      const all = resultOf(last).tried && reps(last.done) >= reps(last.plan);
      return week !== last.week && all
        ? up(last, 2.5, 'Toutes les répétitions faites')
        : keep(last);
    }
    const test = logs.filter((l) => l.sets.some((s) => s.amrap && s.reps === 1)).at(-1);
    if (!test || week === test.week) return keep(test ?? last);
    const r = resultOf(test);
    if (!r.tried) return keep(test, 'Série à 95 % pas faite : même base.');
    const steps = isLower(ref) ? [2.5, 5, 7.5] : [2.5, 2.5, 5];
    const step = r.best >= 6 ? steps[2]! : r.best >= 4 ? steps[1]! : r.best >= 2 ? steps[0]! : 0;
    return up(test, step, `${times(r.best, 'répétition')} à 95 %`);
  },
};

// ─── Semaine complète ────────────────────────────────────────────────────────

/** 1RM estimé d'après les séries de 10 répétitions au plus des 90 derniers jours. */
export function estimatedOneRms(sessions: readonly ProgramSessionLike[], now: Date): OneRepMaxes {
  const from = now.getTime() - 90 * 86_400_000;
  const recent = sessions.filter((s) => isDone(s) && Date.parse(s.startedAt) >= from);
  const out: OneRepMaxes = {};
  for (const [ref, id] of Object.entries(LIFT_EXERCISES) as [LiftKey, string][]) {
    const best = Math.max(
      0,
      ...recent
        .flatMap((s) => setsOf(s, id))
        .filter((x) => x.reps <= 10)
        .map((x) => (x.reps === 1 ? x.weightKg : e1rm(x.weightKg, x.reps))),
    );
    if (best > 0) out[ref] = Math.round(best);
  }
  return out;
}

export interface ProgramWeekInput {
  followed: FollowedProgram;
  /** 1RM saisis (page Programmes). */
  oneRms: OneRepMaxes;
  /** Toutes les séances enregistrées, dans n'importe quel ordre. */
  sessions: readonly ProgramSessionLike[];
  now: Date;
}

/** Séances de la semaine en cours du programme suivi, avec leurs charges. */
export function programWeek({
  followed,
  oneRms,
  sessions,
  now,
}: ProgramWeekInput): ProgramWorkout[] {
  const entry = findProgram(followed.id ?? '');
  if (!entry) return [];
  const week = programWeekIndex(followed, sessions, now);
  const guess = estimatedOneRms(sessions, now);
  const spec = entry.weeks[week]!;
  return spec.sessions.map((session, index) => {
    const lines = linesOf(entry, week, index).map((line) =>
      lineNow({ entry, line, week, index, followed, oneRms, guess, sessions, now }),
    );
    const lifts = lines.map(({ plan: _plan, why: _why, verdict: _verdict, ...lift }) => lift);
    return {
      name: session.name,
      stamp: { id: entry.id, week, session: index, lifts },
      lines,
      extras: session.extras ?? [],
      light: !!spec.light,
    };
  });
}

function lineNow({
  entry,
  line,
  week,
  index,
  followed,
  oneRms,
  guess,
  sessions,
  now,
}: {
  entry: ProgramCatalogEntry;
  line: Line;
  week: number;
  /** Rang de la séance dans la semaine. */
  index: number;
  followed: FollowedProgram;
  oneRms: OneRepMaxes;
  guess: OneRepMaxes;
  sessions: readonly ProgramSessionLike[];
  now: Date;
}): ProgramLine {
  const { ref, role, exerciseId } = line;
  const all = logsOf(entry, sessions, ref, role);
  const logs = all.filter((l) => !l.light);
  const last = logs.at(-1);
  const typed = Number(oneRms[ref]) || 0;
  const growth = Math.max(1, entry.weeks[week]!.growth ?? 1);
  const fresh = !last || (typed > 0 && last.lift.oneRm !== typed);
  let state: Omit<State, 'by'>;
  if (fresh) {
    const from = typed || guess[ref] || 0;
    state = {
      base: (from * entry.trainingMaxFactor) / growth,
      why: from ? `Calculé d’après ton 1RM${typed ? '' : ' estimé'} (${kg(from)} kg).` : '',
    };
  } else {
    const auto = !(Date.parse(followed.selectedAt ?? '') > Date.parse(last.at));
    state = RULES[entry.id]!({ entry, ref, role, logs, last, week, auto });
  }
  // Reprise : plus léger ce jour-là ; ratée, on y reste une fois de plus. Un 1RM qu'on vient de
  // saisir est à jour.
  let cut = 0;
  let { why } = state;
  if (!fresh || !typed) {
    const days = pauseDays(sessions, exerciseId, now);
    const before = all.at(-1);
    if (days) {
      cut = days >= COMEBACK_LONG_DAYS ? 0.15 : 0.1;
      why = `Reprise après ${days} jours : −${cut * 100} % aujourd’hui, puis retour à ta charge.`;
    } else if (before?.lift.cut && !resultOf(before).ok) {
      cut = before.lift.cut;
      why = `Reprise pas encore réussie : encore −${cut * 100} %.`;
    }
  }
  const part = ((1 - cut) * entry.trainingMaxFactor) / growth;
  const plan = planOf(stagedSets(line, state.stage ?? 0), state.base * (1 - cut), part);
  if (!why && state.base > 0) {
    const shares = line.sets.map((s) => Math.round(s.intensity * 100));
    const [low, high] = [Math.min(...shares), Math.max(...shares)];
    why = `${low === high ? `${high} %` : `De ${low} à ${high} %`} de ta base (${kg(state.base)} kg).`;
  }
  return {
    ref,
    role,
    exerciseId,
    base: Math.round(state.base * 100) / 100,
    oneRm: typed,
    ...(state.stage && { stage: state.stage }),
    ...(cut && { cut }),
    plan,
    why,
    verdict: cut ? 'reprendre' : verdictOf(plan, lastLike(entry, all, index)),
  };
}

const heaviest = (plan: readonly PlannedSet[]): number => Math.max(...plan.map((p) => p.weightKg));

/** Dernière séance comparable : d'un jour à l'autre, un même mouvement n'est pas aussi lourd. */
const lastLike = (entry: ProgramCatalogEntry, all: readonly Log[], index: number) =>
  // Starting Strength : la même charge à toutes les séances, dont l'ordre change.
  (entry.id === 'starting-strength' ? undefined : all.filter((l) => l.session === index).at(-1)) ??
  all.at(-1);

function verdictOf(plan: readonly PlannedSet[], last: Log | undefined): ExerciseVerdict {
  const now = heaviest(plan);
  if (!now) return 'demarrer';
  const before = last ? heaviest(last.plan) : now;
  return now > before ? 'monter' : now < before ? 'alleger' : 'garder';
}

/**
 * Jours depuis la dernière fois de l'exercice, si l'entraînement s'est vraiment arrêté : aucune
 * séance depuis 10 jours, ou l'exercice sauté trois semaines. Une séance sautée ne compte pas,
 * le planning l'annonce : « la semaine prochaine repart normalement ».
 */
function pauseDays(
  sessions: readonly ProgramSessionLike[],
  exerciseId: string,
  now: Date,
): number | null {
  const since = (of: readonly ProgramSessionLike[]): number | null => {
    const last = Math.max(...of.map((s) => Date.parse(s.startedAt)));
    return Number.isFinite(last) ? Math.floor((now.getTime() - last) / 86_400_000) : null;
  };
  const done = sessions.filter(isDone);
  const own = since(done.filter((s) => setsOf(s, exerciseId).length > 0));
  if (own === null) return null;
  return since(done)! >= COMEBACK_MIN_DAYS || own >= 21 ? own : null;
}

/**
 * Bilan d'une séance du programme pour chaque mouvement calculé et fait : ce qui a été tenu, et
 * ce que ça change (« Réussi à 80 kg : +2,5 kg. » ; vide : rien ne se décide ce jour-là).
 */
export function programOutcome(
  session: ProgramSessionLike,
  sessions: readonly ProgramSessionLike[],
): Record<string, LiftOutcome> {
  const stamp = session.program;
  const entry = stamp && findProgram(stamp.id);
  if (!stamp || !entry) return {};
  const known = sessions.filter((s) => s.startedAt < session.startedAt);
  // Semaine suivante ; après la dernière semaine lourde du 5/3/1, le cycle d'après.
  const next = stamp.week + 1;
  const week = entry.weeks[next] && !entry.weeks[next].light ? next : 0;
  const outcome = ({ ref, role, exerciseId, base }: StampedLift): LiftOutcome | null => {
    if (!(base > 0))
      return {
        trend: 'premier',
        change: 'Premier repère',
        next:
          exerciseId === LIFT_EXERCISES[ref]
            ? 'La prochaine fois, charge calculée d’après cette séance.'
            : '',
      };
    const all = logsOf(entry, [...known, session], ref, role);
    const mine = all.find((l) => l.at === session.startedAt && l.lift.exerciseId === exerciseId);
    if (!mine) return null;
    if (mine.light) return { trend: 'pareil', change: 'Séance allégée', next: '' };
    const logs = all.filter((l) => !l.light);
    const state = RULES[entry.id]!({
      entry,
      ref,
      role,
      logs,
      last: logs.at(-1)!,
      week,
      auto: true,
    });
    const told = { next: state.by === mine ? state.why : '' };
    const r = resultOf(mine);
    if (!r.tried) return { ...told, trend: 'moins', change: 'Pas à la charge prévue' };
    if (!r.ok) return { ...told, trend: 'moins', change: `${r.reps} sur ${r.need} reps` };
    const before = lastLike(entry, all.slice(0, all.indexOf(mine)), stamp.session);
    const up = before && (verdictOf(mine.plan, before) === 'monter' || !resultOf(before).ok);
    return {
      ...told,
      trend: up ? 'mieux' : before ? 'pareil' : 'premier',
      change: 'Objectif atteint',
    };
  };
  return Object.fromEntries(
    stamp.lifts
      .filter((l) => setsOf(session, l.exerciseId).length > 0)
      .flatMap((l) => {
        const o = outcome(l);
        return o ? [[l.exerciseId, o]] : [];
      }),
  );
}
