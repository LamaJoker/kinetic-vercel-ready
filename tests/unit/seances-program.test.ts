/**
 * Séance d'un programme publié lancée dans Séances : ses charges série par série, la série au
 * maximum, l'adaptation du jour, et la marque qui fait avancer le programme.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { InMemoryStorage } from '../helpers/stubs.js';

const deps = vi.hoisted(() => ({ storage: null as unknown }));
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: async () => deps }));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

import { STORAGE_KEYS, type OneRepMaxes } from '@kinetic/core';
import { programSessions } from '../../apps/web/src/lib/program-sessions.js';
import { loadSessions, saveSession } from '../../apps/web/src/lib/training/storage.js';
import { seances } from '../../apps/web/src/pages/seances.page.js';
import type { AdaptChoice } from '../../apps/web/src/pages/seances/shared.js';
import * as coachLib from '../../apps/web/src/lib/coach.js';
import type { Exercise, WorkoutTemplate } from '../../apps/web/src/lib/training/types.js';

const EXERCISES = JSON.parse(
  readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
) as Exercise[];
const MONDAY = '2026-12-14T10:00:00Z';

let storage: InMemoryStorage;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(MONDAY));
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  storage = new InMemoryStorage();
  deps.storage = storage;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

interface Follow {
  id?: string;
  week?: number;
  oneRms?: OneRepMaxes;
  templates?: WorkoutTemplate[];
}

/** Page Séances où la séance `index` du programme vient de démarrer. */
async function launch(index: number, { id = '531-bbb', week = 0, oneRms, templates }: Follow = {}) {
  await storage.set(STORAGE_KEYS.ACTIVE_PROGRAM, {
    id,
    weekIndex: week,
    selectedAt: '2026-12-14T08:00:00Z',
  });
  await storage.set(STORAGE_KEYS.PROGRAM_ONE_RMS, oneRms ?? { squat: 140, bench: 100 });
  await storage.set(STORAGE_KEYS.TRAINING_TEMPLATES, templates ?? []);
  const plan = (await programSessions(storage, new Date()))[index]!;
  const p = seances();
  p.exercises = EXERCISES;
  p.templates = templates ?? [];
  p.loading = false;
  expect(p._start(plan)).toBe(true);
  p.setActiveEntry(plan.exercises[0]!.exerciseId);
  p._syncDraft();
  return p;
}
type Page = Awaited<ReturnType<typeof launch>>;
const set = (weightKg: number, reps: number) => ({
  setIndex: 0,
  weightKg,
  reps,
  rpe: 8,
  performedAt: MONDAY,
});

const draft = (p: Page) => `${p.draft.weightKg}×${p.draft.reps}`;
/** Valide la série affichée (au besoin avec d'autres valeurs), puis lit la suivante. */
function validate(p: Page, set: { weightKg?: number; reps?: number } = {}) {
  Object.assign(p.draft, set);
  p.addSet(p.activeExerciseId!);
  p._syncDraft();
  return draft(p);
}

