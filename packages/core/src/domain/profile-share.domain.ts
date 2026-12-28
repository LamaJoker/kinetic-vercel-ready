/**
 * Partager son profil par un lien — jeton court `kp2.` (share-link.domain) :
 *
 *   kp2.Paul.14.23.187.Squat.140.5.163_3.z
 *
 * Contenu volontairement réduit : pseudo, niveau, série de jours, nombre de séances et
 * quelques meilleures charges (nom de l'exercice, charge, répétitions, 1RM estimée).
 *
 * Avant la 10.15.1, jeton `kp1.` : { p, l, k, t, b: [{ i, w, r, e }] }, dans le même ordre.
 */
import {
  decodeFields,
  decodeToken,
  encodeFields,
  sharedNumber,
  sharedText,
} from './share-link.domain.js';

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

const VERSION = 'kp2.';
const OLD_VERSION = 'kp1.';
const PSEUDO_MAX = 32;
const LIFT_MAX = 60;
const LIFTS_MAX = 10;

const whole = (value: unknown, min: number, max: number): number =>
  Math.floor(sharedNumber(value, min, max));
const kilos = (value: unknown, max: number): number =>
  Math.round(sharedNumber(value, 0, max) * 10) / 10;

export function encodeProfile(profile: SharedProfile): string {
  return encodeFields(VERSION, [
    sharedText(profile.pseudo, PSEUDO_MAX),
    whole(profile.level, 1, 99),
    whole(profile.streak, 0, 9999),
    whole(profile.totalSessions, 0, 99999),
    ...profile.bestLifts
      .slice(0, LIFTS_MAX)
      .flatMap((lift) => [
        sharedText(lift.name, LIFT_MAX),
        kilos(lift.weightKg, 1500),
        whole(lift.reps, 1, 100),
        kilos(lift.e1rmKg, 2000),
      ]),
  ]);
}

type Wire = Record<string, unknown>;

/** Champs du jeton court, rangés comme dans l'ancien. */
function readFields(token: string): Wire | null {
  const fields = decodeFields(VERSION, token);
  if (!fields) return null;
  const [p, l, k, t, ...lifts] = fields;
  const b: Wire[] = [];
  while (lifts.length) {
    const [i, w, r, e] = lifts.splice(0, 4);
    b.push({ i, w, r, e });
  }
  return { p, l, k, t, b };
}

/** Profil d'un jeton ; `null` s'il est abîmé. Tout est vérifié : il vient d'ailleurs. */
export function decodeProfile(token: string): SharedProfile | null {
  const wire = readFields(token) ?? (decodeToken(OLD_VERSION, token) as Wire | null);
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
