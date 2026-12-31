/**
 * Coach transversal (coach.domain, coach-text.domain) : règles nommées, constats par
 * famille, synthèse, cas fictifs (tests/fixtures/coach/personas.ts), adaptation du plan.
 * Dates locales autour du 8 déc. 2026 (le résultat ne dépend pas du fuseau de la machine).
 */
import { describe, it, expect } from 'vitest';
import {
  COACH_FORBIDDEN,
  COACH_HEALTH_BOUNDS,
  COACH_LIMITES,
  COACH_PRO_TEXT,
  COACH_RULES,
  HEALTH_LIMITS,
  NATURE_LABELS,
  OPTION_TEXTS,
  adaptPlan,
  adaptSetCount,
  applyHealthImport,
  buildCoach,
  constatsContexte,
  constatsPerformance,
  constatsPhysiologie,
  constatsRessenti,
  constatsSommeil,
  declaredFormScore,
  forbiddenIn,
  headSetOf,
  hrvIndexOf,
  hrvSourceOf,
  planNextLoad,
  recordCoachDay,
  shiftLocalDay,
  type Constat,
  type LoadPlan,
} from '@kinetic/core';
import {
  exerciseLabel,
  fmtDay,
  fmtMinutes,
  signed,
} from '../../packages/core/src/domain/coach-text.domain';
import {
  NOW,
  TODAY,
  checkIn,
  day,
  healthDays,
  ines,
  input,
  lea,
  marc,
  nora,
  paul,
  refHrv,
  sam,
  session,
  squatHistory,
  tom,
  zoe,
} from '../fixtures/coach/personas';

const ids = (cs: readonly Constat[]) => cs.map((c) => c.id);

describe('règles et bornes', () => {
  it('seuils retenus par la spécification', () => {
    expect(COACH_RULES.perfDropRatio).toBe(0.95);
    expect(COACH_RULES.physioRefDays + COACH_RULES.physioWindowDays).toBe(35);
    expect(COACH_RULES.hrvSwcLn).toBeCloseTo(Math.log(1.03), 12);
    expect(COACH_RULES.sleepShortMin).toBe(6 * 60);
    expect(COACH_RULES.adaptTotalMin).toBe(4);
  });

  it('bornes de lecture de HEALTH_DAYS identiques à celles de l’import (deux tables, un seul lot chargé)', () => {
    expect(COACH_HEALTH_BOUNDS.hrv).toEqual(HEALTH_LIMITS.hrv);
    expect(COACH_HEALTH_BOUNDS.rhr).toEqual(HEALTH_LIMITS.restingHr);
    expect(COACH_HEALTH_BOUNDS.score).toEqual(HEALTH_LIMITS.score);
    // L'historique gardé couvre la fenêtre et la référence du coach.
    expect(HEALTH_LIMITS.keepDays).toBeGreaterThanOrEqual(
      COACH_RULES.physioWindowDays + COACH_RULES.physioRefDays,
    );
  });

  it('jour local décalé, sûr au changement d’heure et aux fins de mois', () => {
    expect(shiftLocalDay('2026-12-08', -8)).toBe('2026-11-30');
    expect(shiftLocalDay('2026-03-29', 1)).toBe('2026-03-30');
    expect(shiftLocalDay('2026-10-25', -1)).toBe('2026-10-24');
  });
});

describe('source de la VFC', () => {
  it('hrvBy valable seulement si sa valeur est celle du jour ; sinon by, sinon Apple Santé', () => {
    expect(hrvSourceOf({ hrv: 52, hrvBy: 'garmin:52', by: 'garmin' })).toBe('garmin');
    expect(hrvSourceOf({ hrv: 52, hrvBy: 'sante:52', by: 'garmin' })).toBe('sante');
    expect(hrvSourceOf({ hrv: 50, hrvBy: 'sante:52', by: 'hc' })).toBe('hc');
    expect(hrvSourceOf({ hrv: 50, hrvBy: 'xx:50' })).toBe('sante');
    expect(hrvSourceOf({ hrv: 50 })).toBe('sante');
    expect(hrvSourceOf({ rhr: 50 })).toBeNull();
    expect(hrvSourceOf(null)).toBeNull();
    expect(hrvIndexOf('sante')).toBe('SDNN');
    expect(hrvIndexOf('garmin')).toBe('rMSSD');
    expect(hrvIndexOf('hc')).toBe('rMSSD');
  });

  it('lit ce que l’import écrit (Santé puis Garmin sans VFC : la VFC reste celle de Santé)', () => {
    const empty = {
      days: null,
      weights: null,
      dismissed: null,
      metrics: null,
      activities: null,
      sessions: [],
    };
    const payload = {
      steps: [],
      kcal: [],
      exerciseMin: [],
      sleep: [],
      restingHr: [],
      hrv: [{ at: `${TODAY}T07:00`, value: 41 }],
      weight: [],
      bodyFat: [],
      sessions: [],
      workouts: [],
    };
    const s = applyHealthImport(empty, payload, NOW);
    const g = applyHealthImport(
      { ...empty, days: s.days },
      { ...payload, hrv: [], steps: [{ day: TODAY, value: 100 }] },
      NOW,
      'garmin',
    );
    expect(hrvSourceOf(g.days[TODAY])).toBe('sante');
    const g2 = applyHealthImport(
      { ...empty, days: g.days },
      { ...payload, hrv: [{ at: `${TODAY}T03:00`, value: 55 }] },
      NOW,
      'garmin',
    );
    expect(hrvSourceOf(g2.days[TODAY])).toBe('garmin');
  });
});

