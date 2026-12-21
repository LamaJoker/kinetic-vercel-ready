/**
 * API Personal Garmin → charge d'import commune (garmin-import.domain.ts). Réponses
 * SYNTHÉTIQUES (tests/fixtures/garmin, valeurs inventées) construites sur les formes notées
 * lors d'un essai réel. Aucune vraie clé, aucun jeton, aucune vraie donnée.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  GARMIN_ERROR_TEXT,
  GARMIN_MAX_ITEMS,
  GARMIN_SYNC_DAYS,
  applyHealthImport,
  garminErrorCode,
  garminExpiryDay,
  garminExpiryNotice,
  garminGmtMs,
  garminHeartRatePath,
  garminKeyClean,
  garminPaths,
  garminToPayload,
  garminTokenOk,
  garminWindow,
  garminWindowsToMeasure,
  hasHealthDays,
  localMinute,
  vitalBars,
  vitalLabel,
  vitalTrend,
  workoutTypeOf,
  type HealthDays,
} from '@kinetic/core';

const NOW = new Date(2026, 11, 7, 20, 0);
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(__dirname, '../fixtures/garmin', `${name}.json`), 'utf8'));
/** Heure locale « AAAA-MM-JJTHH:mm » d'un instant UTC (résultat indépendant du fuseau). */
const local = (y: number, mo: number, d: number, h: number, mi = 0) =>
  localMinute(new Date(Date.UTC(y, mo - 1, d, h, mi)));

const all = () =>
  garminToPayload(
    {
      summaries: fixture('dailysummaries'),
      sleep: fixture('sleep'),
      hrv: fixture('hrv'),
      activities: fixture('activities'),
      weights: fixture('weights'),
    },
    NOW,
  );

describe('garminToPayload : résumés du jour', () => {
  it('pas (value, jamais count), kcal actives, minutes, FC repos, Body Battery, stress', () => {
    const { data } = all();
    expect(data.steps).toEqual([
      { day: '2026-12-05', value: 8532 },
      { day: '2026-12-06', value: 10240 },
      { day: '2026-12-07', value: 3120 },
    ]);
    expect(data.kcal.map((v) => v.value)).toEqual([512, 640, 150]);
    expect(data.exerciseMin.map((v) => v.value)).toEqual([32, 35, 0]);
    expect(data.restingHr).toEqual([
      { at: '2026-12-05T12:00', value: 54 },
      { at: '2026-12-06T12:00', value: 55 },
      { at: '2026-12-07T12:00', value: 52 },
    ]);
    expect(data.bodyBattery).toEqual([
      { day: '2026-12-05', value: 78 },
      { day: '2026-12-06', value: 64 },
      { day: '2026-12-07', value: 81 },
    ]);
    // Stress −1 (pas assez de mesures) : ignoré, sans être compté comme rejeté.
    expect(data.stress).toEqual([
      { day: '2026-12-05', value: 31 },
      { day: '2026-12-07', value: 27 },
    ]);
  });

  it('bornes : valeur hors bornes rejetée et comptée ; jour futur ou trop ancien rejeté', () => {
    const r = garminToPayload(
      {
        summaries: {
          data: [
            {
              calendarDate: '2026-12-06',
              movement: { steps: { value: 250_000 } },
              heartRate: { restingValue: 12 },
              bodyBattery: { maxValue: 140 },
              stress: { avgLevel: 101 },
              calories: { burnedActive: 'beaucoup' },
            },
            { calendarDate: '2026-12-08', movement: { steps: { value: 100 } } },
            { calendarDate: '2026-10-01', movement: { steps: { value: 100 } } },
            { calendarDate: '2026-02-31', movement: { steps: { value: 100 } } },
          ],
        },
      },
      NOW,
    );
    expect(r.received).toBe(0);
    expect(r.rejected).toBe(8);
  });
});

