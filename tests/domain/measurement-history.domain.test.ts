import { describe, expect, it } from 'vitest';
import {
  compareMeasurements,
  defaultMeasurementPair,
  historyWindow,
  measurementDue,
  measurementTimeline,
  metricHistory,
  sameDayByDate,
  readMeasurementInput,
  stepMeasurement,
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

describe('measurementDue', () => {
  const at = (date: string) => [{ id: date, date, waist: 82 }];

  it('jamais mesuré : pas de date, rappel dû', () => {
    expect(measurementDue([], '2026-12-02', 14)).toEqual({
      lastDate: null,
      daysSince: null,
      due: true,
    });
  });

  it('14 jours : dû le 14e jour, pas le 13e', () => {
    expect(measurementDue(at('2026-11-19'), '2026-12-02', 14)).toEqual({
      lastDate: '2026-11-19',
      daysSince: 13,
      due: false,
    });
    expect(measurementDue(at('2026-11-18'), '2026-12-02', 14)).toMatchObject({
      daysSince: 14,
      due: true,
    });
  });

  it('intervalle de 28 jours : 14 j pas encore, 29 j oui', () => {
    expect(measurementDue(at('2026-11-18'), '2026-12-02', 28).due).toBe(false);
    expect(measurementDue(at('2026-11-03'), '2026-12-02', 28)).toMatchObject({
      daysSince: 29,
      due: true,
    });
  });

  it('la plus récente compte, quel que soit l’ordre ; dates futures et invalides ignorées', () => {
    const r = measurementDue(
      [
        { id: 'a', date: '2026-10-01', waist: 84 },
        { id: 'b', date: '2026-11-25T08:00:00.000Z', waist: 83 },
        { id: 'c', date: '2026-12-10', waist: 82 },
        { id: 'd', date: 'n/a', waist: 82 },
      ],
      '2026-12-02',
      14,
    );
    expect(r).toEqual({ lastDate: '2026-11-25', daysSince: 7, due: false });
    // Passage à l'heure d'hiver (25 oct.) : toujours des jours entiers.
    expect(measurementDue(at('2026-10-20'), '2026-10-30', 14).daysSince).toBe(10);
  });
});

describe('compareMeasurements', () => {
  const E = [
    { id: 'a', date: '2026-10-01', waist: 84, chest: 100, neck: 38 },
    { id: 'b', date: '2026-11-01', waist: 83.1, chest: 100.3 },
    { id: 'c', date: '2026-12-01', waist: 82.2, hips: 96, chest: 100.6 },
  ];

  it('zone par zone dans l’ordre demandé, zones absentes d’une date ignorées, écart arrondi', () => {
    expect(
      compareMeasurements(E, '2026-10-01', '2026-12-01', ['neck', 'chest', 'waist', 'hips']),
    ).toEqual([
      { key: 'chest', from: 100, to: 100.6, delta: 0.6 },
      { key: 'waist', from: 84, to: 82.2, delta: -1.8 },
    ]);
    // 83,1 − 84 = −0,9000000000000057 sans arrondi.
    expect(compareMeasurements(E, '2026-10-01', '2026-11-01', ['waist'])[0]!.delta).toBe(-0.9);
  });

  it('dates à l’envers : remises dans l’ordre (avant → après)', () => {
    expect(compareMeasurements(E, '2026-12-01', '2026-10-01', ['waist'])).toEqual([
      { key: 'waist', from: 84, to: 82.2, delta: -1.8 },
    ]);
  });

  it('date sans mesure, ou même date : rien d’absurde', () => {
    expect(compareMeasurements(E, '2026-09-01', '2026-12-01', ['waist'])).toEqual([]);
    expect(compareMeasurements(E, '2026-12-01', '2026-12-01', ['waist'])).toEqual([
      { key: 'waist', from: 82.2, to: 82.2, delta: 0 },
    ]);
  });

  it('plusieurs entrées le même jour : la dernière valeur valide de chaque zone', () => {
    const same = [
      { id: 'x', date: '2026-10-01', waist: 84 },
      { id: 'y', date: '2026-10-01', waist: 0, chest: 99 },
      { id: 'z', date: '2026-11-01', waist: 83, chest: 99.5 },
    ];
    expect(compareMeasurements(same, '2026-10-01', '2026-11-01', ['chest', 'waist'])).toEqual([
      { key: 'chest', from: 99, to: 99.5, delta: 0.5 },
      { key: 'waist', from: 84, to: 83, delta: -1 },
    ]);
  });
});

describe('defaultMeasurementPair', () => {
  it('moins de 2 dates : aucune paire', () => {
    expect(defaultMeasurementPair([], '2026-12-02', 30)).toBeNull();
    expect(
      defaultMeasurementPair(
        [
          { id: 'a', date: '2026-11-01', waist: 1 },
          { id: 'b', date: '2026-11-01', chest: 1 },
        ],
        '2026-12-02',
        30,
      ),
    ).toBeNull();
  });

  it('la mesure la plus proche d’il y a 30 jours, et la dernière', () => {
    const days = ['2026-12-01', '2026-08-01', '2026-10-30', '2026-11-08', '2026-11-20'];
    const e = days.map((date, i) => ({ id: String(i), date, waist: 80 + i }));
    // Il y a 30 jours : 2 nov. → 30 oct. (3 j) plus proche que 8 nov. (6 j).
    expect(defaultMeasurementPair(e, '2026-12-02', 30)).toEqual({
      fromDate: '2026-10-30',
      toDate: '2026-12-01',
    });
  });

  it('historique récent : la première mesure ; dates futures ignorées', () => {
    const e = [
      { id: 'a', date: '2026-11-25', waist: 83 },
      { id: 'b', date: '2026-11-28', waist: 82.8 },
      { id: 'c', date: '2026-12-01', waist: 82.5 },
      { id: 'f', date: '2027-01-01', waist: 80 },
    ];
    expect(defaultMeasurementPair(e, '2026-12-02', 30)).toEqual({
      fromDate: '2026-11-25',
      toDate: '2026-12-01',
    });
  });
});

describe('readMeasurementInput (champ de saisie)', () => {
  it('nombre, virgule ou point : la valeur ; vide, illisible, nul ou négatif : null', () => {
    expect(readMeasurementInput(84.6)).toBe(84.6);
    expect(readMeasurementInput(' 84,6 ')).toBe(84.6);
    expect(readMeasurementInput('84.6')).toBe(84.6);
    for (const v of ['', '  ', null, undefined, 'abc', 0, -2, '0', Number.NaN, '1,2,3']) {
      expect(readMeasurementInput(v), String(v)).toBeNull();
    }
  });
});

describe('stepMeasurement (boutons − / + par 0,5 cm)', () => {
  it('champ vide : part de la dernière valeur de la zone, sinon de 0', () => {
    expect(stepMeasurement('', 1, 82.6)).toBe(83.1);
    expect(stepMeasurement(null, -1, 82.6)).toBe(82.1);
    expect(stepMeasurement(undefined, 1, null)).toBe(0.5);
  });

  it('valeur saisie (nombre ou « 84,6 ») : part d’elle, arrondi au dixième', () => {
    expect(stepMeasurement(84.6, 1, 80)).toBe(85.1);
    expect(stepMeasurement('84,6', -1, 80)).toBe(84.1);
    expect(stepMeasurement(' 84.6 ', 1, null)).toBe(85.1);
    // 37,2 + 0,5 sans 37,700000000000003.
    expect(stepMeasurement(37.2, 1, null)).toBe(37.7);
  });

  it('illisible : comme vide ; jamais négatif (champ vidé)', () => {
    expect(stepMeasurement('abc', 1, 40)).toBe(40.5);
    expect(stepMeasurement(0.5, -1, null)).toBeNull();
    expect(stepMeasurement('', -1, null)).toBeNull();
  });
});
