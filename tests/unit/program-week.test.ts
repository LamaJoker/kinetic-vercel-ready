import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EXERCISE_CATALOG_VERSION, PRESET_SPLITS, STORAGE_KEYS } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs.js';
import {
  loadProgramWeek,
  mondayOf,
  nextPlanned,
  programWeekKey,
  resolveFollowedProgram,
  saveProgramWeekAdjust,
  templateFor,
} from '../../apps/web/src/lib/program-week.js';
import { programSession, todaySession } from '../../apps/web/src/lib/today-session.js';
import { saveSession, saveTemplates } from '../../apps/web/src/lib/training/storage.js';
import { loadDemoData } from '../../apps/web/src/lib/demo.js';
import { isBackedUpKey } from '../../apps/web/src/lib/backup.js';
import type { WorkoutSession } from '../../apps/web/src/lib/training/types.js';

const WED = new Date(2026, 10, 18, 12, 0); // mercredi 18 novembre 2026

const ul = {
  id: 'prog-ul',
  name: 'Haut / Bas',
  createdAt: '2026-11-01T10:00:00.000Z',
  schedule: PRESET_SPLITS.upper_lower.schedule,
};

function workout(name: string, date: Date): WorkoutSession {
  const at = date.toISOString();
  return {
    id: `w-${at}`,
    name,
    startedAt: at,
    endedAt: at,
    entries: [
      { exerciseId: 'bp', sets: [{ setIndex: 0, reps: 5, weightKg: 60, rpe: 8, performedAt: at }] },
    ],
  };
}

describe('programme suivi', () => {
  it('aucun programme : null', async () => {
    expect(await loadProgramWeek(new InMemoryStorage(), WED)).toBeNull();
    expect(resolveFollowedProgram(null, { id: 'inconnu' })).toBeNull();
  });

  it('le plus récemment choisi gagne (catalogue vs découpage)', () => {
    const older = resolveFollowedProgram(ul, { id: '531-bbb', weekIndex: 1 });
    expect(older?.href).toBe('/program');
    const newer = resolveFollowedProgram(ul, {
      id: '531-bbb',
      weekIndex: 1,
      selectedAt: '2026-11-10T10:00:00.000Z',
    });
    expect(newer).toMatchObject({ href: '/programs', programId: '531-bbb#1', title: '5/3/1 BBB' });
    expect(newer?.subtitle).toMatch(/Semaine 2/);
    expect(resolveFollowedProgram(null, { id: '531-bbb', weekIndex: 99 })?.programId).toBe(
      '531-bbb#3',
    );
  });

  it('clé de semaine identique à celle de /program', () => {
    expect(programWeekKey(mondayOf(WED))).toBe('2026-W11-16');
  });
});

describe('loadProgramWeek', () => {
  it('séance de lundi faite, celle de mardi ratée : déplacée à mercredi', async () => {
    const storage = new InMemoryStorage();
    await storage.set(STORAGE_KEYS.PROGRAM_ACTIVE, ul);
    await saveSession(storage, workout('Upper A', new Date(2026, 10, 16, 18)));
    await saveSession(storage, workout('Ancienne', new Date(2026, 10, 10, 18))); // semaine passée
    const view = (await loadProgramWeek(storage, WED))!;
    expect(view.today).toBe(2);
    expect(view.done).toEqual([{ day: 0, name: 'Upper A' }]);
    expect(view.plan.items[0]!.status).toBe('done');
    expect(view.plan.today?.name).toBe('Bas du corps A');
    expect(view.plan.messages).toContain('Bas du corps A déplacé à mercredi');
  });

  it('programme publié suivi avant la 10.14 : séance faite et modèle, sous leur nom anglais', async () => {
    const storage = new InMemoryStorage();
    await storage.set(STORAGE_KEYS.ACTIVE_PROGRAM, { id: '531-bbb', weekIndex: 0 });
    await saveSession(storage, workout('Deadlift Day', new Date(2026, 10, 16, 18)));
    await saveTemplates(storage, [
      { id: 'mien', name: 'Press Day', createdAt: '', exercises: [] },
      { id: 'autre', name: 'Bench Day', createdAt: '', exercises: [] },
    ]);
    const view = (await loadProgramWeek(storage, WED))!;
    expect(view.plan.items.map((i) => [i.name, i.status])).toEqual([
      ['Développé militaire', 'moved'],
      ['Soulevé de terre', 'done'],
      ['Développé couché', 'moved'],
      ['Squat', 'moved'],
    ]);
    expect(await programSession(storage, WED)).toMatchObject({
      session: { id: 'mien', name: 'Press Day' },
      when: '',
    });
  });

  it('compte les jours cochés dans /program', async () => {
    const storage = new InMemoryStorage();
    await storage.set(STORAGE_KEYS.PROGRAM_ACTIVE, ul);
    await storage.set(STORAGE_KEYS.PROGRAM_COMPLETED_DAYS('2026-W11-16'), [1, 2]);
    const view = (await loadProgramWeek(storage, WED))!;
    expect(view.plan.doneCount).toBe(2);
    expect(view.plan.messages).toEqual([]);
  });

  it('ajustements : enregistrés pour la semaine et le programme, ignorés sinon', async () => {
    const storage = new InMemoryStorage();
    await storage.set(STORAGE_KEYS.PROGRAM_ACTIVE, ul);
    const view = (await loadProgramWeek(storage, WED))!;
    const next = await saveProgramWeekAdjust(storage, view, { unavailable: [3] });
    expect(next.plan.days[3]!.unavailable).toBe(true);
    expect(await storage.get(STORAGE_KEYS.PROGRAM_WEEK_PLAN)).toMatchObject({
      week: '2026-11-16',
      programId: 'prog-ul',
      unavailable: [3],
    });
    expect((await loadProgramWeek(storage, WED))!.adjust.unavailable).toEqual([3]);
    // Semaine suivante : on repart de zéro.
    const nextWeek = (await loadProgramWeek(storage, new Date(2026, 10, 25, 12)))!;
    expect(nextWeek.adjust).toEqual({});
  });

  it('les ajustements sont sauvegardés (export/sauvegarde)', () => {
    expect(isBackedUpKey(STORAGE_KEYS.PROGRAM_WEEK_PLAN)).toBe(true);
  });
});

