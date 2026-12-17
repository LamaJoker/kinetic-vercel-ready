/**
 * Progression › Volume › « Bilan 16 semaines » (training-review.domain) : prépare les
 * entrées (séances terminées, muscles des exercices, zones de volume, charges proposées
 * rejouées) et met le bilan en lignes prêtes à afficher (une seule boucle x-for, pour garder
 * le gabarit léger, comme la feuille « Pourquoi ? » du coach).
 *
 * Rejeu des charges : même `planNextLoad` que Séances, avec la fourchette et la RPE de la
 * dernière consigne connue de l'exercice (objectif de la séance, sinon le réglage
 * Force / Hypertrophie / Endurance) et la référence du même type de séance.
 */
import {
  STORAGE_KEYS,
  TRAINING_AGE_LABELS,
  TRAINING_REVIEW_RULES,
  calibrageText,
  isLowerBodyLift,
  proposalsSummary,
  repRangeFor,
  reviewActions,
  suggestSubstitutions,
  replayRecommendations,
  sessionTypeMap,
  trainingReview,
  trendLabel,
  workSetsOf,
  type CoachGoalKey,
  type ProgressionSessionInput,
  type ReplayStats,
  type ReviewAction,
  type TrainingReview,
  type VolumeZone,
} from '@kinetic/core';
import type { Exercise, WorkoutSession, WorkoutTemplate } from './training/types';

/** Consigne par défaut du réglage du coach de Séances (mêmes valeurs que COACH_GOALS). */
const GOAL_DEFAULTS: Readonly<Record<CoachGoalKey, { reps: number; rpe: number }>> = {
  force: { reps: 4, rpe: 8.5 },
  hypertrophie: { reps: 9, rpe: 8 },
  endurance: { reps: 15, rpe: 7 },
};

export function readCoachGoalKey(): CoachGoalKey {
  try {
    const v = localStorage.getItem(STORAGE_KEYS.COACH_GOAL);
    return v === 'force' || v === 'endurance' ? v : 'hypertrophie';
  } catch {
    return 'hypertrophie';
  }
}

/** Exercices rejoués : ceux qui ont assez de séances, les plus fréquents (au plus 12). */
const MAX_REPLAYED = 12;

function replays(
  done: readonly WorkoutSession[],
  exercises: readonly Exercise[],
  templates: readonly WorkoutTemplate[],
  goal: CoachGoalKey,
  now: number,
): ReplayStats[] {
  const types = sessionTypeMap([...done], [...templates]);
  const byEx = new Map<string, ProgressionSessionInput[]>();
  const lastTarget = new Map<string, { reps?: number; rpe?: number }>();
  for (const s of done) {
    const type = types.get(s.id);
    for (const e of s.entries) {
      const sets = workSetsOf(e.sets).filter((x) => x.weightKg > 0 && x.reps > 0);
      if (!sets.length) continue;
      const list = byEx.get(e.exerciseId) ?? [];
      byEx.set(e.exerciseId, list);
      list.push({
        sessionId: s.id,
        startedAt: s.startedAt,
        typeKey: type?.key,
        lightened: s.lightened,
        sets,
      });
      if (e.target) lastTarget.set(e.exerciseId, e.target);
    }
  }
  const byId = new Map(exercises.map((e) => [e.id, e]));
  return [...byEx]
    .filter(([, list]) => list.length > TRAINING_REVIEW_RULES.minCompared)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, MAX_REPLAYED)
    .map(([id, sessions]) => {
      const ex = byId.get(id);
      const t = lastTarget.get(id);
      const d = GOAL_DEFAULTS[goal];
      return replayRecommendations(
        {
          exerciseId: id,
          sessions,
          ctx: {
            range: repRangeFor(t?.reps ?? d.reps, goal),
            targetRpe: t?.rpe ?? d.rpe,
            equipment: ex?.equipment,
            incrementKg: ex?.incrementKg,
            bodyweight: ex?.equipment === 'bodyweight',
            lowerBody: isLowerBodyLift(`${id} ${ex?.name ?? ''}`),
          },
        },
        now,
      );
    });
}

export function buildTrainingReview(input: {
  sessions: readonly WorkoutSession[];
  exercises: readonly Exercise[];
  templates: readonly WorkoutTemplate[];
  volume: ReadonlyArray<{ key: string; label: string; zone: VolumeZone }>;
  goal: CoachGoalKey;
  now: number;
}): TrainingReview {
  const done = [...input.sessions]
    .filter((s) => !!s.endedAt)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  return trainingReview({
    now: input.now,
    sessions: done.map((s) => ({
      startedAt: s.startedAt,
      lightened: s.lightened,
      entries: s.entries.map((e) => ({ exerciseId: e.exerciseId, sets: workSetsOf(e.sets) })),
    })),
    exerciseMuscles: Object.fromEntries(input.exercises.map((e) => [e.id, e.muscles ?? []])),
    volume: input.volume,
    replays: replays(done, input.exercises, input.templates, input.goal, input.now),
  });
}

