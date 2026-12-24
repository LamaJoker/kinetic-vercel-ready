/**
 * Bilan d'entraînement sur 16 semaines (Progression › Bilan) — fiabilise les
 * recommandations en les comparant à ce qui s'est réellement passé :
 *
 *   1. ANCIENNETÉ (niveau) tirée de TON historique : moins de 6 mois de séances
 *      → débutant, moins de 24 → intermédiaire, au-delà → avancé. Elle règle ce qu'on peut
 *      attendre (Helms, « Muscle & Strength Pyramid » ; Rippetoe & Baker) : un débutant
 *      progresse vite, un avancé lentement — une stagnation n'a pas le même sens.
 *   2. TENDANCE par exercice : charge estimée (e1RM RTS de la série de tête, comme le coach)
 *      sur 16 semaines. Stagnation DURABLE = pas de nouveau meilleur (+1 %) depuis 6, 8 ou
 *      12 semaines selon le niveau ; régression = 4 dernières semaines ≥ 5 % sous le meilleur.
 *      Plus long et plus prudent que l'alerte de plateau (plateau.domain, 4 séances).
 *      Jugée seulement sur la pratique en cours : un exercice pas fait depuis 4 semaines n'est
 *      pas « en stagnation », et un arrêt de 3 semaines remet le compte à zéro.
 *   3. CHARGES PROPOSÉES REJOUÉES : pour chaque séance, `planNextLoad` est recalculé avec
 *      l'historique d'avant (rien n'est stocké en plus) et comparé à la série de tête
 *      réellement faite : atteinte, dépassée ou manquée. Beaucoup de « manquées » : propositions
 *      trop ambitieuses ; beaucoup de « dépassées » : trop prudentes.
 *   4. VOLUME PAR MUSCLE confronté au progrès : zone (weekly-volume) × tendance des exercices
 *      dont c'est le muscle principal. En dessous et stagnant → ajouter des séries ; dans la
 *      plage et stagnant → changer de variante ou de plage de reps, pas plus de volume ;
 *      au-dessus et stagnant ou en baisse → retirer des séries ; progrès → garder.
 *
 * Pur, déterministe (`now` passé en paramètre).
 */
import { estimatedE1rmFromRpe } from './rpe-chart.domain.js';
import { decideExercise } from './exercise-decision.domain.js';
import type { ProgressionContext, ProgressionSessionInput } from './load-progression.domain.js';
import { loadSetsOf } from './exercise-measure.domain.js';
import { regionWeights } from './muscle-map.domain.js';
import { MAX_SESSION_SETS, VOLUME_GROUPS, type VolumeZone } from './weekly-volume.domain.js';

const DAY_MS = 86_400_000;

/**
 * Série de tête : la plus lourde, puis le plus de reps (même règle que planNextLoad et le
 * coach) ; RPE absente : 8 (`rated` faux). Copie locale pour ne pas charger le lot du coach ici.
 */
function headSetOf(
  sets: ReadonlyArray<{
    weightKg: number;
    reps: number;
    rpe?: number | undefined;
    kind?: string | undefined;
  }>,
): { weightKg: number; reps: number; rpe: number; rated: boolean } | null {
  let head: { weightKg: number; reps: number; rpe?: number | undefined } | null = null;
  for (const x of loadSetsOf(sets)) {
    if (!(x.weightKg > 0) || !Number.isFinite(x.weightKg)) continue;
    if (!head || x.weightKg > head.weightKg || (x.weightKg === head.weightKg && x.reps > head.reps))
      head = x;
  }
  if (!head) return null;
  const rpe = Number(head.rpe);
  const rated = rpe > 0 && Number.isFinite(rpe);
  return { weightKg: head.weightKg, reps: head.reps, rpe: rated ? rpe : 8, rated };
}
const WEEK_MS = 7 * DAY_MS;

export type TrainingAge = 'debutant' | 'intermediaire' | 'avance';

