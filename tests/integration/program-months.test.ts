/**
 * Des mois d'entraînement avec chaque programme publié, par les mêmes fonctions que l'app :
 * la séance proposée le jour venu est faite comme écrite, enregistrée, et le coach relit tout.
 * Les charges doivent monter comme le programme l'annonce, et le reste de l'app ne pas prendre
 * une semaine légère, ou un jour léger, pour une baisse de force.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  STORAGE_KEYS,
  deloadState,
  fatigueSigns,
  strengthHistories,
  type OneRepMaxes,
} from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs.js';
import { exerciseContexts } from '../../apps/web/src/lib/exercise-contexts.js';
import { readCoachToday, readDay } from '../../apps/web/src/lib/coach.js';
import { wrapOf } from '../../apps/web/src/lib/session-wrap.js';
import { programSession } from '../../apps/web/src/lib/today-session.js';
import { loadProgramWeek } from '../../apps/web/src/lib/program-week.js';
import { loadSessions, saveSession } from '../../apps/web/src/lib/training/storage.js';
import type {
  Exercise,
  SessionPlan,
  WorkoutSession,
} from '../../apps/web/src/lib/training/types.js';

const EXERCISES = JSON.parse(
  readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
) as Exercise[];
/** Lundi 7 septembre 2026. */
const START = new Date(2026, 8, 7, 18);
const after = (days: number) =>
  new Date(START.getFullYear(), START.getMonth(), START.getDate() + days, 18);
const ONE_RMS: OneRepMaxes = { squat: 140, bench: 100, deadlift: 170, overhead_press: 60, row: 90 };

interface Trained {
  day: number;
  week: number;
  plan: SessionPlan;
  session: WorkoutSession;
}

/** Séries d'un exercice, faites comme écrites ; `best` répétitions à la série au maximum. */
function perform(plan: SessionPlan, at: Date, best: (weightKg: number) => number): WorkoutSession {
  const time = at.toISOString();
  return {
    id: `s-${time}`,
    name: plan.name,
    startedAt: time,
    endedAt: new Date(at.getTime() + 3_600_000).toISOString(),
    ...(plan.program && { program: plan.program }),
    ...(plan.light && { lightened: true }),
    entries: plan.exercises.map((e) => ({
      exerciseId: e.exerciseId,
      sets: (
        e.plan ??
        Array.from({ length: e.sets }, () => ({ weightKg: 40, reps: e.targetReps, rpe: 8 }))
      ).map((p, setIndex) => ({
        setIndex,
        weightKg: p.weightKg,
        reps: 'max' in p && p.max ? Math.max(p.reps, best(p.weightKg)) : p.reps,
        rpe: p.rpe,
        performedAt: time,
      })),
    })),
  };
}

/** Suit le programme `days` jours : chaque jour, ce que l'accueil propose « aujourd'hui ». */
async function months(id: string, weeks: number, best: (kg: number) => number = () => 0) {
  const storage = new InMemoryStorage();
  await storage.set(STORAGE_KEYS.ACTIVE_PROGRAM, {
    id,
    weekIndex: 0,
    selectedAt: after(0).toISOString(),
  });
  await storage.set(STORAGE_KEYS.PROGRAM_ONE_RMS, ONE_RMS);
  const done: Trained[] = [];
  const advice: string[] = [];
  const wraps: string[] = [];
  for (let day = 0; day < weeks * 7; day++) {
    const now = after(day);
    const next = (await programSession(storage, now))!;
    if (next.when) continue;
    if (done.length) {
      const read = (await readDay(
        storage,
        now,
        await readCoachToday(storage, now),
        next.session.id,
      ))!;
      advice.push(read.verdict);
    }
    const session = perform(next.session, now, best);
    await saveSession(storage, session);
    done.push({ day, week: next.session.program!.week, plan: next.session, session });
    const wrap = wrapOf(session, {
      sessions: await loadSessions(storage),
      exercises: EXERCISES,
      templates: [],
      loadCaps: {},
      dismissed: {},
    })!;
    for (const row of wrap.rows)
      if (next.session.exercises.some((e) => e.plan && e.exerciseId === row.exerciseId))
        wraps.push(`${row.trend}|${row.change}|${row.next}`);
  }
  return { storage, done, advice, wraps, sessions: await loadSessions(storage) };
}

/** Charge la plus lourde de chaque séance d'un mouvement. */
const tops = (done: readonly Trained[], exerciseId: string, session?: number) =>
  done
    .filter((d) => session === undefined || d.plan.program!.session === session)
    .flatMap((d) => d.plan.exercises.filter((e) => e.exerciseId === exerciseId && e.plan))
    .map((e) => Math.max(...e.plan!.map((p) => p.weightKg)));

describe('5/3/1 BBB, quatre mois', () => {
  it('cycles de quatre semaines, base relevée à chaque cycle, semaine de récupération comprise', async () => {
    const { done } = await months('531-bbb', 13, () => 8);
    expect(done).toHaveLength(13 * 4);
    expect(done.filter((_, i) => i % 4 === 0).map((d) => d.week)).toEqual([
      0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0,
    ]);
    // Squat : base 126, puis +5 kg par cycle (85, 90, 95 %, puis 60 % en récupération).
    expect(tops(done, 'sq')).toEqual([
      107.5, 112.5, 120, 75, 112.5, 117.5, 125, 77.5, 115, 122.5, 130, 82.5, 120,
    ]);
    // Développé militaire : base 54, puis +2,5 kg.
    expect(tops(done, 'ohp').filter((_, i) => i % 4 === 0)).toEqual([45, 47.5, 50, 52.5]);
    for (const d of done) expect(!!d.session.lightened).toBe(d.week === 3);
  });
});