describe('physiologie (montre)', () => {
  it('VFC basse au-delà d’un écart type : poids 2, nature mesure, référence de 4 semaines', () => {
    const r = constatsPhysiologie(marc());
    expect(r.evaluee).toBe(true);
    expect(r.poids).toBe(2);
    const c = r.constats.find((x) => x.id === 'vfc_basse')!;
    expect(c).toMatchObject({
      famille: 'physiologie',
      nature: 'mesure',
      source: 'montre:hc',
      fiabilite: 'moyenne',
      poids: 2,
      fenetre: { du: day(6), au: TODAY, n: 7 },
      reference: { du: day(34), au: day(7), n: 28 },
    });
    expect(c.ecart!.valeur).toBeLessThan(-c.ecart!.bruit);
    expect(c.texte).toContain('rMSSD');
    expect(c.texte).toContain('4 dernières semaines');
  });

  it('écart dans le bruit habituel : rien ; VFC plus haute : constat favorable de poids 0', () => {
    const calm = healthDays(34, (i) => ({ hrv: i < 7 ? 52 : refHrv(i), by: 'garmin' }));
    expect(constatsPhysiologie(input({ healthDays: calm })).constats).toEqual([]);
    const high = healthDays(34, (i) => ({ hrv: i < 7 ? 60 : refHrv(i), by: 'garmin' }));
    const r = constatsPhysiologie(input({ healthDays: high }));
    expect(ids(r.constats)).toEqual(['vfc_haute']);
    expect(r.poids).toBe(0);
  });

  it('VFC un peu basse (entre le bruit et un écart type) : poids 1', () => {
    const d = healthDays(34, (i) => ({ hrv: i < 7 ? 50 : refHrv(i), by: 'garmin' }));
    const r = constatsPhysiologie(input({ healthDays: d }));
    expect(r.constats[0]).toMatchObject({ id: 'vfc_basse', poids: 1 });
  });

  it('VFC et FC au repos dans le même sens : 2 (même capteur, une seule famille)', () => {
    const d = healthDays(34, (i) => ({
      hrv: i < 7 ? 50 : refHrv(i),
      rhr: i < 7 ? 60 : 55 + (i % 2),
      by: 'garmin',
    }));
    const r = constatsPhysiologie(input({ healthDays: d }));
    expect(ids(r.constats).sort()).toEqual(['fcr_haute', 'vfc_basse']);
    expect(r.poids).toBe(2);
    const fcr = r.constats.find((c) => c.id === 'fcr_haute')!;
    expect(fcr.ecart).toMatchObject({ unite: 'bpm', bruit: 3, auDela: true });
  });

  it('FC au repos seule : +3 bpm compté, +2 non', () => {
    const at = (rise: number) =>
      healthDays(34, (i) => ({ rhr: i < 7 ? 55 + rise : 55, by: 'garmin' }));
    expect(constatsPhysiologie(input({ healthDays: at(3) })).poids).toBe(1);
    expect(constatsPhysiologie(input({ healthDays: at(2) })).poids).toBe(0);
  });

  it('moins de 4 valeurs sur 7 jours ou de 14 en référence : non évalué, dit ce qui manque', () => {
    const few = healthDays(34, (i) => (i < 7 && i > 2 ? null : { hrv: 47, by: 'garmin' }));
    const r = constatsPhysiologie(input({ healthDays: few }));
    expect(r.evaluee).toBe(false);
    expect(ids(r.constats)).toEqual(['donnees_insuffisantes']);
    expect(r.manque.length).toBe(1);
    expect(constatsPhysiologie(tom()).evaluee).toBe(false);
  });

  it('changement de source (Inès) : jamais comparées, la référence repart', () => {
    const r = constatsPhysiologie(ines());
    expect(ids(r.constats)).toEqual(['sources_heterogenes']);
    expect(r.constats[0]!.texte).toContain('Apple Santé, puis Garmin');
    expect(r.poids).toBe(0);
    expect(r.evaluee).toBe(false);
  });

  it('Body Battery bas et stress haut : affichés, poids 0, méthode non publiée', () => {
    const d = healthDays(34, (i) => ({
      bb: i < 7 ? 40 : 70 + (i % 3),
      stress: i < 7 ? 50 : 25 + (i % 3),
      by: 'garmin',
    }));
    const r = constatsPhysiologie(input({ healthDays: d }));
    expect(ids(r.constats).sort()).toEqual(['bb_bas', 'stress_haut']);
    for (const c of r.constats) {
      expect(c.poids).toBe(0);
      expect(c.fiabilite).toBe('non_evaluable');
    }
    expect(r.poids).toBe(0);
    expect(r.evaluee).toBe(false);
  });

  it('jours de démo et valeurs hors bornes ignorés', () => {
    const d = healthDays(34, (i) => ({ hrv: i < 7 ? 999 : refHrv(i), demo: i > 20 }));
    expect(constatsPhysiologie(input({ healthDays: d })).evaluee).toBe(false);
  });
});