export const TRAINING_REVIEW_RULES = {
  windowWeeks: 16,
  /** Ancienneté (mois) : seuils débutant → intermédiaire → avancé. */
  intermediateMonths: 6,
  advancedMonths: 24,
  /** Semaines sans nouveau meilleur avant de parler de stagnation durable. */
  stagnationWeeks: { debutant: 6, intermediaire: 8, avance: 12 } as Record<TrainingAge, number>,
  /** Nouveau meilleur : au moins +1 % de charge estimée. */
  improveRatio: 1.01,
  /** Régression : 4 dernières semaines ≥ 5 % sous le meilleur de la fenêtre. */
  regressionRatio: 0.95,
  /** Assez de données : 4 séances sur au moins 6 semaines. */
  minSessions: 4,
  minSpanWeeks: 6,
  /** Arrêt de l'exercice qui remet tout à zéro (comme plateau.domain). */
  pauseDays: 21,
  /** Charge atteinte à 1 % près (arrondis de disques). */
  hitTolerance: 0.01,
  /** Propositions jugées sur au moins 6 séances. */
  minCompared: 6,
  /** Plus de 40 % manquées : trop ambitieuses ; plus de 50 % dépassées : trop prudentes. */
  tooHardShare: 0.4,
  tooEasyShare: 0.5,
} as const;

// ─── 1. Ancienneté ───────────────────────────────────────────────────────────

export function trainingAgeOf(
  sessionStarts: readonly string[],
  now: number,
): { age: TrainingAge; months: number } {
  const times = sessionStarts
    .map((s) => Date.parse(s))
    .filter((t) => Number.isFinite(t) && t <= now);
  const first = times.length ? Math.min(...times) : now;
  const months = Math.max(0, Math.floor((now - first) / (30.44 * DAY_MS)));
  const R = TRAINING_REVIEW_RULES;
  const age: TrainingAge =
    months < R.intermediateMonths
      ? 'debutant'
      : months < R.advancedMonths
        ? 'intermediaire'
        : 'avance';
  return { age, months };
}

export const TRAINING_AGE_LABELS: Readonly<Record<TrainingAge, string>> = {
  debutant: 'Débutant',
  intermediaire: 'Intermédiaire',
  avance: 'Avancé',
};

// ─── 2. Tendance par exercice ────────────────────────────────────────────────

export type TrendStatus = 'progression' | 'maintien' | 'stagnation' | 'regression' | 'insuffisant';

export interface ExerciseTrend {
  exerciseId: string;
  status: TrendStatus;
  sessions: number;
  /** Meilleure charge estimée des 4 dernières semaines vs des 4 premières (%, null : inconnu). */
  gainPct: number | null;
  /** Meilleure charge estimée des 4 dernières semaines sous le meilleur (%, 0 : aucune baisse). */
  dropPct: number;
  /** Semaines depuis le dernier nouveau meilleur (+1 %). */
  weeksFlat: number;
}

export interface TrendSession {
  startedAt: string;
  lightened?: boolean | undefined;
  entries: ReadonlyArray<{
    exerciseId: string;
    sets: ReadonlyArray<{
      weightKg: number;
      reps: number;
      rpe?: number | undefined;
      kind?: string | undefined;
    }>;
  }>;
}

interface Pt {
  ms: number;
  e1: number;
  /** Même calcul sans l'effort (charge et reps) : sert dès qu'une RPE manque. */
  raw: number;
  rated: boolean;
}

/**
 * Séries de tête par exercice, chronologiques, depuis son dernier arrêt de 3 semaines ou
 * plus (on ne compare pas à la force d'avant). Une séance allégée ne compte pas dans la
 * tendance, mais l'exercice a bien été pratiqué.
 */
