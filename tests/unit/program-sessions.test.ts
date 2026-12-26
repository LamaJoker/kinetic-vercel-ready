/**
 * Programme publié suivi : la même séance partout (accueil, Séances, rappel, raccourci,
 * échauffement), avec ses charges, et la bonne semaine.
 */
import { describe, expect, it } from 'vitest';
import { STORAGE_KEYS, type ProgramStamp } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs.js';
import { programSessions } from '../../apps/web/src/lib/program-sessions.js';
import {
  loadProgramWeek,
  nextPlanned,
  saveProgramWeekAdjust,
} from '../../apps/web/src/lib/program-week.js';
import { programSession, sessionById, todaySession } from '../../apps/web/src/lib/today-session.js';
import { saveSession, saveTemplates } from '../../apps/web/src/lib/training/storage.js';
import { readCoachToday, readDay } from '../../apps/web/src/lib/coach.js';
import type { SessionPlan, WorkoutTemplate } from '../../apps/web/src/lib/training/types.js';

/** Décembre 2026 : le 14 est un lundi. */
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour);

async function follow(id: string, extra: { oneRms?: object; from?: Date } = {}) {
  const storage = new InMemoryStorage();
  await storage.set(STORAGE_KEYS.ACTIVE_PROGRAM, {
    id,
    weekIndex: 0,
    selectedAt: (extra.from ?? at(14, 8)).toISOString(),
  });
  if (extra.oneRms) await storage.set(STORAGE_KEYS.PROGRAM_ONE_RMS, extra.oneRms);
  return storage;
}

/** Séance faite comme écrite (`extra` répétitions de plus à la série au maximum). */
async function train(storage: InMemoryStorage, plan: SessionPlan, when: Date, extra = 0) {
  const time = when.toISOString();
  await saveSession(storage, {
    id: `s-${time}`,
    name: plan.name,
    startedAt: time,
    endedAt: time,
    ...(plan.program && { program: plan.program as ProgramStamp }),
    ...(plan.light && { lightened: true }),
    entries: plan.exercises.map((e) => ({
      exerciseId: e.exerciseId,
      sets: (e.plan ?? []).map((p, setIndex) => ({
        setIndex,
        weightKg: p.weightKg,
        reps: p.reps + (p.max ? extra : 0),
        rpe: 8,
        performedAt: time,
      })),
    })),
  });
}
const summary = (s: SessionPlan | null | undefined) =>
  s?.exercises.map((e) => `${e.exerciseId} ${e.plan?.[0]?.weightKg ?? '-'}`);

