/**
 * Arbitre du coach : UNE décision par exercice et par séance. `planNextLoad` (charge du
 * jour) et `detectPlateau` (stagnation) lisaient les mêmes séances chacun de leur côté et
 * pouvaient se contredire (« monte à 82,5 kg » et « semaine plus légère à 72,5 kg »).
 *
 * Ordre fixe, la première règle qui s'applique gagne :
 *   1. pas d'historique → démarrer ;
 *   2. pause → reprendre plus léger ;
 *   3. deux séances ratées d'affilée, sans rep de mieux → alléger ;
 *   4. fourchette remplie → monter (la progression prouve qu'il n'y a pas de stagnation) ;
 *   5. stagnation AVEC effort élevé inhabituel, ou reps en recul deux séances de suite → alléger UNE séance, puis retour à la charge
 *      d'avant ; jamais deux fois pour la même stagnation ;
 *   6. stagnation sans fatigue, ou allègement déjà essayé → changer un levier (pistes) ;
 *   7. séance difficile isolée → garder ;
 *   8. sinon → une rep de plus.
 * Une alerte de stagnation masquée par l'utilisateur n'est jamais appliquée (règles 5 et 6).
 *
 * Pur, déterministe, aucune I/O.
 */
import { loadSetsOf } from './exercise-measure.domain.js';
import {
  defaultIncrementKg,
  planNextLoad,
  preferSessionType,
  type LoadPlan,
  type ProgressionContext,
  type ProgressionSessionInput,
} from './load-progression.domain.js';
import { detectPlateau, lighterKg, type PlateauReport } from './plateau.domain.js';
import { isStackEquipment, snapToUsedLoad, usedLoadsOf } from './used-loads.domain.js';
import { isIntensitySet } from './workout-sets.domain.js';

export type ExerciseVerdict =
  | 'demarrer'
  | 'reprendre'
  | 'alleger'
  | 'monter'
  | 'changer'
  | 'garder';

export interface ExerciseDecision {
  verdict: ExerciseVerdict;
  /** Charge et reps du jour, cohérentes avec le verdict. */
  plan: LoadPlan;
  /** Stagnation à montrer : seulement quand le verdict est « changer ». */
  plateau: PlateauReport | null;
  /** Ce qui ferait changer d'avis. */
  until: string;
}

export interface DecisionOptions {
  /** Alerte de stagnation masquée pour cet exercice. */
  plateauMuted?: boolean | undefined;
  /** Séries par semaine du muscle principal (`weeklySetsOf`) : pistes de volume. */
  weeklySets?: number | undefined;
}

export const DECISION_RULES = {
  /** Effort de la dernière séance à partir duquel alléger a un sens. */
  tiredRpe: 8.5,
  /** Séance au moins 5 % sous la meilleure charge : déjà une séance plus légère. */
  lightRatio: 0.95,
  /**
   * Exercice pratiqué depuis 2 ans : les progrès s'espacent, il faut 6 séances sans mieux
   * (au lieu de 4) pour parler de stagnation.
   */
  veteranDays: 730,
  veteranSessions: 6,
  /** Jamais plus de 20 % de moins (gros pas de charge). */
  minRatio: 0.8,
} as const;

const UNTIL: Readonly<Record<ExerciseVerdict, string>> = {
  demarrer: 'Dès ta première séance notée, la suite part de tes vraies charges.',
  reprendre: 'Séance de reprise réussie : retour à ta charge d’avant.',
  alleger: 'Si la séance plus légère passe bien, retour à ta charge d’avant dès la suivante.',
  monter: 'Deux séances ratées d’affilée feraient alléger ; une seule, garder la charge.',
  changer: 'Une rep ou une charge de plus, ou le même travail plus facile, lève l’alerte.',
  garder: 'Séance réussie : on repart à la hausse. Ratée encore : on allège.',
};

const EXERCISE = 'x';
const kg = (v: number): string => String(Math.round(v * 100) / 100).replace('.', ',');

interface Head {
  kg: number;
  reps: number;
  rpe: number | null;
}

