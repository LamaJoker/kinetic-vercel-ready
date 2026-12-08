/**
 * Apple Santé via Raccourcis : lecture et validation du lien de retour, sommeil, pesées,
 * séances, application idempotente d'un import (health-import.domain.ts).
 * Toutes les dates sont LOCALES (le résultat ne dépend pas du fuseau de la machine).
 */
import { describe, it, expect } from 'vitest';
import {
  HEALTH_CANCEL_PREFIX,
  HEALTH_ERROR_PREFIX,
  HEALTH_LAUNCH_TTL_MS,
  HEALTH_LIMITS,
  HEALTH_LINK_PREFIX,
  HEALTH_NO_DATA_MESSAGE,
  HEALTH_WEIGHT_OK_PREFIX,
  HEALTH_PAYLOAD_KEYS,
  HEALTH_SHORTCUT_ICLOUD_URL,
  HEALTH_SHORTCUT_NAME,
  HEALTH_WEIGHT_SHORTCUT_ICLOUD_URL,
  HEALTH_WEIGHT_SHORTCUT_NAME,
  applyHealthImport,
  buildWeightRequest,
  icloudShortcutLink,
  weightSendNeeded,
  buildImportRequest,
  buildSleepNights,
  healthLinkNonce,
  launchTokenValid,
  localMinute,
  matchSessionMetrics,
  parseHealthNumber,
  parseHealthPayload,
  planWeightImport,
  shortcutRunUrl,
  sleepStageOf,
  vitalTrend,
  workoutTypeOf,
  type HealthPayload,
  type HealthWeightEntry,
} from '@kinetic/core';

const NOW = new Date(2026, 11, 7, 20, 0); // 7 déc. 2026, 20 h (heure locale)

/** Lien de retour tel que le raccourci l'ouvre (« Encoder l'URL »). */
const link = (lines: string[]): string =>
  `${HEALTH_LINK_PREFIX}d=${encodeURIComponent(lines.join('\n'))}`;
const parse = (lines: string[]) => parseHealthPayload(link(['v=1', ...lines]), NOW);
function data(lines: string[]): HealthPayload & { rejected: number } {
  const r = parse(lines);
  if (!r.ok) throw new Error(r.message);
  return { ...r.data, rejected: r.rejected };
}

describe('parseHealthNumber', () => {
  it('lit les nombres français et anglais', () => {
    expect(parseHealthNumber('8532', 'int')).toBe(8532);
    expect(parseHealthNumber('8 532', 'int')).toBe(8532);
    expect(parseHealthNumber('8\u202f532', 'int')).toBe(8532);
    expect(parseHealthNumber('8\u00a0532', 'int')).toBe(8532);
    expect(parseHealthNumber('8,532', 'int')).toBe(8532);
    expect(parseHealthNumber('8.532', 'int')).toBe(8532);
    expect(parseHealthNumber('12,345,678', 'int')).toBe(12345678);
    expect(parseHealthNumber('72,4', 'dec')).toBe(72.4);
    expect(parseHealthNumber('72.4 kg', 'dec')).toBe(72.4);
    expect(parseHealthNumber('58 bpm', 'dec')).toBe(58);
    expect(parseHealthNumber('15,2 %', 'dec')).toBe(15.2);
    expect(parseHealthNumber('312.6', 'int')).toBe(313);
  });

  it('refuse le reste', () => {
    for (const bad of [
      '',
      ' ',
      '-5',
      '1,2,3',
      '1.234,5',
      'NaN',
      'Infinity',
      'abc',
      '1e9',
      '.',
      ',',
    ])
      expect(parseHealthNumber(bad, 'dec'), bad).toBeNull();
    expect(parseHealthNumber(undefined, 'int')).toBeNull();
    expect(parseHealthNumber(42 as unknown, 'int')).toBeNull();
    expect(parseHealthNumber('1'.repeat(41), 'int')).toBeNull();
    expect(parseHealthNumber('72<b>', 'dec')).toBeNull();
  });
});

describe('sleepStageOf / workoutTypeOf : listes fermées', () => {
  it('phases en français, en anglais et en code HealthKit', () => {
    expect(sleepStageOf('Au lit')).toBe('inBed');
    expect(sleepStageOf('In Bed')).toBe('inBed');
    expect(sleepStageOf('Éveillé')).toBe('awake');
    expect(sleepStageOf('Awake')).toBe('awake');
    expect(sleepStageOf('Sommeil paradoxal')).toBe('rem');
    expect(sleepStageOf('REM')).toBe('rem');
    expect(sleepStageOf('Sommeil profond')).toBe('deep');
    expect(sleepStageOf('Deep')).toBe('deep');
    expect(sleepStageOf('Sommeil essentiel')).toBe('core');
    expect(sleepStageOf('Sommeil léger')).toBe('core');
    expect(sleepStageOf('Core')).toBe('core');
    expect(sleepStageOf('Endormi')).toBe('asleep');
    expect(sleepStageOf('Asleep')).toBe('asleep');
    expect(sleepStageOf('Sommeil')).toBe('asleep');
    expect(sleepStageOf('4')).toBe('deep');
    expect(sleepStageOf('0')).toBe('inBed');
    expect(sleepStageOf('Qualité')).toBeNull();
    expect(sleepStageOf('<script>')).toBeNull();
    expect(sleepStageOf(undefined)).toBeNull();
  });

  it('types d’activité', () => {
    expect(workoutTypeOf('Musculation traditionnelle')).toBe('muscu');
    expect(workoutTypeOf('Traditional Strength Training')).toBe('muscu');
    expect(workoutTypeOf('Marche')).toBe('marche');
    expect(workoutTypeOf('Outdoor Walk')).toBe('marche');
    expect(workoutTypeOf('Course à pied')).toBe('course');
    expect(workoutTypeOf('Running')).toBe('course');
    expect(workoutTypeOf('Vélo')).toBe('velo');
    expect(workoutTypeOf('Natation en piscine')).toBe('natation');
    expect(workoutTypeOf('HIIT')).toBe('hiit');
    expect(workoutTypeOf('Yoga')).toBe('yoga');
    expect(workoutTypeOf('<img src=x onerror=alert(1)>')).toBe('autre');
  });
});