function pointsByExercise(sessions: readonly TrendSession[], from: number, to: number) {
  const byEx = new Map<string, Pt[]>();
  const lastSeen = new Map<string, number>();
  const list = (Array.isArray(sessions) ? sessions : [])
    .map((s) => ({ s, ms: Date.parse(String(s?.startedAt)) }))
    .filter(({ s, ms }) => ms >= from && ms <= to && Array.isArray(s.entries))
    .sort((a, b) => a.ms - b.ms);
  for (const { s, ms } of list) {
    const sets = new Map<string, TrendSession['entries'][number]['sets'][number][]>();
    for (const e of s.entries)
      if (e && typeof e.exerciseId === 'string' && Array.isArray(e.sets))
        sets.set(e.exerciseId, [...(sets.get(e.exerciseId) ?? []), ...e.sets]);
    for (const [ex, ss] of sets) {
      const head = headSetOf(ss);
      if (!head) continue;
      const paused = ms - (lastSeen.get(ex) ?? ms) >= TRAINING_REVIEW_RULES.pauseDays * DAY_MS;
      lastSeen.set(ex, ms);
      const pts = paused ? [] : (byEx.get(ex) ?? []);
      byEx.set(ex, pts);
      if (s.lightened === true) continue;
      const { weightKg, reps, rpe, rated } = head;
      const e1 = estimatedE1rmFromRpe(weightKg, reps, rpe);
      pts.push({ ms, e1, raw: estimatedE1rmFromRpe(weightKg, reps, 8), rated });
    }
  }
  return byEx;
}

function trendOf(
  exerciseId: string,
  pts: readonly Pt[],
  age: TrainingAge,
  now: number,
): ExerciseTrend {
  const R = TRAINING_REVIEW_RULES;
  const base = { exerciseId, sessions: pts.length };
  const recentPts = pts.filter((p) => p.ms > now - 4 * WEEK_MS);
  if (
    pts.length < R.minSessions ||
    pts.at(-1)!.ms - pts[0]!.ms < R.minSpanWeeks * WEEK_MS ||
    recentPts.length === 0
  )
    return { ...base, status: 'insuffisant', gainPct: null, dropPct: 0, weeksFlat: 0 };
  // L'effort ne compte que s'il est noté partout (comme le coach) : commencer ou arrêter de
  // le noter ne doit jamais ressembler à une baisse ou à une hausse de force.
  const rated = pts.every((p) => p.rated);
  const e1Of = (p: Pt) => (rated ? p.e1 : p.raw);
  let best = 0;
  let lastImprove = pts[0]!.ms;
  for (const p of pts) {
    if (e1Of(p) >= best * R.improveRatio) lastImprove = p.ms;
    best = Math.max(best, e1Of(p));
  }
  const first = pts[0]!.ms;
  const early = Math.max(...pts.filter((p) => p.ms < first + 4 * WEEK_MS).map(e1Of));
  const recent = Math.max(...recentPts.map(e1Of));
  const pct = (v: number, ref: number) => Math.round(((v - ref) / ref) * 1000) / 10;
  const gainPct = pct(recent, early);
  const dropPct = -pct(recent, best);
  const weeksFlat = Math.floor((now - lastImprove) / WEEK_MS);
  let status: TrendStatus;
  if (recent < best * R.regressionRatio) status = 'regression';
  else if (weeksFlat >= R.stagnationWeeks[age]) status = 'stagnation';
  else if (gainPct >= 1) status = 'progression';
  else status = 'maintien';
  return { ...base, status, gainPct, dropPct, weeksFlat };
}

// ─── 3. Charges proposées rejouées ───────────────────────────────────────────

export interface ReplayExercise {
  exerciseId: string;
  /** Séances de l'exercice, la plus ancienne en premier (comme `lastSessions`). */
  sessions: readonly ProgressionSessionInput[];
  /** Le reste du contexte de `planNextLoad` (fourchette, RPE, matériel…). */
  ctx: Omit<ProgressionContext, 'lastSessions' | 'now' | 'typeKey'>;
}