/** Série la plus lourde, puis le plus de reps ; RPE null si elle n'est pas notée. */
function headOf(s: ProgressionSessionInput): Head | null {
  let head: Head | null = null;
  for (const x of loadSetsOf(s.sets)) {
    if (!Number.isFinite(x.weightKg) || isIntensitySet(x)) continue;
    const reps = Math.floor(x.reps);
    const rpe = Number(x.rpe) > 0 ? Number(x.rpe) : null;
    if (!head || x.weightKg > head.kg || (x.weightKg === head.kg && reps > head.reps))
      head = { kg: x.weightKg, reps, rpe };
  }
  return head;
}

function nowMs(ctx: ProgressionContext): number {
  const n = typeof ctx.now === 'string' ? Date.parse(ctx.now) : Number(ctx.now);
  if (Number.isFinite(n)) return n;
  return Date.parse(ctx.lastSessions.at(-1)?.startedAt ?? '');
}

const stepOf = (ctx: ProgressionContext, w: number): number =>
  Number(ctx.incrementKg) > 0
    ? Number(ctx.incrementKg)
    : defaultIncrementKg(ctx.equipment, w, ctx.lowerBody);

/** Première séance notée de l'exercice il y a 2 ans ou plus. */
const isVeteran = (ctx: ProgressionContext, now: number): boolean =>
  now - Date.parse(ctx.lastSessions[0]?.startedAt ?? '') >= DECISION_RULES.veteranDays * 86_400_000;

/** Stagnation sur les séances qui servent de référence à la charge (même modèle). */
function plateauOf(
  ctx: ProgressionContext,
  sessions: readonly ProgressionSessionInput[],
  weeklySets?: number,
): PlateauReport | null {
  const now = nowMs(ctx);
  if (!Number.isFinite(now)) return null;
  const last = sessions.at(-1);
  return detectPlateau(
    sessions.map((s) => ({
      startedAt: s.startedAt,
      lightened: s.lightened,
      entries: [
        {
          exerciseId: EXERCISE,
          sets: s.sets.map(({ rpe, ...x }) => (rpe === undefined ? x : { ...x, rpe })),
        },
      ],
    })),
    EXERCISE,
    {
      now,
      incrementKg: stepOf(ctx, (last && headOf(last)?.kg) || 0),
      equipment: ctx.equipment,
      lowerBody: ctx.lowerBody,
      maxKg: ctx.maxKg,
      weeklySets,
      ...(isVeteran(ctx, now) ? { minSessions: DECISION_RULES.veteranSessions } : {}),
    },
  );
}

/**
 * Travail installé sous l'ancienne charge (deux séances de suite) : la stagnation se mesure
 * depuis cette baisse. Sinon quelqu'un qui remonte rep par rep passerait pour bloqué.
 */
function currentPlateau(
  ctx: ProgressionContext,
  sessions: readonly ProgressionSessionInput[],
  weeklySets?: number,
): PlateauReport | null {
  const p = plateauOf(ctx, sessions, weeklySets);
  if (!p || !(p.topKg > 0)) return p;
  let from = sessions.length;
  while (from > 0 && headOf(sessions[from - 1]!)!.kg <= p.topKg * DECISION_RULES.lightRatio) from--;
  const block = sessions.slice(from);
  return block.length >= 2 ? plateauOf(ctx, block, weeklySets) : p;
}

/** Séance plus légère proposée pour sortir d'une stagnation fatiguée, ou null. */
function lightenPlan(
  ctx: ProgressionContext,
  plan: LoadPlan,
  p: PlateauReport,
  sessions: readonly ProgressionSessionInput[],
): LoadPlan | null {
  const R = DECISION_RULES;
  const last = sessions.at(-1);
  const head = last ? headOf(last) : null;
  if (!p.tired || !head || !(head.kg > 0)) return null;
  if (!p.declining && (head.rpe === null || head.rpe < R.tiredRpe)) return null;
  // Déjà allégé depuis le début de cette stagnation : ça n'a pas suffi, on change autre chose.
  const tried = sessions.some(
    (s) =>
      s.startedAt > p.since &&
      (s.lightened === true || (headOf(s)?.kg ?? Infinity) <= p.topKg * R.lightRatio),
  );
  if (tried) return null;
  const loads = isStackEquipment(ctx.equipment)
    ? usedLoadsOf(sessions.flatMap((s) => loadSetsOf(s.sets)))
    : [];
  const w = snapToUsedLoad(lighterKg(head.kg, stepOf(ctx, head.kg)), head.kg, loads);
  if (!(w > 0) || w >= head.kg || w < head.kg * R.minRatio - 1e-9) return null;
  const reps = Math.max(plan.minReps, Math.min(head.reps, plan.maxReps));
  return {
    ...plan,
    weightKg: w,
    reps,
    action: 'deload',
    reason: `Fatigue installée : une séance à ${kg(w)} kg, puis retour à ${kg(head.kg)} kg.`,
    details: [
      p.declining
        ? `Tes reps reculent depuis deux séances (${p.topReps} puis ${head.reps}) : la fatigue masque sans doute ta force.`
        : `${p.sessions} séances au même niveau avec un effort moyen de ${kg(p.avgRpe ?? 0)} : la fatigue masque sans doute ta force.`,
    ],
  };
}

