import { describe, it, expect } from 'vitest';
import { isStackEquipment, snapToUsedLoad, usedLoadsOf } from '@kinetic/core';

describe('charges déjà notées (poulies, machines)', () => {
  const loads = usedLoadsOf([23, 27, 32, 36, 32, 0, 9].map((weightKg) => ({ weightKg })));

  it('charges distinctes, triées, sans 0', () => {
    expect(loads).toEqual([9, 23, 27, 32, 36]);
  });

  it('baisse : la plaque notée la plus proche en dessous', () => {
    expect(snapToUsedLoad(30, 32, loads)).toBe(27);
    expect(snapToUsedLoad(25, 27, loads)).toBe(23);
  });

  it('hausse : la plaque notée la plus proche au-dessus', () => {
    expect(snapToUsedLoad(34.5, 32, loads)).toBe(36);
  });

  it('rien de noté à ±25 % : charge inchangée', () => {
    expect(snapToUsedLoad(38.5, 36, loads)).toBe(38.5);
    expect(snapToUsedLoad(8, 9, loads)).toBe(8);
    expect(snapToUsedLoad(30, 32, [])).toBe(30);
    expect(snapToUsedLoad(32, 32, loads)).toBe(32);
  });

  it('matériel à plaques : poulie, machine, autre', () => {
    expect(['cable', 'machine', 'other'].every(isStackEquipment)).toBe(true);
    expect(['barbell', 'dumbbell', 'bodyweight', undefined].some(isStackEquipment)).toBe(false);
  });
});