describe('sommeil', () => {
  it('3 nuits sous 6 h et 60 min sous la référence : poids 2, durée seulement', () => {
    const r = constatsSommeil(lea());
    expect(r.poids).toBe(2);
    expect(r.constats[0]).toMatchObject({
      id: 'sommeil_court',
      nature: 'mesure',
      source: 'montre:garmin',
      fenetre: { n: 3 },
      ecart: { valeur: -110, unite: 'min', bruit: 60 },
    });
    expect(r.constats[0]!.texte).toContain('5 h 40');
  });

  it('nuits courtes sans référence : poids 1 ; 2 nuits sur 3 suffisent ; une seule non', () => {
    const d = healthDays(2, (i) => (i === 1 ? null : { sleepMin: 330 }));
    expect(constatsSommeil(input({ healthDays: d })).poids).toBe(1);
    const one = healthDays(2, (i) => (i === 0 ? { sleepMin: 300 } : null));
    expect(constatsSommeil(input({ healthDays: one }))).toMatchObject({ evaluee: false, poids: 0 });
  });

  it('nuits normales : évalué, rien', () => {
    const d = healthDays(30, () => ({ sleepMin: 450 }));
    expect(constatsSommeil(input({ healthDays: d }))).toMatchObject({ evaluee: true, poids: 0 });
  });
});

describe('ressenti (déclaré)', () => {
  it('forme basse déclarée : poids 2, « Tu as indiqué »', () => {
    const r = constatsRessenti(nora());
    expect(r.poids).toBe(2);
    expect(r.constats[0]).toMatchObject({
      id: 'forme_basse_declaree',
      nature: 'declaration',
      source: 'checkin',
    });
    expect(r.constats[0]!.texte).toMatch(/^Tu as indiqué une forme basse/);
  });

  it('énergie basse sur au moins 2 des 3 derniers check-ins, dont le dernier ; courbatures fortes', () => {
    const log = {
      ...checkIn(0, { energy: 3, soreness: 'heavy', sleep: 'good' }),
      ...checkIn(1, { energy: 2 }),
      ...checkIn(2, { energy: 1 }),
    };
    const r = constatsRessenti(input({ checkIns: log }));
    expect(ids(r.constats)).toEqual(['courbatures_fortes']);
    const tired = { ...log, ...checkIn(0, { energy: 2, soreness: 'heavy', sleep: 'good' }) };
    const t = constatsRessenti(input({ checkIns: tired }));
    expect(ids(t.constats).sort()).toEqual(['courbatures_fortes', 'energie_basse_declaree']);
    expect(t.poids).toBe(1);
    expect(t.constats.find((c) => c.id === 'energie_basse_declaree')!.texte).toContain(
      '3 des 3 derniers jours notés',
    );
  });

  it('pas de check-in sur les 3 derniers jours : non évalué', () => {
    const r = constatsRessenti(input({ checkIns: checkIn(4, { energy: 1 }) }));
    expect(r).toMatchObject({ evaluee: false, poids: 0 });
    expect(r.manque).toHaveLength(1);
  });

  it('sommeil du check-in pré-rempli par la montre : pas compté deux fois (cas 9)', () => {
    const c = { date: TODAY, sleep: 'bad', sleepHours: 5, energy: 3, soreness: 'light' } as const;
    // Sans nuit mesurée : les heures saisies comptent dans le score (forme basse).
    expect(declaredFormScore(c, {})).toEqual({ score: 43, sansSommeil: false });
    // Heures venues de la montre, ou nuit mesurée : score sans le sommeil.
    expect(declaredFormScore({ ...c, sleepFrom: 'montre' }, {})).toEqual({
      score: 54,
      sansSommeil: true,
    });
    const nights = healthDays(30, (i) => ({ sleepMin: i < 3 ? 300 : 450 }));
    expect(declaredFormScore(c, nights).sansSommeil).toBe(true);
    // Synthèse : la nuit courte compte une fois (Sommeil), le ressenti n'est pas « bas ».
    const s = buildCoach(input({ healthDays: nights, checkIns: { [TODAY]: c } }));
    expect(s.poids).toMatchObject({ sommeil: 2, ressenti: 0 });
    expect(s.niveau).toBe('observation');
    expect(s.options).toEqual([]);
    // Sans la nuit mesurée, le même check-in est une forme basse déclarée.
    expect(buildCoach(input({ checkIns: { [TODAY]: c } })).motif).toBe('declaration');
  });
});

