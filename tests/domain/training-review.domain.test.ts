import { describe, expect, it } from 'vitest';
import {
  TRAINING_REVIEW_RULES,
  calibrageText,
  proposalsSummary,
  replayRecommendations,
  trainingAgeOf,
  trainingReview,
  trendLabel,
  volumeGroupOf,
  type ProgressionSessionInput,
  type TrendSession,
} from '@kinetic/core';

const NOW = Date.parse('2026-12-17T12:00:00Z');
const WEEK = 7 * 86_400_000;
const at = (weeksAgo: number) => new Date(NOW - weeksAgo * WEEK).toISOString();

/** Une séance d'un exercice : série de tête `kg` × `reps` à RPE 8. */
function sess(weeksAgo: number, ex: string, kg: number, reps = 5): TrendSession {
  return {
    startedAt: at(weeksAgo),
    entries: [{ exerciseId: ex, sets: [{ weightKg: kg, reps, rpe: 8 }] }],
  };
}

/** Séances hebdomadaires de `fromWeeks` à `toWeeks` semaines (charges données). */
function series(ex: string, loads: number[], fromWeeks = loads.length): TrendSession[] {
  return loads.map((kg, i) => sess(fromWeeks - i, ex, kg));
}

describe('trainingAgeOf : ancienneté tirée de l’historique', () => {
  it('moins de 6 mois débutant, moins de 24 intermédiaire, au-delà avancé', () => {
    expect(trainingAgeOf([at(10)], NOW).age).toBe('debutant');
    expect(trainingAgeOf([at(40), at(1)], NOW)).toMatchObject({ age: 'intermediaire', months: 9 });
    expect(trainingAgeOf([at(120)], NOW).age).toBe('avance');
    expect(trainingAgeOf([], NOW).age).toBe('debutant');
    expect(trainingAgeOf(['n’importe quoi'], NOW).age).toBe('debutant');
  });
});

