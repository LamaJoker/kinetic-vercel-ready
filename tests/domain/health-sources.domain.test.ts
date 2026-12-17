/**
 * Import commun à plusieurs sources (Apple Santé, Health Connect, Garmin) : priorité
 * garmin > hc > sante, champ par champ pour les jours, pesées, métriques de séance,
 * activités dédoublonnées, idempotence par source, anciennes données (sans `by` ni `src`).
 * Toutes les dates sont LOCALES.
 */
import { describe, it, expect } from 'vitest';
import {
  HEALTH_SOURCE_RANK,
  activityRows,
  applyHealthImport,
  healthDayOk,
  importedWeightSource,
  instantToLocal,
  pendingSessionWindows,
  planWeightImport,
  sameActivity,
  sourceRank,
  workoutTypeOf,
  type HealthPayload,
  type HealthSource,
} from '@kinetic/core';

const NOW = new Date(2026, 11, 7, 20, 0);
const AT = NOW.toISOString();

function payload(p: Partial<HealthPayload>): HealthPayload {
  return {
    steps: [],
    kcal: [],
    exerciseMin: [],
    sleep: [],
    restingHr: [],
    hrv: [],
    weight: [],
    bodyFat: [],
    sessions: [],
    workouts: [],
    ...p,
  };
}

const session = {
  id: 's1',
  startedAt: new Date(2026, 11, 7, 18, 30).toISOString(),
  endedAt: new Date(2026, 11, 7, 19, 40).toISOString(),
};
const empty = {
  days: null as unknown,
  weights: [] as Array<{ date: string }>,
  dismissed: null as unknown,
  metrics: null as unknown,
  activities: null as unknown,
  sessions: [session],
};

describe('sources : rangs', () => {
  it('garmin > hc > sante ; inconnu ou absent = sante', () => {
    expect(HEALTH_SOURCE_RANK).toEqual({ sante: 0, hc: 1, garmin: 2 });
    expect(sourceRank('garmin')).toBe(2);
    expect(sourceRank('hc')).toBe(1);
    expect(sourceRank(undefined)).toBe(0);
    expect(sourceRank('__proto__')).toBe(0);
    expect(sourceRank(42)).toBe(0);
    expect(importedWeightSource('hc')).toBe(true);
    expect(importedWeightSource(undefined)).toBe(false);
    expect(importedWeightSource('toString')).toBe(false);
  });

  it('instantToLocal et healthDayOk : 35 derniers jours, jamais demain', () => {
    expect(instantToLocal(new Date(2026, 11, 7, 7, 30, 12).getTime(), NOW)).toBe(
      '2026-12-07T07:30',
    );
    expect(instantToLocal(new Date(2026, 11, 8, 0, 1).getTime(), NOW)).toBeNull();
    expect(instantToLocal(new Date(2026, 9, 1).getTime(), NOW)).toBeNull();
    expect(instantToLocal(Number.NaN, NOW)).toBeNull();
    expect(instantToLocal('1', NOW)).toBeNull();
    expect(healthDayOk('2026-12-07', NOW)).toBe(true);
    expect(healthDayOk('2026-12-08', NOW)).toBe(false);
    expect(healthDayOk('2026-02-31', NOW)).toBe(false);
    expect(healthDayOk('2026-12-07T10:00', NOW)).toBe(false);
    expect(healthDayOk(null, NOW)).toBe(false);
  });
});

