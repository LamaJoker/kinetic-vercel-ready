import { describe, expect, it } from 'vitest';
import {
  historyWindow,
  measurementTimeline,
  metricHistory,
  sameDayByDate,
} from '../../packages/core/src/domain/measurement-history.domain';

type Entry = {
  id: string;
  date: string;
  note?: string;
  waist?: number;
  chest?: number;
  neck?: number;
};

const ENTRIES: Entry[] = [
  // Volontairement dans le désordre : la logique trie elle-même.
  { id: 'c', date: '2026-03-01', waist: 82.4, note: '  matin à jeun, après le café  ' },
  { id: 'a', date: '2026-01-01', waist: 84, chest: 100 },
  { id: 'b', date: '2026-02-01', chest: 100.5, neck: 38 },
];

describe('measurementTimeline', () => {
  it('liste les dates de la plus récente à la plus ancienne, toutes les valeurs dans l’ordre des zones', () => {
    const t = measurementTimeline(ENTRIES, ['chest', 'waist', 'neck'] as const);
    expect(t.map((d) => d.id)).toEqual(['c', 'b', 'a']);
    expect(t[2]!.values.map((v) => v.key)).toEqual(['chest', 'waist']);
    expect(t[1]!.values.map((v) => v.key)).toEqual(['chest', 'neck']);
  });

  it('compare chaque zone à sa mesure précédente, même si une date intermédiaire l’omet', () => {
    const t = measurementTimeline(ENTRIES, ['chest', 'waist', 'neck'] as const);
    // Taille : 84 (1er janv.) → absente le 1er fév. → 82,4 le 1er mars.
    // `prevDate` : la date comparée (affichée « depuis le … » à côté de l'écart).
    expect(t[0]!.values).toEqual([
      { key: 'waist', value: 82.4, delta: -1.6, prevDate: '2026-01-01' },
    ]);
    expect(t[1]!.values).toEqual([
      { key: 'chest', value: 100.5, delta: 0.5, prevDate: '2026-01-01' },
      { key: 'neck', value: 38, delta: null, prevDate: null },
    ]);
    expect(t[2]!.values.every((v) => v.delta === null)).toBe(true);
  });

  it('garde la note complète (rognée seulement des espaces) et l’entrée d’origine', () => {
    const t = measurementTimeline(ENTRIES, ['waist'] as const);
    expect(t[0]!.note).toBe('matin à jeun, après le café');
    expect(t[1]!.note).toBe('');
    expect(t[0]!.entry).toBe(ENTRIES[0]);
  });

  it('ignore les valeurs invalides sans casser la comparaison, et un écart nul vaut 0', () => {
    const t = measurementTimeline(
      [
        { id: '1', date: '2026-01-01', waist: 80 },
        { id: '2', date: '2026-01-02', waist: 0 },
        { id: '3', date: '2026-01-03', waist: Number.NaN },
        { id: '4', date: '2026-01-04', waist: '81' as unknown as number },
        { id: '5', date: '2026-01-05T08:00:00.000Z', waist: 80 },
      ],
      ['waist'] as const,
    );
    expect(t[0]).toMatchObject({
      date: '2026-01-05',
      values: [{ value: 80, delta: 0, prevDate: '2026-01-01' }],
    });
    expect(Object.is(t[0]!.values[0]!.delta, 0)).toBe(true);
    expect(t.slice(1, 4).every((d) => d.values.length === 0)).toBe(true);
  });

  it('départage deux entrées du même jour par leur ordre d’origine', () => {
    const t = measurementTimeline(
      [
        { id: 'x', date: '2026-01-01', waist: 80 },
        { id: 'y', date: '2026-01-01', waist: 79 },
      ],
      ['waist'] as const,
    );
    expect(t.map((d) => d.id)).toEqual(['y', 'x']);
    expect(t[0]!.values[0]!.delta).toBe(-1);
  });

  it('liste vide → historique vide', () => {
    expect(measurementTimeline([], ['waist'])).toEqual([]);
  });
});

describe('metricHistory', () => {
  it('toutes les valeurs d’une zone, récentes d’abord, avec écart et écart depuis la première', () => {
    expect(metricHistory(ENTRIES, 'waist')).toEqual([
      { id: 'c', date: '2026-03-01', value: 82.4, delta: -1.6, sinceFirst: -1.6 },
      { id: 'a', date: '2026-01-01', value: 84, delta: null, sinceFirst: null },
    ]);
    const chest = metricHistory(
      [...ENTRIES, { id: 'd', date: '2026-04-01', chest: 101.2 }],
      'chest',
    );
    expect(chest.map((r) => [r.value, r.delta, r.sinceFirst])).toEqual([
      [101.2, 0.7, 1.2],
      [100.5, 0.5, 0.5],
      [100, null, null],
    ]);
  });

  it('zone jamais mesurée → liste vide', () => {
    expect(metricHistory(ENTRIES, 'hips')).toEqual([]);
    expect(metricHistory([], 'waist')).toEqual([]);
  });
});

describe('sameDayByDate', () => {
  it('poids et masse grasse saisie du jour ; la dernière pesée du jour l’emporte (entière)', () => {
    const map = sameDayByDate([
      { date: '2026-01-01', weight: 80, bodyFatPct: null },
      { date: '2026-01-02T07:00:00Z', weight: 79.5, bodyFatPct: 16.2 },
      { date: '2026-01-02', weight: 79.4 },
      { date: '2026-01-03', weight: 0, bodyFatPct: 'x' },
      null as unknown as { date: string },
      { date: 42 as unknown as string, weight: 70 },
    ]);
    expect(map).toEqual({
      '2026-01-01': { weight: 80, bodyFatPct: null },
      // La dernière pesée du 2 n'a pas de masse grasse : on ne reprend pas celle
      // d'une autre pesée (pas de mélange de deux pesées).
      '2026-01-02': { weight: 79.4, bodyFatPct: null },
    });
  });
});

describe('historyWindow', () => {
  const items = Array.from({ length: 35 }, (_, i) => i);

  it('les N premières et le nombre masqué', () => {
    const w = historyWindow(items, 30, false);
    expect(w.items).toHaveLength(30);
    expect(w.items[29]).toBe(29);
    expect(w.hidden).toBe(5);
  });

  it('tout afficher, ou rien de masqué sous la limite', () => {
    expect(historyWindow(items, 30, true)).toMatchObject({ hidden: 0 });
    expect(historyWindow(items, 30, true).items).toHaveLength(35);
    expect(historyWindow(items.slice(0, 30), 30, false).hidden).toBe(0);
    expect(historyWindow(items, -1, false)).toEqual({ items: [], hidden: 35 });
  });
});
