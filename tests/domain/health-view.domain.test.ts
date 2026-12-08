/**
 * Apple Santé via Raccourcis, lot B (affichage) : cartes Récupération (tendances FC repos /
 * VFC, conseil, mini-barres, journal Activités), état du dernier import (Profil), métriques
 * de la montre sur une séance (Séances). Toutes les dates sont LOCALES.
 */
import { describe, it, expect } from 'vitest';
import {
  HEALTH_ALERT,
  HEALTH_LIMITS,
  HEALTH_SESSION_LIMITS,
  activityRows,
  activityWeek,
  hasHealthDays,
  healthSessionMetric,
  lastImportLabel,
  localMinute,
  recoveryAdvice,
  vitalBars,
  vitalLabel,
  vitalTrend,
  watchMetricLabel,
  sessionKcalLabel,
  type VitalTrend,
} from '@kinetic/core';

const NOW = new Date(2026, 11, 7, 20, 0); // lundi 7 déc. 2026, 20 h
const day = (offset: number): string => localMinute(new Date(2026, 11, 7 + offset)).slice(0, 10);

describe('vitalTrend : valeurs synchronisées non fiables', () => {
  it('ignore les valeurs hors bornes ou non numériques', () => {
    const days = {
      [day(0)]: { rhr: 60 },
      [day(-1)]: { rhr: 61 },
      [day(-2)]: { rhr: 62 },
      [day(-3)]: { rhr: 9999 },
      [day(-4)]: { rhr: '58' },
      [day(-5)]: { rhr: Number.NaN },
    };
    expect(vitalTrend(days, 'rhr', NOW)).toEqual({ avg: 61, delta: null, n: 3 });
  });
});

describe('recoveryAdvice', () => {
  const t = (avg: number, delta: number | null): VitalTrend => ({ avg, delta, n: 7 });

  it(`FC au repos en hausse de ${HEALTH_ALERT.rhrRise} bpm ou plus : à surveiller`, () => {
    expect(recoveryAdvice(t(61, 3), t(50, 0))).toEqual({
      tone: 'watch',
      text: 'FC au repos en hausse : pense à mieux récupérer.',
    });
    expect(recoveryAdvice(t(61, 2.4), t(50, 0)).tone).toBe('ok');
  });

  it('même arrondi que le chiffre affiché : « +3 bpm » n’est jamais « stable »', () => {
    // +2,6 bpm s'affiche « +3 bpm » : le conseil doit le signaler aussi.
    const up = t(58, 2.6);
    expect(vitalLabel(up, 'bpm')).toBe('58 bpm · +3 bpm vs semaine d’avant');
    expect(recoveryAdvice(up, t(50, 0)).tone).toBe('watch');
    // +2,4 bpm s'affiche « +2 bpm » : stable.
    expect(vitalLabel(t(58, 2.4), 'bpm')).toBe('58 bpm · +2 bpm vs semaine d’avant');
    expect(recoveryAdvice(t(58, 2.4), t(50, 0)).tone).toBe('ok');
  });

  it(`VFC en baisse de ${HEALTH_ALERT.hrvDropPct} % ou plus : à surveiller`, () => {
    // 45 contre 50 la semaine d'avant : −10 %.
    expect(recoveryAdvice(t(58, 0), t(45, -5))).toEqual({
      tone: 'watch',
      text: 'VFC en baisse : ton corps récupère moins bien, vas-y doucement.',
    });
    // 45,5 contre 50 : −9 %.
    expect(recoveryAdvice(t(58, 0), t(45.5, -4.5)).tone).toBe('ok');
  });

  it('les deux à la fois', () => {
    expect(recoveryAdvice(t(62, 4), t(40, -8)).text).toBe(
      'FC au repos en hausse et VFC en baisse : accorde-toi une journée calme.',
    );
  });

  it('stable', () => {
    expect(recoveryAdvice(t(58, -1), t(50, 2))).toEqual({
      tone: 'ok',
      text: 'Tes signaux de récupération sont stables.',
    });
    expect(recoveryAdvice(t(58, -1), null).tone).toBe('ok');
  });

  it('pas encore de tendance (moins de 2 semaines de mesures)', () => {
    const wait = { tone: 'wait', text: 'Encore quelques jours de mesures pour voir une tendance.' };
    expect(recoveryAdvice(null, null)).toEqual(wait);
    expect(recoveryAdvice(t(58, null), t(50, null))).toEqual(wait);
  });
});

describe('vitalLabel', () => {
  it('moyenne arrondie, écart signé avec un vrai signe moins', () => {
    expect(vitalLabel({ avg: 57.6, delta: -2.2, n: 7 }, 'bpm')).toBe(
      '58 bpm · −2 bpm vs semaine d’avant',
    );
    // L'écart porte son unité : « −10 ms », jamais un « −10 » qu'on lirait en %.
    expect(vitalLabel({ avg: 48, delta: 3.4, n: 7 }, 'ms')).toBe(
      '48 ms · +3 ms vs semaine d’avant',
    );
    expect(vitalLabel({ avg: 38, delta: -10, n: 7 }, 'ms')).toBe(
      '38 ms · −10 ms vs semaine d’avant',
    );
    expect(vitalLabel({ avg: 48, delta: 0.3, n: 7 }, 'ms')).toBe(
      '48 ms · stable vs semaine d’avant',
    );
    expect(vitalLabel({ avg: 48, delta: null, n: 4 }, 'ms')).toBe('48 ms');
    expect(vitalLabel(null, 'ms')).toBe('—');
  });
});

