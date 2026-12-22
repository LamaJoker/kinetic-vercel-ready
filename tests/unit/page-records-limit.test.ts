/** Records : les 10 premiers dans l'ordre du tri, tous à la demande, gardés au retour. */
import { describe, expect, it } from 'vitest';
import { records } from '../../apps/web/src/pages/records.page';

type Rec = ReturnType<typeof records>['records'][number];
const rec = (i: number): Rec => ({
  exerciseId: `e${i}`,
  exerciseName: `Exercice ${i}`,
  weightKg: 50,
  weightLabel: '50 kg',
  reps: 5,
  e1rmKg: 50 + i,
  achievedAt: `2026-11-${String(i + 1).padStart(2, '0')}T10:00:00Z`,
  isRecent: false,
  dateLabel: '',
  href: '',
});
const open = (n: number) => {
  const page = records();
  page.records = Array.from({ length: n }, (_, i) => rec(i));
  return page;
};
const ids = (page: ReturnType<typeof records>) =>
  page.recordSections.flatMap((s) => s.items.map((r) => r.exerciseId));

describe('Records : liste bornée', () => {
  it('10 ou moins : tout est affiché, sans bouton', () => {
    const page = open(10);
    expect(ids(page)).toHaveLength(10);
    expect(page.showAllLabel).toBe('');
  });

  it('au-delà : les 10 premiers du tri choisi ; « Tous » montre tout', () => {
    const page = open(13);
    expect(ids(page)[0]).toBe('e12');
    expect(page.showAllLabel).toBe('Voir les 13 records');
    page.sort = 'name';
    expect(ids(page)[0]).toBe('e0');
    // « Tous » choisi face à « Mes modèles » : « Autres exercices » n'est jamais caché.
    page.templateIds = new Set(page.records.slice(0, 11).map((r) => r.exerciseId));
    expect(ids(page)).toHaveLength(10);
    expect(page.showAllLabel).toBe('Voir les 11 records');
    page.savedScope = 'all';
    expect(page.recordSections.map((s) => s.items.length)).toEqual([11, 2]);
    expect(page.showAllLabel).toBe('');
  });

  it('« Voir les N records » : aucun perdu, et toujours ouverts au retour', () => {
    const page = open(13);
    page.showAll();
    expect(new Set(ids(page)).size).toBe(13);
    expect(page.showAllLabel).toBe('');
    expect(ids(open(13))).toHaveLength(13);
  });
});
