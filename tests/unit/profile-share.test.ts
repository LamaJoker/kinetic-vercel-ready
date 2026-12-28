import { describe, it, expect } from 'vitest';
import {
  encodeProfile,
  decodeProfile,
  type SharedProfile,
} from '../../packages/core/src/domain/profile-share.domain.js';

const sample: SharedProfile = {
  pseudo: 'Valentin',
  level: 7,
  streak: 21,
  totalSessions: 142,
  bestLifts: [
    { name: 'Back Squat', weightKg: 160, reps: 3, e1rmKg: 176 },
    { name: 'Bench Press', weightKg: 110, reps: 5, e1rmKg: 128.3 },
    { name: 'Deadlift', weightKg: 200, reps: 2, e1rmKg: 213.3 },
  ],
};

describe('encodeProfile / decodeProfile', () => {
  it('roundtrip identité', () => {
    const token = encodeProfile(sample);
    const decoded = decodeProfile(token);
    expect(decoded).not.toBeNull();
    expect(decoded!.pseudo).toBe(sample.pseudo);
    expect(decoded!.level).toBe(sample.level);
    expect(decoded!.streak).toBe(sample.streak);
    expect(decoded!.totalSessions).toBe(sample.totalSessions);
    expect(decoded!.bestLifts).toEqual(sample.bestLifts);
  });

  it('jeton court, préfixé kp2.', () => {
    const squat = { name: 'Squat', weightKg: 140, reps: 5, e1rmKg: 163.3 };
    expect(encodeProfile({ ...sample, bestLifts: [squat] })).toBe(
      'kp2.Valentin.7.21.142.Squat.140.5.163_3.z',
    );
  });

  it('refuse un token invalide', () => {
    expect(decodeProfile('garbage')).toBeNull();
    expect(decodeProfile('v1.abc')).toBeNull(); // mauvais préfixe
    expect(decodeProfile('kp1.!!!')).toBeNull(); // base64 invalide
    // Coupé en route, où que ce soit (« z » ferme le lien, « zoe » ne doit pas tromper).
    for (const pseudo of [sample.pseudo, 'zoe']) {
      const whole = encodeProfile({ ...sample, pseudo });
      expect(decodeProfile(whole)!.pseudo).toBe(pseudo);
      for (let n = 0; n < whole.length; n++) expect(decodeProfile(whole.slice(0, n))).toBeNull();
    }
  });

  it('tronque le pseudo à 32 caractères', () => {
    const long = 'a'.repeat(80);
    const decoded = decodeProfile(encodeProfile({ ...sample, pseudo: long }));
    expect(decoded!.pseudo.length).toBe(32);
  });

  it('limite à 10 best lifts', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      name: `ex-${i}`,
      weightKg: 100,
      reps: 5,
      e1rmKg: 116,
    }));
    const decoded = decodeProfile(encodeProfile({ ...sample, bestLifts: many }));
    expect(decoded!.bestLifts.length).toBe(10);
  });

  it('clamp les valeurs aberrantes', () => {
    const ugly = decodeProfile(
      encodeProfile({
        ...sample,
        level: 9999,
        streak: -5,
        totalSessions: 10_000_000,
      }),
    );
    expect(ugly!.level).toBeLessThanOrEqual(99);
    expect(ugly!.streak).toBeGreaterThanOrEqual(0);
    expect(ugly!.totalSessions).toBeLessThanOrEqual(99999);
  });
});

describe('ce qui part et ce qui arrive', () => {
  it('garde le nom entier de l’exercice (60 caractères), sur une seule ligne', () => {
    const lift = { weightKg: 60, reps: 8, e1rmKg: 76 };
    const name = 'Développé couché aux haltères\nprise neutre, banc incliné';
    const back = decodeProfile(encodeProfile({ ...sample, bestLifts: [{ ...lift, name }] }))!;
    expect(back.bestLifts[0]!.name).toBe(
      'Développé couché aux haltères prise neutre, banc incliné',
    );
  });

  it('un emoji coupé en deux par la limite ne casse pas le lien', () => {
    const pseudo = `${'a'.repeat(31)}💪`;
    expect(decodeProfile(encodeProfile({ ...sample, pseudo }))!.pseudo).toBe(pseudo);
    const broken = pseudo.slice(0, 32); // moitié d'emoji
    expect(decodeProfile(encodeProfile({ ...sample, pseudo: broken }))!.pseudo).toBe(
      'a'.repeat(31),
    );
  });

  it('lignes sans nom ou illisibles : écartées, dans les anciens liens aussi', () => {
    const wire = { p: 'Lea', l: 'x', b: [null, 3, { i: '' }, { i: {} }, { i: 'Squat', w: 'NaN' }] };
    const old = `kp1.${Buffer.from(JSON.stringify(wire)).toString('base64url')}`;
    for (const token of [old, 'kp2.Lea.x.0.0.7.1.2.3.Squat.z']) {
      expect(decodeProfile(token)).toEqual({
        pseudo: 'Lea',
        level: 1,
        streak: 0,
        totalSessions: 0,
        bestLifts: [{ name: 'Squat', weightKg: 0, reps: 1, e1rmKg: 0 }],
      });
    }
  });

  it('lien d’avant : lu comme les nouveaux', () => {
    const b = sample.bestLifts.map((x) => ({ i: x.name, w: x.weightKg, r: x.reps, e: x.e1rmKg }));
    const wire = { p: 'Valentin', l: 7, k: 21, t: 142, b };
    const old = `kp1.${Buffer.from(JSON.stringify(wire)).toString('base64url')}`;
    expect(decodeProfile(old)).toEqual(sample);
  });
});