export interface ReplayStats {
  exerciseId: string;
  compared: number;
  atteintes: number;
  depassees: number;
  manquees: number;
  /** 'trop_dur' / 'trop_facile' / 'juste' ; null : trop peu de séances comparées. */
  calibrage: 'trop_dur' | 'trop_facile' | 'juste' | null;
}

function calibrage(s: Omit<ReplayStats, 'calibrage' | 'exerciseId'>): ReplayStats['calibrage'] {
  const R = TRAINING_REVIEW_RULES;
  if (s.compared < R.minCompared) return null;
  if (s.manquees / s.compared > R.tooHardShare) return 'trop_dur';
  if (s.depassees / s.compared > R.tooEasyShare) return 'trop_facile';
  return 'juste';
}

/** Rejoue `planNextLoad` séance par séance (fenêtre de 16 semaines) et compare. */
export function replayRecommendations(ex: ReplayExercise, now: number): ReplayStats {
  const R = TRAINING_REVIEW_RULES;
  const from = now - R.windowWeeks * WEEK_MS;
  const list = [...ex.sessions].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const out = { compared: 0, atteintes: 0, depassees: 0, manquees: 0 };
  list.forEach((s, i) => {
    const ms = Date.parse(s.startedAt);
    if (i === 0 || !(ms >= from && ms <= now) || s.lightened === true) return;
    const { plan } = decideExercise({
      ...ex.ctx,
      lastSessions: list.slice(0, i),
      now: ms,
      typeKey: s.typeKey,
    });
    const head = headSetOf(s.sets);
    if (!head || plan.action === 'first' || !(plan.weightKg > 0)) return;
    out.compared++;
    const w = plan.weightKg * (1 - R.hitTolerance);
    if (
      head.weightKg < w ||
      (head.weightKg < plan.weightKg * (1 + R.hitTolerance) && head.reps < plan.reps)
    )
      out.manquees++;
    else if (head.weightKg > plan.weightKg * (1 + R.hitTolerance) || head.reps >= plan.reps + 2)
      out.depassees++;
    else out.atteintes++;
  });
  return { exerciseId: ex.exerciseId, ...out, calibrage: calibrage(out) };
}

// ─── 4. Volume par muscle et progrès ─────────────────────────────────────────

/** Groupe de volume (weekly-volume) du muscle principal d'un exercice, ou null. */
export function volumeGroupOf(muscles: readonly string[]): string | null {
  const w = regionWeights(muscles.slice(0, 1));
  for (const g of VOLUME_GROUPS) if (g.regions.some((r) => w.has(r))) return g.key;
  return null;
}

export type MuscleVerdict = 'ajouter' | 'varier' | 'reduire' | 'garder' | 'inconnu';

export interface MuscleReview {
  key: string;
  label: string;
  zone: VolumeZone;
  /** Exercices évalués du groupe, par statut. */
  progressing: number;
  flat: number;
  verdict: MuscleVerdict;
  text: string;
}

function muscleVerdict(zone: VolumeZone, progressing: number, flat: number): MuscleVerdict {
  if (progressing + flat === 0) return 'inconnu';
  if (flat === 0 || progressing > flat) return 'garder';
  if (zone === 'none' || zone === 'low') return 'ajouter';
  if (zone === 'high') return 'reduire';
  return 'varier';
}

const VERDICT_TEXT: Readonly<Record<MuscleVerdict, string>> = {
  ajouter: 'Peu de séries et pas de progrès : ajoute 2 à 4 séries par semaine.',
  varier:
    'Assez de séries mais pas de progrès : change de variante ou de plage de reps plutôt que d’en ajouter.',
  reduire:
    'Beaucoup de séries et pas de progrès : retire quelques séries, la récupération peut freiner.',
  garder: 'Tes charges progressent : garde ce volume.',
  inconnu: 'Pas encore assez de séances pour juger.',
};

// ─── Bilan ───────────────────────────────────────────────────────────────────

