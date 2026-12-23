/**
 * Consignes d'exécution du catalogue (`public/exercise-cues.fr.json`) : téléchargées à la
 * première fiche ouverte (tout le catalogue en a une), puis gardées en mémoire. Précachées par le service worker, et
 * livrées dans l'app Android / iPhone : la fiche s'ouvre sans réseau.
 */
import { bothSidesId } from '@kinetic/core';

export interface ExerciseCues {
  /** Étapes d'exécution, dans l'ordre. */
  execution: string[];
  /** Erreurs fréquentes à éviter. */
  mistakes: string[];
  /** Conseils / points de coaching. */
  tips: string[];
}

export type ExerciseCuesFile = Readonly<Record<string, ExerciseCues>>;

const lines = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [];

/** Lit le fichier : une fiche sans étape est écartée, le reste est gardé. */
export function parseExerciseCues(json: unknown): ExerciseCuesFile {
  const out: Record<string, ExerciseCues> = Object.create(null) as Record<string, ExerciseCues>;
  if (!json || typeof json !== 'object' || Array.isArray(json)) return out;
  for (const [id, raw] of Object.entries(json)) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const execution = lines(r['execution']);
    if (execution.length)
      out[id] = { execution, mistakes: lines(r['mistakes']), tips: lines(r['tips']) };
  }
  return out;
}

/** Fiche d'un exercice (la même d'un côté ou des deux), ou null s'il n'en a pas. */
export function cuesFor(file: ExerciseCuesFile, exerciseId: string): ExerciseCues | null {
  return file[bothSidesId(exerciseId)] ?? null;
}

let pending: Promise<ExerciseCuesFile> | null = null;

export function loadExerciseCues(): Promise<ExerciseCuesFile> {
  if (!pending) {
    pending = fetch('/exercise-cues.fr.json').then(async (res) => {
      if (!res.ok) throw new Error(`Consignes indisponibles (${res.status})`);
      return parseExerciseCues(await res.json());
    });
    pending.catch(() => (pending = null)); // un échec permet un nouvel essai
  }
  return pending;
}

/** Tests uniquement. */
export function _resetExerciseCuesForTesting(): void {
  pending = null;
}