function decide(
  ctx: ProgressionContext,
  opts: DecisionOptions,
  followUp: boolean,
): Omit<ExerciseDecision, 'until'> {
  const plan = planNextLoad(ctx);
  const a = plan.action;
  const as = (verdict: ExerciseVerdict, p = plan, plateau: PlateauReport | null = null) => ({
    verdict,
    plan: p,
    plateau,
  });
  if (a === 'first' || (a === 'planned' && plan.referenceWeightKg === null)) return as('demarrer');
  if (a === 'comeback') return as('reprendre');
  if (a === 'deload') return as('alleger');

  const sessions = preferSessionType(
    ctx.lastSessions.filter((s) => headOf(s) !== null),
    ctx.typeKey,
    (s) => s.typeKey,
  );
  const back = followUp && !opts.plateauMuted ? returnPlan(ctx, opts, plan, sessions) : null;
  if (back) return as('monter', back);
  if (a === 'add_load' || a === 'jump_load' || a === 'planned') return as('monter');

  const plateau = opts.plateauMuted ? null : currentPlateau(ctx, sessions, opts.weeklySets);
  if (plateau) {
    const light = lightenPlan(ctx, plan, plateau, sessions);
    return light ? as('alleger', light) : as('changer', plan, plateau);
  }
  return as(a === 'hold' ? 'garder' : 'monter');
}

/**
 * Après la séance allégée de la règle 5 : retour direct à la charge d'avant, sans la
 * regagner rep par rep. On sait qu'elle était voulue en rejouant la décision de ce jour-là.
 */
function returnPlan(
  ctx: ProgressionContext,
  opts: DecisionOptions,
  plan: LoadPlan,
  sessions: readonly ProgressionSessionInput[],
): LoadPlan | null {
  const last = sessions.at(-1);
  const prev = sessions.at(-2);
  const h = last && headOf(last);
  const before = prev && headOf(prev);
  if (!last || last.lightened || !h || !before || h.kg >= before.kg || h.reps < plan.minReps)
    return null;
  const then = decide(
    { ...ctx, lastSessions: sessions.slice(0, -1), now: last.startedAt },
    opts,
    false,
  );
  if (then.verdict !== 'alleger' || Math.abs(then.plan.weightKg - h.kg) > 1e-9) return null;
  // Deux échecs d'affilée (règle 3) : on remonte pas à pas, comme avant.
  if (before.reps < plan.minReps) return null;
  // Charge max disponible baissée entre-temps : jamais au-dessus.
  if (Number(ctx.maxKg) > 0 && before.kg > Number(ctx.maxKg)) return null;
  return {
    ...plan,
    weightKg: before.kg,
    reps: Math.max(plan.minReps, Math.min(before.reps, plan.maxReps)),
    action: 'add_load',
    reason: `Séance plus légère réussie : retour à ${kg(before.kg)} kg.`,
    details: [`Tu avais fait ${kg(before.kg)} kg × ${before.reps} avant d’alléger.`],
  };
}

/** Décision du jour pour un exercice (voir le module). */
export function decideExercise(
  ctx: ProgressionContext,
  opts: DecisionOptions = {},
): ExerciseDecision {
  const d = decide(ctx, opts, true);
  return { ...d, until: UNTIL[d.verdict] };
}
