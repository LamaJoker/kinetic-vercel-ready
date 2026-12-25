/**
 * Séances › « Mode salle » : bascule mémorisée, vue affichée (saisie, repos
 * géant, chronométré), validation de la série, supersets et exercice suivant.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';

vi.mock('../../apps/web/src/pages/template-editor.page.js', () => ({
  openTemplateEditor: vi.fn(),
}));
vi.mock('../../apps/web/src/lib/lazy-component.js', () => ({
  loadTrainingCalendar: vi.fn(async () => {}),
  loadMuscleMap: vi.fn(async () => {}),
}));
vi.mock('../../apps/web/src/lib/training/rest-alert.js', () => ({
  scheduleRestAlert: vi.fn(async () => {}),
  cancelRestAlert: vi.fn(async () => {}),
}));

import { seances } from '../../apps/web/src/pages/seances.page.js';
import type { Exercise } from '../../apps/web/src/lib/training/types.js';

const ex = (id: string, name: string, extra: Partial<Exercise> = {}): Exercise => ({
  id,
  name,
  muscles: ['chest'],
  equipment: 'barbell',
  incrementKg: 2.5,
  ...extra,
});
const EXERCISES = [
  ex('bench', 'Développé couché'),
  ex('row', 'Rowing barre'),
  ex('plank', 'Gainage', { equipment: 'bodyweight' }),
];

let ls: Map<string, string>;

function page(ids: string[], groups: Record<string, string> = {}) {
  const p = seances();
  p.exercises = EXERCISES;
  p.sessions = [];
  p.currentSession = {
    id: 'now',
    name: 'Séance',
    startedAt: new Date().toISOString(),
    entries: ids.map((exerciseId) => ({
      exerciseId,
      sets: [],
      ...(groups[exerciseId] ? { group: groups[exerciseId] } : {}),
    })),
  };
  return p;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-22T10:00:00Z'));
  ls = new Map();
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => ls.get(k) ?? null,
    setItem: (k: string, v: string) => void ls.set(k, v),
    removeItem: (k: string) => void ls.delete(k),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('exercice suivant sous « + Série »', () => {
  const work = (p: ReturnType<typeof page>, n: number) => {
    p.draft.weightKg = 40;
    p.draft.reps = 10;
    for (let i = 0; i < n; i++) p.addSet('bench');
    return p.currentEntries[0]!;
  };

  it('proposé une fois les séries prévues faites, et ouvre le premier exercice vide', () => {
    const p = page(['bench', 'row', 'plank']);
    expect(p.nextEntryLabel(work(p, 2))).toBe('');
    const done = work(p, 1);
    expect(p.nextEntryLabel(done)).toBe('Suivant : Rowing barre');
    p.openNextEntry(done);
    expect(p.isActiveEntry('row')).toBe(true);
  });

  it('le nombre de séries du modèle fait foi ; rien à proposer sur le dernier exercice', () => {
    const p = page(['bench', 'row']);
    p.plannedSets = () => 1;
    expect(p.nextEntryLabel(work(p, 1))).toBe('Suivant : Rowing barre');
    const alone = page(['bench']);
    expect(alone.nextEntryLabel(work(alone, 3))).toBe('');
    alone.openNextEntry(alone.currentEntries[0]!);
    expect(alone.isActiveEntry('bench')).toBe(true);
  });
});

describe('« + Série » amené au-dessus de ce qui flotte en bas', () => {
  // Marge posée sur la page, pas sur le bouton : Chrome 92-104 la rogne au bord de la carte.
  it.each([
    ['minuteur de repos', true, '13.5rem'],
    ['barre d’onglets seule', false, '7rem'],
  ])('%s', (_, resting, room) => {
    const style = { scrollPaddingBottom: '' };
    const seen: string[] = [];
    const scrollIntoView = vi.fn(() => void seen.push(style.scrollPaddingBottom));
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => cb());
    vi.stubGlobal('document', {
      documentElement: { style },
      getElementById: (id: string) =>
        id === 'seances-add-set' ? { parentElement: { scrollIntoView } } : null,
    });
    const p = page(['bench', 'row']);
    if (resting) p.startRest(true);
    p.openEntry('row');
    expect(seen).toEqual([room]);
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'end' });
    expect(style.scrollPaddingBottom).toBe('');
  });
});

describe('mode salle', () => {
  it('bascule mémorisée, visible seulement pendant une séance', () => {
    const p = page(['bench']);
    expect(p.gymOn()).toBe(false);
    p.enterGymMode();
    expect(p.gymOn()).toBe(true);
    expect(ls.get(STORAGE_KEYS.GYM_MODE)).toBe('1');
    // Nouvelle visite de l'écran : toujours en mode salle
    expect(page(['bench']).gymOn()).toBe(true);
    const none = seances();
    expect(none.gymOn()).toBe(false); // pas de séance en cours
    p.exitGymMode();
    expect(ls.get(STORAGE_KEYS.GYM_MODE)).toBe('0');
    expect(page(['bench']).gymOn()).toBe(false);
  });

  it('valider la série : enregistrée, puis minuteur de repos géant', () => {
    const p = page(['bench', 'row']);
    p.enterGymMode();
    expect(p.gymExerciseName()).toBe('Développé couché');
    expect(p.gymView()).toBe('reps');
    expect(p.gymSetTitle()).toBe('Série 1');
    expect(p.gymProgress()).toBe('Exercice 1/2');
    p.draft.weightKg = 80;
    p.draft.reps = 8;
    p.gymValidate();
    expect(p.currentSession!.entries[0]!.sets).toHaveLength(1);
    expect(p.gymView()).toBe('rest');
    expect(p.gymLastLabel()).toBe('Dernière : 80 kg × 8');
    p.skipRest();
    expect(p.gymView()).toBe('reps');
    expect(p.gymSetTitle()).toBe('Série 2');
  });

  it('un nombre long rétrécit : la virgule et « : » comptent pour un demi-chiffre', () => {
    const p = page(['bench']);
    expect(p.gymFit(105)).toBe('--n:3');
    expect(p.gymFit(102.5)).toBe('--n:4.5');
    expect(p.gymFit('12:30')).toBe('--n:4.5');
    // Jamais zéro : la taille est une division par ce nombre.
    expect(p.gymFit('')).toBe('--n:1');
  });

  it('échauffement : pas de repos, titre dédié', () => {
    const p = page(['bench']);
    p.toggleDraftWarmup();
    expect(p.gymSetTitle()).toBe('Échauffement 1');
    p.gymValidate();
    expect(p.gymView()).toBe('reps');
    expect(p.currentSession!.entries[0]!.sets[0]!.kind).toBe('warmup');
  });

  it('superset : la saisie passe au membre suivant sans repos', () => {
    const p = page(['bench', 'row'], { bench: 'g1', row: 'g1' });
    expect(p.gymSetTitle()).toBe('Série 1 · A1');
    p.gymValidate();
    expect(p.gymExerciseId()).toBe('row');
    expect(p.gymView()).toBe('reps');
    expect(p.gymSetTitle()).toBe('Série 1 · A2');
    p.gymValidate();
    expect(p.gymView()).toBe('rest'); // repos à la fin du tour
  });

  it('exercice chronométré : chrono géant', () => {
    const p = page(['plank']);
    expect(p.gymView()).toBe('time');
    expect(p.gymTimed()).toBe(true);
    expect(p.gymDurationLabel()).toBe('0:00');
    p.gymToggleStopwatch();
    expect(p.gymStopwatchRunning()).toBe(true);
    vi.advanceTimersByTime(42_000);
    p.nowMs = Date.now();
    expect(p.gymDurationLabel()).toBe('0:42');
    p.gymToggleStopwatch();
    expect(p.draft.duration).toBe('0:42');
    p.gymValidate();
    expect(p.currentSession!.entries[0]!.sets[0]!.durationSec).toBe(42);
  });

  it('exercice suivant : le prochain pas encore commencé', () => {
    const p = page(['bench', 'row', 'plank']);
    expect(p.gymHasNext()).toBe(true);
    p.gymNext();
    expect(p.gymExerciseId()).toBe('row');
    p.gymNext();
    expect(p.gymExerciseId()).toBe('plank');
    expect(page(['bench']).gymHasNext()).toBe(false);
  });
});
