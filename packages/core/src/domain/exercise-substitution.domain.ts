/**
 * Remplacer un exercice (matériel pris, gêne, envie de varier).
 *
 * D'abord le même geste (exercise-moves), puis les mêmes muscles : le muscle principal compte
 * plus que les autres. À égalité, un exercice déjà fait passe devant (sa charge est connue).
 * Deux propositions au plus par matériel : si la machine est prise, il reste un choix.
 *
 * Pur — aucune dépendance, aucun I/O.
 */
import { exerciseMeasure, type ExerciseMeasure } from './exercise-measure.domain.js';
import { exerciseMoves, moveCloseness } from './exercise-moves.domain.js';
import { EQUIPMENT_OPTIONS } from './template-editor.domain.js';
import { bothSidesId } from './workout-sets.domain.js';

export interface ExerciseLike {
  id: string;
  name: string;
  muscles: readonly string[];
  equipment?: string;
  measure?: ExerciseMeasure;
  hidden?: boolean;
}

export interface SubstitutionInput {
  /** Exercice à remplacer. */
  target: ExerciseLike;
  candidates: readonly ExerciseLike[];
  /** Déjà dans la séance : jamais proposés. */
  exclude?: readonly string[];
  /** Déjà faits par l'utilisateur : devant à égalité. */
  done?: readonly string[];
  /** Nombre de propositions (défaut 5). */
  limit?: number;
}

export interface SubstitutionResult {
  exercise: ExerciseLike;
  score: number; // 0–1
  /** « Même geste · Haltères · déjà fait » */
  rationale: string;
}

const PER_EQUIPMENT = 2;

/** Muscles en commun, 0 à 1 : le principal (premier de la liste) compte double. */
function muscleMatch(a: readonly string[], b: readonly string[]): number {
  const weight = (list: readonly string[], m: string) =>
    list[0] === m ? 2 : list.includes(m) ? 1 : 0;
  let common = 0;
  let total = 0;
  for (const m of new Set([...a, ...b])) {
    common += Math.min(weight(a, m), weight(b, m));
    total += Math.max(weight(a, m), weight(b, m));
  }
  return total === 0 ? 0 : common / total;
}

/** Meilleures propositions d'abord. Vide si rien ne travaille le même muscle ni le même geste. */
export function suggestSubstitutions(input: SubstitutionInput): SubstitutionResult[] {
  const { target, candidates, limit = 5 } = input;
  const moves = exerciseMoves(target.id);
  const measure = exerciseMeasure(target);
  const done = new Set((input.done ?? []).map(bothSidesId));
  // Le même exercice d'un côté ou des deux n'est pas un remplacement.
  const exclude = new Set([target.id, ...(input.exclude ?? [])].map(bothSidesId));

  const scored = candidates.flatMap((c) => {
    if (c.hidden || exclude.has(bothSidesId(c.id)) || exerciseMeasure(c) !== measure) return [];
    const shared = exerciseMoves(c.id).filter((m) => moves.includes(m));
    const sameMove = shared.length > 0;
    const muscles = muscleMatch(target.muscles, c.muscles);
    // Sans geste commun, il faut au moins le même muscle principal.
    if (!sameMove && (muscles === 0 || c.muscles[0] !== target.muscles[0])) return [];
    const mainMove = sameMove && shared[0] === moves[0];
    const known = done.has(bothSidesId(c.id));
    const move = sameMove
      ? (mainMove ? 0.5 : 0.35) + 0.2 * moveCloseness(shared[0]!, target.id, c.id)
      : 0;
    const score = move + muscles * 0.2 + (known ? 0.1 : 0);
    return [
      {
        sameMove,
        exercise: c,
        score: Math.round(score * 100) / 100,
        rationale: why(c, sameMove, known),
      },
    ];
  });
  scored.sort((a, b) => b.score - a.score);

  // Un autre geste ne passe jamais devant le même geste au nom de la variété.
  const perEquipment = new Map<string, number>();
  const rank = new Map(
    scored.map((s) => {
      const key = s.exercise.equipment ?? '';
      const n = perEquipment.get(key) ?? 0;
      perEquipment.set(key, n + 1);
      return [s, (s.sameMove ? 0 : 2) + (n < PER_EQUIPMENT ? 0 : 1)];
    }),
  );
  return scored
    .sort((a, b) => rank.get(a)! - rank.get(b)!)
    .slice(0, Math.max(1, limit))
    .map(({ exercise, score, rationale }) => ({ exercise, score, rationale }));
}

function why(c: ExerciseLike, sameMove: boolean, known: boolean): string {
  const equipment =
    c.equipment === 'other' ? '' : EQUIPMENT_OPTIONS.find((o) => o.key === c.equipment)?.label;
  return [sameMove ? 'Même geste' : 'Mêmes muscles', equipment, known ? 'déjà fait' : '']
    .filter(Boolean)
    .join(' · ');
}

// ─── Remplacer dans la séance en cours ──────────────────────────────────────

interface SwappableEntry {
  exerciseId: string;
  sets: readonly { kind?: string }[];
  group?: string;
  target?: { sets: number; weightKg?: number };
}

/**
 * Remplace un exercice de la séance. Les séries déjà faites restent sur l'exercice avec
 * lequel elles ont été faites (sinon son historique et ses records seraient faux) : le nouveau
 * le suit, avec les séries qui restent à faire. Le poids visé ne suit jamais : il valait pour
 * l'autre exercice.
 */
export function replaceExercise<E extends SwappableEntry>(
  entries: readonly E[],
  oldId: string,
  newId: string,
): E[] {
  const at = entries.findIndex((e) => e.exerciseId === oldId);
  const old = entries[at];
  if (!old) return [...entries];
  const { group, target } = old;
  const work = old.sets.filter((s) => s.kind !== 'warmup').length;
  // Rien de fait, ou seulement l'échauffement : le nouveau prend simplement la place.
  const next: E = { ...old, exerciseId: newId, sets: work === 0 ? old.sets : [] };
  if (target) {
    next.target = { ...target, sets: Math.max(1, target.sets - work) };
    delete next.target.weightKg;
  }
  const out = entries.map((e, i) => (i === at ? next : e));
  if (work > 0) {
    const kept: E = { ...old };
    if (target) kept.target = { ...target, sets: work };
    delete kept.group;
    // Avant tout le superset, qui continue avec le nouveau : au milieu, il le couperait en deux.
    out.splice(group ? entries.findIndex((e) => e.group === group) : at, 0, kept);
  }
  return out;
}
