/** Sélecteur d'exercice : liste, ajout, création rapide ; catalogue v3 sur un téléphone déjà installé. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STORAGE_KEYS } from '@kinetic/core';
import { InMemoryStorage } from '../helpers/stubs.js';

let storage: InMemoryStorage;
vi.mock('../../apps/web/src/deps', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/lib/notify', () => ({ notify: vi.fn() }));

import { exercisePicker } from '../../apps/web/src/components/exercise-picker.js';
import { loadCustomExercises, loadExercises } from '../../apps/web/src/lib/training/storage.js';
import type { Exercise } from '../../apps/web/src/lib/training/types.js';

const raw = JSON.parse(
  readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
) as Exercise[];

function picker(keepOpen = false) {
  const dispatched: Array<[string, any]> = [];
  const p = Object.assign(exercisePicker(), {
    $el: { dataset: keepOpen ? { keepOpen: 'true' } : {} } as unknown as HTMLElement,
    $dispatch: (name: string, detail: unknown) => void dispatched.push([name, detail]),
  });
  p.init();
  p.sync(raw, [], []);
  return { p, dispatched };
}

beforeEach(() => {
  storage = new InMemoryStorage();
});

describe('sélecteur d’exercice', () => {
  it('25 lignes, puis « Voir plus » ; une nouvelle frappe repart du début', () => {
    const { p } = picker();
    expect(p.rows).toEqual([]); // fermé : aucun travail pendant la séance
    p.openList();
    expect(p.rows).toHaveLength(25);
    p.more();
    expect(p.rows).toHaveLength(50);
    p.query = 'curl';
    p.typed();
    expect(p.shown).toBe(25);
    expect(p.open).toBe(true);
  });

  it('choisir envoie l’exercice et referme ; en modèle, la liste reste ouverte', () => {
    const { p, dispatched } = picker();
    p.openList();
    p.query = 'dips';
    p.pick('dip');
    expect(dispatched[0]![0]).toBe('exercise-picked');
    expect(dispatched[0]![1]).toMatchObject({ exercise: { id: 'dip' }, created: false });
    expect([p.open, p.query]).toEqual([false, '']);
    const kept = picker(true).p;
    kept.pick('dip');
    expect(kept.open).toBe(true);
  });

  it('créer : muscle demandé s’il n’est pas deviné, exercice enregistré puis ajouté', async () => {
    const { p, dispatched } = picker();
    p.query = 'Mon  mouvement';
    expect(p.canCreate).toBe(true);
    p.startCreate();
    await p.create();
    expect(p.error).not.toBe('');
    expect(dispatched).toEqual([]);
    p.setMuscle('back');
    p.setEquipment('cable');
    await p.create();
    expect(dispatched[0]![1]).toMatchObject({
      created: true,
      exercise: { name: 'Mon mouvement', muscles: ['back'], equipment: 'cable', custom: true },
    });
    expect((await loadCustomExercises(storage)).map((e) => e.name)).toEqual(['Mon mouvement']);
  });

  it('même nom qu’un exercice existant : pas de doublon proposé', () => {
    const { p } = picker();
    p.query = 'dips assistés';
    expect(p.canCreate).toBe(false);
  });
});

describe('catalogue v3 sur un téléphone déjà installé', () => {
  it('ajoute les nouveaux exercices et leurs appellations, garde les exercices perso', async () => {
    await storage.set(STORAGE_KEYS.TRAINING_CATALOG_VERSION, 2);
    await storage.set(STORAGE_KEYS.TRAINING_EXERCISES, [
      { id: 'dl', name: 'Deadlift', muscles: ['back'], equipment: 'barbell', incrementKg: 5 },
    ]);
    const mine = {
      ...{ id: 'custom-dc', name: 'Mon DC', muscles: ['chest'], equipment: 'barbell' },
      ...{ incrementKg: 5, custom: true },
    };
    await storage.set(STORAGE_KEYS.TRAINING_CUSTOM_EXERCISES, [mine]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => structuredClone(raw) })),
    );
    const list = await loadExercises(storage);
    vi.unstubAllGlobals();
    expect(list.find((e) => e.id === 'custom-dc')).toMatchObject(mine);
    expect(list).toHaveLength(raw.length + 1);
    expect(list.find((e) => e.id === 'run_out')).toMatchObject({ measure: 'distance' });
    expect(list.find((e) => e.id === 'run_out')!.aliases!.join(' ')).toContain('footing');
    // Nom anglais d'origine : toujours trouvable.
    expect(list.find((e) => e.id === 'dl')!.aliases).toContain('Deadlift');
  });
});
