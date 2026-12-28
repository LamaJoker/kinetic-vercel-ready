/**
 * Partager une séance (un modèle) par un lien — jeton court `v2.` (share-link.domain) :
 *
 *   v2.Bras.curl.3.10.8.pushdown.3.12.9.1.27_5.z
 *
 * Le nom, puis par exercice : identifiant, séries, répétitions, RPE, et s'il y a lieu les
 * options (1 si la RPE a été réglée à la main, plus deux fois le numéro du superset) et le
 * poids visé.
 *
 * Les exercices du catalogue n'y sont que par leur identifiant : l'autre a les mêmes. Ceux
 * que l'on a créés soi-même y sont décrits, sinon l'autre ne verrait qu'un nom technique.
 *
 * Avant la 10.15.1, jeton `v1.` : { n: nom, e: [{ i: exercice, s, r, p, w? }] }.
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
import {
  decodeFields,
  decodeToken,
  encodeFields,
  sharedNumber,
  sharedText,
} from './share-link.domain.js';
import { normalizeSupersets } from './superset.domain.js';

export interface SharedWorkout {
  name: string;
  /** `own` : exercice créé à la main, de quoi le recréer à l'identique. */
  exercises: ReadonlyArray<TemplateLine & { own?: CustomExerciseInput | undefined }>;
}

const VERSION = 'v2.';
const OLD_VERSION = 'v1.';
/** Au-delà, ce n'est plus une séance. */
const MAX_EXERCISES = 40;

/** Jeton de la séance, sans adresse (shareWebLink, shareAppLink). */
export function encodeWorkout(workout: SharedWorkout): string {
  const groups = [...new Set(workout.exercises.map((ex) => ex.group))].filter(Boolean);
  const fields: unknown[] = [sharedText(workout.name, 60)];
  for (const { own, ...ex } of workout.exercises) {
    const options = (ex.rpeChosen ? 1 : 0) + (ex.group ? 2 * (groups.indexOf(ex.group) + 1) : 0);
    fields.push(ex.exerciseId, ex.sets, ex.targetReps, ex.targetRpe);
    // 0 kg est un poids visé (poids du corps) : seule son absence ne s'écrit pas.
    if (ex.targetWeightKg !== undefined) fields.push(options, ex.targetWeightKg);
    else if (options) fields.push(options);
    if (own)
      fields.push([
        sharedText(own.name, 60),
        own.muscles,
        own.equipment,
        own.incrementKg,
        own.measure,
        own.tension,
      ]);
  }
  return encodeFields(VERSION, fields);
}

type Wire = Record<string, unknown>;

/** Champs du jeton court, rangés comme dans l'ancien : un texte ouvre un exercice. */
function readFields(token: string): Wire | null {
  const fields = decodeFields(VERSION, token);
  if (!fields) return null;
  const e: Array<{ id: string; numbers: number[]; own?: unknown }> = [];
  for (const field of fields.slice(1)) {
    const line = e[e.length - 1];
    if (typeof field === 'string') e.push({ id: field, numbers: [] });
    else if (typeof field === 'number') line?.numbers.push(field);
    else if (line) line.own = field;
  }
  return {
    n: fields[0],
    e: e.map(({ id, numbers: [s, r, p, options = 0, w], own }) => ({
      ...{ i: id, s, r, p, w, x: own },
      h: options % 2,
      g: Math.floor(options / 2),
    })),
  };
}

function decodeOwn(value: unknown): CustomExerciseInput | undefined {
  if (!Array.isArray(value)) return undefined;
  const [label, given, equipment, incrementKg, by, hardest] = value as unknown[];
  const name = cleanLabel(sharedText(label, 60));
  if (!name) return undefined;
  const pick = <T extends string>(value: unknown, allowed: readonly T[]): T | undefined =>
    allowed.find((a) => a === value);
  const measure = pick(by, ['reps', 'time', 'distance']);
  const tension = pick(hardest, ['stretch', 'contraction']);
  const muscles = Array.isArray(given) ? (given as unknown[]) : [];
  return {
    name,
    muscles: muscles
      .filter((m): m is string => typeof m === 'string' && /^[a-z_]{2,20}$/.test(m))
      .slice(0, 6),
    equipment:
      pick(
        equipment,
        EQUIPMENT_OPTIONS.map((o) => o.key as ExerciseEquipment),
      ) ?? 'other',
    incrementKg: sharedNumber(incrementKg, 0.25, 50, 2.5),
    ...(measure ? { measure } : {}),
    ...(tension ? { tension } : {}),
  };
}

/** Séance d'un jeton ; `null` s'il est abîmé ou vide. Tout est vérifié : il vient d'ailleurs. */
export function decodeWorkout(token: string): SharedWorkout | null {
  const wire = readFields(token) ?? (decodeToken(OLD_VERSION, token) as Wire | null);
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
          group: typeof e['g'] === 'number' && e['g'] > 0 ? `ss${e['g']}` : '',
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
