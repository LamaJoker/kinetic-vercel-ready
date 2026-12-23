/** Choix « Un côté à la fois » : exercices concernés, variante enregistrée une fois, charge de départ. */
import { describe, expect, it } from 'vitest';
import { InMemoryStorage } from '../helpers/stubs';
import {
  canChooseSides,
  firstSideLoad,
  switchSides,
} from '../../apps/web/src/lib/training/one-side';
import { loadCustomExercises } from '../../apps/web/src/lib/training/storage';
import type { Exercise } from '../../apps/web/src/lib/training/types';

const ex = (id: string, equipment: Exercise['equipment'], name = id): Exercise => ({
  id,
  name,
  muscles: ['back'],
  equipment,
  incrementKg: 2.5,
});
const list = [
  ex('lat', 'cable', 'Tirage vertical'),
  ex('bp', 'barbell'),
  ex('bss', 'dumbbell'),
  ex('plank', 'bodyweight'),
  ex('custom-x', 'machine', 'Presse une jambe'),
];

describe('un côté à la fois', () => {
  it('proposé seulement quand il y a un choix', () => {
    expect(canChooseSides(list, 'lat')).toBe(true);
    for (const id of ['bp', 'bss', 'plank', 'custom-x', 'inconnu'])
      expect(canChooseSides(list, id), id).toBe(false);
  });
  it('variante enregistrée une seule fois, exercice de départ intact', async () => {
    const storage = new InMemoryStorage();
    const once = await switchSides(storage, list, 'lat');
    expect(once.at(-1)).toMatchObject({
      id: 'lat__uni',
      name: 'Tirage vertical (unilatéral)',
      muscles: ['back'],
      custom: true,
    });
    expect(canChooseSides(once, 'lat__uni')).toBe(true);
    expect(await switchSides(storage, once, 'lat')).toHaveLength(once.length);
    expect(await switchSides(storage, once, 'lat__uni')).toHaveLength(once.length);
    expect((await loadCustomExercises(storage)).map((e) => e.id)).toEqual(['lat__uni']);
    expect(once[0]).toEqual(list[0]);
  });
  it('première charge : moitié à la poulie ou machine, inchangée aux haltères', () => {
    expect(firstSideLoad(list[0], 62.5)).toBe(30);
    expect(firstSideLoad(list[0], 2.5)).toBe(2.5);
    expect(firstSideLoad(ex('curl', 'dumbbell'), 14)).toBe(14);
    expect(firstSideLoad(list[0], 0)).toBe(0);
  });
});