describe('jours : priorité par source', () => {
  const steps = (v: number) => payload({ steps: [{ day: '2026-12-07', value: v }] });

  it('sante n’écrit jamais `by` (données identiques à avant)', () => {
    const out = applyHealthImport(empty, steps(5000), NOW);
    expect(out.days['2026-12-07']).toEqual({ steps: 5000, at: AT });
  });

  it('hc écrase un jour Santé (ancien, sans `by`) et le marque', () => {
    const days = { '2026-12-07': { steps: 5000, rhr: 60, at: 'x' } };
    const out = applyHealthImport({ ...empty, days }, steps(6000), NOW, 'hc');
    expect(out.days['2026-12-07']).toEqual({ steps: 6000, rhr: 60, by: 'hc', at: AT });
  });

  it('une source moins prioritaire ne fait que combler les champs absents', () => {
    const days = { '2026-12-07': { steps: 9000, by: 'garmin', at: 'x' } };
    const p = payload({
      steps: [{ day: '2026-12-07', value: 100 }],
      restingHr: [{ at: '2026-12-07T07:00', value: 55 }],
    });
    const hc = applyHealthImport({ ...empty, days }, p, NOW, 'hc');
    expect(hc.days['2026-12-07']).toEqual({ steps: 9000, rhr: 55, by: 'garmin', at: AT });
    const sante = applyHealthImport({ ...empty, days: hc.days }, p, NOW, 'sante');
    expect(sante.changes).toBe(0);
    expect(sante.days['2026-12-07']!.steps).toBe(9000);
  });

  it('jour de la démo remplacé par toute source', () => {
    const days = { '2026-12-07': { steps: 4200, rhr: 57, at: 'a', demo: true } };
    const out = applyHealthImport({ ...empty, days }, steps(6000), NOW, 'hc');
    expect(out.days['2026-12-07']).toEqual({ steps: 6000, by: 'hc', at: AT });
  });

  it.each<HealthSource>(['sante', 'hc', 'garmin'])('idempotent pour %s', (src) => {
    const p = payload({
      steps: [{ day: '2026-12-07', value: 7000 }],
      weight: [{ at: '2026-12-07T07:30', value: 80.2 }],
      sessions: [{ start: '2026-12-07T18:30', kcal: 300, hrAvg: 125 }],
      workouts: [
        {
          ...(src === 'sante' ? {} : { id: `${src}:1` }),
          start: '2026-12-06T07:00',
          end: '2026-12-06T07:40',
          type: 'course',
          kcal: 380,
          hrAvg: 150,
          km: 6.1,
        },
      ],
    });
    const first = applyHealthImport(empty, p, NOW, src);
    expect(first.changes).toBe(4);
    const second = applyHealthImport(
      {
        ...empty,
        days: first.days,
        weights: first.weights,
        metrics: first.metrics,
        activities: first.activities,
      },
      p,
      NOW,
      src,
    );
    expect(second.changes).toBe(0);
    expect(second.changed).toEqual({
      days: false,
      weights: false,
      metrics: false,
      activities: false,
    });
  });
});

describe('pesées : priorité par source', () => {
  const w = [{ at: '2026-12-07T07:30', value: 80.2 }];

  it('source gardée ; manuelle jamais touchée ; dismissed pour toutes les sources', () => {
    expect(planWeightImport([], w, [], [], 'hc').entries[0]).toMatchObject({ source: 'hc' });
    const manual = [{ date: '2026-12-07', weight: 79, updatedAt: 'x' }];
    for (const src of ['sante', 'hc', 'garmin'] as const) {
      expect(planWeightImport(manual, w, [], [], src).added).toBe(0);
      expect(planWeightImport(manual, w, [], [], src).updated).toBe(0);
      expect(planWeightImport([], w, [], ['2026-12-07'], src).added).toBe(0);
    }
  });

  it('garmin > hc > sante : une source moins prioritaire ne remplace pas', () => {
    const entry = (source: string) => [
      { date: '2026-12-07', weight: 79, healthAt: '2026-12-07T06:00', source },
    ];
    expect(planWeightImport(entry('sante'), w, [], [], 'hc').updated).toBe(1);
    expect(planWeightImport(entry('hc'), w, [], [], 'garmin').updated).toBe(1);
    expect(planWeightImport(entry('hc'), w, [], [], 'hc').updated).toBe(1);
    expect(planWeightImport(entry('garmin'), w, [], [], 'hc').updated).toBe(0);
    expect(planWeightImport(entry('hc'), w, [], [], 'sante').updated).toBe(0);
    // Même valeur, autre source plus prioritaire : la source change (affichage « (Garmin) »).
    const same = [{ date: '2026-12-07', weight: 80.2, healthAt: '2026-12-07T07:30', source: 'hc' }];
    expect(planWeightImport(same, w, [], [], 'garmin').entries[0]).toMatchObject({
      source: 'garmin',
    });
    expect(planWeightImport(same, w, [], [], 'hc').updated).toBe(0);
  });
});