export interface TrainingReviewInput {
  now: number;
  sessions: readonly TrendSession[];
  /** Muscles de chaque exercice (le principal en premier). */
  exerciseMuscles: Readonly<Record<string, readonly string[]>>;
  /** Zone de volume par groupe (weeklyVolumeReport().rows). */
  volume: ReadonlyArray<{ key: string; label: string; zone: VolumeZone }>;
  /** Rejeu des charges proposées (facultatif : calculé par la page). */
  replays?: readonly ReplayStats[];
}

export interface TrainingReview {
  age: TrainingAge;
  months: number;
  trends: ExerciseTrend[];
  /** Exercices en stagnation durable ou en baisse, les plus longs d'abord. */
  stalled: ExerciseTrend[];
  muscles: MuscleReview[];
  /** Propositions de charge : total sur les exercices comparés. */
  proposals: { compared: number; atteintes: number; depassees: number; manquees: number };
  /** Exercices aux propositions mal calibrées. */
  miscalibrated: ReplayStats[];
}

export function trainingReview(input: TrainingReviewInput): TrainingReview {
  const now = input.now;
  const sessions = Array.isArray(input.sessions) ? input.sessions : [];
  const { age, months } = trainingAgeOf(
    sessions.map((s) => String(s?.startedAt)),
    now,
  );
  const byEx = pointsByExercise(sessions, now - TRAINING_REVIEW_RULES.windowWeeks * WEEK_MS, now);
  const trends = [...byEx]
    .map(([ex, pts]) => trendOf(ex, pts, age, now))
    .sort((a, b) => a.exerciseId.localeCompare(b.exerciseId));
  const stalled = trends
    .filter((t) => t.status === 'stagnation' || t.status === 'regression')
    .sort((a, b) => b.weeksFlat - a.weeksFlat);
  const muscles = (input.volume ?? []).map((v): MuscleReview => {
    let progressing = 0;
    let flat = 0;
    for (const t of trends) {
      if (t.status === 'insuffisant') continue;
      if (volumeGroupOf(input.exerciseMuscles[t.exerciseId] ?? []) !== v.key) continue;
      if (t.status === 'progression') progressing++;
      else if (t.status !== 'maintien') flat++;
      else if (age === 'debutant') flat++; // un débutant qui « maintient » devrait progresser
    }
    const verdict = muscleVerdict(v.zone, progressing, flat);
    return {
      key: v.key,
      label: v.label,
      zone: v.zone,
      progressing,
      flat,
      verdict,
      text: VERDICT_TEXT[verdict],
    };
  });
  const replays = input.replays ?? [];
  const proposals = { compared: 0, atteintes: 0, depassees: 0, manquees: 0 };
  for (const r of replays) {
    proposals.compared += r.compared;
    proposals.atteintes += r.atteintes;
    proposals.depassees += r.depassees;
    proposals.manquees += r.manquees;
  }
  return {
    age,
    months,
    trends,
    stalled,
    muscles,
    proposals,
    miscalibrated: replays.filter(
      (r) => r.calibrage === 'trop_dur' || r.calibrage === 'trop_facile',
    ),
  };
}

/** « 12 sur 16 atteintes (75 %) · 2 dépassées · 2 manquées » ; vide sans comparaison. */
export function proposalsSummary(p: TrainingReview['proposals']): string {
  if (p.compared === 0) return '';
  const pct = Math.round(((p.atteintes + p.depassees) / p.compared) * 100);
  return `${p.atteintes + p.depassees} sur ${p.compared} atteintes ou dépassées (${pct} %) · ${p.manquees} manquée${p.manquees > 1 ? 's' : ''}`;
}

const fr = (n: number): string => String(n).replace('.', ',');

