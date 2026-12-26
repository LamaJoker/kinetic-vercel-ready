/**
 * Remplacer un exercice (matériel pris, gêne, envie de varier).
 *
 * D'abord le même geste (exercise-moves), puis les mêmes muscles : le muscle principal compte
 * plus que les autres. À égalité, un exercice déjà fait passe devant (sa charge est connue), et
 * un exercice qui charge au même endroit (étirement, contraction) : la séance garde les deux.
 * Deux propositions au plus par matériel : si la machine est prise, il reste un choix.
 *
 * Pur — aucune dépendance, aucun I/O.
 */
import { exerciseMeasure, isTimedMeasure } from './exercise-measure.domain.js';
import { exerciseMoves, moveCloseness, RARE_EXERCISE } from './exercise-moves.domain.js';
import { equipmentLabel } from './exercise-search.domain.js';
import { TENSION_LABEL, exerciseTension, type TensionInput } from './exercise-tension.domain.js';
import { bothSidesId } from './workout-sets.domain.js';

export interface ExerciseLike extends TensionInput {
  name: string;
  muscles: readonly string[];
  equipment?: string;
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
  /** « Même geste · Haltères · En étirement · déjà fait » */
  rationale: string;
}

const PER_EQUIPMENT = 2;

/** Muscles d'un exercice ; la « chaîne postérieure », ce sont d'abord les ischios. */
const musclesOf = (e: ExerciseLike) => e.muscles.map((m) => (m === 'posterior' ? 'hamstrings' : m));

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
  const timed = isTimedMeasure(exerciseMeasure(target));
  const tension = exerciseTension(target);
  const done = new Set((input.done ?? []).map(bothSidesId));
  // Le même exercice d'un côté ou des deux n'est pas un remplacement.
  const exclude = new Set([target.id, ...(input.exclude ?? [])].map(bothSidesId));

  const scored = candidates.flatMap((c) => {
    const id = bothSidesId(c.id);
    if (c.hidden || exclude.has(id) || isTimedMeasure(exerciseMeasure(c)) !== timed) return [];
    const others = exerciseMoves(id);
    const shared = others.find((m) => moves.includes(m));
    const [main] = target.muscles;
    const [itsMain] = c.muscles;
    // Sans geste commun, le muscle principal de l'un travaille au moins dans l'autre.
    if (!shared && !c.muscles.includes(main!) && !target.muscles.includes(itsMain!)) return [];
    // Le devant du tibia est rangé avec les mollets, mais fait l'inverse.
    if (!shared && [...moves, ...others].includes('shin')) return [];
    const known = done.has(id);
    const rare = !known && RARE_EXERCISE.test(id);
    const move = shared
      ? (shared === moves[0] ? 0.5 : 0.35) + 0.2 * moveCloseness(shared, target.id, id)
      : 0;
    const muscles = muscleMatch(musclesOf(target), musclesOf(c));
    const same = tension && exerciseTension(c) === tension ? 0.1 : 0;
    const score = move + muscles * 0.2 + same + (known ? 0.1 : rare ? -0.1 : 0);
    // Même geste, puis même muscle principal, puis le reste.
    const level = shared ? 0 : main === itsMain ? 2 : 4;
    return [{ exercise: c, score: Math.round(score * 100) / 100, level, known, rare }];
  });
  scored.sort((a, b) => b.score - a.score);

  // Un autre geste ne passe jamais devant le même geste au nom de la variété.
  const perEquipment = new Map<string, number>();
  const rank = new Map(
    scored.map((s) => {
      const key = s.exercise.equipment ?? '';
      const n = perEquipment.get(key) ?? 0;
      if (!s.rare) perEquipment.set(key, n + 1);
      return [s, s.level + (n < PER_EQUIPMENT && !s.rare ? 0 : 1)];
    }),
  );
  return scored
    .sort((a, b) => rank.get(a)! - rank.get(b)!)
    .slice(0, Math.max(1, limit))
    .map(({ exercise, score, level, known }) => ({
      exercise,
      score,
      rationale: why(exercise, level === 0, known),
    }));
}

function why(c: ExerciseLike, sameMove: boolean, known: boolean): string {
  const tension = exerciseTension(c);
  return [
    sameMove ? 'Même geste' : 'Mêmes muscles',
    equipmentLabel(c.equipment),
    tension && TENSION_LABEL[tension],
    known ? 'déjà fait' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

// ─── Remplacer dans la séance en cours ──────────────────────────────────────

interface SwappableEntry {
  exerciseId: string;
  sets: readonly { kind?: string }[];
  group?: string;
  target?: { sets: number; weightKg?: number; plan?: readonly unknown[]; why?: string };
}

/**
 * Remplace un exercice de la séance. Les séries déjà faites restent sur l'exercice avec
 * lequel elles ont été faites (sinon son historique et ses records seraient faux) : le nouveau
 * le suit, avec les séries qui restent à faire. Ni le poids visé ni les charges d'un programme
 * ne suivent : ils valaient pour l'autre exercice.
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
    delete next.target.plan;
    delete next.target.why;
  }
  const out = entries.map((e, i) => (i === at ? next : e));
  if (work > 0) {
    const kept: E = { ...old };
    if (target) {
      kept.target = { ...target, sets: work };
      if (target.plan) kept.target.plan = target.plan.slice(0, work);
    }
    delete kept.group;
    // Avant tout le superset, qui continue avec le nouveau : au milieu, il le couperait en deux.
    out.splice(group ? entries.findIndex((e) => e.group === group) : at, 0, kept);
  }
  return out;
}