describe('charges du programme, série par série', () => {
  it('5/3/1 : 65, 75, 85 % au maximum, puis 5 × 10 légers, sans rien retaper', async () => {
    const p = await launch(3); // squat, base 126 kg
    expect(p.currentSession).toMatchObject({ name: 'Squat', program: { id: '531-bbb', week: 0 } });
    const seen = [draft(p)];
    for (let i = 0; i < 7; i++) seen.push(validate(p));
    expect(seen).toEqual([
      '82.5×5',
      '95×5',
      '107.5×5',
      '62.5×10',
      '62.5×10',
      '62.5×10',
      '62.5×10',
      '62.5×10',
    ]);
    expect(p.plannedSets('sq')).toBe(8);
  });

  it('« + » : dite partout, en mode salle aussi', async () => {
    const p = await launch(3);
    expect(p.planLabel('sq')).toBe('82,5 kg × 5');
    expect(p.planReserve('sq')).toBe('');
    expect(p.gymRepsLabel()).toBe('Reps');
    validate(p);
    validate(p);
    expect(p.planLabel('sq')).toBe('107,5 kg × 5+');
    expect(p.planTarget('sq')).toBe('Cible : 107,5 kg × 5+ @ RPE 9');
    expect(p.planReserve('sq')).toBe(
      'Série au maximum : le plus de répétitions propres possible, 5 au moins.',
    );
    expect(p.gymRepsLabel()).toBe('Reps : 5 ou plus');
    expect(p.coachSummary('sq')).toBe('107,5 kg × 5+ · RPE 9');
    expect(p.coachAdvice('sq')).toMatchObject({ weightKg: 107.5, reps: 5, aim: '5+' });
    expect(p.coachAdvice('sq')!.message).toBe(
      'Calculé d’après ton 1RM (140 kg). Vise 107,5 kg × 5+ @ RPE 9 (ton programme).',
    );
    // Échauffement : rien à pousser au maximum.
    p.toggleDraftWarmup();
    expect(p.planReserve('sq')).toBe('');
    expect(p.gymRepsLabel()).toBe('Reps');
  });

  it('première séance : les séries montent sans être des records ; ensuite, un vrai record compte', async () => {
    const records = () =>
      vi
        .mocked(window.dispatchEvent)
        .mock.calls.filter(([e]) => e.type === STORAGE_KEYS.EVENT_CELEBRATE).length;
    const p = await launch(3);
    for (let i = 0; i < 3; i++) {
      expect(p.isNewPr('sq', p.draft.weightKg, p.draft.reps)).toBe(false);
      validate(p);
    }
    expect(records()).toBe(0);

    const later = await launch(3);
    later.sessions = [{ ...p.currentSession!, id: 'avant', endedAt: MONDAY }];
    validate(later);
    validate(later);
    expect(later.isNewPr('sq', 107.5, 5)).toBe(false); // autant que la dernière fois
    expect(later.isNewPr('sq', 107.5, 8)).toBe(true);
    validate(later, { reps: 8 });
    expect(records()).toBe(1);
  });

  it('les séries écrites se lisent sous le nom ; la dernière fois n’est pas proposée', async () => {
    const p = await launch(3);
    const [squat, situps] = p.currentEntries;
    expect(p.targetLabel(squat!)).toBe(
      'Programme : 82,5×5\u00a0· 95×5\u00a0· 107,5×5+\u00a0· 62,5×10\u00a0(5\u00a0fois)',
    );
    expect(p.targetLabel(situps!)).toMatch(/^Objectif 5 × 10/);
    expect(p.sameAsLastLabel(squat!)).toBe('');
  });

  it('autre charge que prévu : gardée pour la série d’après à la même charge écrite', async () => {
    const p = await launch(3);
    expect(validate(p, { weightKg: 80 })).toBe('95×5'); // la montée continue comme écrite
    validate(p);
    validate(p);
    expect(validate(p, { weightKg: 60 })).toBe('60×10');
    expect(p.planDetails('sq').at(-1)).toBe(
      'Série précédente du jour : on garde sa charge (60 kg).',
    );
  });

  it('charge max disponible : jamais dépassée, et dite', async () => {
    const p = await launch(3);
    p.loadCaps = { sq: 100 };
    validate(p);
    validate(p);
    expect(p.planLabel('sq')).toBe('100 kg × 5+');
    expect(p.planDetails('sq')).toContain('Le programme demande 107,5 kg.');
  });

  it('1RM inconnu : départ léger, puis chaque série se cale sur la précédente', async () => {
    const p = await launch(3, { oneRms: {} });
    expect(p.hasPlan('sq')).toBe(false);
    expect(draft(p)).toBe('20×5'); // barre seule
    expect(p.planReserve('sq')).toContain('1RM inconnu : commence léger');
    expect(p.coachAdvice('sq')).toMatchObject({ weightKg: 0, message: expect.any(String) });
    expect(validate(p, { weightKg: 65 })).toBe('75×5');
    expect(validate(p)).toBe('85×5');
    expect(p.planReserve('sq')).toContain('Série au maximum');
    expect(validate(p)).toBe('50×10');
    expect(p.targetLabel(p.currentEntries[0]!)).toBe(
      'Programme : 5\u00a0(2\u00a0fois)\u00a0· 5+\u00a0· 10\u00a0(5\u00a0fois) répétitions',
    );
  });

  it('objectif réglé à la main : il remplace les séries du programme pour cette séance', async () => {
    const p = await launch(3);
    p.openTarget('sq');
    expect(p.targetHint()).toContain('remplace les séries du programme');
    expect(p.targetCanKeep()).toBe(false);
    expect(p.targetKeepHint()).toBe('Les prochaines fois suivent ton programme.');
    Object.assign(p.targetForm!, { sets: 3, reps: 8, weightKg: 90 });
    await p.saveTarget();
    expect(p.targetLabel(p.currentEntries[0]!)).toMatch(/^Objectif 3 × 8 · 90 kg/);
    expect(p.currentEntries[0]!.target).not.toHaveProperty('plan');
    p._draftKey = '';
    p._syncDraft();
    expect(draft(p)).toBe('90×8');
  });
});