describe('garminToPayload : sommeil, VFC', () => {
  it('nuit par jour de réveil ; entrée entièrement nulle ignorée ; phases en minutes', () => {
    const r = garminToPayload({ sleep: fixture('sleep') }, NOW);
    expect(r.rejected).toBe(0);
    expect(r.data.nights).toEqual([
      {
        day: '2026-12-06',
        sleepMin: 420,
        stages: { deep: 80, core: 240, rem: 100, awake: 15, asleep: 0 },
      },
      {
        day: '2026-12-07',
        sleepMin: 390,
        stages: { deep: 60, core: 230, rem: 100, awake: 20, asleep: 0 },
      },
    ]);
  });

  it('sommeil hors bornes ou phase illisible : rejeté', () => {
    const r = garminToPayload(
      {
        sleep: [
          { calendarDate: '2026-12-06', sleepTimeSeconds: 80_000 },
          { calendarDate: '2026-12-07', sleepTimeSeconds: 20_000, deepSleepSeconds: -5 },
          { calendarDate: '2026-12-05', sleepTimeSeconds: 0 },
        ],
      },
      NOW,
    );
    expect(r.data.nights).toEqual([]);
    expect(r.rejected).toBe(2);
  });

  it('VFC de la nuit ; null ignoré (jamais la moyenne de la semaine)', () => {
    const r = garminToPayload({ hrv: fixture('hrv') }, NOW);
    expect(r.data.hrv).toEqual([
      { at: '2026-12-05T12:00', value: 44 },
      { at: '2026-12-07T12:00', value: 52 },
    ]);
    expect(r.rejected).toBe(0);
  });
});

describe('garminToPayload : activités', () => {
  it('liste blanche : id garmin:, heure GMT → locale, type, kcal, FC, km ; jamais le nom ni le lieu', () => {
    const r = garminToPayload({ activities: fixture('activities') }, NOW);
    expect(r.data.workouts).toEqual([
      {
        id: 'garmin:98765432101',
        start: local(2026, 12, 6, 7),
        end: local(2026, 12, 6, 7, 42),
        type: 'course',
        // kcal ACTIVES (comme Santé et Health Connect) : calories 440 − bmrCalories 60.
        kcal: 380,
        hrAvg: 148,
        km: 6.1,
      },
      {
        id: 'garmin:98765432100',
        start: local(2026, 12, 5, 17, 30),
        end: local(2026, 12, 5, 18, 40),
        type: 'muscu',
        kcal: 310,
        hrAvg: 112,
        km: null,
      },
      // kcal et FC hors bornes : activité gardée sans elles.
      {
        id: 'garmin:98765432099',
        start: local(2026, 12, 4, 6),
        end: local(2026, 12, 4, 6, 50),
        type: 'natation',
        kcal: null,
        hrAvg: null,
        km: 1.5,
      },
    ]);
    // Énergie et FC de chaque activité : lignes de séance (rattachement aux séances Kinetic).
    expect(r.data.sessions).toEqual([
      { start: local(2026, 12, 6, 7), kcal: 380, hrAvg: 148 },
      { start: local(2026, 12, 5, 17, 30), kcal: 310, hrAvg: 112 },
    ]);
    // Activité d'octobre : hors des 35 jours, ignorée sans être comptée (historique normal).
    expect(r.rejected).toBe(0);
    expect(r.received).toBe(5);
    const out = JSON.stringify(all().data);
    for (const word of ['owner', 'Owner', 'atitude', 'ongitude', 'location', 'Inventée', 'Muscu'])
      expect(out).not.toContain(word);
  });

  it('heure GMT sans « Z » : lue en UTC, juste dans plusieurs fuseaux', () => {
    const tz = process.env.TZ;
    try {
      for (const zone of ['Europe/Paris', 'America/Los_Angeles', 'Asia/Tokyo', 'UTC']) {
        process.env.TZ = zone;
        const ms = garminGmtMs('2026-12-06 07:00:00');
        expect(ms).toBe(Date.UTC(2026, 11, 6, 7));
        const r = garminToPayload({ activities: fixture('activities') }, NOW);
        expect(r.data.workouts[0]!.start).toBe(localMinute(new Date(ms)));
      }
    } finally {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    }
    expect(garminGmtMs('2026-12-06T07:00:00Z')).toBeNaN();
    expect(garminGmtMs('hier')).toBeNaN();
    expect(garminGmtMs(1_796_000_000_000)).toBeNaN();
  });

  it('kcal actives : calories − bmrCalories si plausible, sinon calories', () => {
    const base = { activityId: 7, startTimeGMT: '2026-12-06 07:00:00', duration: 1800 };
    const kcal = (extra: object) =>
      garminToPayload({ activities: [{ ...base, ...extra }] }, NOW).data.workouts[0]!.kcal;
    expect(kcal({ calories: 300, bmrCalories: 50 })).toBe(250);
    expect(kcal({ calories: 300 })).toBe(300);
    expect(kcal({ calories: 300, bmrCalories: 300 })).toBe(300);
    expect(kcal({ calories: 300, bmrCalories: -5 })).toBe(300);
    expect(kcal({ calories: 300, bmrCalories: 'x' })).toBe(300);
  });

  it('id invalide, durée hors bornes, dates illisibles : rejetés ; fin déduite de la durée', () => {
    const base = { startTimeGMT: '2026-12-06 07:00:00', duration: 1800 };
    const r = garminToPayload(
      {
        activities: [
          { ...base, activityId: 'abc' },
          { ...base, activityId: 1.5 },
          { ...base, activityId: '123456789012345678901' },
          { ...base, activityId: 1, duration: 40_000 },
          { activityId: 2, startTimeGMT: 'demain', duration: 1800 },
          { ...base, activityId: '42' },
        ],
      },
      NOW,
    );
    expect(r.rejected).toBe(5);
    expect(r.data.workouts).toHaveLength(1);
    expect(r.data.workouts[0]).toMatchObject({
      id: 'garmin:42',
      end: local(2026, 12, 6, 7, 30),
      type: 'autre',
    });
  });
});