/** Phrase de statut d'un exercice (« Stagne depuis 9 semaines »). */
export function trendLabel(t: ExerciseTrend): string {
  switch (t.status) {
    case 'regression':
      return `En baisse (−${fr(t.dropPct)} % depuis ton meilleur)`;
    case 'stagnation':
      return `Stagne depuis ${t.weeksFlat} semaines`;
    case 'progression':
      return `En progrès (+${fr(t.gainPct ?? 0)} %)`;
    case 'maintien':
      return 'Stable';
    default:
      return 'Pas assez de séances';
  }
}

/** Conseil pour un exercice aux propositions mal calibrées. */
export function calibrageText(r: ReplayStats): string {
  return r.calibrage === 'trop_dur'
    ? `Charges proposées souvent manquées (${r.manquees}/${r.compared}) : vise une RPE plus basse ou une plage de reps plus large.`
    : `Charges proposées souvent dépassées (${r.depassees}/${r.compared}) : note la RPE de tes séries, la proposition s’ajustera.`;
}

// ─── Actions proposées (bilan actionnable) ───────────────────────────────────

/**
 * Ce que le bilan propose de changer dans un modèle, en un geste :
 *  - `addSet` : muscle « Peu de séries et pas de progrès » → +1 série à un exercice de ce
 *    muscle dans un modèle qui le contient ;
 *  - `swap` : exercice qui stagne durablement → une variante à la place, dans un modèle.
 * Jamais plus de `maxActions`, jamais au-delà de `maxSets` séries par exercice.
 */
export type ReviewAction =
  | { kind: 'addSet'; key: string; templateId: string; exerciseId: string; sets: number }
  | {
      kind: 'swap';
      key: string;
      templateId: string;
      exerciseId: string;
      toExerciseId: string;
    };

export const REVIEW_ACTION_RULES = {
  maxActions: 4,
  /** Séries par exercice au-delà desquelles on n'en propose plus. */
  maxSets: 6,
  /** Exercices qui stagnent pour lesquels une variante est cherchée. */
  maxSwaps: 2,
  /**
   * Modèle modifié depuis moins de N jours : rien de plus proposé dessus. Le bilan lit
   * l'historique, qui ne reflète pas encore le changement (sinon : +1 série à l'infini) ;
   * un palier de volume dure environ 4 semaines (consensus IUSCA 2021).
   */
  settleDays: 28,
} as const;

interface ActionTemplate {
  id: string;
  updatedAt?: string;
  exercises: ReadonlyArray<{ exerciseId: string; sets: number }>;
}

export interface ReviewActionInput {
  review: Pick<TrainingReview, 'muscles' | 'stalled'>;
  /** Modèles de l'utilisateur, le plus utilisé d'abord. */
  templates: readonly ActionTemplate[];
  exerciseMuscles: Readonly<Record<string, readonly string[]>>;
  /** Variante proposée pour un exercice (null : aucune). */
  variantOf: (exerciseId: string) => string | null;
  now: number;
}

/** Séries d'un groupe musculaire dans un modèle (1 : muscle principal, ½ : secondaire). */
function groupSets(
  tpl: ActionTemplate,
  key: string,
  muscles: Readonly<Record<string, readonly string[]>>,
): number {
  const regions = VOLUME_GROUPS.find((g) => g.key === key)?.regions ?? [];
  const per = regions.map((r) =>
    tpl.exercises.reduce(
      (n, e) =>
        n + (regionWeights(muscles[e.exerciseId] ?? []).get(r) ?? 0) * (Number(e.sets) || 0),
      0,
    ),
  );
  return Math.max(0, ...per);
}