describe('adapter la séance du jour', () => {
  const adapt = (p: Page, choice: string) => {
    p._coachLib = coachLib;
    p._adapt = {
      sessionId: p.currentSession!.id,
      choice: choice as AdaptChoice['choice'],
      from: 'convergence',
    };
    p._draftKey = '';
    p._syncDraft();
  };

  it('−10 % : chaque charge une seule fois, et pas de série au maximum', async () => {
    const p = await launch(3);
    adapt(p, 'alleger_10');
    const seen = [draft(p)];
    for (let i = 0; i < 4; i++) seen.push(validate(p));
    expect(seen).toEqual(['72.5×5', '85×5', '95×5', '55×10', '55×10']);
    expect(p.planLabel('sq')).not.toContain('+');
    expect(p.adaptedSetsLabel(p.currentEntries[0]!)).toBe('4/7 séries · −10 %');
  });

  it('série au maximum : arrêtée au nombre écrit', async () => {
    const p = await launch(3);
    adapt(p, 'moins_une_serie');
    validate(p);
    validate(p);
    expect(p.planLabel('sq')).toBe('107,5 kg × 5');
    expect(p.planReserve('sq')).toBe(
      'Séance adaptée : arrête-toi à 5 reps, pas de série au maximum.',
    );
  });

  it('RPE −1 : une répétition de moins à la même charge', async () => {
    const p = await launch(3);
    adapt(p, 'rpe_moins_1');
    validate(p);
    validate(p);
    expect(p._planNow('sq')).toEqual({ weightKg: 107.5, reps: 4, rpe: 8 });
  });

  it('1RM inconnu : rien à alléger deux fois', async () => {
    const p = await launch(3, { oneRms: {} });
    adapt(p, 'alleger_10');
    expect(p.adaptedSetsLabel(p.currentEntries[0]!)).toContain('commence léger');
    expect(validate(p, { weightKg: 65 })).toBe('75×5');
    expect(validate(p)).toBe('85×5');
  });
});

describe('ce qui reste dans la séance', () => {
  it('enregistrée avec sa marque ; aucun modèle créé', async () => {
    const p = await launch(3);
    for (let i = 0; i < 8; i++) validate(p);
    vi.setSystemTime(new Date('2026-12-14T11:00:00Z'));
    await p.saveCurrentSession();
    const [saved] = await loadSessions(storage);
    expect(saved).toMatchObject({
      name: 'Squat',
      program: {
        id: '531-bbb',
        week: 0,
        session: 3,
        lifts: [{ ref: 'squat', role: 0, exerciseId: 'sq', base: 126, oneRm: 140 }],
      },
    });
    expect(saved).not.toHaveProperty('templateId');
    expect(saved).not.toHaveProperty('lightened');
    expect(p.templates).toEqual([]);
    expect(await storage.get(STORAGE_KEYS.TRAINING_TEMPLATES)).toEqual([]);
  });

  it('semaine de récupération du 5/3/1 : séance marquée allégée', async () => {
    const p = await launch(3, { week: 3 });
    expect(draft(p)).toBe('50×5'); // 40 % de 126 kg
    for (let i = 0; i < 3; i++) validate(p);
    await p.saveCurrentSession();
    expect((await loadSessions(storage))[0]).toMatchObject({ lightened: true });
  });

  it('modèle à soi du même nom : ses exercices suivent, et la séance lui reste liée', async () => {
    const line = (exerciseId: string) => ({ exerciseId, sets: 3, targetReps: 12, targetRpe: 8 });
    const mine = {
      id: 'tpl',
      name: 'Squat',
      createdAt: '2026-01-01T00:00:00Z',
      exercises: [line('sq'), line('legcurl')],
    };
    const p = await launch(3, { templates: [mine] });
    expect(p.currentSession).toMatchObject({ templateId: 'tpl', program: { session: 3 } });
    expect(p.currentEntries.map((e) => e.exerciseId)).toEqual(['sq', 'legcurl']);
    expect(draft(p)).toBe('82.5×5');
    // Lancé depuis la liste des modèles, c'est le modèle tel quel.
    p.currentSession = null;
    expect(p.startFromTemplate('tpl')).toBe(true);
    expect(p.currentSession).not.toHaveProperty('program');
    expect(p.targetLabel(p.currentEntries[0]!)).toMatch(/^Objectif 3 × 12/);
  });

  it('exercice remplacé pendant la séance : le nouveau n’hérite pas des charges', async () => {
    const p = await launch(3);
    p.applySubstitution('sq', 'legpress');
    const [first] = p.currentEntries;
    expect(first!.exerciseId).toBe('legpress');
    expect(first!.target).not.toHaveProperty('plan');
    expect(p.targetLabel(first!)).toMatch(/^Objectif 8 × 5/);
  });
});

