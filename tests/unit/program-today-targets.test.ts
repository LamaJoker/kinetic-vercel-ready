/**
 * Page Programme : « Démarrer » lance la séance affichée, « Modifier cette séance » ouvre
 * l'éditeur sur son modèle (même recherche par nom).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const storage = vi.hoisted(() => ({
  set: vi.fn(async () => {}),
  get: vi.fn(async (_key: string): Promise<unknown> => null),
  remove: vi.fn(async () => {}),
  keys: vi.fn(async () => []),
}));
const navigate = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/router.js', () => ({ navigate }));
vi.mock('../../apps/web/src/router', () => ({ navigate }));
vi.mock('../../apps/web/src/lib/notify.js', () => ({ notify }));

import { STORAGE_KEYS } from '@kinetic/core';
import { program } from '../../apps/web/src/pages/program.page.js';

const DAY = { dayOfWeek: 1, label: 'Lun', focus: 'Push', muscleGroups: [], restDay: false };

function page(focus: typeof DAY | null) {
  const p = program();
  p.activeProgram = {
    id: 'p',
    name: 'PPL',
    splitType: 'ppl',
    daysPerWeek: 3,
    goal: 'hypertrophie',
    schedule: focus ? [focus] : [],
    createdAt: '2026-01-01T00:00:00Z',
    active: true,
  };
  p.planToday = focus ? { name: focus.focus, when: '' } : null;
  return p;
}

let session: Map<string, string>;
beforeEach(() => {
  session = new Map();
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => session.get(k) ?? null,
    setItem: (k: string, v: string) => void session.set(k, v),
    removeItem: (k: string) => void session.delete(k),
  });
  navigate.mockClear();
  notify.mockClear();
  storage.set.mockClear();
  storage.get.mockImplementation(async (key: string) =>
    key === STORAGE_KEYS.TRAINING_TEMPLATES
      ? [
          { id: 'legs', name: 'Legs A', createdAt: '', exercises: [] },
          { id: 'push', name: 'Push A', createdAt: '', exercises: [] },
        ]
      : null,
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('Programme : ouverture de la page', () => {
  /** Ouvre la page ; « lu » avant puis après la lecture du programme. */
  async function opened() {
    const p = program();
    vi.spyOn(p, '_showWeekPlan').mockResolvedValue();
    const opening = p.init();
    const before = p.ready;
    await opening;
    return { p, ready: [before, p.ready] };
  }

  it('programme suivi : la liste à choisir ne s’affiche pas avant qu’il soit lu', async () => {
    const stored = page(DAY).activeProgram;
    storage.get.mockImplementation(async (key: string) =>
      key === STORAGE_KEYS.PROGRAM_ACTIVE ? stored : null,
    );
    const { p, ready } = await opened();
    expect(ready).toEqual([false, true]);
    expect(p.activeProgram?.name).toBe('PPL');
  });

  it('aucun programme, ou lecture en échec : la liste s’affiche', async () => {
    expect((await opened()).ready).toEqual([false, true]);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    storage.get.mockRejectedValue(new Error('illisible'));
    const { p, ready } = await opened();
    expect(ready).toEqual([false, true]);
    expect(p.activeProgram).toBeNull();
  });
});

describe('Programme : séance du jour ou prochaine', () => {
  /** Page dont les modèles sont lus, avec la séance que le planning annonce. */
  async function shown(name: string, when = '') {
    const p = page({ ...DAY, focus: name });
    p.planToday = { name, when };
    await p._readSessions();
    return p;
  }

  it('« Démarrer » transmet la séance affichée à Séances', async () => {
    const p = await shown('Jambes A'); // modèle « Legs A »
    p.startTodaySession();
    expect(session.get(STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE)).toBe('legs');
    expect(navigate).toHaveBeenCalledWith('/seances');
  });

  it('séance sans modèle : ses exercices sont affichés, son nom est transmis', async () => {
    const p = await shown('Pectoraux');
    expect(p.todayExercises.map((e) => e.tag.text)).toEqual(
      expect.arrayContaining(['En étirement', 'En contraction']),
    );
    expect(p.todayDetail).toMatch(/^\d exercices, \d+ séries$/);
    expect(p.todayNote).toBe('Pour chaque muscle : un exercice en étirement, un en contraction.');
    p.startTodaySession();
    expect(session.get(STORAGE_KEYS.PROGRAM_AUTO_TEMPLATE)).toBe('Pectoraux');
    expect(storage.set).not.toHaveBeenCalled(); // le modèle est créé quand elle démarre
  });

  it('jour de repos : la prochaine séance, sans cases à cocher', async () => {
    const p = await shown('Pectoraux', 'demain');
    p.todoStatus = Object.fromEntries(p.todayLines.map((l) => [l.id, true]));
    expect(p.todayKicker).toBe('Prochaine séance : demain');
    expect(p.startLabel).toBe('Démarrer cette séance');
    expect(p.later).toBe(true);
    expect(p.todayExercises.some((e) => e.done)).toBe(false);
    p.planToday = { name: 'Pectoraux', when: '' };
    expect(p.todayKicker).toBe("Aujourd'hui");
    expect(p.startLabel).toBe('Démarrer la séance du jour');
    expect(p.todayExercises.every((e) => e.done)).toBe(true);
  });

  it('modèle incomplet : dit ce qui manque', async () => {
    storage.get.mockImplementation(async (key: string) =>
      key === STORAGE_KEYS.TRAINING_TEMPLATES
        ? [
            {
              id: 'mine',
              name: 'Pectoraux',
              createdAt: '',
              exercises: [{ exerciseId: 'bp', sets: 4, targetReps: 6, targetRpe: 8 }],
            },
          ]
        : null,
    );
    const p = await shown('Pectoraux');
    expect(p.todayExercises.map((e) => e.tag.text)).toEqual(['En étirement']);
    expect(p.todayNote).toBe('À compléter : pectoraux en contraction.');
  });
});

describe('Programme : modifier la séance', () => {
  it('ouvre l’éditeur sur le modèle du jour', async () => {
    await page(DAY).editTodayTargets();
    expect(session.get(STORAGE_KEYS.TEMPLATE_EDITOR_ID)).toBe('push');
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('/modele'));
    expect(notify).not.toHaveBeenCalled();
  });

  it('pas de modèle correspondant : message, pas de navigation', async () => {
    await page({ ...DAY, focus: 'Cardio' }).editTodayTargets();
    expect(navigate).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('info', expect.stringContaining('modèles'));
  });
});