describe('métriques de séance : priorité par source', () => {
  const p = payload({ sessions: [{ start: '2026-12-07T18:30', kcal: 300, hrAvg: 125 }] });

  it('`src` écrit hors Santé ; une source moins prioritaire ne remplace pas', () => {
    const hc = applyHealthImport(empty, p, NOW, 'hc');
    expect(hc.metrics.s1).toEqual({
      kcal: 300,
      hrAvg: 125,
      start: session.startedAt,
      src: 'hc',
      at: AT,
    });
    const sante = applyHealthImport({ ...empty, metrics: hc.metrics }, p, NOW, 'sante');
    expect(sante.changes).toBe(0);
    expect(sante.metrics.s1!.src).toBe('hc');
    const garmin = applyHealthImport({ ...empty, metrics: hc.metrics }, p, NOW, 'garmin');
    expect(garmin.metrics.s1!.src).toBe('garmin');
  });

  it('ancienne mesure Santé (sans `src`) remplacée par hc ; séance déplacée : remplacée', () => {
    const metrics = { s1: { kcal: 250, start: session.startedAt, at: 'x' } };
    expect(applyHealthImport({ ...empty, metrics }, p, NOW, 'hc').metrics.s1!.kcal).toBe(300);
    const moved = { s1: { kcal: 250, start: '2026-12-01T10:00:00.000Z', src: 'garmin', at: 'x' } };
    expect(applyHealthImport({ ...empty, metrics: moved }, p, NOW, 'hc').metrics.s1!.kcal).toBe(
      300,
    );
  });

  it('pendingSessionWindows : une mesure de rang inférieur laisse la séance à mesurer', () => {
    const sante = { s1: { kcal: 1, start: session.startedAt, at: 'x' } };
    expect(pendingSessionWindows([session], sante, NOW)).toEqual([]);
    expect(pendingSessionWindows([session], sante, NOW, 'hc')).toEqual([
      { start: Date.parse(session.startedAt), end: Date.parse(session.endedAt) },
    ]);
    const hc = { s1: { kcal: 1, hrAvg: 120, start: session.startedAt, src: 'hc', at: 'x' } };
    expect(pendingSessionWindows([session], hc, NOW, 'hc')).toEqual([]);
    expect(pendingSessionWindows([session], null, NOW, 'garmin')).toHaveLength(1);
  });

  it('pendingSessionWindows : mesure de même source sans FC redemandée (montre en retard)', () => {
    // Garmin Connect n'a pas encore écrit la FC dans Health Connect : on redemande.
    const noHr = { s1: { kcal: 180, start: session.startedAt, src: 'hc', at: 'x' } };
    expect(pendingSessionWindows([session], noHr, NOW, 'hc')).toHaveLength(1);
    // Mesure plus prioritaire sans FC : gardée telle quelle, pas redemandée à hc.
    const garmin = { s1: { kcal: 180, start: session.startedAt, src: 'garmin', at: 'x' } };
    expect(pendingSessionWindows([session], garmin, NOW, 'hc')).toEqual([]);
    // iPhone (sante) : inchangé, une mesure sans FC suffit.
    const sante = { s1: { kcal: 180, start: session.startedAt, at: 'x' } };
    expect(pendingSessionWindows([session], sante, NOW, 'sante')).toEqual([]);
    // Au-delà de 3 jours après la séance : plus redemandée.
    const later = new Date(2026, 11, 11, 20, 0);
    expect(pendingSessionWindows([session], noHr, later, 'hc')).toEqual([]);
  });

  it('même source : FC arrivée après l’énergie complète la mesure, rien n’est effacé', () => {
    const kcalOnly = payload({ sessions: [{ start: '2026-12-07T18:30', kcal: 180, hrAvg: null }] });
    const first = applyHealthImport(empty, kcalOnly, NOW, 'hc');
    expect(first.metrics.s1).toMatchObject({ kcal: 180, src: 'hc' });
    expect(first.metrics.s1).not.toHaveProperty('hrAvg');
    // Relecture identique : rien de nouveau.
    expect(
      applyHealthImport({ ...empty, metrics: first.metrics }, kcalOnly, NOW, 'hc').changes,
    ).toBe(0);
    // La FC arrive seule : l'énergie déjà lue est gardée.
    const hrOnly = payload({ sessions: [{ start: '2026-12-07T18:30', kcal: null, hrAvg: 131 }] });
    const second = applyHealthImport({ ...empty, metrics: first.metrics }, hrOnly, NOW, 'hc');
    expect(second.metrics.s1).toMatchObject({ kcal: 180, hrAvg: 131, src: 'hc' });
    expect(second.changes).toBe(1);
    // Valeur enregistrée hors bornes (donnée synchronisée altérée) : pas reprise.
    const bad = { s1: { ...first.metrics.s1, kcal: 99_999 } };
    expect(applyHealthImport({ ...empty, metrics: bad }, hrOnly, NOW, 'hc').metrics.s1!.kcal).toBe(
      null,
    );
  });
});

