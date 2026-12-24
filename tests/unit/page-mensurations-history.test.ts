/**
 * Mensurations : historique détaillé (dates dépliables, « Tout afficher »,
 * historique de la mesure active) — logique de page, sans navigateur.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const stored = new Map<string, unknown>();
const storage = {
  get: vi.fn(async (k: string) => stored.get(k) ?? null),
  set: vi.fn(async (k: string, v: unknown) => void stored.set(k, v)),
  remove: vi.fn(),
  keys: vi.fn(async () => [...stored.keys()]),
  clear: vi.fn(),
};

vi.mock('../../apps/web/src/deps.js', () => ({ getDeps: vi.fn(async () => ({ storage })) }));
vi.mock('../../apps/web/src/lib/haptics.js', () => ({
  hapticLight: vi.fn(),
  hapticSuccess: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
  registerPlugin: () => ({}),
}));
vi.mock('@capacitor/camera', () => ({ Camera: {}, CameraResultType: {}, CameraSource: {} }));

import { STORAGE_KEYS } from '@kinetic/core';
import {
  HISTORY_LIMIT,
  mensurations,
  type MeasurementEntry,
} from '../../apps/web/src/pages/mensurations.page.js';

const day = (i: number) => {
  const d = new Date(Date.UTC(2025, 0, 1 + i));
  return d.toISOString().slice(0, 10);
};

async function loaded(entries: MeasurementEntry[], weights: unknown[] = []) {
  stored.set(STORAGE_KEYS.MEASUREMENTS_ENTRIES, entries);
  stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, weights);
  const s = mensurations();
  await s.init();
  return s;
}

beforeEach(() => {
  stored.clear();
  vi.stubGlobal('window', { dispatchEvent: () => true, addEventListener: () => {} });
  vi.stubGlobal('document', { getElementById: () => null });
});

describe('Historique par date', () => {
  it('toutes les mesures du jour, libellé complet, écart avec la précédente de la zone, poids et masse grasse', async () => {
    const s = await loaded(
      [
        { id: 'a', date: '2026-01-01', waist: 84, leftBicep: 36 },
        { id: 'b', date: '2026-01-15', chest: 101 },
        {
          id: 'c',
          date: '2026-02-01',
          waist: 82.4,
          leftBicep: 36.5,
          chest: 101,
          note: 'Une note assez longue pour être tronquée dans la liste repliée, mais pas dépliée',
        },
      ],
      [{ date: '2026-02-01', weight: 79.4, bodyFatPct: 16.2 }],
    );
    const [latest, mid, first] = s.historyDays;
    expect(latest!.id).toBe('c');
    // L'écart dit à quoi il se compare : la date précédente de CETTE zone.
    const jan1 = s.formatDate('2026-01-01');
    const jan15 = s.formatDate('2026-01-15');
    // Ordre du corps, de haut en bas (comme les tuiles et le formulaire).
    expect(latest!.rows).toEqual([
      { key: 'chest', label: 'Poitrine', value: '101 cm', delta: `0,0 cm depuis le ${jan15}` },
      {
        key: 'leftBicep',
        label: 'Bras gauche',
        value: '36,5 cm',
        delta: `+0,5 cm depuis le ${jan1}`,
      },
      { key: 'waist', label: 'Taille', value: '82,4 cm', delta: `−1,6 cm depuis le ${jan1}` },
      { key: 'weight', label: 'Poids', value: '79,4 kg', delta: '' },
      { key: 'bodyFat', label: 'Masse grasse', value: '16,2 %', delta: 'saisie avec la pesée' },
    ]);
    expect(latest!.note).toMatch(/pas dépliée$/);
    expect(mid!.rows).toEqual([
      { key: 'chest', label: 'Poitrine', value: '101 cm', delta: '1re mesure' },
    ]);
    expect(first!.rows.map((r) => r.key)).toEqual(['leftBicep', 'waist']);
    expect(first!.entry).toMatchObject({ id: 'a' });
  });

  it('déplier / replier une date (plusieurs dates peuvent rester ouvertes)', async () => {
    const s = await loaded([
      { id: 'a', date: '2026-01-01', waist: 84 },
      { id: 'b', date: '2026-01-02', waist: 83 },
    ]);
    expect(s.isDayOpen('a')).toBe(false);
    s.toggleDay('a');
    s.toggleDay('b');
    expect(s.isDayOpen('a')).toBe(true);
    expect(s.isDayOpen('b')).toBe(true);
    s.toggleDay('a');
    expect(s.isDayOpen('a')).toBe(false);
    expect(s.openDays).toEqual(['b']);
  });

  it('supprimer une date la retire des dates dépliées', async () => {
    const s = await loaded([
      { id: 'a', date: '2026-01-01', waist: 84 },
      { id: 'b', date: '2026-01-02', waist: 83 },
    ]);
    s.toggleDay('a');
    s.toggleDay('b');
    await s.removeEntry('a');
    expect(s.openDays).toEqual(['b']);
  });

  it('une modification fusionnée dans une autre date garde la date dépliée', async () => {
    const s = await loaded([
      { id: 'a', date: '2026-01-01', waist: 84 },
      { id: 'b', date: '2026-01-02', chest: 100 },
    ]);
    s.toggleDay('a');
    s.startEdit(s.entries.find((e) => e.id === 'a')!);
    s.fDate = '2026-01-02';
    await s.addEntry(); // demande de confirmation de la fusion
    await s.addEntry();
    expect(s.entries.map((e) => e.id)).toEqual(['b']);
    expect(s.isDayOpen('b')).toBe(true);
    expect(s.openDays).toEqual(['b']);
  });

  it('sans pesée stockée (ou illisible) : pas de ligne poids', async () => {
    stored.set(STORAGE_KEYS.MEASUREMENTS_ENTRIES, [{ id: 'a', date: '2026-01-01', waist: 84 }]);
    stored.set(STORAGE_KEYS.BODYWEIGHT_ENTRIES, 'corrompu');
    const s = mensurations();
    await s.init();
    expect(s.weightsByDay).toEqual({});
    expect(s.historyDays[0]!.rows.map((r) => r.key)).toEqual(['waist']);
  });
});

describe('Résumé replié d’une date', () => {
  it('nomme les zones mesurées même hors des 6 principales, accord de « autre »', async () => {
    const s = await loaded([]);
    expect(s.entrySummary({ id: 'a', date: '2026-01-01', leftCalf: 38.2 })).toBe('Mollet G 38,2');
    expect(s.entrySummary({ id: 'b', date: '2026-01-01', chest: 100, waist: 82, neck: 38 })).toBe(
      'Poitrine 100 · Taille 82 · +1\u00a0autre',
    );
    expect(
      s.entrySummary({ id: 'c', date: '2026-01-01', chest: 100, waist: 82, neck: 38, hips: 95 }),
    ).toBe('Poitrine 100 · Taille 82 · +2\u00a0autres');
    expect(s.entrySummary({ id: 'd', date: '2026-01-01', neck: 38, rightCalf: 37 })).toBe(
      'Mollet D 37 · Cou 38',
    );
    expect(s.entrySummary({ id: 'e', date: '2026-01-01', note: 'rien mesuré' })).toBe(
      'rien mesuré',
    );
  });
});

describe('Tout l’historique', () => {
  it(`les ${HISTORY_LIMIT} plus récentes, puis « Tout afficher (N) »`, async () => {
    const entries = Array.from({ length: 35 }, (_, i) => ({
      id: `m${i}`,
      date: day(i),
      waist: 90 - i * 0.1,
    }));
    const s = await loaded(entries);
    expect(s.visibleDays).toHaveLength(HISTORY_LIMIT);
    expect(s.visibleDays[0]!.id).toBe('m34');
    expect(s.hiddenDays).toBe(35 - HISTORY_LIMIT);
    expect(s.showAllLabel).toBe('Tout afficher (35)');
    s.showAllHistory = true;
    expect(s.visibleDays).toHaveLength(35);
    expect(s.visibleDays.at(-1)!.id).toBe('m0');
    expect(s.hiddenDays).toBe(0);
  });

  it('sous la limite : rien de masqué', async () => {
    const s = await loaded([{ id: 'a', date: '2026-01-01', waist: 84 }]);
    expect(s.hiddenDays).toBe(0);
    expect(s.visibleDays).toHaveLength(1);
  });
});

describe('Historique de la mesure active', () => {
  it('toutes ses valeurs, récentes d’abord, avec écart et écart depuis le début ; suit la mesure active', async () => {
    const s = await loaded([
      { id: 'a', date: '2026-01-01', waist: 84, chest: 100 },
      { id: 'b', date: '2026-01-15', chest: 100.6 },
      { id: 'c', date: '2026-02-01', waist: 82.4, chest: 100.6 },
    ]);
    s.activeMetric = 'chest';
    expect(s.activeHistoryTitle).toBe('Historique · Poitrine');
    expect(s.activeHistory.map((r) => [r.id, r.value, r.change])).toEqual([
      ['c', '100,6 cm', '0,0 cm · +0,6 cm depuis le début'],
      ['b', '100,6 cm', '+0,6 cm · +0,6 cm depuis le début'],
      ['a', '100 cm', 'Première mesure'],
    ]);
    s.activeMetric = 'waist';
    expect(s.activeHistoryTitle).toBe('Historique · Taille');
    expect(s.activeHistory.map((r) => r.change)).toEqual([
      '−1,6 cm · −1,6 cm depuis le début',
      'Première mesure',
    ]);
    expect(s.activeHistory[0]!.date).toBe(s.formatDate('2026-02-01'));
  });

  it(`bornée : les ${HISTORY_LIMIT} plus récentes, puis « Toutes les valeurs (N) » ; se rebornent au changement de mesure`, async () => {
    const entries = Array.from({ length: 45 }, (_, i) => ({
      id: `m${i}`,
      date: day(i),
      waist: 90 - i * 0.1,
      chest: 100 + i * 0.1,
    }));
    const s = await loaded(entries);
    s.activeMetric = 'waist';
    expect(s.activeHistory).toHaveLength(HISTORY_LIMIT);
    expect(s.activeHistory[0]!.id).toBe('m44');
    expect(s.activeHistoryHidden).toBe(45 - HISTORY_LIMIT);
    expect(s.activeHistoryAllLabel).toBe('Toutes les valeurs (45)');
    s.showAllMetricHistory();
    expect(s.activeHistory).toHaveLength(45);
    expect(s.activeHistory.at(-1)!.change).toBe('Première mesure');
    expect(s.activeHistoryHidden).toBe(0);
    // Autre mesure : de nouveau bornée.
    s.activeMetric = 'chest';
    expect(s.activeHistory).toHaveLength(HISTORY_LIMIT);
    expect(s.activeHistoryHidden).toBe(45 - HISTORY_LIMIT);
  });

  it('état vide si la mesure n’a aucune valeur', async () => {
    const s = await loaded([{ id: 'a', date: '2026-01-01', waist: 84 }]);
    s.activeMetric = 'leftCalf';
    expect(s.activeHistory).toEqual([]);
    expect(s.activeHistoryEmpty).toBe('Aucune valeur de mollet gauche enregistrée.');
  });

  it('l’écart de la carte « Toutes les mesures » garde son format signé', async () => {
    const s = await loaded([
      { id: 'a', date: day(0), waist: 84 },
      { id: 'b', date: day(1), waist: 84 },
    ]);
    s.period = 9999;
    expect(s.formatDelta('waist')).toBe('0,0');
    expect(s.formatDelta('chest')).toBe('');
  });
});
