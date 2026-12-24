/**
 * Exports réels de Strong et Hevy : durée de séance, points-virgules et virgules décimales
 * (téléphone en français), unités par ligne, mois écrits en lettres.
 */
import { describe, expect, it } from 'vitest';
import {
  minutesOf,
  parseHevyCsv,
  parseStrongCsv,
  readLocalDateTime,
} from '../../apps/web/src/lib/training/import.js';

const local = (y: number, m: number, d: number, h: number, min: number) =>
  new Date(y, m - 1, d, h, min).toISOString();

describe('Strong', () => {
  it('garde la durée de la séance', () => {
    const [s] = parseStrongCsv(
      'Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,Workout Duration,RPE\n' +
        '2026-11-02 18:30:00,Push,Squat,1,70,8,0,0,,,1h 5m,8\n',
    ).bundle.sessions;
    expect(s).toMatchObject({
      durationMin: 65,
      startedAt: local(2026, 11, 2, 18, 30),
      endedAt: local(2026, 11, 2, 19, 35),
    });
  });

  it('points-virgules, virgules décimales, livres et durée en secondes', () => {
    const { bundle, skipped } = parseStrongCsv(
      'Workout #;Date;Workout Name;Duration (sec);Exercise Name;Set Order;Weight (kg);Reps;RPE;Distance (meters);Seconds;Notes\n' +
        '1;2026-11-02 18:30:00;Push;3120;Squat;1;62,5;8;8,5;;;"lourd; mais propre"\n' +
        '1;2026-11-02 18:30:00;Push;3120;Rameur;1;;;;500;120;\n',
    );
    expect(skipped).toBe(0);
    expect(bundle.sessions).toHaveLength(1);
    expect(bundle.sessions[0]).toMatchObject({ durationMin: 52 });
    expect(bundle.sessions[0]!.entries[0]!.sets[0]).toMatchObject({ weightKg: 62.5, rpe: 8.5 });
    expect(bundle.sessions[0]!.entries[1]!.sets[0]).toMatchObject({
      distanceM: 500,
      durationSec: 120,
    });
  });

  it('unité écrite sur chaque ligne', () => {
    const { bundle } = parseStrongCsv(
      'Date;Workout Name;Exercise Name;Set Order;Weight;Weight Unit;Reps;RPE;Distance;Distance Unit;Seconds\n' +
        '2026-11-02 18:30:00;Push;Squat;1;100;lbs;8;;;;\n' +
        '2026-11-02 18:30:00;Push;Course;1;;;;;2;km;600\n',
    );
    const [squat, run] = bundle.sessions[0]!.entries;
    expect(squat!.sets[0]!.weightKg).toBe(45.36);
    expect(run!.sets[0]).toMatchObject({ distanceM: 2000 });
  });

  it('durées : illisible, nulle ou de plus de 24 h → aucune', () => {
    expect(['1h', '52m', '1h 5m', '3900', '90s'].map(minutesOf)).toEqual([60, 52, 65, 65, 2]);
    expect(['', '0', '0s', 'abc', '99h'].map(minutesOf)).toEqual(Array(5).fill(undefined));
  });
});

describe('Hevy', () => {
  const HEAD = 'title,start_time,end_time,exercise_title,set_index,set_type,weight_kg,reps,rpe\n';

  it('mois en lettres, avec la durée', () => {
    const { bundle } = parseHevyCsv(
      HEAD + 'Jambes,"5 févr. 2025, 07:05","5 févr. 2025, 08:15",Squat,0,normal,80,5,8\n',
    );
    expect(bundle.sessions[0]).toMatchObject({
      startedAt: local(2025, 2, 5, 7, 5),
      durationMin: 70,
    });
  });

  it('date illisible : ligne ignorée, jamais rangée à aujourd’hui', () => {
    const { bundle, skipped } = parseHevyCsv(HEAD + 'Jambes,plus tard,,Squat,0,normal,80,5,8\n');
    expect(bundle.sessions).toEqual([]);
    expect(skipped).toBe(1);
  });

  it('tous les mois, en français et en anglais', () => {
    const fr =
      'janv. févr. mars avr. mai juin juil. août sept. oct. nov. déc. janvier février avril juillet décembre';
    const frMonths = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 4, 7, 12];
    const en = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
    fr.split(' ').forEach((m, i) =>
      expect(readLocalDateTime(`8 ${m} 2025, 17:29`), m).toBe(local(2025, frMonths[i]!, 8, 17, 29)),
    );
    en.forEach((m, i) =>
      expect(readLocalDateTime(`8 ${m} 2025, 17:29`), m).toBe(local(2025, i + 1, 8, 17, 29)),
    );
    expect(readLocalDateTime('8 truc 2025, 17:29')).toBeNull();
  });
});