describe('vitalBars', () => {
  it('14 jours du plus ancien au plus récent, trous à null, hors bornes à null', () => {
    const bars = vitalBars(
      { [day(0)]: { hrv: 50 }, [day(-13)]: { hrv: 40 }, [day(-2)]: { hrv: 5000 } },
      'hrv',
      NOW,
    );
    expect(bars).toHaveLength(14);
    expect(bars[0]).toBe(40);
    expect(bars[13]).toBe(50);
    expect(bars[11]).toBeNull();
    expect(bars.filter((b) => b !== null)).toHaveLength(2);
  });

  it('données absentes ou illisibles : que des trous', () => {
    expect(vitalBars(null, 'rhr', NOW)).toEqual(Array(14).fill(null));
    expect(vitalBars([1, 2], 'rhr', NOW)).toEqual(Array(14).fill(null));
  });
});

describe('hasHealthDays', () => {
  it('vrai seulement avec au moins une valeur affichable', () => {
    expect(hasHealthDays(null)).toBe(false);
    expect(hasHealthDays({})).toBe(false);
    expect(hasHealthDays({ [day(0)]: { at: 'x' } })).toBe(false);
    expect(hasHealthDays({ [day(0)]: { steps: -5 } })).toBe(false);
    expect(hasHealthDays({ [day(0)]: { steps: 4200, at: 'x' } })).toBe(true);
    // Historique gardé : 63 jours depuis le coach transversal (35 avant) — 40 jours : gardé.
    expect(hasHealthDays({ [day(-40)]: { rhr: 58 } })).toBe(true);
    expect(hasHealthDays({ [day(-70)]: { rhr: 58 } })).toBe(false);
  });
});

describe('activityWeek', () => {
  it('7 derniers jours, le plus récent en tête, jours vides retirés', () => {
    const rows = activityWeek(
      {
        [day(0)]: { steps: 4200, kcal: 210, exMin: 12 },
        [day(-1)]: { steps: 8532 },
        [day(-3)]: { kcal: 400 },
        [day(-7)]: { steps: 9000 }, // il y a 8 jours : hors fenêtre
        [day(-2)]: { steps: 250_000 }, // hors bornes : ignoré
      },
      NOW,
    );
    expect(rows).toEqual([
      { day: day(0), label: 'Aujourd’hui', steps: 4200, kcal: 210, exMin: 12 },
      { day: day(-1), label: 'Hier', steps: 8532, kcal: null, exMin: null },
      { day: day(-3), label: 'ven. 4', steps: null, kcal: 400, exMin: null },
    ]);
  });

  it('rien : liste vide', () => {
    expect(activityWeek(undefined, NOW)).toEqual([]);
  });
});

describe('activityRows', () => {
  it('libellés fermés, minutes et kcal, plus récentes d’abord, 14 jours au plus', () => {
    const rows = activityRows(
      [
        { id: 'a', start: `${day(-1)}T07:00`, end: `${day(-1)}T07:42`, type: 'marche', kcal: 180 },
        { id: 'b', start: `${day(0)}T18:00`, end: `${day(0)}T18:30`, type: 'course' },
        { id: 'c', start: `${day(-20)}T18:00`, end: `${day(-20)}T18:30`, type: 'velo' },
        { id: 'd', start: `${day(0)}T09:00`, end: `${day(0)}T09:20`, type: '<img onerror>' },
        { id: 'e', start: 'n’importe quoi', end: `${day(0)}T09:20`, type: 'yoga' },
        { id: 'f', start: `${day(0)}T10:00`, end: `${day(0)}T09:00`, type: 'yoga' },
        null,
      ],
      NOW,
    );
    expect(rows).toEqual([
      { id: 'b', text: 'Aujourd’hui · Course · 30\u00a0min' },
      { id: 'd', text: 'Aujourd’hui · Activité · 20\u00a0min' },
      { id: 'a', text: 'Hier · Marche · 42\u00a0min · 180\u00a0kcal' },
    ]);
  });

  it('jour de l’activité en tête : « ven. 4 » au-delà d’hier', () => {
    const rows = activityRows(
      [{ id: 'a', start: `${day(-3)}T07:00`, end: `${day(-3)}T07:45`, type: 'marche' }],
      NOW,
    );
    expect(rows).toEqual([{ id: 'a', text: 'ven. 4 · Marche · 45\u00a0min' }]);
  });

  it('donnée altérée : doublons d’identifiant et activités futures retirés', () => {
    const rows = activityRows(
      [
        { id: 'a', start: `${day(0)}T07:00`, end: `${day(0)}T07:30`, type: 'marche' },
        { id: 'a', start: `${day(-1)}T07:00`, end: `${day(-1)}T07:20`, type: 'course' },
        // Plus tard dans la journée (20 h ici) ou un autre jour à venir : refusées.
        { id: 'f1', start: `${day(0)}T21:00`, end: `${day(0)}T21:30`, type: 'yoga' },
        { id: 'f2', start: `${day(13)}T07:00`, end: `${day(13)}T08:00`, type: 'yoga' },
      ],
      NOW,
    );
    expect(rows).toEqual([{ id: 'a', text: 'Aujourd’hui · Marche · 30\u00a0min' }]);
  });

  it('pas une liste : vide', () => {
    expect(activityRows({ a: 1 }, NOW)).toEqual([]);
  });
});