describe('tendance sur 16 semaines', () => {
  const old = sess(60, 'vieux', 40); // 14 mois d'ancienneté : intermédiaire (8 semaines)

  it('progression, stagnation durable, régression, données insuffisantes', () => {
    const sessions = [
      old,
      ...series('squat', [100, 102.5, 105, 107.5, 110, 112.5, 115, 117.5], 8),
      ...series(
        'bench',
        [80, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5],
        12,
      ),
      ...series('rowing', [70, 72.5, 75, 75, 75, 70, 68, 67], 8),
      ...series('curl', [20, 20], 2),
    ];
    const r = trainingReview({ now: NOW, sessions, exerciseMuscles: {}, volume: [] });
    expect(r.age).toBe('intermediaire');
    const by = Object.fromEntries(r.trends.map((t) => [t.exerciseId, t]));
    expect(by.squat).toMatchObject({ status: 'progression' });
    expect(by.squat!.gainPct!).toBeCloseTo(9.3, 1);
    expect(by.bench).toMatchObject({ status: 'stagnation' });
    expect(by.bench!.weeksFlat).toBeGreaterThanOrEqual(
      TRAINING_REVIEW_RULES.stagnationWeeks.intermediaire,
    );
    expect(by.rowing).toMatchObject({ status: 'regression' });
    expect(by.curl).toMatchObject({ status: 'insuffisant' });
    expect(r.stalled.map((t) => t.exerciseId)).toEqual(['bench', 'rowing']);
    expect(trendLabel(by.bench!)).toMatch(/^Stagne depuis \d+ semaines$/);
    expect(trendLabel(by.squat!)).toMatch(/^En progrès \(\+/);
  });

  it('le niveau change le seuil : 7 semaines sans progrès = stagnation pour un débutant seulement', () => {
    const flat = series('bench', [80, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5], 9);
    const beginner = trainingReview({ now: NOW, sessions: flat, exerciseMuscles: {}, volume: [] });
    expect(beginner.age).toBe('debutant');
    expect(beginner.trends[0]!.status).toBe('stagnation');
    const advanced = trainingReview({
      now: NOW,
      sessions: [sess(150, 'vieux', 40), ...flat],
      exerciseMuscles: {},
      volume: [],
    });
    expect(advanced.age).toBe('avance');
    expect(advanced.trends.find((t) => t.exerciseId === 'bench')!.status).toBe('maintien');
  });

  it('une baisse se dit par rapport au meilleur, même au-dessus du départ', () => {
    // 80 → 95 → 87,5 kg : encore au-dessus du départ, « En baisse (6.1 % sur 16 semaines) ».
    const sessions = [
      old,
      ...series('bench', [80, 80, 82.5, 82.5, 90, 95, 95, 87.5, 87.5, 87.5], 10),
    ];
    const t = trainingReview({ now: NOW, sessions, exerciseMuscles: {}, volume: [] }).trends[0]!;
    expect(t).toMatchObject({ exerciseId: 'bench', status: 'regression', dropPct: 7.9 });
    expect(t.gainPct!).toBeGreaterThan(0);
    expect(trendLabel(t)).toBe('En baisse (−7,9 % depuis ton meilleur)');
  });

  it('noter la RPE, ou arrêter de la noter, ne change pas la tendance', () => {
    const unrated = (x: TrendSession): TrendSession => ({
      ...x,
      entries: x.entries.map((e) => ({ ...e, sets: e.sets.map(({ rpe: _r, ...set }) => set) })),
    });
    const at10 = (x: TrendSession): TrendSession => ({
      ...x,
      entries: x.entries.map((e) => ({ ...e, sets: e.sets.map((set) => ({ ...set, rpe: 10 })) })),
    });
    // 80 kg × 8 à chaque séance : la RPE 10 des 4 dernières semaines faisait « En baisse (-6 %) ».
    const flat = series('bench', Array(12).fill(80), 12);
    const status = (sessions: TrendSession[]) =>
      trainingReview({ now: NOW, sessions: [old, ...sessions], exerciseMuscles: {}, volume: [] })
        .trends[0]!;
    const never = status(flat.map(unrated));
    expect(never).toMatchObject({ status: 'stagnation', gainPct: 0 });
    expect(status(flat.map((x, i) => (i < 8 ? unrated(x) : at10(x))))).toEqual(never);
    expect(status(flat.map((x, i) => (i < 8 ? at10(x) : unrated(x))))).toEqual(never);
    // Notée partout, elle compte : même série à RPE 8 puis 10, la force baisse vraiment.
    expect(status(flat.map((x, i) => (i < 8 ? x : at10(x)))).status).toBe('regression');
  });

  it('exercice arrêté ou repris : ni stagnation, ni baisse, ni avis sur le muscle', () => {
    const review = (sessions: TrendSession[]) =>
      trainingReview({
        now: NOW,
        sessions: [old, ...sessions],
        exerciseMuscles: { bench: ['chest'] },
        volume: [{ key: 'chest', label: 'Pectoraux', zone: 'ok' }],
      });
    // En progrès jusqu'à il y a 9 semaines, puis plus fait (blessure, exercice remplacé).
    const before = [80, 82.5, 85, 87.5, 90, 92.5, 95].map((kg, i) => sess(15 - i, 'bench', kg));
    const stopped = review(before);
    expect(stopped.stalled).toEqual([]);
    expect(stopped.muscles[0]!.verdict).toBe('inconnu');
    // Repris hier, un peu plus léger : on repart de zéro, pas « Stagne depuis 9 semaines ».
    const back = review([...before, sess(0.1, 'bench', 87.5)]);
    expect(back.stalled).toEqual([]);
    expect(back.muscles[0]!.verdict).toBe('inconnu');
    // 3 semaines entre deux séances normales, mais une séance allégée au milieu : aucun arrêt.
    const flat = [14, 12, 10, 8, 4.8, 3, 1].map((w, i) => sess(w, 'bench', i ? 82.5 : 80));
    const light = { ...sess(6.4, 'bench', 60), lightened: true };
    expect(review([...flat, light]).stalled.map((t) => t.exerciseId)).toEqual(['bench']);
    expect(review(flat).stalled).toEqual([]);
  });

  it('séances allégées ignorées (pas de fausse régression)', () => {
    const sessions = [
      ...series('squat', [100, 102.5, 105, 107.5, 110, 112.5], 8),
      { ...sess(1, 'squat', 90), lightened: true },
    ];
    const r = trainingReview({ now: NOW, sessions, exerciseMuscles: {}, volume: [] });
    expect(r.trends[0]!.status).not.toBe('regression');
  });
});

describe('volume par muscle confronté au progrès', () => {
  it('groupe du muscle principal', () => {
    expect(volumeGroupOf(['chest', 'triceps'])).toBe('chest');
    expect(volumeGroupOf(['inconnu'])).toBeNull();
    expect(volumeGroupOf([])).toBeNull();
  });

  it('ajouter / varier / réduire / garder selon la zone et les tendances', () => {
    const sessions = [
      sess(60, 'vieux', 40),
      ...series(
        'bench',
        [80, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5, 82.5],
        12,
      ),
      ...series('squat', [100, 102.5, 105, 107.5, 110, 112.5, 115, 117.5], 8),
    ];
    const muscles = { bench: ['chest', 'triceps'], squat: ['quads', 'glutes'] };
    const review = (chest: 'low' | 'ok' | 'high') =>
      trainingReview({
        now: NOW,
        sessions,
        exerciseMuscles: muscles,
        volume: [
          { key: 'chest', label: 'Pectoraux', zone: chest },
          { key: 'quads', label: 'Quadriceps', zone: 'ok' },
          { key: 'calves', label: 'Mollets', zone: 'none' },
        ],
      }).muscles;
    expect(review('low')[0]).toMatchObject({ verdict: 'ajouter', flat: 1 });
    expect(review('ok')[0]!.verdict).toBe('varier');
    expect(review('ok')[0]!.text).toMatch(/variante ou de plage de reps/);
    expect(review('high')[0]!.verdict).toBe('reduire');
    expect(review('ok')[1]).toMatchObject({ verdict: 'garder', progressing: 1 });
    expect(review('ok')[2]!.verdict).toBe('inconnu');
  });
});

describe('charges proposées rejouées', () => {
  function inputs(loads: Array<[number, number]>): ProgressionSessionInput[] {
    return loads.map(([kg, reps], i) => ({
      sessionId: `s${i}`,
      startedAt: at(loads.length - i),
      sets: [
        { weightKg: kg, reps, rpe: 8 },
        { weightKg: kg, reps, rpe: 8 },
      ],
    }));
  }
  const ctx = { range: { min: 6, max: 10 }, targetRpe: 8, equipment: 'barbell' };

  it('séances qui suivent la proposition : atteintes, calibrage juste', () => {
    // Montée régulière d'une rep par séance dans la fourchette, puis charge ajoutée.
    const loads: Array<[number, number]> = [
      [60, 6],
      [60, 7],
      [60, 8],
      [60, 9],
      [60, 10],
      [62.5, 6],
      [62.5, 7],
      [62.5, 8],
    ];
    const r = replayRecommendations({ exerciseId: 'bench', sessions: inputs(loads), ctx }, NOW);
    expect(r.compared).toBe(7);
    expect(r.manquees).toBe(0);
    expect(r.calibrage).toBe('juste');
  });

  it('charges toujours manquées : trop ambitieuses ; toujours dépassées : trop prudentes', () => {
    const missed = inputs([
      [60, 8],
      [60, 6],
      [60, 5],
      [60, 5],
      [57.5, 5],
      [57.5, 5],
      [55, 5],
      [55, 5],
    ]);
    const hard = replayRecommendations({ exerciseId: 'bench', sessions: missed, ctx }, NOW);
    expect(hard.calibrage).toBe('trop_dur');
    expect(calibrageText(hard)).toMatch(/souvent manquées/);
    const jumps = inputs([
      [60, 8],
      [70, 8],
      [80, 8],
      [90, 8],
      [100, 8],
      [110, 8],
      [120, 8],
      [130, 8],
    ]);
    const easy = replayRecommendations({ exerciseId: 'bench', sessions: jumps, ctx }, NOW);
    expect(easy.calibrage).toBe('trop_facile');
    expect(calibrageText(easy)).toMatch(/souvent dépassées/);
  });

  it('trop peu de séances : pas de calibrage ; résumé', () => {
    const r = replayRecommendations(
      {
        exerciseId: 'x',
        sessions: inputs([
          [60, 8],
          [60, 9],
        ]),
        ctx,
      },
      NOW,
    );
    expect(r.compared).toBe(1);
    expect(r.calibrage).toBeNull();
    const review = trainingReview({
      now: NOW,
      sessions: [],
      exerciseMuscles: {},
      volume: [],
      replays: [r],
    });
    expect(review.proposals.compared).toBe(1);
    expect(proposalsSummary({ compared: 0, atteintes: 0, depassees: 0, manquees: 0 })).toBe('');
    expect(proposalsSummary({ compared: 16, atteintes: 10, depassees: 2, manquees: 4 })).toBe(
      '12 sur 16 atteintes ou dépassées (75 %) · 4 manquées',
    );
  });
});