describe('parseHealthPayload : forme du lien', () => {
  it('refuse un autre préfixe, un lien sans d, illisible ou trop long', () => {
    expect(parseHealthPayload('com.lamajoker.kinetic://open/sante-x?d=v%3D1', NOW)).toMatchObject({
      ok: false,
      reason: 'format',
    });
    expect(parseHealthPayload('https://evil.example/open/sante?d=v%3D1', NOW)).toMatchObject({
      ok: false,
    });
    expect(parseHealthPayload(`${HEALTH_LINK_PREFIX}d=%E0%A4%A`, NOW)).toMatchObject({
      reason: 'format',
    });
    expect(parseHealthPayload(42, NOW)).toMatchObject({ reason: 'format' });
    const long = link(['v=1', `pas=${'2026-12-01_1;'.repeat(5000)}`]);
    expect(long.length).toBeGreaterThan(HEALTH_LIMITS.maxUrlLength);
    expect(parseHealthPayload(long, NOW)).toEqual({
      ok: false,
      reason: 'size',
      message: 'Données trop longues.',
    });
    const lines = Array.from({ length: 61 }, (_, i) => `x${i}=1`);
    expect(parseHealthPayload(link(['v=1', ...lines]), NOW)).toMatchObject({ reason: 'format' });
  });

  it('version absente ou inconnue : message de mise à jour', () => {
    expect(parseHealthPayload(link(['pas=2026-12-07_9000']), NOW)).toEqual({
      ok: false,
      reason: 'version',
      message: 'Ton raccourci «\u00a0Kinetic Santé\u00a0» est trop ancien : reprends le guide.',
    });
    expect(parseHealthPayload(link(['v=2']), NOW)).toMatchObject({ reason: 'version' });
  });

  it('version : un entier exact (ni « 1.4 », ni « 1kg », ni « 1,0 »)', () => {
    for (const v of ['1.4', '1kg', '1,0', '1 2', '-1', '']) {
      expect(parseHealthPayload(link([`v=${v}`]), NOW), v).toMatchObject({ reason: 'version' });
    }
    expect(parseHealthPayload(link(['v= 1 ']), NOW)).toMatchObject({ ok: true });
  });

  it('rien reçu (Raccourcis sans accès à Santé) : message dédié, pas « mets à jour »', () => {
    const noData = { ok: false, reason: 'empty', message: HEALTH_NO_DATA_MESSAGE };
    expect(parseHealthPayload(`${HEALTH_LINK_PREFIX}x=1`, NOW)).toEqual(noData);
    expect(parseHealthPayload(`${HEALTH_LINK_PREFIX}n=abc&d=`, NOW)).toEqual(noData);
    expect(parseHealthPayload(`${HEALTH_LINK_PREFIX}result=%0A%20`, NOW)).toEqual(noData);
    // Chemin valable d'iOS 15 à iOS 18+ (« Réglages › Santé » n'existe plus en iOS 18).
    expect(HEALTH_NO_DATA_MESSAGE).toContain('app Santé › ta photo › Apps › Raccourcis');
    expect(HEALTH_NO_DATA_MESSAGE).not.toMatch(/Réglages › Santé/);
    // Version seule : lien valide, mais aucune valeur reçue (l'app affiche le même message).
    expect(parse([])).toMatchObject({ ok: true, received: 0, rejected: 0 });
    expect(parse(['pas=2026-12-07_9000;2026-12-07_x'])).toMatchObject({ received: 1, rejected: 1 });
  });

  it('retour x-success : `result` (ajouté par Raccourcis après `?n=`) lu comme `d`', () => {
    const text = encodeURIComponent('v=1\npas=2026-12-07_9000');
    for (const url of [
      `${HEALTH_LINK_PREFIX}n=abc&result=${text}`,
      `${HEALTH_LINK_PREFIX}n=abc?result=${text}`,
      `${HEALTH_LINK_PREFIX}result=${text}&n=abc`,
    ]) {
      expect(parseHealthPayload(url, NOW), url).toMatchObject({
        ok: true,
        data: { steps: [{ day: '2026-12-07', value: 9000 }] },
      });
    }
    // `d` et `result` : le premier présent des deux noms, `d` d'abord.
    expect(parseHealthPayload(`${HEALTH_LINK_PREFIX}result=x&d=${text}`, NOW)).toMatchObject({
      ok: true,
    });
  });

  it('clé en double : la première l’emporte ; clés inconnues et __proto__ ignorées', () => {
    const r = parse([
      'pas=2026-12-07_9000',
      'pas=2026-12-07_1',
      '__proto__=polluted',
      'constructor=x',
      'r=1',
    ]);
    expect(r).toMatchObject({ ok: true, raccourci: 1 });
    expect(r.ok && r.data.steps).toEqual([{ day: '2026-12-07', value: 9000 }]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('accepte « + » pour une espace et ignore le fragment', () => {
    const url = `${HEALTH_LINK_PREFIX}d=${encodeURIComponent('v=1\npas=2026-12-07_8').replace(/%20/g, '+')}+532#x`;
    expect(parseHealthPayload(url, NOW)).toMatchObject({
      ok: true,
      data: { steps: [{ day: '2026-12-07', value: 8532 }] },
    });
  });

  it('charge vide : ok, rien à importer', () => {
    expect(parse([])).toMatchObject({ ok: true, received: 0, rejected: 0, raccourci: null });
  });
});

describe('parseHealthPayload : dates', () => {
  it('jours réels de now − 35 j à aujourd’hui : demain refusé (comme la saisie)', () => {
    const d = data([
      'pas=2026-12-07_100;2026-11-02_1;2026-11-03_2;2026-02-31_3;2026-12-08_4;2026-12-09_5;07/12/2026_6;2026-12-07T25:00_7',
    ]);
    expect(d.steps.map((s) => s.day)).toEqual(['2026-12-07', '2026-11-03']);
    expect(d.rejected).toBe(6);
    // Pesée de demain refusée, même à 00:05 (horloge de la balance en avance).
    const w = data(['poids=2026-12-08T00:05_80;2026-12-07T23:59_79', 'mg=2026-12-08_15']);
    expect(w.weight).toEqual([{ at: '2026-12-07T23:59', value: 79 }]);
    expect(w.rejected).toBe(2);
  });

  it('formats de date : « T » ou espace, secondes et décalage ISO 8601 tolérés', () => {
    const d = data([
      'fcr=2026-12-07 07:00_58;2026-12-06T07:00:59_57;2026-12-05T07:00:00.000_56;2026-12-04T07:00:61_1',
    ]);
    expect(d.restingHr).toEqual([
      { at: '2026-12-07T07:00', value: 58 },
      { at: '2026-12-06T07:00', value: 57 },
      { at: '2026-12-05T07:00', value: 56 },
    ]);
    expect(d.rejected).toBe(1);
    // Avec décalage : ramené à l'heure locale de l'appareil.
    const z = data([
      'fcr=2026-12-07T06:00:00Z_58;2026-12-06T07:00:00+01:00_57;2026-12-05T07:00-0500_56',
    ]);
    expect(z.restingHr.map((v) => v.at)).toEqual([
      localMinute(new Date(Date.UTC(2026, 11, 7, 6, 0))),
      localMinute(new Date(Date.UTC(2026, 11, 6, 6, 0))),
      localMinute(new Date(Date.UTC(2026, 11, 5, 12, 0))),
    ]);
    expect(data(['fcr=2026-12-07T06:00+15:00_58']).rejected).toBe(1);
  });

  it('heure obligatoire pour le sommeil et les séances', () => {
    const d = data(['som=2026-12-07_2026-12-07T06:00_Profond', 'seance=2026-12-07_300_120']);
    expect(d.sleep).toEqual([]);
    expect(d.sessions).toEqual([]);
    expect(d.rejected).toBe(2);
  });
});

describe('parseHealthPayload : bornes de chaque champ', () => {
  const cases: Array<[string, string, string, keyof HealthPayload]> = [
    ['pas', '0', '100000', 'steps'],
    ['kcal', '0', '10000', 'kcal'],
    ['ex', '0', '1440', 'exerciseMin'],
  ];
  for (const [key, min, max, field] of cases) {
    it(`${key} : ${min}–${max}`, () => {
      const d = data([
        `${key}=2026-12-01_${min};2026-12-02_${max};2026-12-03_${Number(max) + 1};2026-12-04_-1`,
      ]);
      expect((d[field] as Array<{ value: number }>).map((v) => v.value)).toEqual([
        Number(min),
        Number(max),
      ]);
      expect(d.rejected).toBe(2);
    });
  }

  it('FC repos 25–150, VFC 5–300', () => {
    const d = data([
      'fcr=2026-12-01T07:00_25;2026-12-02T07:00_150;2026-12-03T07:00_24;2026-12-04T07:00_151',
      'vfc=2026-12-01T07:00_5;2026-12-02T07:00_300;2026-12-03_4;2026-12-04_301',
    ]);
    expect(d.restingHr.map((v) => v.value)).toEqual([25, 150]);
    expect(d.hrv.map((v) => v.value)).toEqual([5, 300]);
    expect(d.rejected).toBe(4);
  });

  it('poids : mêmes bornes que la saisie (30–300 kg), au dixième', () => {
    const d = data([
      'poids=2026-12-01T08:00_30;2026-12-02T08:00_300;2026-12-03_29,9;2026-12-04_300,1;2026-12-05_72,46 kg',
    ]);
    expect(d.weight).toEqual([
      { at: '2026-12-01T08:00', value: 30 },
      { at: '2026-12-02T08:00', value: 300 },
      { at: '2026-12-05T12:00', value: 72.5 },
    ]);
    expect(d.rejected).toBe(2);
  });

  it('masse grasse : 0,152 → 15,2 % ; bornes 3–60 %', () => {
    const d = data([
      'mg=2026-12-01T08:00_0,152;2026-12-02T08:00_15,2;2026-12-03_2;2026-12-04_61;2026-12-05_0,9',
    ]);
    expect(d.bodyFat.map((v) => v.value)).toEqual([15.2, 15.2]);
    expect(d.rejected).toBe(3);
  });

  it('phases de sommeil : 1–960 min, fin après le début', () => {
    const d = data([
      'som=2026-12-07T01:00_2026-12-07T01:01_Profond;2026-12-06T22:00_2026-12-07T14:00_Au lit;2026-12-07T02:00_2026-12-07T02:00_REM;2026-12-06T20:00_2026-12-07T12:01_Au lit;2026-12-07T03:00_2026-12-07T04:00_Qualité',
    ]);
    expect(d.sleep).toEqual([
      { start: '2026-12-07T01:00', end: '2026-12-07T01:01', stage: 'deep' },
      { start: '2026-12-06T22:00', end: '2026-12-07T14:00', stage: 'inBed' },
    ]);
    expect(d.rejected).toBe(3);
  });

  it('kcal : « 1,234 » (anglais) = 1 234, jamais 1 kcal ; moins d’une kcal de séance = inconnue', () => {
    expect(data(['kcal=2026-12-07_1,234']).kcal).toEqual([{ day: '2026-12-07', value: 1234 }]);
    expect(data(['seance=2026-12-07T18:30_1,234_128']).sessions).toEqual([
      { start: '2026-12-07T18:30', kcal: 1234, hrAvg: 128 },
    ]);
    expect(data(['seance=2026-12-07T18:30_0,4_128']).sessions).toEqual([
      { start: '2026-12-07T18:30', kcal: null, hrAvg: 128 },
    ]);
  });

  it('séance : kcal 0–3000, FC 30–230, 0 ou vide = inconnu', () => {
    const d = data([
      'seance=2026-12-07T18:30_312,4_128;2026-12-06T18:30__;2026-12-05T18:30_3001_120',
    ]);
    expect(data(['seance=2026-12-04T18:30_0_0'])).toMatchObject({ sessions: [], rejected: 0 });
    expect(d.sessions).toEqual([{ start: '2026-12-07T18:30', kcal: 312, hrAvg: 128 }]);
    expect(d.rejected).toBe(1);
    const d2 = data(['seance=2026-12-07T18:30__231;2026-12-06T18:30_200_']);
    expect(d2.sessions).toEqual([{ start: '2026-12-06T18:30', kcal: 200, hrAvg: null }]);
    expect(d2.rejected).toBe(1);
  });

  it('entraînements (réservé) : 1–600 min, kcal 0–3000, type en liste fermée', () => {
    const d = data([
      'ent=2026-12-07T07:00_2026-12-07T07:42_Marche_180;2026-12-06T07:00_2026-12-06T17:01_Course_100;2026-12-05T07:00_2026-12-05T08:00_<script>alert(1)</script>_',
    ]);
    expect(d.workouts).toEqual([
      { start: '2026-12-07T07:00', end: '2026-12-07T07:42', type: 'marche', kcal: 180 },
      { start: '2026-12-05T07:00', end: '2026-12-05T08:00', type: 'autre', kcal: null },
    ]);
    expect(d.rejected).toBe(1);
  });

  it('au-delà du nombre maximal d’éléments : ignorés et comptés', () => {
    const items = Array.from({ length: 5 }, (_, i) => `2026-12-0${i + 1}T18:00_100_120`).join(';');
    const d = data([`seance=${items}`]);
    expect(d.sessions).toHaveLength(3);
    expect(d.rejected).toBe(2);
  });

  it('injection : aucun texte libre ne sort du parseur', () => {
    const d = parse([
      'pas=2026-12-07_<img src=x onerror=alert(1)>;javascript:alert(1)_5;2026-12-07_8%00',
      'som=2026-12-07T01:00_2026-12-07T02:00_<b>Profond</b>',
      'poids=2026-12-07_javascript:72',
    ]);
    expect(d.ok).toBe(true);
    const json = JSON.stringify(d);
    expect(json).not.toMatch(/<|>|javascript|script|onerror|\\u0000/i);
    // Seules des dates validées, des nombres et des valeurs de listes fermées en sortent.
    const strings: string[] = [];
    JSON.parse(json, (_k, v: unknown) => {
      if (typeof v === 'string') strings.push(v);
      return v;
    });
    for (const s of strings)
      expect(s, s).toMatch(/^(\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?|deep|core|rem|awake|asleep|inBed)$/);
  });
});

describe('buildSleepNights', () => {
  it('nuit de la montre : phases et sommeil réel sans les éveils', () => {
    const n = buildSleepNights([
      { start: '2026-12-06T23:00', end: '2026-12-07T01:00', stage: 'core' },
      { start: '2026-12-07T01:00', end: '2026-12-07T02:00', stage: 'deep' },
      { start: '2026-12-07T02:00', end: '2026-12-07T02:20', stage: 'awake' },
      { start: '2026-12-07T02:20', end: '2026-12-07T03:20', stage: 'rem' },
      { start: '2026-12-06T22:45', end: '2026-12-07T07:00', stage: 'inBed' },
    ]);
    expect(n['2026-12-07']).toEqual({
      sleepMin: 240,
      stages: { deep: 60, core: 120, rem: 60, awake: 20, asleep: 0 },
    });
  });

  it('montre + iPhone qui se chevauchent : comptés une fois', () => {
    const n = buildSleepNights([
      { start: '2026-12-06T23:00', end: '2026-12-07T06:00', stage: 'core' },
      { start: '2026-12-06T23:30', end: '2026-12-07T06:30', stage: 'asleep' },
    ]);
    expect(n['2026-12-07']!.sleepMin).toBe(450);
  });

  it('sans montre (au lit seulement) : période au lit', () => {
    const n = buildSleepNights([
      { start: '2026-12-06T23:15', end: '2026-12-07T07:00', stage: 'inBed' },
    ]);
    expect(n['2026-12-07']!.sleepMin).toBe(465);
  });

  it('une sieste après 18 h compte pour le lendemain', () => {
    const n = buildSleepNights([
      { start: '2026-12-06T18:00', end: '2026-12-06T18:30', stage: 'asleep' },
      { start: '2026-12-06T13:00', end: '2026-12-06T13:30', stage: 'asleep' },
    ]);
    expect(Object.keys(n).sort()).toEqual(['2026-12-06', '2026-12-07']);
  });
});

describe('planWeightImport', () => {
  const manual = {
    date: '2026-12-05',
    weight: 80,
    bodyFatPct: null,
    note: 'matin',
    updatedAt: '2026-12-05T07:00:00Z',
  };
  const legacy = { date: '2026-12-04', weight: 81, bodyFatPct: null, note: null }; // ancienne, sans updatedAt

  it('dernière mesure du jour, masse grasse du même jour', () => {
    const p = planWeightImport(
      [],
      [
        { at: '2026-12-06T07:00', value: 79.8 },
        { at: '2026-12-06T21:00', value: 80.4 },
      ],
      [{ at: '2026-12-06T07:00', value: 15.2 }],
      [],
    );
    expect(p).toMatchObject({ added: 1, updated: 0 });
    expect(p.entries).toEqual([
      {
        date: '2026-12-06',
        weight: 80.4,
        bodyFatPct: 15.2,
        note: null,
        source: 'sante',
        healthAt: '2026-12-06T21:00',
      },
    ]);
    expect(p.entries[0]).not.toHaveProperty('updatedAt');
  });

  it('pesée manuelle (même ancienne sans updatedAt) jamais écrasée ; jour écarté ignoré', () => {
    const p = planWeightImport(
      [legacy, manual],
      [
        { at: '2026-12-04T08:00', value: 70 },
        { at: '2026-12-05T08:00', value: 70 },
        { at: '2026-12-03T08:00', value: 70 },
      ],
      [],
      ['2026-12-03'],
    );
    expect(p).toMatchObject({ added: 0, updated: 0 });
    expect(p.entries).toEqual([legacy, manual]);
  });

  it('même pesée Santé : rien ne change ; nouvelle valeur : mise à jour ; tri par date', () => {
    const first = planWeightImport<HealthWeightEntry>(
      [manual],
      [{ at: '2026-12-06T08:00', value: 79 }],
      [],
      [],
    );
    expect(first.entries.map((e) => e.date)).toEqual(['2026-12-05', '2026-12-06']);
    const again = planWeightImport<HealthWeightEntry>(
      first.entries,
      [{ at: '2026-12-06T08:00', value: 79 }],
      [],
      [],
    );
    expect(again).toMatchObject({ added: 0, updated: 0 });
    expect(again.entries).toEqual(first.entries);
    const newer = planWeightImport<HealthWeightEntry>(
      first.entries,
      [{ at: '2026-12-06T09:00', value: 78.6 }],
      [],
      [],
    );
    expect(newer).toMatchObject({ added: 0, updated: 1 });
    expect(newer.entries[1]).toMatchObject({ weight: 78.6, source: 'sante' });
    const earlier = planWeightImport(
      [{ date: '2026-12-09', weight: 70 }],
      [{ at: '2026-12-06T08:00', value: 79 }],
      [],
      [],
    );
    expect(earlier.entries.map((e) => e.date)).toEqual(['2026-12-06', '2026-12-09']);
  });
});

describe('séances : rattachement et demande', () => {
  const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();
  const s1 = { id: 's1', startedAt: at(7, 18, 30), endedAt: at(7, 19, 42) };
  const s2 = { id: 's2', startedAt: at(6, 18, 0), durationMin: 60 };

  it('concordance exacte (à 2 min près)', () => {
    expect(
      matchSessionMetrics([s1, s2], [{ start: '2026-12-07T18:31', kcal: 312, hrAvg: 128 }]),
    ).toEqual({ s1: { kcal: 312, hrAvg: 128 } });
  });

  it('chevauchement d’au moins 50 % de la séance', () => {
    expect(
      matchSessionMetrics([s2], [{ start: '2026-12-06T18:30', kcal: 200, hrAvg: null }]),
    ).toEqual({
      s2: { kcal: 200, hrAvg: null },
    });
    expect(
      matchSessionMetrics([s2], [{ start: '2026-12-06T18:31', kcal: 200, hrAvg: null }]),
    ).toEqual({});
  });

  it('aucune séance ; une séance n’est rattachée qu’une fois', () => {
    expect(matchSessionMetrics([], [{ start: '2026-12-07T18:30', kcal: 1, hrAvg: null }])).toEqual(
      {},
    );
    const r = matchSessionMetrics(
      [s1],
      [
        { start: '2026-12-07T18:40', kcal: 1, hrAvg: null },
        { start: '2026-12-07T18:30', kcal: 2, hrAvg: null },
      ],
    );
    // La ligne exacte (18:30) l'emporte sur la première lue (18:40).
    expect(r).toEqual({ s1: { kcal: 2, hrAvg: null } });
  });

  it('paires les plus proches d’abord : une ligne ne prend pas la séance d’une autre', () => {
    // s1 18:30–19:42 ; s1b 19:00–19:45. La ligne de 18:44, lue d'abord, est plus près de
    // s1 que de s1b ; mais la ligne de 18:31 est s1 : 18:44 va donc à s1b, dans tout ordre.
    const s1b = { id: 's1b', startedAt: at(7, 19, 0), endedAt: at(7, 19, 45) };
    const rows = [
      { start: '2026-12-07T18:44', kcal: 200, hrAvg: null },
      { start: '2026-12-07T18:31', kcal: 300, hrAvg: null },
    ];
    const expected = { s1: { kcal: 300, hrAvg: null }, s1b: { kcal: 200, hrAvg: null } };
    expect(matchSessionMetrics([s1, s1b], rows)).toEqual(expected);
    expect(matchSessionMetrics([s1b, s1], [...rows].reverse())).toEqual(expected);
  });

  it('aller-retour des dates : le début envoyé au raccourci, renvoyé tel quel, est rattaché', () => {
    const req = buildImportRequest([s1], null, NOW);
    const { debut } = req.seances[0]!;
    expect(debut).toBe('2026-12-07 18:30');
    const d = data([`seance=${debut}_312_128`]);
    expect(d.rejected).toBe(0);
    expect(matchSessionMetrics([s1], d.sessions)).toEqual({ s1: { kcal: 312, hrAvg: 128 } });
  });

  it('buildImportRequest : 3 fenêtres au plus, récentes, sans les séances déjà enrichies', () => {
    const sessions = [
      s1,
      s2,
      { id: 's3', startedAt: at(5, 18, 0), durationMin: 45 },
      { id: 's4', startedAt: at(5, 8, 0), durationMin: 50 },
      { id: 's5', startedAt: at(3, 18, 0), durationMin: 50 }, // plus de 3 jours
      { id: 's6', startedAt: at(7, 12, 0), durationMin: 5 }, // trop courte
      { id: 's7', startedAt: at(7, 6, 0) }, // durée inconnue
    ];
    const req = buildImportRequest(sessions, { s2: { kcal: 1, at: 'x' } }, NOW);
    expect(req).toEqual({
      v: 1,
      jours: 14,
      seances: [
        { debut: '2026-12-07 18:30', fin: '2026-12-07 19:42' },
        { debut: '2026-12-05 18:00', fin: '2026-12-05 18:45' },
        { debut: '2026-12-05 08:00', fin: '2026-12-05 08:50' },
      ],
    });
    expect(buildImportRequest([], null, NOW).seances).toEqual([]);
  });

  it('buildImportRequest : séance déplacée depuis sa mesure, redemandée sur son nouveau créneau', () => {
    const moved = { s1: { kcal: 312, start: at(7, 16, 0), at: 'x' } };
    expect(buildImportRequest([s1], moved, NOW).seances).toEqual([
      { debut: '2026-12-07 18:30', fin: '2026-12-07 19:42' },
    ]);
    // Même créneau, ou mesure d'avant ce champ (sans `start`) : déjà enrichie.
    const same = { s1: { kcal: 312, start: s1.startedAt, at: 'x' } };
    expect(buildImportRequest([s1], same, NOW).seances).toEqual([]);
    expect(buildImportRequest([s1], { s1: { kcal: 1, at: 'x' } }, NOW).seances).toEqual([]);
  });

  it('shortcutRunUrl : x-callback-url, nom et entrée encodés, retours avec le jeton', () => {
    const url = shortcutRunUrl(HEALTH_SHORTCUT_NAME, '{"v":1}', 'abc123');
    expect(url).toBe(
      'shortcuts://x-callback-url/run-shortcut?name=Kinetic%20Sant%C3%A9&input=text&text=%7B%22v%22%3A1%7D' +
        `&x-success=${encodeURIComponent(`${HEALTH_LINK_PREFIX}n=abc123`)}` +
        `&x-error=${encodeURIComponent(`${HEALTH_ERROR_PREFIX}n=abc123`)}` +
        `&x-cancel=${encodeURIComponent(`${HEALTH_CANCEL_PREFIX}n=abc123`)}`,
    );
    expect(buildImportRequest([], null, NOW, 'abc123')).toMatchObject({ n: 'abc123' });
    expect(buildImportRequest([], null, NOW)).not.toHaveProperty('n');
  });
});

describe('applyHealthImport', () => {
  const full = link([
    'v=1',
    'r=1',
    'pas=2026-12-06_6 240;2026-12-07_9 100',
    'kcal=2026-12-07_512,3',
    'ex=2026-12-07_34',
    'som=2026-12-06T23:00_2026-12-07T06:40_Sommeil essentiel',
    'fcr=2026-12-07T07:00_58',
    'vfc=2026-12-07T03:00_40;2026-12-07T05:00_50',
    'poids=2026-12-07T07:30_80,2',
    'mg=2026-12-07T07:30_0,152',
    'seance=2026-12-07T18:30_312_128',
  ]);
  const session = {
    id: 's1',
    startedAt: new Date(2026, 11, 7, 18, 30).toISOString(),
    endedAt: new Date(2026, 11, 7, 19, 40).toISOString(),
  };
  const empty = {
    days: null,
    weights: [],
    dismissed: null,
    metrics: null,
    activities: null,
    sessions: [session],
  };

  it('importe pas, sommeil, FC repos, VFC, pesées et séance', () => {
    const r = parseHealthPayload(full, NOW);
    if (!r.ok) throw new Error(r.message);
    const out = applyHealthImport(empty, r.data, NOW);
    expect(out.days['2026-12-07']).toEqual({
      steps: 9100,
      kcal: 512,
      exMin: 34,
      sleepMin: 460,
      sleep: { deep: 0, core: 460, rem: 0, awake: 0, asleep: 0 },
      rhr: 58,
      hrv: 45,
      // Coach transversal (lot 1) : la VFC garde sa source avec sa valeur (SDNN d'Apple Santé
      // jamais comparé au rMSSD d'une montre Garmin / Health Connect).
      hrvBy: 'sante:45',
      at: NOW.toISOString(),
    });
    expect(out.days['2026-12-06']).toMatchObject({ steps: 6240 });
    expect(out.weights).toEqual([
      expect.objectContaining({
        date: '2026-12-07',
        weight: 80.2,
        bodyFatPct: 15.2,
        source: 'sante',
      }),
    ]);
    // `start` : début de la séance mesurée (séance déplacée ensuite : mesure plus montrée).
    expect(out.metrics).toEqual({
      s1: { kcal: 312, hrAvg: 128, start: session.startedAt, at: NOW.toISOString() },
    });
    expect(out.changed).toEqual({ days: true, weights: true, metrics: true, activities: false });
    expect(out.changes).toBe(4);
    expect(out.counts).toEqual({ weights: 1, sessions: 1, activities: 0 });
    expect(out.dayCount).toBe(2);
  });

  it('jours comptés : seulement ceux qui ont des mesures du jour (pas les pesées seules)', () => {
    const weightsOnly = applyHealthImport(
      empty,
      data(['poids=2026-12-06T07:30_80,4;2026-12-07T07:30_80,2']),
      NOW,
    );
    expect(weightsOnly.counts.weights).toBe(2);
    expect(weightsOnly.dayCount).toBe(0);
    const activitiesOnly = applyHealthImport(
      empty,
      data(['ent=2026-12-06T07:00_2026-12-06T07:40_Marche_150']),
      NOW,
    );
    expect(activitiesOnly.counts.activities).toBe(1);
    expect(activitiesOnly.dayCount).toBe(0);
  });

  it('jour de la démo : remplacé par le vrai import, jamais mêlé', () => {
    const out = applyHealthImport(
      {
        ...empty,
        days: { '2026-12-07': { steps: 4200, sleepMin: 410, rhr: 57, at: 'a', demo: true } },
      },
      data(['pas=2026-12-07_9000']),
      NOW,
    );
    expect(out.days['2026-12-07']).toEqual({ steps: 9000, at: NOW.toISOString() });
  });

  it('deux fois la même charge : même état, aucun changement', () => {
    const r = parseHealthPayload(full, NOW);
    if (!r.ok) throw new Error(r.message);
    const once = applyHealthImport(empty, r.data, NOW);
    const later = new Date(NOW.getTime() + 3600_000);
    const twice = applyHealthImport(
      {
        ...empty,
        days: once.days,
        weights: once.weights,
        metrics: once.metrics,
        activities: once.activities,
      },
      r.data,
      later,
    );
    expect(twice.changes).toBe(0);
    expect(twice.changed).toEqual({
      days: false,
      weights: false,
      metrics: false,
      activities: false,
    });
    expect(twice.days).toEqual(once.days);
    expect(twice.weights).toEqual(once.weights);
    expect(twice.metrics).toEqual(once.metrics);
  });

  it('champ par champ : un import sans sommeil garde le sommeil déjà importé ; 63 jours gardés', () => {
    const prev = {
      '2026-12-01': { steps: 1, sleepMin: 400, at: 'a' },
      '2026-10-01': { steps: 2, at: 'b' },
    };
    const out = applyHealthImport(
      { ...empty, days: prev },
      { ...data([]), steps: [{ day: '2026-12-01', value: 5000 }] },
      NOW,
    );
    expect(out.days).toEqual({
      '2026-12-01': { steps: 5000, sleepMin: 400, at: NOW.toISOString() },
    });
  });

  it('activités : identifiant stable, 90 jours, plus récentes en tête', () => {
    const d = data([
      'ent=2026-12-06T07:00_2026-12-06T07:40_Marche_150;2026-12-07T07:00_2026-12-07T07:30_Course_',
    ]);
    const out = applyHealthImport(
      { ...empty, activities: [{ id: 'old', start: '2026-08-01T07:00', end: 'x', type: 'autre' }] },
      d,
      NOW,
    );
    expect(out.activities.map((a) => a.id)).toEqual([
      'sante:2026-12-07T07:00:course',
      'sante:2026-12-06T07:00:marche',
    ]);
    expect(out.activities[0]).not.toHaveProperty('kcal');
  });

  it('formes inattendues en stockage : ignorées sans erreur', () => {
    const out = applyHealthImport(
      { days: [], weights: null, dismissed: 'x', metrics: 'y', activities: {}, sessions: [] },
      data(['pas=2026-12-07_10']),
      NOW,
    );
    expect(out.days['2026-12-07']).toMatchObject({ steps: 10 });
    expect(out.metrics).toEqual({});
  });
});

describe('applyHealthImport : 63 jours gardés et source de la VFC', () => {
  const empty = {
    days: null,
    weights: null,
    dismissed: null,
    metrics: null,
    activities: null,
    sessions: [],
  };
  const payload = (patch: Partial<HealthPayload>): HealthPayload => ({ ...data([]), ...patch });

  it('garde 63 jours (référence de 4 semaines + marge pour les jours manquants)', () => {
    expect(HEALTH_LIMITS.keepDays).toBe(63);
    const out = applyHealthImport(
      {
        ...empty,
        days: {
          '2026-10-06': { rhr: 60, at: 'a' }, // J−62 : gardé
          '2026-10-04': { rhr: 61, at: 'b' }, // J−64 : retiré
        },
      },
      payload({ steps: [{ day: '2026-12-07', value: 10 }] }),
      NOW,
    );
    expect(Object.keys(out.days).sort()).toEqual(['2026-10-06', '2026-12-07']);
  });

  it('chaque source écrit sa VFC avec sa source ; une relecture identique ne change rien', () => {
    const hrv = [{ at: '2026-12-07T03:00', value: 52 }];
    const g = applyHealthImport(empty, payload({ hrv }), NOW, 'garmin');
    expect(g.days['2026-12-07']).toMatchObject({ hrv: 52, hrvBy: 'garmin:52', by: 'garmin' });
    const again = applyHealthImport({ ...empty, days: g.days }, payload({ hrv }), NOW, 'garmin');
    expect(again.changes).toBe(0);
  });

  it('une source plus prioritaire sans VFC garde la VFC d’avant avec SA source', () => {
    const sante = applyHealthImport(
      empty,
      payload({ hrv: [{ at: '2026-12-07T08:00', value: 38 }] }),
      NOW,
    );
    const g = applyHealthImport(
      { ...empty, days: sante.days },
      payload({ steps: [{ day: '2026-12-07', value: 8000 }] }),
      NOW,
      'garmin',
    );
    expect(g.days['2026-12-07']).toMatchObject({ hrv: 38, hrvBy: 'sante:38', by: 'garmin' });
  });

  it('une source moins prioritaire comble une VFC absente avec sa source', () => {
    const days = { '2026-12-07': { steps: 8000, by: 'garmin', at: 'a' } };
    const hc = applyHealthImport(
      { ...empty, days },
      payload({ hrv: [{ at: '2026-12-07T03:00', value: 47 }] }),
      NOW,
      'hc',
    );
    expect(hc.days['2026-12-07']).toMatchObject({ hrv: 47, hrvBy: 'hc:47', by: 'garmin' });
    // …mais ne remplace pas la VFC d'une source plus prioritaire.
    const g = { '2026-12-07': { hrv: 55, hrvBy: 'garmin:55', by: 'garmin', at: 'a' } };
    const hc2 = applyHealthImport(
      { ...empty, days: g },
      payload({ hrv: [{ at: '2026-12-07T03:00', value: 47 }] }),
      NOW,
      'hc',
    );
    expect(hc2.days['2026-12-07']).toMatchObject({ hrv: 55, hrvBy: 'garmin:55' });
  });

  it('jour d’avant sans source de VFC : sa source (by, sinon Santé) est fixée avant la fusion', () => {
    const days = {
      '2026-12-07': { hrv: 49, by: 'hc', at: 'a' },
      '2026-12-06': { hrv: 36, at: 'b' },
      // Source qui ne va pas avec la valeur (VFC réécrite par une version d'avant) : by.
      '2026-12-05': { hrv: 40, hrvBy: 'garmin:41', by: 'hc', at: 'c' },
    };
    const steps = ['2026-12-07', '2026-12-06', '2026-12-05'].map((day) => ({ day, value: 100 }));
    const g = applyHealthImport({ ...empty, days }, payload({ steps }), NOW, 'garmin');
    expect(g.days['2026-12-07']).toMatchObject({ hrv: 49, hrvBy: 'hc:49', by: 'garmin' });
    expect(g.days['2026-12-06']).toMatchObject({ hrv: 36, hrvBy: 'sante:36', by: 'garmin' });
    expect(g.days['2026-12-05']).toMatchObject({ hrv: 40, hrvBy: 'hc:40', by: 'garmin' });
    // VFC illisible (données synchronisées) : aucune source inventée.
    const bad = applyHealthImport(
      { ...empty, days: { '2026-12-07': { hrv: Number.NaN, at: 'a' } } },
      payload({ steps: [{ day: '2026-12-07', value: 1 }] }),
      NOW,
      'garmin',
    );
    expect(bad.days['2026-12-07']).not.toHaveProperty('hrvBy');
  });
});

describe('vitalTrend', () => {
  const days: Record<string, { rhr?: number }> = {};
  for (let i = 0; i < 14; i++) {
    const d = new Date(2026, 11, 7 - i);
    days[localMinute(d).slice(0, 10)] = { rhr: i < 7 ? 60 : 57 };
  }

  it('moyenne sur 7 jours et écart avec les 7 jours d’avant', () => {
    expect(vitalTrend(days, 'rhr', NOW)).toEqual({ avg: 60, delta: 3, n: 7 });
  });

  it('moins de 3 valeurs : null ; semaine d’avant trop courte : pas d’écart', () => {
    expect(
      vitalTrend({ '2026-12-07': { rhr: 60 }, '2026-12-06': { rhr: 61 } }, 'rhr', NOW),
    ).toBeNull();
    expect(
      vitalTrend(
        { '2026-12-07': { rhr: 60 }, '2026-12-06': { rhr: 61 }, '2026-12-05': { rhr: 62 } },
        'rhr',
        NOW,
      ),
    ).toEqual({ avg: 61, delta: null, n: 3 });
    expect(vitalTrend(null, 'rhr', NOW)).toBeNull();
  });
});

describe('format', () => {
  it('clés du texte de retour', () => {
    expect([...HEALTH_PAYLOAD_KEYS]).toEqual([
      'v',
      'r',
      'pas',
      'kcal',
      'ex',
      'som',
      'fcr',
      'vfc',
      'poids',
      'mg',
      'seance',
      'ent',
    ]);
  });
});

describe('jeton de lancement (lien ouvert par une autre app refusé)', () => {
  const N = 'a'.repeat(32);
  it('healthLinkNonce : seulement sur les liens de retour, 16 à 64 caractères alphanumériques', () => {
    expect(healthLinkNonce(`${HEALTH_LINK_PREFIX}n=${N}&result=x`)).toBe(N);
    expect(healthLinkNonce(`${HEALTH_LINK_PREFIX}d=x&n=${N}`)).toBe(N);
    expect(healthLinkNonce(`${HEALTH_ERROR_PREFIX}n=${N}&errorMessage=x`)).toBe(N);
    expect(healthLinkNonce(`${HEALTH_CANCEL_PREFIX}n=${N}`)).toBe(N);
    expect(healthLinkNonce(`${HEALTH_WEIGHT_OK_PREFIX}n=${N}`)).toBe(N);
    expect(healthLinkNonce(`${HEALTH_LINK_PREFIX}d=x`)).toBeNull();
    expect(healthLinkNonce(`${HEALTH_LINK_PREFIX}n=short`)).toBeNull();
    expect(healthLinkNonce(`${HEALTH_LINK_PREFIX}n=${'<'.repeat(20)}`)).toBeNull();
    expect(healthLinkNonce(`https://evil.example/?n=${N}`)).toBeNull();
    expect(healthLinkNonce(`${HEALTH_LINK_PREFIX}n=${N}&d=${'x'.repeat(48_000)}`)).toBeNull();
    expect(healthLinkNonce(42)).toBeNull();
  });

  it('launchTokenValid : même jeton, lancement de moins de 15 min', () => {
    const pending = { n: N, at: NOW.toISOString() };
    const later = (ms: number) => new Date(NOW.getTime() + ms);
    expect(launchTokenValid(N, pending, later(60_000))).toBe(true);
    expect(launchTokenValid(N, pending, later(HEALTH_LAUNCH_TTL_MS))).toBe(true);
    expect(launchTokenValid(N, pending, later(HEALTH_LAUNCH_TTL_MS + 1))).toBe(false);
    expect(launchTokenValid(N, pending, later(-120_000))).toBe(false); // horloge reculée
    expect(launchTokenValid('b'.repeat(32), pending, NOW)).toBe(false);
    expect(launchTokenValid(null, pending, NOW)).toBe(false);
    expect(launchTokenValid(N, null, NOW)).toBe(false);
    expect(launchTokenValid(N, { n: N, at: 'pas une date' }, NOW)).toBe(false);
  });
});

describe('Kinetic → Santé : envoi d’une pesée (« Kinetic Pesée »)', () => {
  const N = 'a'.repeat(32);

  it('JSON du raccourci : maintenant pour aujourd’hui, midi pour un jour passé', () => {
    expect(buildWeightRequest(72.4, 15.2, '2026-12-07', NOW, N)).toEqual({
      v: 1,
      kg: 72.4,
      mg: 15.2,
      date: '2026-12-07 20:00',
      n: N,
    });
    expect(buildWeightRequest(80, null, '2026-12-01', NOW, N)).toEqual({
      v: 1,
      kg: 80,
      date: '2026-12-01 12:00',
      n: N,
    });
    // JSON lisible par « Obtenir le dictionnaire » : nombres, point décimal.
    expect(JSON.stringify(buildWeightRequest(72.4, 15.2, '2026-12-07', NOW, N))).toBe(
      `{"v":1,"kg":72.4,"mg":15.2,"date":"2026-12-07 20:00","n":"${N}"}`,
    );
  });

  it('rien d’envoyé pour une valeur ou un jour non valables', () => {
    for (const kg of [0, -5, 15, 500, Number.NaN, Infinity, '72', null])
      expect(buildWeightRequest(kg, null, '2026-12-07', NOW, N), String(kg)).toBeNull();
    for (const day of [
      '2026-12-08',
      '2027-01-01',
      '2026-02-31',
      '07/12/2026',
      '',
      '2026-12-07T08:00',
    ])
      expect(buildWeightRequest(72, null, day, NOW, N), day).toBeNull();
    // Masse grasse hors bornes, nulle ou absente : seulement le poids.
    for (const mg of [0, 1, 90, Number.NaN, '15', null, undefined])
      expect(buildWeightRequest(72, mg, '2026-12-07', NOW, N), String(mg)).not.toHaveProperty('mg');
  });

  it('weightSendNeeded : nouvelle pesée ou valeur changée, jamais un doublon', () => {
    expect(weightSendNeeded(undefined, { weight: 72, bodyFatPct: null })).toBe(true);
    expect(weightSendNeeded(null, { weight: 72, bodyFatPct: null })).toBe(true);
    const prev = { weight: 72, bodyFatPct: 15, note: 'matin', source: 'sante' };
    expect(weightSendNeeded(prev, { weight: 72, bodyFatPct: 15 })).toBe(false);
    expect(weightSendNeeded(prev, { weight: 72.2, bodyFatPct: 15 })).toBe(true);
    expect(weightSendNeeded(prev, { weight: 72, bodyFatPct: null })).toBe(true);
    expect(weightSendNeeded({ weight: 72 }, { weight: 72, bodyFatPct: null })).toBe(false);
  });

  it('lien iCloud : seulement https://www.icloud.com/shortcuts/<id>', () => {
    const id = '0123456789abcdef0123456789abcdef';
    expect(icloudShortcutLink(`https://www.icloud.com/shortcuts/${id}`)).toBe(
      `https://www.icloud.com/shortcuts/${id}`,
    );
    for (const bad of [
      '',
      null,
      `http://www.icloud.com/shortcuts/${id}`,
      `https://icloud.com/shortcuts/${id}`,
      `https://www.icloud.com.evil.fr/shortcuts/${id}`,
      `https://www.icloud.com/shortcuts/${id}?x=1`,
      `https://www.icloud.com/shortcuts/${id}#x`,
      `https://www.icloud.com/shortcuts/../${id}`,
      `javascript:alert(1)//https://www.icloud.com/shortcuts/${id}`,
      'https://www.icloud.com/shortcuts/',
    ])
      expect(icloudShortcutLink(bad), String(bad)).toBeNull();
    // Constantes publiées : vides (guide) ou de la bonne forme.
    for (const url of [HEALTH_SHORTCUT_ICLOUD_URL, HEALTH_WEIGHT_SHORTCUT_ICLOUD_URL])
      expect(url === '' || icloudShortcutLink(url) === url).toBe(true);
  });

  it('lancement : nom encodé, réussite vers open/sante-pesee avec le jeton', () => {
    const url = shortcutRunUrl(HEALTH_WEIGHT_SHORTCUT_NAME, '{"v":1}', N, HEALTH_WEIGHT_OK_PREFIX);
    expect(url).toMatch(/^shortcuts:\/\/x-callback-url\/run-shortcut\?name=Kinetic%20Pes%C3%A9e&/);
    const q = new URLSearchParams(url.split('?')[1]);
    expect(q.get('x-success')).toBe(`${HEALTH_WEIGHT_OK_PREFIX}n=${N}`);
    expect(q.get('x-error')).toBe(`${HEALTH_ERROR_PREFIX}n=${N}`);
    expect(healthLinkNonce(`${HEALTH_WEIGHT_OK_PREFIX}n=${N}&ok=1`)).toBe(N);
  });
});
