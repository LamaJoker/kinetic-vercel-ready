/**
 * Health Connect → charge d'import commune (hc-import.domain.ts). Réponses SYNTHÉTIQUES
 * construites sur les formes du plugin @capgo/capacitor-health (aucune vraie donnée).
 * Dates construites en heure LOCALE : le résultat ne dépend pas du fuseau de la machine.
 */
import { describe, it, expect } from 'vitest';
import {
  HC_MAX_ITEMS,
  KINETIC_APP_ID,
  applyHealthImport,
  hcActivityId,
  hcToPayload,
  pendingSessionWindows,
} from '@kinetic/core';

const NOW = new Date(2026, 11, 7, 20, 0);
/** ISO (UTC, avec Z) d'une heure locale du 7 déc. 2026 (ou d'un autre jour). */
const iso = (h: number, mi = 0, d = 7) => new Date(2026, 11, d, h, mi).toISOString();
/** Comme Health Connect : jusqu'à 9 décimales. */
const nano = (h: number, mi = 0, d = 7) => iso(h, mi, d).replace(/\.\d{3}Z$/, '.123456789Z');

describe('hcToPayload : totaux par jour', () => {
  it('segment rattaché au jour local de début + 12 h ; bornes ; jours hors fenêtre', () => {
    const r = hcToPayload(
      {
        steps: [
          { startDate: iso(0, 0, 6), endDate: iso(0, 0, 7), value: 6240.4, unit: 'count' },
          // Passage à l'heure d'hiver : le segment de 24 h commence à 23 h la veille.
          { startDate: iso(23, 0, 5), endDate: iso(23, 0, 6), value: 100 },
          { startDate: iso(0, 0, 7), endDate: iso(20), value: 9100 },
          { startDate: iso(0, 0, 8), endDate: iso(0, 0, 9), value: 50 }, // demain
          { startDate: iso(0, 0, 7), value: 200_000 }, // hors bornes
          { startDate: 'pas une date', value: 10 },
          'texte',
        ],
        calories: [{ startDate: iso(0, 0, 7), value: 512.3 }],
      },
      NOW,
    );
    expect(r.data.steps).toEqual([
      { day: '2026-12-06', value: 6240 },
      { day: '2026-12-06', value: 100 },
      { day: '2026-12-07', value: 9100 },
    ]);
    expect(r.data.kcal).toEqual([{ day: '2026-12-07', value: 512 }]);
    expect(r.rejected).toBe(4);
  });
});

describe('hcToPayload : mesures ponctuelles', () => {
  it('FC repos, VFC ; dates à 9 décimales', () => {
    const r = hcToPayload(
      {
        restingHr: [
          { startDate: nano(7), endDate: nano(7), value: 57.6, sourceId: 'com.garmin.x' },
          { startDate: nano(7), value: 10 }, // hors bornes
        ],
        hrv: [{ startDate: nano(3), value: 48 }],
      },
      NOW,
    );
    expect(r.data.restingHr).toEqual([{ at: '2026-12-07T07:00', value: 58 }]);
    expect(r.data.hrv).toEqual([{ at: '2026-12-07T03:00', value: 48 }]);
    expect(r.rejected).toBe(1);
  });

  it('pesées écrites par Kinetic ignorées (pas de boucle), autres apps gardées', () => {
    const r = hcToPayload(
      {
        weight: [
          {
            startDate: iso(7, 30),
            value: 80.24,
            sourceId: 'com.garmin.android.apps.connectmobile',
          },
          { startDate: iso(8), value: 79, sourceId: KINETIC_APP_ID },
          { startDate: iso(9), value: 900, sourceId: 'com.withings' },
        ],
        bodyFat: [
          { startDate: iso(7, 30), value: 15.2, sourceId: 'com.garmin.android.apps.connectmobile' },
          // Health Connect donne toujours un % (BodyFatRecord.percentage) : 0,2 % est rejeté.
          { startDate: iso(8), value: 0.2, sourceId: 'com.withings' },
          { startDate: iso(8), value: 15, sourceId: KINETIC_APP_ID },
        ],
      },
      NOW,
    );
    expect(r.data.weight).toEqual([{ at: '2026-12-07T07:30', value: 80.2 }]);
    expect(r.data.bodyFat).toEqual([{ at: '2026-12-07T07:30', value: 15.2 }]);
    // Les pesées de Kinetic ne sont pas une erreur : seules les valeurs hors bornes comptent.
    expect(r.rejected).toBe(2);
    const out = applyHealthImport(
      { days: null, weights: [], dismissed: null, metrics: null, activities: null, sessions: [] },
      r.data,
      NOW,
      'hc',
    );
    expect(out.weights).toEqual([
      expect.objectContaining({ date: '2026-12-07', weight: 80.2, source: 'hc' }),
    ]);
  });
});