describe('lastImportLabel', () => {
  it('aujourd’hui, hier, date courte, jamais', () => {
    expect(lastImportLabel(new Date(2026, 11, 7, 8, 2).toISOString(), NOW)).toBe(
      'Dernier import : aujourd’hui à 8 h 02',
    );
    expect(lastImportLabel(new Date(2026, 11, 6, 21, 40).toISOString(), NOW)).toBe(
      'Dernier import : hier à 21 h 40',
    );
    expect(lastImportLabel(new Date(2026, 10, 28, 7, 0).toISOString(), NOW)).toBe(
      'Dernier import : le 28 nov. à 7 h 00',
    );
    expect(lastImportLabel(null, NOW)).toBe('Jamais importé');
    expect(lastImportLabel('pas une date', NOW)).toBe('Jamais importé');
  });
});

describe('healthSessionMetric (Séances)', () => {
  it('garde des nombres bornés, rien d’autre', () => {
    expect(healthSessionMetric({ kcal: 312.4, hrAvg: 128, at: 'x', extra: '<b>' })).toEqual({
      kcal: 312,
      hrAvg: 128,
    });
    expect(healthSessionMetric({ kcal: null, hrAvg: 128 })).toEqual({ kcal: null, hrAvg: 128 });
    expect(healthSessionMetric({ kcal: 312 })).toEqual({ kcal: 312, hrAvg: null });
    expect(healthSessionMetric({ kcal: HEALTH_SESSION_LIMITS.kcal.max + 1, hrAvg: 500 })).toBe(
      null,
    );
    expect(healthSessionMetric({ kcal: '312', hrAvg: '128' })).toBeNull();
    expect(healthSessionMetric(null)).toBeNull();
    expect(healthSessionMetric([312])).toBeNull();
  });

  it('mêmes bornes que la lecture du lien (deux tables, mêmes valeurs)', () => {
    // Deux constantes : le lot de l'import Santé ne charge pas celui de l'historique.
    expect(HEALTH_LIMITS.sessionKcal).toEqual(HEALTH_SESSION_LIMITS.kcal);
    expect(HEALTH_LIMITS.sessionHr).toEqual(HEALTH_SESSION_LIMITS.hr);
  });

  it('séance déplacée après l’import : la mesure (ancien créneau) n’est plus montrée', () => {
    const start = new Date(2026, 11, 7, 18, 30).toISOString();
    const m = { kcal: 312, hrAvg: 128, start, at: 'x' };
    expect(healthSessionMetric(m, start)).toEqual({ kcal: 312, hrAvg: 128 });
    // Moins d'une minute d'écart (arrondi de la saisie) : même créneau.
    expect(healthSessionMetric(m, new Date(2026, 11, 7, 18, 30, 40).toISOString())).not.toBeNull();
    expect(healthSessionMetric(m, new Date(2026, 11, 7, 16, 0).toISOString())).toBeNull();
    expect(healthSessionMetric(m, new Date(2026, 11, 6, 18, 30).toISOString())).toBeNull();
    // Début illisible (donnée synchronisée) : refusée.
    expect(healthSessionMetric({ ...m, start: '<b>' }, start)).toBeNull();
    // Mesure d'avant ce champ (sans `start`) : montrée comme avant.
    expect(healthSessionMetric({ kcal: 312, at: 'x' }, start)).toEqual({ kcal: 312, hrAvg: null });
  });

  it('libellés : « Montre : 312 kcal · FC moy. 128 » et calories de la ligne résumé', () => {
    expect(watchMetricLabel({ kcal: 312, hrAvg: 128 })).toBe('Montre : 312 kcal · FC moy. 128');
    expect(watchMetricLabel({ kcal: null, hrAvg: 128 })).toBe('Montre : FC moy. 128');
    expect(watchMetricLabel({ kcal: 312, hrAvg: null })).toBe('Montre : 312 kcal');
    expect(watchMetricLabel(null)).toBe('');
    // Ligne résumé : la mesure de la montre remplace l'estimation (« ~ »).
    expect(sessionKcalLabel(280, { kcal: 312, hrAvg: null })).toBe('312 kcal');
    expect(sessionKcalLabel(280, { kcal: null, hrAvg: 128 })).toBe('~280 kcal');
    expect(sessionKcalLabel(280, null)).toBe('~280 kcal');
    expect(sessionKcalLabel(undefined, null)).toBe('');
    expect(sessionKcalLabel(0, null)).toBe('');
  });
});
