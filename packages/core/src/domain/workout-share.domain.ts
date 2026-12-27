/**
 * Partager une séance (un modèle) par un lien — jeton `v1.` (share-link.domain).
 *
 *   { n: nom, e: [{ i: exercice, s: séries, r: répétitions, p: RPE, w?: poids visé,
 *                   h?: 1 si la RPE a été réglée à la main, g?: numéro du superset,
 *                   x?: exercice créé par la personne qui partage }] }
 *
 * Les exercices du catalogue n'y sont que par leur identifiant : l'autre a les mêmes. Ceux
 * que l'on a créés soi-même y sont décrits, sinon l'autre ne verrait qu'un nom technique.
 * Champs facultatifs absents des liens d'avant la 10.15.1, et ignorés par une app plus ancienne.
 */
import {
  EQUIPMENT_OPTIONS,
  clampTemplateLine,
  cleanLabel,
  customExerciseId,
  foldLabel,
  type CustomExerciseInput,
  type ExerciseEquipment,
  type TemplateLine,
} from './template-editor.domain.js';
import { decodeToken, encodeToken, sharedNumber, sharedText } from './share-link.domain.js';
import { normalizeSupersets } from './superset.domain.js';

export interface SharedWorkout {
  name: string;
  /** `own` : exercice créé à la main, de quoi le recréer à l'identique. */
  exercises: ReadonlyArray<TemplateLine & { own?: CustomExerciseInput | undefined }>;
}

const VERSION = 'v1.';
/** Au-delà, ce n'est plus une séance. */
const MAX_EXERCISES = 40;

/** Jeton de la séance, sans adresse (shareWebLink, shareAppLink). */
export function encodeWorkout(workout: SharedWorkout): string {
  const groups = [...new Set(workout.exercises.map((ex) => ex.group))].filter(Boolean);
  return encodeToken(VERSION, {
    n: sharedText(workout.name, 60),
    e: workout.exercises.map(({ own, ...ex }) => ({
      i: ex.exerciseId,
      s: ex.sets,
      r: ex.targetReps,
      p: ex.targetRpe,
      // `undefined` : JSON.stringify n'écrit pas le champ.
      w: ex.targetWeightKg,
      h: ex.rpeChosen ? 1 : undefined,
      g: ex.group ? groups.indexOf(ex.group) + 1 : undefined,
      x: own && {
        n: sharedText(own.name, 60),
        m: own.muscles,
        q: own.equipment,
        c: own.incrementKg,
        u: own.measure,
        t: own.tension,
      },
    })),
  });
}

function decodeOwn(value: unknown): CustomExerciseInput | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const x = value as Record<string, unknown>;
  const name = cleanLabel(sharedText(x['n'], 60));
  if (!name) return undefined;
  const pick = <T extends string>(key: string, allowed: readonly T[]): T | undefined =>
    allowed.find((a) => a === x[key]);
  const measure = pick('u', ['reps', 'time', 'distance']);
  const tension = pick('t', ['stretch', 'contraction']);
  const muscles = Array.isArray(x['m']) ? (x['m'] as unknown[]) : [];
  return {
    name,
    muscles: muscles
      .filter((m): m is string => typeof m === 'string' && /^[a-z_]{2,20}$/.test(m))
      .slice(0, 6),
    equipment:
      pick(
        'q',
        EQUIPMENT_OPTIONS.map((o) => o.key as ExerciseEquipment),
      ) ?? 'other',
    incrementKg: sharedNumber(x['c'], 0.25, 50, 2.5),
    ...(measure ? { measure } : {}),
    ...(tension ? { tension } : {}),
  };
}

/** Séance d'un jeton ; `null` s'il est abîmé ou vide. Tout est vérifié : il vient d'ailleurs. */
export function decodeWorkout(token: string): SharedWorkout | null {
  const wire = decodeToken(VERSION, token);
  const list = wire?.['e'];
  if (typeof wire?.['n'] !== 'string' || !Array.isArray(list)) return null;
  const lines = (list as unknown[])
    .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
    // `in {}` : « constructor » et ses semblables, jamais des identifiants d'exercice.
    .filter(({ i }) => typeof i === 'string' && /^[\w.:-]{1,150}$/.test(i) && !(i in {}))
    .slice(0, MAX_EXERCISES)
    .map((e) => {
      const own = decodeOwn(e['x']);
      return {
        ...clampTemplateLine({
          exerciseId: e['i'] as string,
          sets: e['s'] as number,
          targetReps: e['r'] as number,
          targetRpe: e['p'] as number,
          rpeChosen: e['h'] === 1,
          targetWeightKg: e['w'] as number,
          group: typeof e['g'] === 'number' ? `ss${e['g']}` : '',
        }),
        ...(own ? { own } : {}),
      };
    });
  if (!lines.length) return null;
  return { name: sharedText(wire['n'], 60), exercises: normalizeSupersets(lines) };
}

export interface ReceivedWorkout {
  /** Lignes du modèle à enregistrer, et le nom de l'exercice de chacune. */
  lines: TemplateLine[];
  names: string[];
  /** Exercices que la personne n'a pas : à ajouter aux siens. */
  missing: Array<CustomExerciseInput & { id: string }>;
}

/** Lien d'avant la 10.15.1 : un exercice créé à la main n'y a que son identifiant. */
function named(id: string): string {
  const words = id.replace(/^custom-/, '').replace(/[-_]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * La séance reçue, avec les exercices de la personne qui la reçoit : le même identifiant,
 * sinon le même nom, sinon l'exercice décrit dans le lien, à créer chez elle.
 */
export function matchReceived(
  workout: SharedWorkout,
  known: ReadonlyArray<{ id: string; name: string }>,
): ReceivedWorkout {
  const names: string[] = [];
  const missing: ReceivedWorkout['missing'] = [];
  const lines = workout.exercises.map(({ own, ...line }) => {
    const all = [...known, ...missing];
    const sameId = all.find((e) => e.id === line.exerciseId);
    const made: CustomExerciseInput | undefined =
      own ??
      (!sameId && line.exerciseId.startsWith('custom-')
        ? { name: named(line.exerciseId), muscles: [], equipment: 'other', incrementKg: 2.5 }
        : undefined);
    // L'identifiant d'un exercice créé vient de son nom : le même peut en désigner un autre.
    const name = made && foldLabel(made.name);
    let found =
      !made || (sameId && foldLabel(sameId.name) === name)
        ? sameId
        : all.find((e) => foldLabel(e.name) === name);
    if (made && !found) {
      const ids = all.map((e) => e.id);
      const added = { ...made, id: sameId ? customExerciseId(made.name, ids) : line.exerciseId };
      missing.push(added);
      found = added;
    }
    names.push(found?.name ?? named(line.exerciseId));
    return { ...line, exerciseId: found?.id ?? line.exerciseId };
  });
  return { lines, names, missing };
}