describe('performance', () => {
  it('−6 % deux fois de suite : poids 2, médiane des séances d’avant, même e1RM que planNextLoad', () => {
    const r = constatsPerformance(lea());
    expect(r.poids).toBe(2);
    const c = r.constats[0]!;
    expect(c).toMatchObject({
      id: 'perf_baisse',
      nature: 'declaration',
      source: 'seances',
      exercice: 'squat',
      fenetre: { n: 2, au: TODAY },
      reference: { n: 5 },
      ecart: { valeur: -6, unite: '%', bruit: 5, auDela: true },
    });
    expect(c.texte).toBe(
      'Ta charge estimée sur Squat est 6 % sous tes dernières séances, deux fois de suite.',
    );
    expect(c.donnees.map((d) => d.nature)).toEqual([
      'declaration',
      'interpretation',
      'interpretation',
    ]);
  });

  it('une seule séance à −6 % : poids 1 ; −4 % : rien', () => {
    const once = squatHistory([[100, 5, 8]], [[[100, 5, 8]], [[94, 5, 8]]]);
    expect(constatsPerformance(input({ sessions: once })).poids).toBe(1);
    const small = squatHistory([[100, 5, 8]], [[[96, 5, 8]], [[96, 5, 8]]]);
    expect(constatsPerformance(input({ sessions: small }))).toMatchObject({
      poids: 0,
      evaluee: true,
    });
  });

  it('deux exercices à −5 % dans la dernière séance : poids 2', () => {
    const ref = { squat: [[100, 5, 8]], bench: [[80, 5, 8]] } as Record<
      string,
      [number, number, number][]
    >;
    const sessions = [
      ...[18, 15, 12, 9, 6].map((d) => session(d, ref)),
      session(0, { squat: [[94, 5, 8]], bench: [[75, 5, 8]] }),
    ];
    const r = constatsPerformance(input({ sessions }));
    expect(r.poids).toBe(2);
    expect(r.constats[0]!.texte).toContain('2 exercices');
  });

  it('séances allégées exclues, type de séance préféré, plus de 6 semaines ignorées', () => {
    const light = squatHistory([[100, 5, 8]], [[[94, 5, 8]], [[94, 5, 8]]]).map((s, i) =>
      i >= 5 ? { ...s, lightened: true } : s,
    );
    expect(constatsPerformance(input({ sessions: light })).poids).toBe(0);
    // Jour lourd (A) et léger (B) : B n'est comparé qu'à B.
    const ab = [
      ...[30, 24, 18, 12, 6].map((d) => session(d, { squat: [[100, 5, 8]] }, { typeKey: 'A' })),
      ...[27, 21, 15, 9].map((d) => session(d, { squat: [[80, 5, 8]] }, { typeKey: 'B' })),
      session(3, { squat: [[80, 5, 8]] }, { typeKey: 'B' }),
      session(0, { squat: [[80, 5, 8]] }, { typeKey: 'B' }),
    ];
    expect(constatsPerformance(input({ sessions: ab })).poids).toBe(0);
    const old = squatHistory([[100, 5, 8]], [[[94, 5, 8]], [[94, 5, 8]]]).map((s) => ({
      ...s,
      startedAt: new Date(Date.parse(s.startedAt) - 30 * 86_400_000).toISOString(),
    }));
    expect(constatsPerformance(input({ sessions: old })).evaluee).toBe(false);
  });

  it('pas assez de séances : non évalué, dit ce qui manque', () => {
    const r = constatsPerformance(input({ sessions: squatHistory([[100, 5, 8]], []).slice(2) }));
    expect(r).toMatchObject({ evaluee: false, poids: 0 });
    expect(r.manque[0]).toContain('5 séances');
  });

  it('effort plus noté : ni baisse ni hausse de force inventée', () => {
    const at = (kg: number, n: number): [number, number, number][] => [[kg, 5, n]];
    const ref: [number, number, number][] = [
      [100, 5, 9.5],
      [100, 5, 9.5],
    ];
    const r = constatsPerformance(input({ sessions: squatHistory(ref, [at(100, 0), at(100, 0)]) }));
    expect(ids(r.constats)).not.toContain('perf_baisse');
    expect(ids(r.constats)).not.toContain('perf_hausse');
  });

  it('RPE en hausse à charge égale deux fois (RPE vraiment saisie) : poids 1', () => {
    const ref: [number, number, number][] = [
      [100, 5, 7],
      [100, 5, 7.5],
    ];
    const hard: [number, number, number][] = [
      [100, 5, 8.5],
      [100, 5, 9],
    ];
    const r = constatsPerformance(input({ sessions: squatHistory(ref, [hard, hard]) }));
    expect(ids(r.constats)).toContain('rpe_hausse');
    expect(r.poids).toBeGreaterThanOrEqual(1);
    // RPE identique sur toutes les séries (valeur par défaut) : pas un indice fiable.
    const flat: [number, number, number][] = [
      [100, 5, 9],
      [100, 5, 9],
    ];
    const flatRef: [number, number, number][] = [
      [100, 5, 8],
      [100, 5, 8],
    ];
    const f = constatsPerformance(input({ sessions: squatHistory(flatRef, [flat, flat]) }));
    expect(ids(f.constats)).not.toContain('rpe_hausse');
  });

  it('hausse ou record cette semaine : poids 0 (sert aux contradictions)', () => {
    const r = constatsPerformance(sam());
    expect(ids(r.constats)).toEqual(['perf_hausse']);
    expect(r.poids).toBe(0);
    expect(r.constats[0]!.texte).toContain('Développé couché');
  });

  it('série de tête : la plus lourde puis le plus de reps ; échauffements et chronos ignorés', () => {
    expect(
      headSetOf([
        { weightKg: 120, reps: 3, rpe: 8, kind: 'warmup' },
        { weightKg: 100, reps: 5, rpe: 8 },
        { weightKg: 100, reps: 6, rpe: 0 },
        { weightKg: 90, reps: 8, rpe: 8 },
      ]),
    ).toEqual({ weightKg: 100, reps: 6, rpe: 8 });
    expect(headSetOf([{ weightKg: 0, reps: 10 }])).toBeNull();
  });
});