describe('séance du programme (accueil, Séances, raccourcis, rappel, échauffement)', () => {
  const CATALOG = JSON.parse(
    readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
  );
  const follow = async (type: keyof typeof PRESET_SPLITS) => {
    const storage = new InMemoryStorage();
    await storage.set(STORAGE_KEYS.TRAINING_EXERCISES, CATALOG);
    await storage.set(STORAGE_KEYS.TRAINING_CATALOG_VERSION, EXERCISE_CATALOG_VERSION);
    await storage.set(STORAGE_KEYS.PROGRAM_ACTIVE, {
      id: type,
      createdAt: '2026-11-01T00:00:00.000Z',
      schedule: PRESET_SPLITS[type].schedule,
    });
    return storage;
  };
  const day = (d: number, h = 12) => new Date(2026, 10, d, h, 0);

  it('celle prévue aujourd’hui : le modèle du même nom', async () => {
    const storage = await follow('ppl');
    // Lundi et mardi ratés : le cycle reprend au premier jour.
    expect(await programSession(storage, WED)).toMatchObject({
      session: { id: 'tpl-push-a' },
      when: '',
    });
    await saveSession(storage, workout('Push A', day(16, 18)));
    await saveSession(storage, workout('Pull A', day(17, 18)));
    expect(await programSession(storage, WED)).toMatchObject({
      session: { id: 'tpl-legs-a' },
      when: '',
    });
  });

  it('jour sans modèle : la séance que l’app composerait, sans rien enregistrer', async () => {
    const storage = await follow('bro_split');
    const next = (await programSession(storage, day(16)))!;
    expect(next.session.name).toBe('Pectoraux');
    expect(next.session.id).toBe('Pectoraux'); // pas encore un modèle : son nom sert d’identifiant
    expect(next.session.exercises.length).toBeGreaterThanOrEqual(4);
    expect(await storage.get(STORAGE_KEYS.TRAINING_TEMPLATES)).toBeNull();
  });

  it('modèle à soi, même au nom proche : il passe avant ; un modèle livré, non', async () => {
    const t = (id: string, name: string, updatedAt?: string) => ({
      id,
      name,
      createdAt: '',
      exercises: [],
      ...(updatedAt ? { updatedAt } : {}),
    });
    expect(templateFor('Jambes A', [t('x', 'Jambes'), t('y', 'Legs A')])?.id).toBe('y');
    expect(templateFor('Jambes B', [t('x', 'Jambes (lourd)'), t('z', 'Jambes')])?.id).toBe('z');
    // « Full Body » livré avec l’app : A, B et C se complètent, il n’en tient pas lieu…
    expect(templateFor('Full Body B', [t('tpl-fullbody-a', 'Full Body')])).toBeNull();
    // …sauf retouché : c’est alors la séance de l’utilisateur.
    expect(templateFor('Full Body B', [t('tpl-fullbody-a', 'Full Body', '2026-12-01')])?.id).toBe(
      'tpl-fullbody-a',
    );
    const storage = await follow('bro_split');
    await saveTemplates(storage, [t('perso', 'Pectoraux')]);
    expect((await programSession(storage, day(16)))?.session.id).toBe('perso');
  });

  it('Full Body : trois séances différentes dans la semaine', async () => {
    const storage = await follow('full_body');
    const seen = [];
    for (const d of [16, 18, 20]) {
      const { session } = (await programSession(storage, day(d)))!;
      seen.push([session.name, session.exercises.map((e) => e.exerciseId).join()]);
      await saveSession(storage, workout(session.name, day(d, 18)));
    }
    expect(seen.map(([name]) => name)).toEqual(['Full Body A', 'Full Body B', 'Full Body C']);
    expect(new Set(seen.map(([, list]) => list)).size).toBe(3);
  });

  it('jour de repos, ou séance déjà faite : la prochaine, et quand', async () => {
    const storage = await follow('full_body'); // lundi, mercredi, vendredi
    await saveSession(storage, workout('Full Body A', day(16, 18)));
    expect(await programSession(storage, day(16, 20))).toMatchObject({
      session: { name: 'Full Body B' },
      when: 'mercredi',
    });
    expect(await programSession(storage, day(17))).toMatchObject({ when: 'demain' });
    await saveSession(storage, workout('Full Body B', day(18, 18)));
    await saveSession(storage, workout('Full Body C', day(20, 18)));
    // Semaine finie : la première de la suivante.
    expect(await programSession(storage, day(21))).toMatchObject({
      session: { name: 'Full Body A' },
      when: 'lundi',
    });
    expect(await programSession(storage, day(22))).toMatchObject({ when: 'demain' });
  });

  it('jour marqué indisponible : le planning décide, pas le jour d’origine', async () => {
    const storage = await follow('full_body');
    const view = (await loadProgramWeek(storage, day(16)))!;
    const moved = await saveProgramWeekAdjust(storage, view, { unavailable: [0] });
    expect(nextPlanned(moved)).toEqual({ name: 'Full Body A', when: 'demain' });
    expect(await programSession(storage, day(16))).toMatchObject({ when: 'demain' });
  });

  it('programme du catalogue sans modèle à son nom, ou aucun programme : la rotation', async () => {
    const storage = new InMemoryStorage();
    expect(await programSession(storage, WED)).toBeNull();
    expect(await todaySession(storage, WED)).toMatchObject({
      session: { id: 'tpl-push-a' },
      when: '',
    });
    await storage.set(STORAGE_KEYS.ACTIVE_PROGRAM, { id: '531-bbb', weekIndex: 0 });
    expect(await programSession(storage, WED)).toBeNull();
    expect((await todaySession(storage, WED))?.session.id).toBe('tpl-push-a');
  });

  it('chaque séance de chaque découpage se démarre, modèles créés ou non', async () => {
    for (const type of ['ppl', 'upper_lower', 'full_body', 'bro_split'] as const) {
      for (const d of PRESET_SPLITS[type].schedule.filter((x) => !x.restDay)) {
        const storage = await follow(type);
        // Toutes les autres séances de la semaine sont sautées : celle-ci est la prochaine.
        const view = (await loadProgramWeek(storage, day(16)))!;
        const others = view.sessions.filter((s) => s.name !== d.focus).map((s) => s.key);
        await saveProgramWeekAdjust(storage, view, { skipped: others });
        const next = (await programSession(storage, day(16)))!;
        expect(next.session.exercises.length, `${type} ${d.focus}`).toBeGreaterThanOrEqual(4);
      }
    }
  });
});

describe('démo', () => {
  it('montre un programme suivi avec une séance déplacée', async () => {
    const storage = new InMemoryStorage();
    await loadDemoData(storage, WED);
    const view = (await loadProgramWeek(storage, WED))!;
    expect(view.title).toBe('Push Pull Legs — 4 jours');
    expect(view.plan.total).toBe(4);
    expect(view.plan.doneCount).toBeGreaterThanOrEqual(1);
    expect(view.plan.days[3]!.unavailable).toBe(true); // jeudi, prochain jour prévu
    expect(view.plan.messages.some((m) => m.includes('déplacé à vendredi'))).toBe(true);
  });

  it('chaque jour de la semaine : aujourd’hui n’est jamais marqué indisponible', async () => {
    for (let i = 0; i < 7; i++) {
      const now = new Date(2026, 10, 16 + i, 15); // lundi 16 → dimanche 22 nov. 2026
      const storage = new InMemoryStorage();
      await loadDemoData(storage, now);
      const view = (await loadProgramWeek(storage, now))!;
      expect(view.plan.days[view.today]!.unavailable).toBe(false);
    }
  });
});
