/**
 * Partager son profil par un lien — jeton `kp1.` (share-link.domain).
 *
 * Contenu volontairement réduit : pseudo, niveau, série de jours, nombre de séances et
 * quelques meilleures charges (nom de l'exercice, charge, répétitions, 1RM estimée).
 */
import { decodeToken, encodeToken, sharedNumber, sharedText } from './share-link.domain.js';

export interface ProfileBestLift {
  /** Nom affiché de l'exercice : l'autre n'a pas forcément le même catalogue. */
  name: string;
  weightKg: number;
  reps: number;
  e1rmKg: number;
}

export interface SharedProfile {
  pseudo: string;
  level: number;
  streak: number;
  totalSessions: number;
  bestLifts: ProfileBestLift[];
}

const VERSION = 'kp1.';
const PSEUDO_MAX = 32;
const LIFT_MAX = 60;
const LIFTS_MAX = 10;

const whole = (value: unknown, min: number, max: number): number =>
  Math.floor(sharedNumber(value, min, max));
const kilos = (value: unknown, max: number): number =>
  Math.round(sharedNumber(value, 0, max) * 10) / 10;

export function encodeProfile(profile: SharedProfile): string {
  return encodeToken(VERSION, {
    p: sharedText(profile.pseudo, PSEUDO_MAX),
    l: whole(profile.level, 1, 99),
    k: whole(profile.streak, 0, 9999),
    t: whole(profile.totalSessions, 0, 99999),
    b: profile.bestLifts.slice(0, LIFTS_MAX).map((lift) => ({
      i: sharedText(lift.name, LIFT_MAX),
      w: kilos(lift.weightKg, 1500),
      r: whole(lift.reps, 1, 100),
      e: kilos(lift.e1rmKg, 2000),
    })),
  });
}

/** Profil d'un jeton ; `null` s'il est abîmé. Tout est vérifié : il vient d'ailleurs. */
export function decodeProfile(token: string): SharedProfile | null {
  const wire = decodeToken(VERSION, token);
  if (typeof wire?.['p'] !== 'string') return null;
  const lifts = Array.isArray(wire['b']) ? (wire['b'] as unknown[]) : [];
  return {
    pseudo: sharedText(wire['p'], PSEUDO_MAX),
    level: whole(wire['l'], 1, 99),
    streak: whole(wire['k'], 0, 9999),
    totalSessions: whole(wire['t'], 0, 99999),
    bestLifts: lifts
      .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
      .map((x) => ({
        name: sharedText(x['i'], LIFT_MAX),
        weightKg: kilos(x['w'], 1500),
        reps: whole(x['r'], 1, 100),
        e1rmKg: kilos(x['e'], 2000),
      }))
      .filter((x) => x.name)
      .slice(0, LIFTS_MAX),
  };
}
