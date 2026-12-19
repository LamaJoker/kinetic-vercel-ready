import { describe, it, expect, vi } from 'vitest';

vi.mock('../../apps/web/src/deps', () => ({ getDeps: vi.fn() }));

import { weekRowLabel, weekSubtitle } from '../../apps/web/src/lib/friends/week';

describe('défi de la semaine : libellés', () => {
  it('ligne : séances et tonnage', () => {
    expect(weekRowLabel(0, 0)).toBe('Aucune séance');
    expect(weekRowLabel(1, 0)).toBe('1 séance');
    expect(weekRowLabel(3, 12_400)).toBe('3 séances · 12,4 t');
    expect(weekRowLabel(1, 800)).toBe('1 séance · 800 kg');
  });

  it('sous-titre : jours restants et amis non classés (accord)', () => {
    const board = (daysLeft: number, hidden: number) => ({ rows: [], daysLeft, hidden });
    expect(weekSubtitle(board(4, 0))).toBe('Le plus de séances depuis lundi · encore 4 jours');
    expect(weekSubtitle(board(1, 1))).toBe(
      'Le plus de séances depuis lundi · dernier jour · 1 ami ne partage pas ses séances',
    );
    expect(weekSubtitle(board(2, 3))).toBe(
      'Le plus de séances depuis lundi · encore 2 jours · 3 amis ne partagent pas leurs séances',
    );
  });
});