describe('garminToPayload : pesées (forme supposée)', () => {
  it('grammes ou kilos ; masse grasse ; valeur absurde rejetée', () => {
    const r = garminToPayload({ weights: fixture('weights') }, NOW);
    expect(r.data.weight).toEqual([
      { at: '2026-12-06T12:00', value: 80.3 },
      { at: '2026-12-05T12:00', value: 80.6 },
    ]);
    expect(r.data.bodyFat).toEqual([{ at: '2026-12-06T12:00', value: 15.2 }]);
    expect(r.rejected).toBe(1);
  });

  it('jour de calendarDate ; heure de timestampGMT, sinon de `date` (heure locale codée en UTC)', () => {
    // Pesée à 23 h 30 à Paris le 6 : `date` = 23:30 « UTC » (heure locale), vrai instant 22:30 Z.
    const latestWeight = {
      calendarDate: '2026-12-06',
      date: Date.UTC(2026, 11, 6, 23, 30),
      timestampGMT: Date.UTC(2026, 11, 6, 22, 30),
      weight: 81_000,
    };
    const read = (lw: object) =>
      garminToPayload(
        { weights: { dailyWeightSummaries: [{ summaryDate: '2026-12-06', latestWeight: lw }] } },
        NOW,
      ).data.weight;
    const tz = process.env.TZ;
    try {
      for (const zone of ['Europe/Paris', 'America/Los_Angeles', 'Asia/Tokyo', 'UTC']) {
        process.env.TZ = zone;
        // Jamais le lendemain (ni la veille) : le jour vient de calendarDate.
        expect(read(latestWeight)[0]!.at.slice(0, 10)).toBe('2026-12-06');
        // Sans timestampGMT : heure de `date` lue telle quelle.
        expect(read({ ...latestWeight, timestampGMT: undefined })).toEqual([
          { at: '2026-12-06T23:30', value: 81 },
        ]);
      }
      process.env.TZ = 'Europe/Paris';
      expect(read(latestWeight)).toEqual([{ at: '2026-12-06T23:30', value: 81 }]);
      process.env.TZ = 'America/Los_Angeles';
      // 22:30 Z = 14:30 à Los Angeles, même jour que calendarDate : heure du vrai instant.
      expect(read(latestWeight)).toEqual([{ at: '2026-12-06T14:30', value: 81 }]);
    } finally {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    }
    // Sans jour : `date` seule ne suffit pas (rejetée) ; timestampGMT seul : son heure locale.
    const alone = (lw: object) =>
      garminToPayload({ weights: { dailyWeightSummaries: [{ latestWeight: lw }] } }, NOW).data
        .weight;
    expect(alone({ weight: 81_000, date: Date.UTC(2026, 11, 6, 7) })).toEqual([]);
    const ms = new Date(2026, 11, 5, 7, 5).getTime();
    expect(alone({ timestampGMT: ms, weight: 80 })).toEqual([
      { at: '2026-12-05T07:05', value: 80 },
    ]);
    // Midi quand aucune heure n'est lisible.
    expect(read({ weight: 81_000, date: 'hier' })).toEqual([{ at: '2026-12-06T12:00', value: 81 }]);
  });
});

