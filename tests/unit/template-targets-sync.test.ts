/**
 * Poids visé des modèles : éditeur (/modele) et fusion de synchro (modèles par id,
 * départagés par `updatedAt`) sans perte du nouveau champ ; anciens modèles intacts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const storage = vi.hoisted(() => ({
  set: vi.fn(async () => {}),
  get: vi.fn(async (_key: string): Promise<unknown> => null),
  remove: vi.fn(async () => {}),
  keys: vi.fn(async () => []),
}));
vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/router.js', () => ({ navigate: vi.fn() }));

import { STORAGE_KEYS, domainMergeRegistry, resolveSyncConflict } from '@kinetic/core';
import type { ConflictResolution, SyncKeyState } from '@kinetic/core';
import { templateEditor } from '../../apps/web/src/pages/template-editor.page.js';
import type { WorkoutTemplate } from '../../apps/web/src/lib/training/types.js';

const alive = (value: unknown): SyncKeyState => ({ deleted: false, value });

function resolve(local: unknown, server: unknown, ancestor?: unknown): ConflictResolution {
  return resolveSyncConflict(domainMergeRegistry, {
    key: STORAGE_KEYS.TRAINING_TEMPLATES,
    local: alive(local),
    server: alive(server),
    serverVersion: '2026-11-29T10:00:00.000000Z',
    pending: { op: 'set', seed: false, origin: 'app' },
    now: '2026-11-29T10:15:00.000Z',
    ...(ancestor !== undefined ? { ancestor: alive(ancestor) } : {}),
  });
}
const valueOf = (r: ConflictResolution): unknown => (r.result.deleted ? undefined : r.result.value);

const OLD: WorkoutTemplate = {
  id: 't1',
  name: 'Haut',
  createdAt: '2026-01-01T00:00:00Z',
  exercises: [{ exerciseId: 'bp', sets: 4, targetReps: 8, targetRpe: 8 }],
};
const OTHER: WorkoutTemplate = {
  id: 't2',
  name: 'Bas',
  createdAt: '2026-01-01T00:00:00Z',
  exercises: [{ exerciseId: 'sq', sets: 5, targetReps: 5, targetRpe: 8 }],
};

describe('synchro : poids visé des modèles', () => {
  it('poids ajouté ici, autre modèle modifié ailleurs : les deux gardés, sans copie', () => {
    const local = [
      {
        ...OLD,
        updatedAt: '2026-11-29T09:00:00Z',
        exercises: [{ ...OLD.exercises[0]!, targetWeightKg: 82.5 }],
      },
      OTHER,
    ];
    const server = [OLD, { ...OTHER, name: 'Jambes', updatedAt: '2026-11-29T09:30:00Z' }];
    const r = resolve(local, server, [OLD, OTHER]);
    expect(valueOf(r)).toEqual([local[0], server[1]]);
    expect(r.recovery ?? []).toEqual([]);
  });

  it('même modèle modifié des deux côtés : le plus récent gagne, avec son poids visé', () => {
    const local = [
      {
        ...OLD,
        updatedAt: '2026-11-29T09:45:00Z',
        exercises: [{ ...OLD.exercises[0]!, targetWeightKg: 85 }],
      },
    ];
    const server = [{ ...OLD, name: 'Haut A', updatedAt: '2026-11-29T09:00:00Z' }];
    expect(valueOf(resolve(local, server))).toEqual(local);
    // Dans l'autre sens : le poids du serveur (plus récent) n'est pas perdu.
    expect(valueOf(resolve(server, local))).toEqual(local);
  });

  it('ancien appareil (modèle sans le champ) : un poids ajouté après n’est pas écrasé', () => {
    const withWeight = [
      {
        ...OLD,
        updatedAt: '2026-11-29T09:00:00Z',
        exercises: [{ ...OLD.exercises[0]!, targetWeightKg: 80 }],
      },
    ];
    const r = resolve([OLD], withWeight, [OLD]);
    expect(valueOf(r)).toEqual(withWeight);
  });
});

describe('éditeur de modèle : poids visé', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { dispatchEvent: vi.fn(), location: { pathname: '/modele' } });
    vi.stubGlobal('sessionStorage', {
      getItem: vi.fn(() => 't1'),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });
    storage.get.mockImplementation(async (key: string) =>
      key === STORAGE_KEYS.TRAINING_TEMPLATES ? [OLD] : null,
    );
    storage.set.mockClear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ancien modèle ouvert sans poids ; poids saisi enregistré, daté', async () => {
    const t = templateEditor();
    await t.init();
    expect(t.lines).toEqual([{ exerciseId: 'bp', sets: 4, targetReps: 8, targetRpe: 8 }]);
    expect(t.weightAria('bp')).toBe('Poids visé pour Développé couché (kg, facultatif)');
    t.lines[0]!.targetWeightKg = 82.5;
    t.step(0, 'sets', 1); // les pas gardent le poids
    expect(t.lines[0]!.targetWeightKg).toBe(82.5);
    await t.saveTemplate();
    const saved = (storage.set.mock.calls.at(-1) as unknown as [string, WorkoutTemplate[]])[1];
    expect(saved[0]!.exercises[0]).toEqual({
      exerciseId: 'bp',
      sets: 5,
      targetReps: 8,
      targetRpe: 8,
      targetWeightKg: 82.5,
    });
    expect(saved[0]!.createdAt).toBe(OLD.createdAt);
    expect(typeof saved[0]!.updatedAt).toBe('string');
  });

  it('champ vidé (x-model.number : chaîne vide) : plus de poids visé', async () => {
    storage.get.mockImplementation(async (key: string) =>
      key === STORAGE_KEYS.TRAINING_TEMPLATES
        ? [{ ...OLD, exercises: [{ ...OLD.exercises[0]!, targetWeightKg: 70 }] }]
        : null,
    );
    const t = templateEditor();
    await t.init();
    expect(t.lines[0]!.targetWeightKg).toBe(70);
    (t.lines[0] as { targetWeightKg?: unknown }).targetWeightKg = '';
    await t.saveTemplate();
    const saved = (storage.set.mock.calls.at(-1) as unknown as [string, WorkoutTemplate[]])[1];
    expect(saved[0]!.exercises[0]).not.toHaveProperty('targetWeightKg');
  });
});