export interface ReviewRow {
  k: string;
  /** Classe complète (Tailwind ne voit pas les classes composées). */
  c: string;
  t: string;
}

const HEAD = 'mt-3 text-xs font-semibold text-kinetic-gold';
const LINE = 'mt-1 text-sm text-white';
const NOTE = 'mt-0.5 text-xs text-gray-400';

/** Bilan en lignes (vide : pas encore assez de séances pour rien dire). */
export function reviewRows(r: TrainingReview, names: ReadonlyMap<string, string>): ReviewRow[] {
  const name = (id: string) => names.get(id) ?? id;
  const evaluated = r.trends.filter((t) => t.status !== 'insuffisant');
  if (evaluated.length === 0 && r.proposals.compared === 0) return [];
  const weeks = TRAINING_REVIEW_RULES.stagnationWeeks[r.age];
  const rows: ReviewRow[] = [
    {
      k: 'age',
      c: NOTE,
      t: `${TRAINING_AGE_LABELS[r.age]} · ${r.months} mois de séances : un exercice « stagne » après ${weeks} semaines sans nouveau meilleur.`,
    },
  ];
  const summary = proposalsSummary(r.proposals);
  if (summary) {
    rows.push({ k: 'p:h', c: HEAD, t: 'Charges proposées, comparées à tes séances' });
    rows.push({ k: 'p', c: LINE, t: summary });
    for (const m of r.miscalibrated)
      rows.push({
        k: `p:${m.exerciseId}`,
        c: NOTE,
        t: `${name(m.exerciseId)} : ${calibrageText(m)}`,
      });
  }
  rows.push({ k: 's:h', c: HEAD, t: 'Exercices qui stagnent durablement' });
  if (r.stalled.length === 0)
    rows.push({
      k: 's:0',
      c: NOTE,
      t: `Aucun sur ${evaluated.length} exercice${evaluated.length > 1 ? 's' : ''} suivi${evaluated.length > 1 ? 's' : ''}.`,
    });
  for (const t of r.stalled.slice(0, 5))
    rows.push({ k: `s:${t.exerciseId}`, c: LINE, t: `${name(t.exerciseId)} — ${trendLabel(t)}` });
  const muscles = r.muscles.filter((m) => m.verdict !== 'inconnu' && m.verdict !== 'garder');
  if (muscles.length) {
    rows.push({ k: 'm:h', c: HEAD, t: 'Volume et progrès, par muscle' });
    for (const m of muscles) rows.push({ k: `m:${m.key}`, c: LINE, t: `${m.label} : ${m.text}` });
  }
  return rows;
}

/** Action proposée, prête à afficher (bouton). */
export interface ReviewActionRow {
  action: ReviewAction;
  /** Texte du bouton : « +1 série : Développé couché dans « Push » (3 → 4) ». */
  label: string;
}

/**
 * Actions du bilan (training-review.domain `reviewActions`) : modèles triés du plus
 * utilisé au moins utilisé (16 dernières semaines), variante = meilleure substitution
 * du catalogue (exercices visibles, même équipement de préférence).
 */
export function buildReviewActions(input: {
  review: TrainingReview;
  sessions: readonly WorkoutSession[];
  exercises: readonly Exercise[];
  templates: readonly WorkoutTemplate[];
  now: number;
}): ReviewActionRow[] {
  const uses = new Map<string, number>();
  for (const s of input.sessions)
    if (s.templateId) uses.set(s.templateId, (uses.get(s.templateId) ?? 0) + 1);
  const templates = [...input.templates].sort(
    (a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0),
  );
  const byId = new Map(input.exercises.map((e) => [e.id, e]));
  const toLike = (e: Exercise) => ({ ...e, equipment: [e.equipment] });
  const candidates = input.exercises.filter((e) => !e.hidden).map(toLike);
  const actions = reviewActions({
    review: input.review,
    templates,
    exerciseMuscles: Object.fromEntries(input.exercises.map((e) => [e.id, e.muscles ?? []])),
    now: input.now,
    variantOf: (id) => {
      const target = byId.get(id);
      if (!target) return null;
      return (
        suggestSubstitutions({ target: toLike(target), candidates, limit: 1 })[0]?.exercise.id ??
        null
      );
    },
  });
  const name = (id: string) => byId.get(id)?.name ?? id;
  const tplName = (id: string) => input.templates.find((t) => t.id === id)?.name ?? '';
  return actions.map((action) => ({
    action,
    label:
      action.kind === 'addSet'
        ? `+1 série : ${name(action.exerciseId)} dans « ${tplName(action.templateId)} » (${action.sets - 1} → ${action.sets})`
        : `Essayer ${name(action.toExerciseId)} à la place de ${name(action.exerciseId)} dans « ${tplName(action.templateId)} »`,
  }));
}

/** Message après une action appliquée. */
export function reviewActionDone(row: ReviewActionRow): string {
  return row.action.kind === 'addSet'
    ? 'Série ajoutée au modèle. Elle comptera dès ta prochaine séance.'
    : 'Variante mise dans le modèle. Donne-lui 4 à 6 semaines avant de juger.';
}