describe('garminToPayload : FC d’une séance Kinetic sans activité de la montre', () => {
  it('moyenne des points dans la fenêtre (au moins 5), points nuls ignorés', () => {
    const start = new Date(2026, 11, 6, 18, 30).getTime();
    const end = start + 60 * 60_000;
    const values = Array.from({ length: 40 }, (_, i) => [
      start - 20 * 60_000 + i * 2 * 60_000,
      i % 7 === 0 ? null : 100 + (i % 3) * 10,
    ]);
    const r = garminToPayload(
      { heartRate: [{ heartRateValues: values }], windows: [{ start, end }] },
      NOW,
    );
    const inside = values
      .filter(([t, b]) => (t as number) >= start && (t as number) <= end && b !== null)
      .map(([, b]) => b as number);
    expect(r.data.sessions).toEqual([
      {
        start: '2026-12-06T18:30',
        kcal: null,
        hrAvg: Math.round(inside.reduce((s, b) => s + b, 0) / inside.length),
      },
    ]);
    // Moins de 5 points : rien.
    const few = garminToPayload(
      { heartRate: [{ heartRateValues: values.slice(10, 13) }], windows: [{ start, end }] },
      NOW,
    );
    expect(few.data.sessions).toEqual([]);
  });

  it('fenêtres déjà couvertes par une activité de la montre : pas de FC de la journée', () => {
    const run = { start: Date.UTC(2026, 11, 6, 7), end: Date.UTC(2026, 11, 6, 7, 42) };
    const other = { start: Date.UTC(2026, 11, 3, 18), end: Date.UTC(2026, 11, 3, 19) };
    const m = garminWindowsToMeasure([run, other], fixture('activities'));
    expect(m.windows).toEqual([other]);
    expect(m.days).toEqual([localMinute(new Date(other.start)).slice(0, 10)]);
    expect(garminWindowsToMeasure([run], 'pas une liste').windows).toEqual([run]);
  });
});

describe('garminToPayload : entrées hostiles', () => {
  it('null, texte, tableau énorme, __proto__ : jamais d’exception', () => {
    for (const bad of [null, 'texte', 42, [], {}]) {
      const r = garminToPayload(
        {
          summaries: bad,
          sleep: bad,
          hrv: bad,
          activities: bad,
          weights: bad,
          heartRate: bad,
        },
        NOW,
      );
      expect(r.received).toBe(0);
    }
    expect(garminToPayload(null as never, NOW).received).toBe(0);
    const huge = Array.from({ length: 10_000 }, () => ({ activityId: 1 }));
    const r = garminToPayload({ activities: huge, sleep: huge }, NOW);
    expect(r.received).toBe(0);
    // Activités : toutes rejetées ; sommeil : au-delà de 62 rejetées, les 62 lues sans date
    // (nuit sans montre) ignorées sans être comptées.
    expect(r.rejected).toBe(10_000 + 10_000 - GARMIN_MAX_ITEMS.days);
    const proto = JSON.parse(
      '{"data":[{"calendarDate":"2026-12-06","__proto__":{"movement":{"steps":{"value":5}}}}]}',
    ) as unknown;
    expect(garminToPayload({ summaries: proto }, NOW).data.steps).toEqual([]);
    expect(({} as Record<string, unknown>).movement).toBeUndefined();
  });
});