describe('contexte (jamais compté)', () => {
  it('déficit marqué (Zoé) : poids 0, journée en cours exclue', () => {
    const c = constatsContexte(zoe());
    expect(ids(c)).toEqual(['deficit_marque']);
    expect(c[0]).toMatchObject({ famille: 'contexte', poids: 0, nature: 'declaration' });
    expect(c[0]!.texte).toContain('650 kcal');
    // « Pourquoi ? » : milliers séparés, comme en Nutrition.
    for (const { valeur } of c[0]!.donnees) expect(valeur).toMatch(/^\d\u202f\d{3} kcal$/);
  });

  it('protéines basses (≥ 5 jours notés sur 7) et perte de poids rapide (> 1 %/sem)', () => {
    const intakes = Array.from({ length: 7 }, (_, i) => ({
      date: day(i + 1),
      logged: true,
      kcal: 2000,
      proteinG: 80,
    }));
    const weights = [0, 2, 4, 6, 8, 10, 12].map((i) => ({
      date: day(i),
      weight: 80 + i * 0.2,
      source: 'garmin',
    }));
    const c = constatsContexte(input({ intakes, weights }));
    expect(ids(c).sort()).toEqual(['perte_poids_rapide', 'proteines_basses']);
    expect(c.find((x) => x.id === 'perte_poids_rapide')!.nature).toBe('mesure');
    // Pesée trop ancienne : pas de poids actuel, rien.
    expect(constatsContexte(input({ intakes, weights: [{ date: day(40), weight: 80 }] }))).toEqual(
      [],
    );
  });

  it('protéines : jamais « autour de 1,6 g par kg, sous le repère de 1,6 g »', () => {
    const at = (proteinG: number) =>
      constatsContexte(
        input({
          intakes: Array.from({ length: 7 }, (_, i) => ({
            date: day(i + 1),
            logged: true,
            kcal: 2000,
            proteinG,
          })),
          weights: [{ date: day(1), weight: 80 }],
        }),
      );
    expect(at(126)).toEqual([]); // 1,575 g/kg : affiché 1,6
    expect(at(120)[0]?.texte).toContain('autour de 1,5 g par kg');
  });

  it('jours trop peu renseignés : rien', () => {
    const intakes = [{ date: day(1), logged: true, kcal: 900, proteinG: 20 }];
    expect(
      constatsContexte(
        input({ intakes, maintenanceKcal: 2500, weights: [{ date: TODAY, weight: 70 }] }),
      ),
    ).toEqual([]);
  });
});