describe('« Reprendre la dernière séance » et « Refaire »', () => {
  const WEDNESDAY = '2026-12-16T10:00:00Z';
  const said = () =>
    vi
      .mocked(window.dispatchEvent)
      .mock.calls.map(([e]) => (e as CustomEvent<{ message?: string }>).detail?.message)
      .at(-1);
  /** Page rouverte plus tard, une fois la séance lancée faite et enregistrée. */
  async function afterwards(index: number, follow: Follow, sets: number, when = WEDNESDAY) {
    const p = await launch(index, follow);
    for (let i = 0; i < sets; i++) validate(p);
    await p.saveCurrentSession();
    vi.setSystemTime(new Date(when));
    const later = seances();
    later.exercises = EXERCISES;
    later.templates = follow.templates ?? [];
    later.sessions = await loadSessions(storage);
    later.loading = false;
    return later;
  }
  const STRENGTH: Follow = { id: 'starting-strength', oneRms: { squat: 100, bench: 80 } };
  const loads = (p: Page) =>
    p.currentEntries.map((e) => `${e.exerciseId} ${e.target?.plan?.[0]?.weightKg ?? '-'}`);

  it('les charges d’aujourd’hui, pas celles de la dernière fois, et le programme en tient compte', async () => {
    const p = await afterwards(0, STRENGTH, 3); // squat réussi à 80 kg
    await p.quickRestartLast();
    expect(p.currentSession).toMatchObject({
      name: 'Corps entier A (reprise)',
      program: { id: 'starting-strength', week: 0, session: 0 },
    });
    expect(loads(p)[0]).toBe('sq 82.5');
    expect(said()).toMatch(/^Reprise : \d exercices? chargés?, aux charges du programme\.$/);
    p.setActiveEntry('sq');
    p._syncDraft();
    for (let i = 0; i < 3; i++) expect(validate(p)).toBe('82.5×5');
    await p.saveCurrentSession();
    vi.setSystemTime(new Date('2026-12-18T10:00:00Z'));
    const [next] = await programSessions(storage, new Date());
    expect(next!.exercises[0]!.plan![0]).toMatchObject({ weightKg: 85 });
  });

  it('« Refaire » une séance plus ancienne : pareil, sous son nom', async () => {
    const p = await afterwards(0, STRENGTH, 3);
    p.expandedSessionId = p.sessions[0]!.id;
    await p.duplicateSession(p.sessions[0]!.id);
    expect(p.currentSession).toMatchObject({ name: 'Corps entier A', program: { session: 0 } });
    expect(loads(p)[0]).toBe('sq 82.5');
    expect(p.expandedSessionId).toBeNull();
    expect(said()).toMatch(/^Séance dupliquée : .*, aux charges du programme\.$/);
  });

  it('semaine de récupération : la séance reprise est allégée aussi', async () => {
    const p = await afterwards(3, { week: 3 }, 3);
    await p.quickRestartLast();
    expect(p.currentSession).toMatchObject({ name: 'Squat (reprise)', lightened: true });
    expect(loads(p)[0]).toBe('sq 50');
  });

  it('exercice remplacé la dernière fois : il reste, sans charge du programme', async () => {
    const p = await launch(3);
    p.applySubstitution('sq', 'legpress');
    p.setActiveEntry('legpress');
    validate(p, { weightKg: 150, reps: 10 });
    await p.saveCurrentSession();
    p.sessions = await loadSessions(storage);
    await p.quickRestartLast();
    expect(p.currentEntries[0]!.exerciseId).toBe('legpress');
    expect(loads(p)[0]).toBe('legpress -');
    expect(p.currentSession).toHaveProperty('program');
  });

  it.each<[string, () => Promise<unknown>]>([
    ['arrêté', () => storage.remove(STORAGE_KEYS.ACTIVE_PROGRAM)],
    ['changé', () => storage.set(STORAGE_KEYS.ACTIVE_PROGRAM, { id: 'gzclp', weekIndex: 0 })],
    [
      'remplacé par un découpage',
      () =>
        storage.set(STORAGE_KEYS.PROGRAM_ACTIVE, {
          id: 'ppl',
          createdAt: '2026-12-15T08:00:00Z',
          schedule: [{ dayOfWeek: 1, focus: 'Push A', muscleGroups: ['chest'], restDay: false }],
        }),
    ],
    ['illisible', async () => vi.spyOn(storage, 'get').mockRejectedValue(new Error('panne'))],
  ])('programme %s : les exercices, et le coach décide des charges', async (how, change) => {
    const p = await afterwards(0, STRENGTH, 3);
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await change();
    await p.quickRestartLast();
    expect(p.currentSession).toMatchObject({ name: 'Corps entier A (reprise)' });
    expect(p.currentSession).not.toHaveProperty('program');
    expect(p.currentEntries[0]).toEqual({ exerciseId: 'sq', sets: [] });
    expect(said()).toMatch(/^Reprise : \d exercices? chargés?\.$/);
    expect(warned).toHaveBeenCalledTimes(how === 'illisible' ? 1 : 0);
    warned.mockRestore();
  });

  it('autre séance lancée pendant la lecture : elle reste', async () => {
    const p = await afterwards(0, STRENGTH, 3);
    const reading = p.quickRestartLast();
    p.startFreeSession();
    const free = p.currentSession!.id;
    await reading;
    expect(p.currentSession!.id).toBe(free);
  });

  it('reprendre une reprise : « (reprise) » une seule fois', async () => {
    const p = await afterwards(0, STRENGTH, 3);
    p.sessions = [{ ...p.sessions[0]!, name: 'Corps entier A (reprise)' }];
    await p.quickRestartLast();
    expect(p.currentSession!.name).toBe('Corps entier A (reprise)');
  });
});