describe('types d’activité (Garmin et Health Connect)', () => {
  it.each([
    [['running', 'trail_running', 'treadmill_running', 'runningTreadmill'], 'course'],
    [['cycling', 'road_biking', 'mountain_biking', 'indoor_cycling', 'bikingStationary'], 'velo'],
    [['walking', 'hiking', 'casual_walking'], 'marche'],
    [['lap_swimming', 'open_water_swimming', 'swimmingPool'], 'natation'],
    [['strength_training', 'strengthTraining', 'weightlifting', 'calisthenics'], 'muscu'],
    [['hiit', 'highIntensityIntervalTraining', 'crossTraining', 'indoor_cardio'], 'hiit'],
    [['yoga', 'pilates', 'stretching'], 'yoga'],
    [['indoor_rowing', 'elliptical', 'other', 'inconnu'], 'autre'],
  ])('%j → %s', (labels, type) => {
    for (const l of labels) expect(workoutTypeOf(l)).toBe(type);
  });
});

describe('clé, jeton, chemins, fenêtre', () => {
  const KEY = `${'a1B2.c3_d4/e5-'.repeat(9)}xyz`; // 129 caractères inventés

  it('clé : espaces et retours à la ligne retirés ; forme vérifiée', () => {
    expect(garminKeyClean(`  ${KEY.slice(0, 60)}\n${KEY.slice(60)} \n`)).toBe(KEY);
    expect(garminKeyClean('trop-courte')).toBeNull();
    expect(garminKeyClean(`${KEY}é`)).toBeNull();
    expect(garminKeyClean(`${KEY}<script>`)).toBeNull();
    expect(garminKeyClean('x'.repeat(5000))).toBeNull();
    expect(garminKeyClean(null)).toBeNull();
  });

  it('jeton : JWT en texte brut seulement', () => {
    expect(garminTokenOk('aGVhZA.Ym9keQ.c2ln\n')).toBe('aGVhZA.Ym9keQ.c2ln');
    expect(garminTokenOk('{"token":"x"}')).toBeNull();
    expect(garminTokenOk('a.b')).toBeNull();
    expect(garminTokenOk(`a.b.${'c'.repeat(9000)}`)).toBeNull();
    expect(garminTokenOk({ jwt: 'a.b.c' })).toBeNull();
  });

  it('fenêtre : 28 jours au premier passage, sinon dernière synchro − 2 jours (au moins 3 jours)', () => {
    expect(garminWindow(null, NOW)).toEqual({ start: '2026-11-10', end: '2026-12-07' });
    expect(GARMIN_SYNC_DAYS).toBe(28);
    expect(garminWindow(new Date(2026, 11, 1, 9).toISOString(), NOW)).toEqual({
      start: '2026-11-29',
      end: '2026-12-07',
    });
    expect(garminWindow(new Date(2026, 11, 7, 18).toISOString(), NOW)).toEqual({
      start: '2026-12-05',
      end: '2026-12-07',
    });
    expect(garminWindow(new Date(2026, 8, 1).toISOString(), NOW).start).toBe('2026-11-10');
    // Date future (horloge reculée) ou illisible : comme un premier passage.
    expect(garminWindow(new Date(2027, 0, 1).toISOString(), NOW).start).toBe('2026-11-10');
    expect(garminWindow('hier', NOW).start).toBe('2026-11-10');
  });

  it('chemins en liste blanche, jours vérifiés', () => {
    const p = garminPaths({ start: '2026-11-10', end: '2026-12-07' }, 500);
    expect(p).toEqual({
      summaries: '/usersummary-service/v2/dailysummaries?startDate=2026-11-10&endDate=2026-12-07',
      sleep:
        '/sleep-service/sleep/dailySleepSummariesByDate?startDate=2026-11-10&endDate=2026-12-07',
      hrv: '/hrv-service/hrv/daily/2026-11-10/2026-12-07',
      activities: '/activitylist-service/activities/search/activities?start=0&limit=100',
      weights: '/weight-service/weight/range/2026-11-10/2026-12-07?includeAll=true',
    });
    expect(() => garminPaths({ start: '../x', end: '2026-12-07' }, 20)).toThrow();
    expect(garminHeartRatePath('2026-12-06')).toBe(
      '/wellness-service/wellness/dailyHeartRate?date=2026-12-06',
    );
    expect(() => garminHeartRatePath('2026-12-06&x=1')).toThrow();
  });

  it('codes d’erreur connus seulement', () => {
    expect(garminErrorCode('key')).toBe('key');
    expect(garminErrorCode('toString')).toBeNull();
    expect(garminErrorCode(undefined)).toBeNull();
    expect(garminErrorCode('partial')).toBe('partial');
    expect(Object.keys(GARMIN_ERROR_TEXT).sort()).toEqual([
      'http',
      'key',
      'network',
      'partial',
      'rate',
    ]);
    // Clé refusée : dit où coller la nouvelle (le Profil réaffiche le champ).
    expect(GARMIN_ERROR_TEXT.key).toBe(
      'Ta clé Garmin n’est plus valable : crée-en une nouvelle sur connect.garmin.com et colle-la dans Profil › Réglages › Garmin Connect.',
    );
  });
});