describe('activités : même activité vue par deux sources', () => {
  const hcRun = {
    id: 'hc:abc-1',
    start: '2026-12-06T07:00',
    end: '2026-12-06T07:42',
    type: 'course' as const,
    kcal: 370,
  };
  const garminRun = {
    id: 'garmin:12345678901',
    start: '2026-12-06T07:01',
    end: '2026-12-06T07:43',
    type: 'course' as const,
    kcal: 380,
    km: 6.1,
  };

  it('sameActivity : début à 3 min près, durée proche, type ignoré', () => {
    expect(sameActivity(hcRun, garminRun)).toBe(true);
    expect(sameActivity(hcRun, { ...garminRun, start: '2026-12-06T07:04' })).toBe(false);
    expect(sameActivity(hcRun, { ...garminRun, end: '2026-12-06T08:30' })).toBe(false);
    // 10 % de la plus longue : 200 min contre 215 min → même activité.
    expect(
      sameActivity(
        { start: '2026-12-06T07:00', end: '2026-12-06T10:20' },
        { start: '2026-12-06T07:00', end: '2026-12-06T10:35' },
      ),
    ).toBe(true);
  });

  const row = (w: typeof garminRun | typeof hcRun) => ({
    ...w,
    hrAvg: null,
    km: 'km' in w ? w.km : null,
  });

  it('import : ignorée si une équivalente de rang ≥ existe ; ajoutée sinon', () => {
    const g = applyHealthImport(empty, payload({ workouts: [row(garminRun)] }), NOW, 'garmin');
    const hc = applyHealthImport(
      { ...empty, activities: g.activities },
      payload({ workouts: [row(hcRun)] }),
      NOW,
      'hc',
    );
    expect(hc.changes).toBe(0);
    expect(hc.activities.map((a) => a.id)).toEqual(['garmin:12345678901']);
    // Dans l'autre ordre : les deux sont gardées (union), l'affichage n'en montre qu'une.
    const first = applyHealthImport(empty, payload({ workouts: [row(hcRun)] }), NOW, 'hc');
    const both = applyHealthImport(
      { ...empty, activities: first.activities },
      payload({ workouts: [row(garminRun)] }),
      NOW,
      'garmin',
    );
    expect(both.activities).toHaveLength(2);
    expect(both.activities.find((a) => a.id.startsWith('garmin'))).toMatchObject({ km: 6.1 });
  });

  it('même activité, FC rattachée au 1er import puis absente : FC gardée, rien de nouveau', () => {
    const withHr = { ...row(hcRun), hrAvg: 127 };
    const first = applyHealthImport(empty, payload({ workouts: [withHr] }), NOW, 'hc');
    expect(first.activities[0]).toMatchObject({ hrAvg: 127 });
    const again = applyHealthImport(
      { ...empty, activities: first.activities },
      payload({ workouts: [row(hcRun)] }),
      NOW,
      'hc',
    );
    expect(again.changes).toBe(0);
    expect(again.activities[0]).toMatchObject({ hrAvg: 127 });
    // FC enregistrée hors bornes (donnée synchronisée altérée) : non reprise.
    const bad = [{ ...first.activities[0]!, hrAvg: 999 }];
    const fixed = applyHealthImport(
      { ...empty, activities: bad },
      payload({ workouts: [row(hcRun)] }),
      NOW,
      'hc',
    );
    expect(fixed.activities[0]).not.toHaveProperty('hrAvg');
  });

  it('Santé (iPhone) : deux activités du même import qui se recouvrent = une seule sortie', () => {
    // Choix assumé : Strava et la montre Apple enregistrent la même sortie (débuts à 3 min
    // près, durées proches) ; une seule est gardée, la première lue.
    const walk = {
      start: '2026-12-06T10:00',
      end: '2026-12-06T10:30',
      type: 'marche' as const,
      kcal: 90,
      hrAvg: null,
      km: null,
    };
    const run = {
      ...walk,
      start: '2026-12-06T10:02',
      end: '2026-12-06T10:31',
      type: 'course' as const,
    };
    const r = applyHealthImport(empty, payload({ workouts: [walk, run] }), NOW, 'sante');
    expect(r.activities.map((a) => a.type)).toEqual(['marche']);
    // Idempotent : relancer ne change rien.
    const again = applyHealthImport(
      { ...empty, activities: r.activities },
      payload({ workouts: [walk, run] }),
      NOW,
      'sante',
    );
    expect(again.changes).toBe(0);
    // Deux sorties distinctes (début à plus de 3 min) : les deux gardées, comme avant.
    const later = { ...run, start: '2026-12-06T11:00', end: '2026-12-06T11:30' };
    expect(
      applyHealthImport(empty, payload({ workouts: [walk, later] }), NOW, 'sante').activities,
    ).toHaveLength(2);
  });

  it('activityRows : une seule ligne, celle de la source prioritaire, dans les deux ordres', () => {
    const text = 'Hier · Course · 42 min · 6,1 km · 380 kcal';
    expect(activityRows([hcRun, garminRun], NOW)).toEqual([{ id: 'garmin:12345678901', text }]);
    expect(activityRows([garminRun, hcRun], NOW)).toEqual([{ id: 'garmin:12345678901', text }]);
    // Après fusion de deux appareils : même résultat, ancien `sante:` compris.
    const sante = { ...hcRun, id: 'sante:2026-12-06T07:00:course' };
    expect(activityRows([sante, hcRun, garminRun], NOW)).toHaveLength(1);
    expect(activityRows([sante, hcRun], NOW)[0]!.id).toBe('hc:abc-1');
  });

  it('activityRows : km affiché seulement s’il est valable', () => {
    expect(activityRows([{ ...garminRun, km: 0 }], NOW)[0]!.text).not.toContain('km');
    expect(activityRows([{ ...garminRun, km: '6' }], NOW)[0]!.text).not.toContain('km');
    expect(activityRows([{ ...garminRun, km: 5000 }], NOW)[0]!.text).not.toContain('km');
  });
});

describe('workoutTypeOf : types Garmin et Health Connect', () => {
  it.each([
    [['running', 'trail_running', 'treadmill_running', 'runningTreadmill'], 'course'],
    [
      [
        'cycling',
        'road_biking',
        'mountain_biking',
        'indoor_cycling',
        'bikingStationary',
        'virtual_ride',
      ],
      'velo',
    ],
    [['walking', 'hiking', 'casual_walking'], 'marche'],
    [['lap_swimming', 'open_water_swimming', 'swimmingPool', 'swimmingOpenWater'], 'natation'],
    [
      [
        'strength_training',
        'strengthTraining',
        'weightlifting',
        'calisthenics',
        'traditionalStrengthTraining',
      ],
      'muscu',
    ],
    [
      ['hiit', 'highIntensityIntervalTraining', 'crossTraining', 'indoor_cardio', 'bootCamp'],
      'hiit',
    ],
    [['yoga', 'pilates', 'stretching'], 'yoga'],
    [['indoor_rowing', 'elliptical', 'other', 'inconnu', 'stride'], 'autre'],
  ] as const)('%j → %s', (inputs, expected) => {
    for (const t of inputs) expect(workoutTypeOf(t), t).toBe(expected);
  });
});