describe('hcToPayload : sommeil', () => {
  it('phases (light → core), session sans phases, deux sources qui se chevauchent', () => {
    const r = hcToPayload(
      {
        sleep: [
          {
            startDate: iso(23, 0, 6),
            endDate: iso(6, 40),
            value: 460,
            hasStageData: true,
            stages: [
              { startDate: iso(23, 0, 6), endDate: iso(2, 0), stage: 'light' },
              { startDate: iso(2, 0), endDate: iso(3, 0), stage: 'deep' },
              { startDate: iso(3, 0), endDate: iso(3, 10), stage: 'awake' },
              { startDate: iso(3, 10), endDate: iso(6, 40), stage: 'rem' },
              { startDate: iso(3, 10), endDate: iso(3, 20), stage: 'inconnue' },
            ],
          },
          // Autre app : nuit sans phases qui recouvre la première.
          { startDate: iso(23, 30, 6), endDate: iso(6, 0), value: 390 },
        ],
      },
      NOW,
    );
    expect(r.data.sleep).toHaveLength(5);
    expect(r.data.sleep[0]).toEqual({
      start: '2026-12-06T23:00',
      end: '2026-12-07T02:00',
      stage: 'core',
    });
    expect(r.rejected).toBe(1);
    const out = applyHealthImport(
      { days: null, weights: [], dismissed: null, metrics: null, activities: null, sessions: [] },
      r.data,
      NOW,
      'hc',
    );
    // Union des phases endormies des deux sources : 23 h → 6 h 40 (l'éveil de 3 h est
    // couvert par la nuit sans phases de l'autre app), chaque minute comptée une fois.
    expect(out.days['2026-12-07']).toMatchObject({
      sleepMin: 460,
      sleep: { deep: 60, core: 180, rem: 210, awake: 10, asleep: 390 },
      by: 'hc',
    });
  });
});

describe('hcToPayload : activités et séances', () => {
  const workout = {
    workoutType: 'runningTreadmill',
    duration: 2520,
    startDate: nano(7, 0, 6),
    endDate: nano(7, 42, 6),
    totalEnergyBurned: 380.4,
    totalDistance: 6080,
    sourceId: 'com.garmin.android.apps.connectmobile',
    sourceName: 'Garmin',
    platformId: '3f2a9c1e-0000-4000-8000-000000000001',
    metadata: { secret: 'jamais gardé' },
  };

  it('identifiant hc:, type, kcal, km ; champs libres jamais gardés', () => {
    const r = hcToPayload({ workouts: [workout] }, NOW);
    expect(r.data.workouts).toEqual([
      {
        id: 'hc:3f2a9c1e-0000-4000-8000-000000000001',
        start: '2026-12-06T07:00',
        end: '2026-12-06T07:42',
        type: 'course',
        kcal: 380,
        hrAvg: null,
        km: 6.1,
      },
    ]);
    expect(JSON.stringify(r.data)).not.toMatch(/secret|Garmin|garmin/);
  });

  it('activité refusée : identifiant douteux, durée hors bornes, dates illisibles', () => {
    const r = hcToPayload(
      {
        workouts: [
          { ...workout, platformId: '../../x' },
          { ...workout, platformId: undefined },
          { ...workout, endDate: workout.startDate },
          { ...workout, startDate: 'hier' },
          { ...workout, totalEnergyBurned: 99_999, totalDistance: 10 },
        ],
      },
      NOW,
    );
    expect(r.rejected).toBe(4);
    expect(r.data.workouts).toEqual([expect.objectContaining({ kcal: null, km: null })]);
    expect(hcActivityId('a'.repeat(65))).toBeNull();
    expect(hcActivityId('abc-1')).toBe('hc:abc-1');
  });

  it('séance Kinetic : énergie et FC sur sa fenêtre, FC reportée sur l’activité qui la recouvre', () => {
    const r = hcToPayload(
      {
        sessions: [
          { start: iso(18, 30), end: iso(19, 40), kcal: 312.4, hrAvg: 127.6 },
          { start: iso(10), end: iso(11), kcal: null, hrAvg: null }, // rien de mesuré
          { start: iso(9), end: iso(10), kcal: -5, hrAvg: 400 }, // hors bornes
        ],
        workouts: [
          {
            ...workout,
            workoutType: 'weightlifting',
            startDate: iso(18, 31),
            endDate: iso(19, 38),
            totalDistance: undefined,
          },
        ],
      },
      NOW,
    );
    expect(r.data.sessions).toEqual([{ start: '2026-12-07T18:30', kcal: 312, hrAvg: 128 }]);
    expect(r.data.workouts[0]).toMatchObject({ type: 'muscu', hrAvg: 128, km: null });
  });
});