describe('expiration de la clé', () => {
  it('avis à J−7, J, J+1 ; rien à J−8 ni sans date', () => {
    expect(garminExpiryNotice('2026-12-15', NOW)).toBeNull();
    expect(garminExpiryNotice('2026-12-14', NOW)).toEqual({
      days: 7,
      expired: false,
      text: 'Ta clé Garmin expire le 14 décembre (dans 7 jours).',
    });
    expect(garminExpiryNotice('2026-12-08', NOW)!.text).toBe('Ta clé Garmin expire demain.');
    expect(garminExpiryNotice('2026-12-07', NOW)).toEqual({
      days: 0,
      expired: false,
      text: 'Ta clé Garmin expire aujourd’hui.',
    });
    expect(garminExpiryNotice('2026-12-06', NOW)).toEqual({
      days: -1,
      expired: true,
      text: 'Ta clé Garmin a expiré le 6 décembre : crée-en une nouvelle sur connect.garmin.com et colle-la dans Profil › Réglages › Garmin Connect.',
    });
    expect(garminExpiryNotice(null, NOW)).toBeNull();
    expect(garminExpiryNotice('2026-02-31', NOW)).toBeNull();
    expect(garminExpiryDay('2027-03-12')).toBe('2027-03-12');
    expect(garminExpiryDay('12/03/2027')).toBeNull();
    expect(garminExpiryDay('')).toBeNull();
  });
});