describe('synthèse : cas fictifs', () => {
  it('Léa : adaptation, 3 familles convergentes, confiance modérée, 4 options + séance normale', () => {
    const s = buildCoach(lea());
    expect(s.niveau).toBe('adaptation');
    expect(s.motif).toBe('convergence');
    expect(s.familles).toEqual(['performance', 'physiologie', 'sommeil']);
    expect(s.confiance).toBe('moderee');
    expect(s.options.map((o) => o.choix)).toEqual([
      'garder',
      'moins_une_serie',
      'rpe_moins_1',
      'alleger_10',
      'normal',
    ]);
    expect(s.titre).toBe('Plusieurs signaux vont dans le même sens');
    expect(s.texte).toContain('Squat');
    expect(s.texte).toContain('ou la garder telle quelle');
    expect(s.professionnel).toBeNull();
    expect(s.limites).toBe(COACH_LIMITES);
  });

  it('Marc : VFC basse seule → observation, aucune option', () => {
    const s = buildCoach(marc());
    expect(s.niveau).toBe('observation');
    expect(s.options).toEqual([]);
    expect(s.texte).toMatch(/^Un seul signal ne suffit pas/);
  });

  it('Sam : VFC basse et record → contradiction, rien à changer', () => {
    const s = buildCoach(sam());
    expect(s.niveau).toBe('contradiction');
    expect(s.options).toEqual([]);
    expect(s.texte).toContain('mais tes charges progressent');
  });

  it('Inès : changement de montre → sources hétérogènes, pas de constat VFC', () => {
    const s = buildCoach(ines());
    expect(ids(s.constats)).toEqual(['sources_heterogenes']);
    expect(s.niveau).toBe('insuffisant');
  });

  it('Tom : 10 jours de santé → insuffisant avec ce qui manque', () => {
    const s = buildCoach(tom());
    expect(s.niveau).toBe('insuffisant');
    expect(s.manque.length).toBe(4);
    expect(s.texte).toContain('il manque');
    expect(s.options).toEqual([]);
  });

  it('Nora : forme basse déclarée seule → carte « Tu as indiqué une forme basse »', () => {
    const s = buildCoach(nora());
    expect(s).toMatchObject({ niveau: 'adaptation', motif: 'declaration' });
    expect(s.titre).toBe('Tu as indiqué une forme basse');
    expect(s.options).toHaveLength(5);
    expect(s.familles).toEqual(['ressenti']);
  });

  it('Paul : 11 jours sur 14 → phrase « professionnel » ; 9 jours → pas de phrase', () => {
    expect(buildCoach(paul(10)).professionnel).toBe(COACH_PRO_TEXT);
    expect(buildCoach(paul(8)).professionnel).toBeNull();
    // Jamais sur un jour isolé, même avec un historique chargé, sans convergence aujourd'hui.
    expect(buildCoach({ ...marc(), history: paul(13).history }).professionnel).toBeNull();
  });

  it('Zoé : déficit en contexte dans le texte, pas compté dans les familles', () => {
    const s = buildCoach(zoe());
    expect(s.niveau).toBe('adaptation');
    expect(s.familles).toEqual(['performance', 'sommeil']);
    expect(s.familles).not.toContain('contexte');
    expect(s.texte).toContain('À noter : Kinetic estime');
  });

  it('aucune donnée : insuffisant ; données calmes : stable', () => {
    expect(buildCoach(input()).niveau).toBe('insuffisant');
    const calm = input({
      healthDays: healthDays(34, (i) => ({ hrv: refHrv(i), rhr: 55, sleepMin: 450, by: 'garmin' })),
      checkIns: checkIn(0, { energy: 3, soreness: 'light', sleep: 'ok' }),
    });
    const s = buildCoach(calm);
    expect(s.niveau).toBe('stable');
    expect(s.options).toEqual([]);
    expect(s.confiance).toBeNull();
  });

  it('deux familles sans la performance → piste, sans option de séance', () => {
    const s = buildCoach(
      input({
        healthDays: healthDays(34, (i) => ({
          hrv: i < 7 ? 47 : refHrv(i),
          sleepMin: i < 3 ? 330 : 450,
          by: 'garmin',
        })),
        sessions: squatHistory([[100, 5, 8]], [[[100, 5, 8]], [[100, 5, 8]]]),
      }),
    );
    expect(s.niveau).toBe('piste');
    expect(s.options).toEqual([]);
    expect(s.texte).toContain('pas assez net');
  });

  it('sans séance de référence : trois familles indépendantes → adaptation', () => {
    const s = buildCoach(
      input({
        healthDays: healthDays(34, (i) => ({
          hrv: i < 7 ? 50 : refHrv(i),
          sleepMin: i < 3 ? 400 : 480,
          by: 'garmin',
        })),
        checkIns: { ...checkIn(0, { energy: 2 }), ...checkIn(1, { energy: 2 }) },
      }),
    );
    expect(s.poids).toMatchObject({ performance: 0, physiologie: 1, sommeil: 1, ressenti: 1 });
    expect(s.motif).toBe('convergence');
  });

  it('en forme déclarée et montre nettement basse → contradiction', () => {
    const s = buildCoach({
      ...marc(),
      checkIns: checkIn(0, { energy: 5, soreness: 'none', sleep: 'good' }),
    });
    expect(s.niveau).toBe('contradiction');
  });

  it('forme basse déclarée respectée même si les charges progressent', () => {
    const s = buildCoach({ ...sam(), checkIns: nora().checkIns });
    expect(s.motif).toBe('declaration');
  });

  it('constats triés : poids décroissant puis famille', () => {
    const s = buildCoach(zoe());
    const p = s.constats.map((c) => c.poids);
    expect([...p].sort((a, b) => b - a)).toEqual(p);
    expect(s.constats.at(-1)!.id).toBe('deficit_marque');
  });

  it('date invalide : pas d’exception', () => {
    expect(() => buildCoach(input({ now: new Date('x') }))).not.toThrow();
  });
});

