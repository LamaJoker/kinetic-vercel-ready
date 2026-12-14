/**
 * Jour et semaine LOCAUX des séances. Les horodatages sont enregistrés en UTC
 * (toISOString) : les découper avec `slice(0, 10)` ou des getters UTC rangeait une
 * séance faite entre minuit et 1–2 h (heure de Paris) la veille, et une séance du
 * lundi 0 h 30 dans la semaine précédente. Vérifié dans plusieurs fuseaux.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildWeeklyReview,
  isoLocalDay,
  suggestProgression,
  toIsoWeek,
  type AnalyticsSet,
} from '@kinetic/core';

const savedTz = process.env.TZ;
afterEach(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

describe('isoLocalDay', () => {
  it('jour local de l’instant, pas le jour UTC', () => {
    process.env.TZ = 'Europe/Paris';
    // Lundi 14 déc. 2026, 0 h 30 à Paris = dimanche 13, 23 h 30 UTC.
    expect(isoLocalDay('2026-12-13T23:30:00.000Z')).toBe('2026-12-14');
    process.env.TZ = 'America/New_York';
    // 2 h UTC le 14 = 21 h le 13 à New York.
    expect(isoLocalDay('2026-12-14T02:00:00.000Z')).toBe('2026-12-13');
    process.env.TZ = 'UTC';
    expect(isoLocalDay('2026-12-13T23:30:00.000Z')).toBe('2026-12-13');
  });

  it('un jour seul reste tel quel ; illisible → chaîne vide', () => {
    process.env.TZ = 'America/Los_Angeles';
    expect(isoLocalDay('2026-01-05')).toBe('2026-01-05');
    expect(isoLocalDay('hier')).toBe('');
    expect(isoLocalDay('')).toBe('');
  });
});

describe('toIsoWeek — semaine locale', () => {
  it('lundi 0 h 30 à Paris compte dans SA semaine', () => {
    process.env.TZ = 'Europe/Paris';
    expect(toIsoWeek('2026-12-13T23:30:00.000Z')).toBe('2026-W51'); // lundi 14 local
    expect(toIsoWeek('2026-12-13T22:30:00.000Z')).toBe('2026-W50'); // dimanche 23 h 30 (UTC+1)
  });

  it('dimanche soir à New York reste dans la semaine du dimanche', () => {
    process.env.TZ = 'America/New_York';
    // Lundi 14, 2 h UTC = dimanche 13, 21 h à New York.
    expect(toIsoWeek('2026-12-14T02:00:00.000Z')).toBe('2026-W50');
  });

  it('jours seuls et changement d’année : identiques dans tous les fuseaux', () => {
    for (const zone of ['Europe/Paris', 'America/Los_Angeles', 'Asia/Tokyo', 'UTC']) {
      process.env.TZ = zone;
      expect(toIsoWeek('2026-12-31')).toBe('2026-W53');
      expect(toIsoWeek('2027-01-04')).toBe('2027-W01');
      expect(toIsoWeek('2024-12-30')).toBe('2025-W01');
      expect(toIsoWeek('2021-01-03')).toBe('2020-W53');
    }
  });
});

describe('buildWeeklyReview — jours d’entraînement locaux', () => {
  it('deux séances le même jour local, de part et d’autre de minuit UTC, font 1 jour', () => {
    process.env.TZ = 'Asia/Tokyo'; // UTC+9 : 8 h et 10 h locales = 23 h et 1 h UTC
    const set = (performedAt: string, sessionId: string): AnalyticsSet => ({
      sessionId,
      exerciseId: 'squat',
      muscles: ['quads'],
      reps: 5,
      weightKg: 100,
      rpe: 8,
      performedAt,
    });
    const review = buildWeeklyReview(
      [set('2026-12-14T23:00:00.000Z', 'a'), set('2026-12-15T01:00:00.000Z', 'b')],
      '2026-12-15T03:00:00.000Z',
    );
    expect(review.sessions).toBe(2);
    expect(review.trainingDays).toBe(1);
  });
});

describe('suggestProgression — séance de référence au jour local', () => {
  it('une séance à 0 h 30 n’est pas mêlée à celle de la veille au soir', () => {
    process.env.TZ = 'Europe/Paris';
    const s = (at: string, weightKg: number, rpe: number) => ({
      at,
      weightKg,
      reps: 8,
      rpe,
    });
    const r = suggestProgression({
      exerciseId: 'curl',
      targetReps: 8,
      targetRpe: 8,
      incrementKg: 2,
      history: [
        s('2026-11-01T20:00:00.000Z', 30, 8), // dimanche 1er nov., 21 h
        s('2026-11-01T23:30:00.000Z', 14, 6), // lundi 2 nov., 0 h 30 : autre séance
      ],
    });
    // Référence = la dernière séance (14 kg, facile) ; avant, le découpage UTC
    // reprenait le 30 kg de la veille comme « meilleure série de la séance ».
    expect(r.strategy).toBe('increase_weight');
    expect(r.suggestedWeight).toBeLessThan(25);
  });
});