export function reviewActions(input: ReviewActionInput): ReviewAction[] {
  const out: ReviewAction[] = [];
  const settleMs = REVIEW_ACTION_RULES.settleDays * 86_400_000;
  const recent = (t: ActionTemplate) =>
    input.now - (t.updatedAt ? Date.parse(t.updatedAt) : NaN) < settleMs;
  const templates = input.templates.filter((t) => !recent(t));
  // Muscles d'un modèle modifié récemment : déjà en cours d'ajustement, rien de plus.
  const settling = new Set(
    input.templates
      .filter(recent)
      .flatMap((t) =>
        t.exercises.map((e) => volumeGroupOf(input.exerciseMuscles[e.exerciseId] ?? [])),
      ),
  );
  const touched = new Set<string>(); // « modèle:exercice » déjà visé
  const max = REVIEW_ACTION_RULES.maxActions;
  for (const t of input.review.stalled.slice(0, REVIEW_ACTION_RULES.maxSwaps)) {
    const variant = input.variantOf(t.exerciseId);
    if (!variant || variant === t.exerciseId) continue;
    const tpl = templates.find(
      (x) =>
        x.exercises.some((e) => e.exerciseId === t.exerciseId) &&
        !x.exercises.some((e) => e.exerciseId === variant),
    );
    if (!tpl || out.length >= max) continue;
    touched.add(`${tpl.id}:${t.exerciseId}`);
    out.push({
      kind: 'swap',
      key: `swap:${tpl.id}:${t.exerciseId}`,
      templateId: tpl.id,
      exerciseId: t.exerciseId,
      toExerciseId: variant,
    });
  }
  for (const m of input.review.muscles) {
    if (m.verdict !== 'ajouter' || settling.has(m.key) || out.length >= max) continue;
    let pick: { tpl: ActionTemplate; exerciseId: string; sets: number } | null = null;
    for (const tpl of templates) {
      // Séance déjà chargée pour ce muscle : la série irait mieux un autre jour.
      if (groupSets(tpl, m.key, input.exerciseMuscles) + 1 > MAX_SESSION_SETS) continue;
      for (const e of tpl.exercises) {
        if (touched.has(`${tpl.id}:${e.exerciseId}`)) continue;
        if (!(e.sets >= 1 && e.sets < REVIEW_ACTION_RULES.maxSets)) continue;
        if (volumeGroupOf(input.exerciseMuscles[e.exerciseId] ?? []) !== m.key) continue;
        pick = { tpl, exerciseId: e.exerciseId, sets: e.sets };
        break;
      }
      if (pick) break;
    }
    if (!pick) continue;
    touched.add(`${pick.tpl.id}:${pick.exerciseId}`);
    out.push({
      kind: 'addSet',
      key: `add:${pick.tpl.id}:${pick.exerciseId}`,
      templateId: pick.tpl.id,
      exerciseId: pick.exerciseId,
      sets: pick.sets + 1,
    });
  }
  return out;
}

/**
 * Applique une action à la liste des modèles (copie ; l'original n'est pas touché).
 * Renvoie null si l'action ne s'applique plus (modèle ou exercice disparu, déjà fait).
 */
export function applyReviewAction<
  E extends { exerciseId: string; sets: number },
  T extends { id: string; updatedAt?: string; exercises: readonly E[] },
>(templates: readonly T[], action: ReviewAction, nowIso: string): T[] | null {
  const i = templates.findIndex((t) => t.id === action.templateId);
  const tpl = templates[i];
  if (!tpl) return null;
  const j = tpl.exercises.findIndex((e) => e.exerciseId === action.exerciseId);
  const ex = tpl.exercises[j];
  if (!ex) return null;
  let next: E;
  if (action.kind === 'addSet') {
    if (ex.sets >= action.sets) return null;
    next = { ...ex, sets: action.sets };
  } else {
    if (tpl.exercises.some((e) => e.exerciseId === action.toExerciseId)) return null;
    // Variante : même consigne (séries, reps, RPE) ; la charge visée ne vaut plus.
    const swapped = { ...ex, exerciseId: action.toExerciseId } as E & { targetWeightKg?: number };
    delete swapped.targetWeightKg;
    next = swapped;
  }
  const exercises = tpl.exercises.map((e, k) => (k === j ? next : e));
  const copy = [...templates];
  copy[i] = { ...tpl, exercises, updatedAt: nowIso };
  return copy;
}
