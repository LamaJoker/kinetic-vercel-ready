/**
 * Page Programme : « Modifier les objectifs du jour » ouvre l'éditeur sur le modèle
 * de la séance du jour (même recherche par nom que « Démarrer »).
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
  p.planTodayName = focus ? focus.focus : null;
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

describe('Programme : objectifs du jour', () => {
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