describe('import Garmin (applyHealthImport, source garmin)', () => {
  const empty = {
    days: null,
    weights: [] as Array<{ date: string }>,
    dismissed: [],
    metrics: null,
    activities: null,
    sessions: [],
  };

  it('jours avec Body Battery, stress, sommeil par phases et by: garmin ; idempotent', () => {
    const { data } = all();
    const first = applyHealthImport(empty, data, NOW, 'garmin');
    const d6 = first.days['2026-12-06']!;
    expect(d6).toMatchObject({
      steps: 10240,
      kcal: 640,
      exMin: 35,
      rhr: 55,
      bb: 64,
      sleepMin: 420,
      sleep: { deep: 80, core: 240, rem: 100, awake: 15, asleep: 0 },
      by: 'garmin',
    });
    expect(d6.stress).toBeUndefined();
    expect(first.days['2026-12-05']).toMatchObject({ stress: 31, hrv: 44 });
    expect(first.counts).toEqual({ weights: 2, sessions: 0, activities: 3 });
    expect(first.weights).toEqual([
      expect.objectContaining({ date: '2026-12-05', weight: 80.6, source: 'garmin' }),
      expect.objectContaining({ date: '2026-12-06', weight: 80.3, bodyFatPct: 15.2 }),
    ]);
    const again = applyHealthImport(
      { ...empty, days: first.days, weights: first.weights, activities: first.activities },
      data,
      NOW,
      'garmin',
    );
    expect(again.changes).toBe(0);
  });

  it('Garmin passe avant Health Connect ; Health Connect ne fait que combler', () => {
    const at = '2026-12-06T08:00:00.000Z';
    const days: HealthDays = {
      '2026-12-06': { steps: 9000, rhr: 57, sleepMin: 400, by: 'hc', at },
    };
    const g = applyHealthImport({ ...empty, days }, all().data, NOW, 'garmin');
    expect(g.days['2026-12-06']).toMatchObject({ steps: 10240, rhr: 55, by: 'garmin' });
    const hc = applyHealthImport(
      { ...empty, days: g.days },
      {
        ...all().data,
        steps: [{ day: '2026-12-06', value: 1 }],
        restingHr: [],
        nights: [],
        bodyBattery: [],
        stress: [{ day: '2026-12-06', value: 44 }],
        workouts: [],
        weight: [],
        bodyFat: [],
        hrv: [],
        kcal: [],
        exerciseMin: [],
        sessions: [],
      },
      NOW,
      'hc',
    );
    // Stress absent chez Garmin ce jour-là : comblé ; pas de Garmin gardés.
    expect(hc.days['2026-12-06']).toMatchObject({ steps: 10240, stress: 44, by: 'garmin' });
  });

  it('pesée manuelle jamais écrasée ; jour écarté jamais recréé', () => {
    const r = applyHealthImport(
      {
        ...empty,
        weights: [{ date: '2026-12-06', weight: 79, updatedAt: '2026-12-06T07:00:00Z' }] as never,
        dismissed: ['2026-12-05'],
      },
      all().data,
      NOW,
      'garmin',
    );
    expect(r.weights).toEqual([
      { date: '2026-12-06', weight: 79, updatedAt: '2026-12-06T07:00:00Z' },
    ]);
  });
});

describe('Récupération : Body Battery et stress', () => {
  const at = NOW.toISOString();
  const days: HealthDays = {};
  for (let i = 0; i < 14; i++) {
    const d = new Date(NOW);
    d.setDate(d.getDate() - i);
    days[localMinute(d).slice(0, 10)] = { bb: i < 7 ? 70 : 65, stress: i < 7 ? 30 : 33, at };
  }

  it('tendance, mini-barres, libellé « /100 »', () => {
    const bb = vitalTrend(days, 'bb', NOW);
    expect(bb).toEqual({ avg: 70, delta: 5, n: 7 });
    expect(vitalLabel(bb, '/100')).toBe('70/100 · +5 vs semaine d’avant');
    expect(vitalLabel(vitalTrend(days, 'stress', NOW), '/100')).toBe(
      '30/100 · −3 vs semaine d’avant',
    );
    expect(vitalLabel({ avg: 50, delta: 0.2, n: 3 }, '/100')).toBe(
      '50/100 · stable vs semaine d’avant',
    );
    expect(vitalLabel({ avg: 50, delta: null, n: 3 }, '/100')).toBe('50/100');
    expect(vitalBars(days, 'stress', NOW)).toHaveLength(14);
    expect(vitalBars({ '2026-12-07': { bb: 140, at } }, 'bb', NOW).at(-1)).toBeNull();
  });

  it('hasHealthDays avec seulement Body Battery', () => {
    expect(hasHealthDays({ '2026-12-07': { bb: 50, at } }, NOW)).toBe(true);
    expect(hasHealthDays({ '2026-12-07': { bb: 500, at } }, NOW)).toBe(false);
  });
});