describe('historique des niveaux (persistance)', () => {
  it('un niveau par jour, 120 jours gardés (bilan des conseils), entrées invalides ignorées', () => {
    let h = recordCoachDay(null, day(1), 'piste');
    h = recordCoachDay(h, TODAY, 'stable');
    h = recordCoachDay(h, TODAY, 'adaptation');
    expect(h).toEqual([
      { day: day(1), niveau: 'piste' },
      { day: TODAY, niveau: 'adaptation' },
    ]);
    const long = Array.from({ length: 130 }, (_, i) => ({ day: day(i + 1), niveau: 'stable' }));
    const kept = recordCoachDay(
      [...long, { day: 'x', niveau: 'stable' }, { day: TODAY, niveau: 'zzz' }],
      TODAY,
      'piste',
    );
    expect(kept).toHaveLength(120);
    expect(kept.at(-1)).toEqual({ day: TODAY, niveau: 'piste' });
  });
});

describe('textes', () => {
  it('lexique interdit : repéré sans accents ni majuscules', () => {
    expect(forbiddenIn('Fatigue accumulée détectée')).toEqual(['detecte', 'fatigue accumulee']);
    expect(forbiddenIn('Ton corps récupère moins bien')).toEqual(['ton corps']);
    expect(forbiddenIn('Deload recommandé')).toEqual(['deload recommande']);
    expect(forbiddenIn('Tu as indiqué une forme basse.')).toEqual([]);
    expect(COACH_FORBIDDEN).toContain('surentrainement');
  });

  it('aucun texte fixe ne contient un mot interdit', () => {
    const fixed = [
      ...COACH_LIMITES,
      COACH_PRO_TEXT,
      ...Object.values(OPTION_TEXTS).flatMap((o) => [o.libelle, o.detail]),
      ...Object.values(NATURE_LABELS),
    ];
    for (const t of fixed) expect(forbiddenIn(t), t).toEqual([]);
  });

  it('formats', () => {
    expect(fmtMinutes(340)).toBe('5 h 40');
    expect(fmtMinutes(360)).toBe('6 h');
    expect(fmtDay('2026-11-03')).toBe('3 nov.');
    expect(fmtDay('bad')).toBe('bad');
    expect(signed(-6.04, 1)).toBe('−6');
    expect(signed(3.25, 1)).toBe('+3,3');
    expect(signed(0)).toBe('0');
    expect(exerciseLabel('  Développé\n couché ', 'bench')).toBe('Développé couché');
    expect(exerciseLabel(undefined, 'squat')).toBe('squat');
  });
});