describe('Health Connect : deux imports de suite (activité qui recouvre une séance)', () => {
  const session = { id: 's1', startedAt: iso(18, 30), endedAt: iso(19, 40) };
  const strength = {
    workoutType: 'strength_training',
    startDate: iso(18, 31),
    endDate: iso(19, 38),
    totalEnergyBurned: 300,
    platformId: '3f2a9c1e-0000-4000-8000-000000000002',
  };
  /** Comme l'app : fenêtres encore à mesurer → lecture → import `hc`. */
  const run = (
    state: { metrics: unknown; activities: unknown },
    window: { kcal: number | null; hrAvg: number | null },
  ) => {
    const windows = pendingSessionWindows([session], state.metrics as never, NOW, 'hc');
    const r = hcToPayload(
      {
        workouts: [strength],
        sessions: windows.map((w) => ({
          start: new Date(w.start).toISOString(),
          end: new Date(w.end).toISOString(),
          ...window,
        })),
      },
      NOW,
    );
    return applyHealthImport(
      { days: null, weights: [], dismissed: null, sessions: [session], ...state },
      r.data,
      NOW,
      'hc',
    );
  };

  it('FC de la séance gardée sur l’activité ; le 2e import ne trouve rien de nouveau', () => {
    const first = run({ metrics: null, activities: null }, { kcal: 310, hrAvg: 127 });
    expect(first.activities[0]).toMatchObject({ type: 'muscu', hrAvg: 127 });
    expect(first.metrics.s1).toMatchObject({ kcal: 310, hrAvg: 127, src: 'hc' });
    // La séance est mesurée : plus de fenêtre, l'activité revient sans FC.
    const second = run(
      { metrics: first.metrics, activities: first.activities },
      { kcal: 310, hrAvg: 127 },
    );
    expect(second.changes).toBe(0);
    expect(second.activities[0]).toMatchObject({ hrAvg: 127 });
  });

  it('FC pas encore écrite par la montre : séance redemandée, puis complétée', () => {
    const first = run({ metrics: null, activities: null }, { kcal: 310, hrAvg: null });
    expect(first.metrics.s1).not.toHaveProperty('hrAvg');
    expect(first.activities[0]).not.toHaveProperty('hrAvg');
    // Toujours sans FC : rien de nouveau (pas de fausse nouveauté).
    const same = run(
      { metrics: first.metrics, activities: first.activities },
      { kcal: 310, hrAvg: null },
    );
    expect(same.changes).toBe(0);
    // La montre s'est synchronisée : la FC arrive sur la séance et sur l'activité.
    const later = run(
      { metrics: first.metrics, activities: first.activities },
      { kcal: 315, hrAvg: 129 },
    );
    expect(later.metrics.s1).toMatchObject({ kcal: 315, hrAvg: 129 });
    expect(later.activities[0]).toMatchObject({ hrAvg: 129 });
    expect(later.counts).toMatchObject({ sessions: 1, activities: 1 });
  });
});

describe('hcToPayload : entrées hostiles', () => {
  it('jamais d’exception ; listes tronquées et rejet compté', () => {
    for (const bad of [null, undefined, 'x', 42, {}, { steps: 'x', sleep: {}, workouts: 3 }])
      expect(() => hcToPayload(bad as never, NOW)).not.toThrow();
    const huge = Array.from({ length: 10_000 }, () => ({ startDate: iso(7), value: 60 }));
    const r = hcToPayload({ restingHr: huge }, NOW);
    expect(r.data.restingHr).toHaveLength(HC_MAX_ITEMS.samples);
    expect(r.rejected).toBe(10_000 - HC_MAX_ITEMS.samples);
    const proto = JSON.parse(
      '{"__proto__":{"x":1},"steps":[{"startDate":"2026-12-07T00:00:00Z","value":5,"__proto__":{"y":2}}]}',
    );
    expect(() => hcToPayload(proto, NOW)).not.toThrow();
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});