describe('Starting Strength, trois mois', () => {
  it('+2,5 kg à chaque séance ; A et B en alternance', async () => {
    const { done } = await months('starting-strength', 4);
    expect(done.map((d) => d.plan.name).slice(0, 6)).toEqual([
      'Corps entier A',
      'Corps entier B',
      'Corps entier A',
      'Corps entier B',
      'Corps entier A',
      'Corps entier B',
    ]);
    expect(tops(done, 'sq')).toHaveLength(12);
    for (const id of ['sq', 'dl', 'bp', 'ohp', 'row']) {
      const kg = tops(done, id);
      kg.slice(1).forEach((x, i) => expect(x - kg[i]!, id).toBe(2.5));
    }
  });
});

describe('GZCLP, trois mois', () => {
  it('+2,5 kg ou +5 kg à chaque réussite, lourd et modéré chacun de leur côté', async () => {
    const { done } = await months('gzclp', 6, () => 3);
    for (const [id, session, step] of [
      ['sq', 0, 5],
      ['bp', 0, 2.5],
      ['bp', 2, 2.5],
      ['sq', 2, 5],
      ['dl', 3, 5],
    ] as const) {
      const kg = tops(done, id, session);
      expect(kg.length, `${id} ${session}`).toBeGreaterThan(4);
      kg.slice(1).forEach((x, i) => expect(x - kg[i]!, `${id} ${session}`).toBe(step));
    }
  });
});

describe('Madcow, un cycle entier', () => {
  it('+2,5 % par semaine, le record du vendredi repris le lundi', async () => {
    const { done } = await months('madcow-5x5', 12, () => 5);
    const monday = tops(done, 'sq', 0);
    const friday = tops(done, 'sq', 2);
    expect(monday).toHaveLength(12);
    for (let w = 1; w < 12; w++) {
      expect(Math.abs(monday[w]! - friday[w - 1]!), `semaine ${w + 1}`).toBeLessThanOrEqual(2.5);
      expect(monday[w]!).toBeGreaterThanOrEqual(monday[w - 1]!);
    }
    expect(monday.at(-1)! / monday[0]!).toBeCloseTo(1.025 ** 11, 1);
  });
});

describe('nSuns, deux mois', () => {
  it('base relevée d’après les répétitions à 95 %', async () => {
    const { done } = await months('nsuns-531-lp', 8, () => 3);
    const squat = tops(done, 'sq');
    squat.slice(1).forEach((kg, i) => expect(kg - squat[i]!).toBeLessThanOrEqual(5));
    // 126 kg de base, +2,5 kg par semaine : 95 % de 143,5 kg.
    expect(squat.at(-1)).toBe(137.5);
  });
});

describe('le reste de l’app pendant ces mois', () => {
  const cases = [
    ['531-bbb', 13, 8],
    ['starting-strength', 7, 5],
    ['gzclp', 7, 4],
    ['madcow-5x5', 7, 5],
    ['nsuns-531-lp', 7, 3],
  ] as const;

  it.each(cases)('%s : aucune fausse alerte', async (id, weeks, best) => {
    const { sessions, advice, wraps, storage } = await months(id, weeks, () => best);
    const last = after(weeks * 7);
    // Force : ni recul, ni semaine allégée conseillée pour cette raison.
    const signs = fatigueSigns(strengthHistories(sessions), last.getTime());
    expect(signs.down, 'exercices en recul').toBe(0);
    for (let w = 2; w <= weeks; w++) {
      const until = after(w * 7);
      const past = sessions.filter((s) => s.startedAt < until.toISOString());
      const state = deloadState({
        sessions: past,
        stored: {},
        now: until.getTime(),
        signs: fatigueSigns(strengthHistories(past), until.getTime()),
      });
      expect(state.fatigue, `semaine ${w}`).toBeNull();
    }
    expect(advice.filter((v) => v !== 'normale')).toEqual([]);
    // Mouvements du programme : décidés par lui, donc jamais « en stagnation ».
    const contexts = exerciseContexts(sessions, EXERCISES, [], 'hypertrophie');
    const lifts = new Set(sessions.flatMap((s) => s.program!.lifts.map((l) => l.exerciseId)));
    for (const lift of lifts) expect(contexts.get(lift)?.planned, lift).toBe(true);
    // Fin de séance : tout est fait comme écrit, rien n'est annoncé en baisse.
    expect(wraps.length).toBeGreaterThan(weeks * 3);
    for (const wrap of wraps)
      expect(wrap).toMatch(/^(premier|pareil|mieux)\|(Objectif atteint|Séance allégée)\|/);
    // La suite annoncée est celle du programme, pas la charge que le coach aurait choisie.
    expect(wraps.filter((w) => w.includes('Prochaine fois'))).toEqual([]);
    expect((await loadProgramWeek(storage, last))!.plan.total).toBeGreaterThan(2);
  });
});