describe('adaptPlan (par-dessus planNextLoad, inchangé)', () => {
  const base = (patch: Partial<LoadPlan> = {}): LoadPlan => ({
    weightKg: 102.5,
    reps: 8,
    rpe: 8,
    action: 'add_load',
    reason: 'r',
    details: ['d'],
    referenceLabel: '100 × 12',
    referenceWeightKg: 100,
    minReps: 8,
    maxReps: 12,
    ...patch,
  });

  it('normal : le plan tel quel (même objet)', () => {
    const p = base();
    expect(adaptPlan(p, 'normal')).toBe(p);
  });

  it('garder : charge de la référence, reps de la référence (sinon haut de fourchette)', () => {
    expect(adaptPlan(base(), 'garder', { referenceReps: 12 })).toMatchObject({
      weightKg: 100,
      reps: 12,
    });
    expect(adaptPlan(base(), 'garder')).toMatchObject({ weightKg: 100, reps: 12 });
    const reps = base({ action: 'add_reps', weightKg: 100, reps: 10 });
    expect(adaptPlan(reps, 'garder', { referenceReps: 9 })).toMatchObject({
      weightKg: 100,
      reps: 9,
    });
    expect(adaptPlan(reps, 'garder')).toMatchObject({ reps: 9 });
    const hold = base({ action: 'hold', weightKg: 100, reps: 8 });
    expect(adaptPlan(hold, 'garder')).toMatchObject({ weightKg: 100, reps: 8 });
    expect(adaptPlan(hold, 'garder').details.at(-1)).toContain('même charge');
  });

  it('rpe_moins_1 : RPE −1 (pas sous 6, jamais plus haute), une rep de moins dans la fourchette', () => {
    expect(adaptPlan(base({ reps: 10 }), 'rpe_moins_1')).toMatchObject({ rpe: 7, reps: 9 });
    expect(adaptPlan(base({ reps: 8 }), 'rpe_moins_1')).toMatchObject({ reps: 8 });
    expect(adaptPlan(base({ rpe: 6.5 }), 'rpe_moins_1').rpe).toBe(6);
    expect(adaptPlan(base({ rpe: 5 }), 'rpe_moins_1').rpe).toBe(5);
  });

  it('alleger_10 sur une charge déjà réduite : jamais deux fois −10 %', () => {
    const light = base({ action: 'deload', weightKg: 90, referenceWeightKg: 100 });
    expect(adaptPlan(light, 'alleger_10', { incrementKg: 2.5 }).weightKg).toBe(90);
  });

  it('alleger_10 : −10 % au pas ; moins_une_serie : plan inchangé', () => {
    expect(adaptPlan(base({ weightKg: 100 }), 'alleger_10', { incrementKg: 2.5 }).weightKg).toBe(
      90,
    );
    expect(adaptPlan(base(), 'moins_une_serie')).toMatchObject({ weightKg: 102.5, reps: 8 });
  });

  it('la raison dit ce qui change : jamais « on ajoute 2,5 kg » sur une charge allégée', () => {
    const up = base({ reason: 'Fourchette 8-12 remplie : on ajoute 2,5 kg.' });
    expect(adaptPlan(up, 'alleger_10', { incrementKg: 2.5 }).reason).toBe(
      'Séance adaptée : 90 kg × 8 au lieu de 102,5 kg × 8.',
    );
    expect(adaptPlan(up, 'garder', { referenceReps: 12 }).reason).toBe(
      'Séance adaptée : 100 kg × 12 au lieu de 102,5 kg × 8.',
    );
    const bodyweight = base({ action: 'add_reps', weightKg: 0, referenceWeightKg: 0, reps: 11 });
    expect(adaptPlan(bodyweight, 'garder', { referenceReps: 10 }).reason).toBe(
      'Séance adaptée : 10 reps au lieu de 11 reps.',
    );
    // Rien ne change dans la charge ni les reps : la raison du plan reste.
    expect(adaptPlan(up, 'moins_une_serie').reason).toBe(up.reason);
    // Charge déjà réduite par le coach : pas « même charge que la dernière fois ».
    const light = base({ action: 'deload', weightKg: 90, reason: 'Décharge' });
    for (const choix of ['garder', 'moins_de_series'] as const) {
      const p = adaptPlan(light, choix);
      expect(p).toMatchObject({ weightKg: 90, reason: 'Décharge' });
      expect(p.details.at(-1), choix).not.toContain('même charge');
    }
  });

  it('alleger_10 sur une petite charge : charge gardée, et la puce le dit', () => {
    const small = base({ action: 'hold', weightKg: 5, referenceWeightKg: 5 });
    const kept = adaptPlan(small, 'alleger_10', { incrementKg: 2.5 });
    expect(kept.weightKg).toBe(5); // plus jamais 2,5 kg (−50 %) annoncé « −10 % »
    expect(kept.details.at(-1)).toContain('on garde la charge');
    expect(kept.details.join(' ')).not.toContain('−10 %');
    // Une hausse prévue ne survit pas à l'allègement : au plus la charge de la dernière fois.
    const up = base({ action: 'add_load', weightKg: 7.5, referenceWeightKg: 5 });
    expect(adaptPlan(up, 'alleger_10', { incrementKg: 2.5 }).weightKg).toBe(5);
    // Assez lourd : −10 % comme avant.
    const heavy = adaptPlan(base(), 'alleger_10', { incrementKg: 2.5 });
    expect(heavy.weightKg).toBe(90);
    expect(heavy.details.at(-1)).toContain('−10 %');
  });

  it('adaptSetCount : une série de moins (au moins une) pour moins_une_serie et alleger_10', () => {
    expect(adaptSetCount(4, 'moins_une_serie')).toBe(3);
    expect(adaptSetCount(4, 'alleger_10')).toBe(3);
    expect(adaptSetCount(1, 'alleger_10')).toBe(1);
    expect(adaptSetCount(4, 'garder')).toBe(4);
    expect(adaptSetCount(Number.NaN, 'normal')).toBe(0);
  });

  it('sur un vrai plan : planNextLoad ne change pas, l’adaptation est au-dessus', () => {
    const ctx = {
      lastSessions: [
        {
          sessionId: 'a',
          startedAt: '2026-12-01T18:00:00Z',
          sets: [{ weightKg: 100, reps: 12, rpe: 8 }],
        },
      ],
      range: { min: 8, max: 12 },
      targetRpe: 8,
      equipment: 'barbell',
    };
    const plan = planNextLoad(ctx);
    const before = JSON.stringify(plan);
    const head = headSetOf(ctx.lastSessions[0]!.sets)!;
    const kept = adaptPlan(plan, 'garder', { referenceReps: head.reps });
    expect(JSON.stringify(plan)).toBe(before);
    expect(plan.action).toBe('add_load');
    expect(kept).toMatchObject({ weightKg: 100, reps: 12 });
    expect(JSON.stringify(planNextLoad(ctx))).toBe(before);
  });
});