describe('séance proposée', () => {
  it('celle du programme, pas celle de la rotation, même sans modèle', async () => {
    const storage = await follow('531-bbb', { oneRms: { overhead_press: 60 } });
    const today = (await todaySession(storage, at(14)))!;
    expect(today).toMatchObject({
      when: '',
      session: { id: 'Développé militaire', name: 'Développé militaire', light: false },
    });
    expect(summary(today.session)).toEqual(['ohp 35', 'lat -']);
    // La même, retrouvée par son nom depuis une autre page.
    expect(await sessionById(storage, 'Développé militaire', at(14))).toEqual({
      ...today.session,
      createdAt: expect.any(String),
    });
  });

  it('faite : la suivante, avec ses charges à elle', async () => {
    const storage = await follow('531-bbb', { oneRms: { overhead_press: 60, deadlift: 150 } });
    await train(storage, (await programSession(storage, at(14)))!.session, at(14));
    const next = (await programSession(storage, at(14, 20)))!;
    expect(next).toMatchObject({ when: 'demain', session: { name: 'Soulevé de terre' } });
    expect(summary(next.session)).toEqual(['dl 87.5', 'situp -']);
  });

  it('semaine finie : la première de la semaine suivante, aux charges de cette semaine-là', async () => {
    const storage = await follow('531-bbb', { oneRms: { overhead_press: 60 } });
    for (const [i, day] of [14, 15, 17, 18].entries())
      await train(storage, (await programSessions(storage, at(day)))[i]!, at(day));
    const next = (await programSession(storage, at(19)))!;
    expect(next.when).toBe('lundi');
    expect(next.session.program).toMatchObject({ week: 1, session: 0 });
    // Semaine 2 : 70, 80 et 90 % de 54 kg.
    expect(next.session.exercises[0]!.plan!.slice(0, 3).map((p) => p.weightKg)).toEqual([
      37.5, 42.5, 47.5,
    ]);
    const view = (await loadProgramWeek(storage, at(19)))!;
    expect(nextPlanned(view)).toMatchObject({ index: 0, nextWeek: true });
    // Le lundi venu, la même.
    const monday = (await programSession(storage, at(21)))!;
    expect(monday.when).toBe('');
    expect(monday.session.program).toEqual(next.session.program);
  });

  it('séance déplacée ou sautée dans le planning : c’est lui qui décide', async () => {
    const storage = await follow('gzclp');
    const view = (await loadProgramWeek(storage, at(14)))!;
    await saveProgramWeekAdjust(storage, view, { skipped: ['s0'] });
    expect((await programSession(storage, at(14)))!.session.program).toMatchObject({ session: 1 });
    // Une autre séance de la semaine reste possible, avec ses charges.
    const chosen = await sessionById(storage, 'Squat lourd', at(14));
    expect(chosen?.program).toMatchObject({ id: 'gzclp', session: 0 });
  });

  it('modèle à soi : lancé tel quel s’il ne porte pas le nom d’une séance', async () => {
    const storage = await follow('gzclp');
    const tpl = (id: string, name: string): WorkoutTemplate => ({
      id,
      name,
      createdAt: '2026-01-01T00:00:00Z',
      exercises: [{ exerciseId: 'legcurl', sets: 3, targetReps: 12, targetRpe: 8 }],
    });
    await saveTemplates(storage, [tpl('mine', 'Bras'), tpl('sq', 'squat LOURD')]);
    expect(await sessionById(storage, 'mine', at(14))).toEqual(tpl('mine', 'Bras'));
    const merged = (await sessionById(storage, 'sq', at(14)))!;
    expect(merged.program).toMatchObject({ session: 0 });
    expect(merged.name).toBe('squat LOURD');
    expect(merged.exercises.map((e) => e.exerciseId)).toEqual(['sq', 'bp', 'legcurl']);
  });

  it('découpage choisi après : il reprend la main, sans charges de programme', async () => {
    const storage = await follow('531-bbb');
    await storage.set(STORAGE_KEYS.PROGRAM_ACTIVE, {
      id: 'ppl',
      name: 'PPL',
      createdAt: at(15).toISOString(),
      schedule: [{ dayOfWeek: 0, focus: 'Push', muscleGroups: ['chest'], restDay: false }],
    });
    const next = (await programSession(storage, at(21)))!;
    expect(next.session.name).toBe('Push');
    expect(next.session).not.toHaveProperty('program');
    // Les séances du programme quitté ne se lancent plus par leur nom avec ses charges.
    expect(await sessionById(storage, 'Squat', at(21))).toBeNull();
  });
});

describe('coach du jour', () => {
  it('jour léger du programme : annoncé plus léger, sans séance allégée conseillée', async () => {
    const storage = await follow('madcow-5x5', { oneRms: { squat: 140, bench: 100, row: 90 } });
    await train(storage, (await programSessions(storage, at(14)))[0]!, at(14));
    const now = at(16);
    const day = await readDay(storage, now, await readCoachToday(storage, now), 'Jour léger');
    expect(day).toMatchObject({ verdict: 'normale' });
    // Le squat du mercredi, à dessein plus léger que lundi : le coach seul l'aurait gardé.
    expect(day!.texte).toContain('1\u00a0plus léger');
  });

  it('avis tiré des charges du programme : elles montent, séance normale', async () => {
    const storage = await follow('starting-strength', {
      oneRms: { squat: 100, bench: 80, deadlift: 120, overhead_press: 50 },
    });
    const sessions = await programSessions(storage, at(14));
    await train(storage, sessions[0]!, at(14));
    await train(storage, (await programSessions(storage, at(16)))[1]!, at(16));
    const now = at(18);
    const day = await readDay(storage, now, await readCoachToday(storage, now), 'Corps entier A');
    expect(day).toMatchObject({ verdict: 'normale' });
    const session = (await sessionById(storage, 'Corps entier A', now))!;
    expect(session.exercises.filter((e) => e.plan).map((e) => e.verdict)).toEqual([
      'monter',
      'monter',
      'monter',
    ]);
  });
});