describe('carte « Séance du jour »', () => {
  it('page restée ouverte jusqu’au lendemain : la séance et les charges du nouveau jour', async () => {
    const listeners = new Map<string, () => void>();
    const target = {
      dispatchEvent: vi.fn(),
      addEventListener: (type: string, run: () => void) => listeners.set(type, run),
      removeEventListener: (type: string) => listeners.delete(type),
      setInterval: () => 1,
      clearInterval: vi.fn(),
    };
    vi.stubGlobal('window', target);
    vi.stubGlobal('document', {
      ...target,
      visibilityState: 'visible',
      getElementById: () => null,
    });
    vi.stubGlobal('sessionStorage', { getItem: () => null, removeItem: vi.fn() });
    vi.stubGlobal('location', { search: '', href: 'https://kinetic.test/seances' });
    await storage.set(STORAGE_KEYS.ACTIVE_PROGRAM, {
      id: '531-bbb',
      weekIndex: 0,
      selectedAt: '2026-12-14T08:00:00Z',
    });
    await storage.set(STORAGE_KEYS.PROGRAM_ONE_RMS, { overhead_press: 60, deadlift: 170 });
    const p = seances();
    Object.assign(p, { $watch: vi.fn(), $nextTick: (cb: () => void) => cb() });
    await p.init();
    await vi.waitFor(() => expect(p.todayRead).toBe(true));
    expect([p.todayWanted(), p.todayName()]).toEqual([true, 'Développé militaire']);
    expect(p.todayMade!.exercises[0]!.plan![0]).toMatchObject({ weightKg: 35, reps: 5 });

    // Faite lundi, sur un autre appareil : mardi propose la suivante.
    await saveSession(storage, {
      id: 'faite',
      name: 'Développé militaire',
      startedAt: MONDAY,
      endedAt: MONDAY,
      program: { id: '531-bbb', week: 0, session: 0, lifts: [] },
      entries: [{ exerciseId: 'ohp', sets: [set(35, 5)] }],
    });
    vi.setSystemTime(new Date('2026-12-15T10:00:00Z'));
    listeners.get(STORAGE_KEYS.EVENT_NEW_DAY)!();
    await vi.waitFor(() => expect(p.todayName()).toBe('Soulevé de terre'));
    expect(p.todayMade!.exercises[0]!.plan![0]).toMatchObject({ weightKg: 100, reps: 5 });
    p.destroy();
    expect(listeners.has(STORAGE_KEYS.EVENT_NEW_DAY)).toBe(false);
  });
});
