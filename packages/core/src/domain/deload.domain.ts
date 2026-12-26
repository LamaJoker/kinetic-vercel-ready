/**
 * Semaine allégée (deload, périodisation simple) : après plusieurs semaines
 * d'entraînement d'affilée, une semaine à moins de séries laisse passer la fatigue (Bell et al. 2023, consensus sur le deload : 1 semaine toutes
 * les 4 à 8 semaines, volume et/ou intensité réduits).
 *
 * Kinetic la propose ; l'utilisateur la lance. Pendant 7 jours, chaque séance est
 * « allégée » (choix `moins_de_series` : même charge, 30 à 50 % de séries en moins, comme
 * le conseillent Helms, Morgan & Valdez), marquée `lightened` et jamais prise comme référence pour la suite.
 *
 * Quand la proposer : avec l'état des charges (`signs`, `fatigueSigns`),
 * dès 4 semaines si la moitié des exercices reculent ensemble ; sans aucun signe, seulement
 * après 10 semaines d'affilée. Une semaine allégée sans fatigue n'apporte rien de mesuré
 * (Coleman et al. 2024). Sans état des charges : l'ancien repère, 6 semaines.
 *
 * Pur — aucune dépendance d'E/S.
 */
import { toIsoWeek } from './analytics.domain.js';
import { loadSetsOf } from './exercise-measure.domain.js';
import { estimatedE1rmFromRpe } from './rpe-chart.domain.js';
import { isIntensitySet } from './workout-sets.domain.js';
import type { ProgressionSet } from './load-progression.domain.js';

export const DELOAD_RULES = {
  /** Durée de la semaine allégée. */
  days: 7,
  /** Semaines d'entraînement d'affilée avant de la proposer. */
  afterWeeks: 6,
  /** Avec des signes de fatigue sur l'ensemble des charges. */
  withSignsWeeks: 4,
  /** Charges en progrès ou stables : simple précaution. */
  withoutSignsWeeks: 10,
  /** Signes : exercices suivis, part en recul, recul médian. */
  minExercises: 4,
  downShare: 0.5,
  drift: -0.025,
  /** Séances (non allégées) pour qu'une semaine compte comme « d'entraînement ». */
  minSessionsPerWeek: 2,
  /** « Plus tard » : proposition masquée ce nombre de jours. */
  snoozeDays: 7,
} as const;

const DAY_MS = 86_400_000;

/** Mémorisé sur l'appareil : début de la semaine allégée, ou proposition repoussée. */
export interface DeloadStored {
  startedAt?: string;
  snoozedAt?: string;
}

export interface DeloadSession {
  startedAt: string;
  endedAt?: string;
  lightened?: boolean;
}

/** Recul des charges sur l'ensemble des exercices suivis (`fatigueSigns`). */
export interface FatigueSigns {
  /** Exercices comparables. */
  total: number;
  /** Exercices en recul. */
  down: number;
  /** Recul (négatif) ou progrès médian, en fraction. */
  drift: number;
}

export interface DeloadState {
  /** Semaine allégée en cours. */
  active: boolean;
  /** Jours restants (semaine en cours), 0 sinon. */
  daysLeft: number;
  /** Proposer de la lancer. */
  offer: boolean;
  /** Semaines d'entraînement d'affilée (semaine ISO en cours exclue). */
  weeks: number;
  /** Semaines d'entraînement qui restent avant la proposition (0 : atteint). */
  left: number;
  /** Exercices en recul sur les exercices suivis, quand c'est la raison de la proposition. */
  fatigue: { down: number; total: number } | null;
}

// ─── Fatigue lue sur l'ensemble des charges ──────────────────────────────────

/** Lecture du recul des charges (`fatigueSigns`). */
const SIGN_RULES = {
  /** Fenêtre de lecture des charges. */
  windowDays: 42,
  /** Exercice encore pratiqué : dernière séance de moins de 14 jours. */
  recentDays: 14,
  /** Dernières séances comparées, et séances d'avant qui servent de référence. */
  last: 2,
  minReference: 2,
  maxReference: 5,
  /** RPE supposée quand elle n'est pas notée. */
  defaultRpe: 8,
  /** Séance nettement plus légère sans RPE : on ne peut rien en conclure. */
  lightRatio: 0.95,
  /** Recul à partir duquel un exercice compte. */
  drift: -0.015,
} as const;

export interface StrengthSession {
  startedAt: string;
  lightened?: boolean | undefined;
  sets: ReadonlyArray<ProgressionSet>;
}

/**
 * Séances de chaque exercice. Programme publié : chaque jour de la semaine à part, car un même
 * mouvement y est lourd un jour et léger le lendemain sans que la force ait changé.
 */
export function strengthHistories(
  sessions: ReadonlyArray<{
    startedAt: string;
    lightened?: boolean | undefined;
    program?: { session: number } | undefined;
    entries: ReadonlyArray<{ exerciseId: string; sets: ReadonlyArray<ProgressionSet> }>;
  }>,
): StrengthSession[][] {
  const lists = new Map<string, StrengthSession[]>();
  for (const { startedAt, lightened, program, entries } of sessions)
    for (const { exerciseId, sets } of entries) {
      const key = program ? `${exerciseId}#${program.session}` : exerciseId;
      const list = lists.get(key) ?? [];
      list.push({ startedAt, lightened, sets });
      lists.set(key, list);
    }
  return [...lists.values()];
}

const median = (l: readonly number[]): number => {
  const s = [...l].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** Force estimée d'une séance (série la plus lourde), null si rien d'exploitable. */
function strengthOf(s: StrengthSession): { e1: number; kg: number; rated: boolean } | null {
  let head: ProgressionSet | null = null;
  for (const x of loadSetsOf(s.sets)) {
    if (!(x.weightKg > 0) || !(x.reps >= 1) || isIntensitySet(x)) continue;
    if (!head || x.weightKg > head.weightKg || (x.weightKg === head.weightKg && x.reps > head.reps))
      head = x;
  }
  if (!head) return null;
  const rated = Number(head.rpe) > 0;
  const rpe = rated ? Number(head.rpe) : SIGN_RULES.defaultRpe;
  return { e1: estimatedE1rmFromRpe(head.weightKg, head.reps, rpe), kg: head.weightKg, rated };
}

/** Écart (fraction) des 2 dernières séances d'un exercice avec les 2 à 5 d'avant. */
function exerciseDrift(sessions: readonly StrengthSession[], now: number): number | null {
  const R = SIGN_RULES;
  const all: Array<{ t: number; e1: number; kg: number; rated: boolean }> = [];
  for (const s of sessions) {
    const t = Date.parse(s.startedAt);
    if (s.lightened || !(t <= now && t >= now - R.windowDays * DAY_MS)) continue;
    const f = strengthOf(s);
    if (f) all.push({ t, ...f });
  }
  all.sort((a, b) => a.t - b.t);
  if (all.length < R.last + R.minReference) return null;
  const last = all.slice(-R.last);
  if (last.at(-1)!.t < now - R.recentDays * DAY_MS) return null;
  const before = all.slice(-R.last - R.maxReference, -R.last);
  const refKg = median(before.map((x) => x.kg));
  if (last.some((x) => !x.rated && x.kg < refKg * R.lightRatio)) return null;
  const ref = median(before.map((x) => x.e1));
  return ref > 0 ? last.reduce((n, x) => n + x.e1, 0) / last.length / ref - 1 : null;
}

/**
 * Recul d'ensemble : un exercice en baisse peut avoir mille raisons, la moitié d'entre eux
 * en même temps n'en a qu'une. `exercises` : les séances de chaque exercice.
 */
export function fatigueSigns(
  exercises: ReadonlyArray<readonly StrengthSession[]>,
  now: number,
): FatigueSigns {
  const drifts = exercises.flatMap((s) => exerciseDrift(s, now) ?? []);
  return {
    total: drifts.length,
    down: drifts.filter((d) => d <= SIGN_RULES.drift).length,
    drift: drifts.length ? median(drifts) : 0,
  };
}

// ─── Semaine allégée ─────────────────────────────────────────────────────────

function time(iso: string | undefined): number {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : NaN;
}

/** Lit la valeur mémorisée (JSON abîmé ou inconnu : rien). */
export function parseDeloadStored(raw: unknown): DeloadStored {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const out: DeloadStored = {};
  if (typeof r.startedAt === 'string' && Number.isFinite(time(r.startedAt)))
    out.startedAt = r.startedAt;
  if (typeof r.snoozedAt === 'string' && Number.isFinite(time(r.snoozedAt)))
    out.snoozedAt = r.snoozedAt;
  return out;
}

/**
 * Semaines ISO d'entraînement d'affilée qui précèdent la semaine en cours. S'arrête à la
 * première semaine trop légère ou contenant une séance allégée (déjà une décharge).
 */
export function trainingWeeksInARow(sessions: readonly DeloadSession[], now: number): number {
  const perWeek = new Map<string, { n: number; light: boolean }>();
  for (const s of sessions) {
    if (!s?.endedAt || !Number.isFinite(time(s.startedAt))) continue;
    const w = toIsoWeek(s.startedAt);
    const cur = perWeek.get(w) ?? { n: 0, light: false };
    if (s.lightened) cur.light = true;
    else cur.n++;
    perWeek.set(w, cur);
  }
  let weeks = 0;
  for (let i = 1; i <= 52; i++) {
    const w = perWeek.get(toIsoWeek(new Date(now - i * 7 * DAY_MS).toISOString()));
    if (!w || w.light || w.n < DELOAD_RULES.minSessionsPerWeek) break;
    weeks++;
  }
  return weeks;
}

/** La moitié des exercices (4 au moins) reculent ensemble. */
export function isTiredOverall(s: FatigueSigns | undefined): boolean {
  const R = DELOAD_RULES;
  return !!s && s.total >= R.minExercises && s.down >= s.total * R.downShare && s.drift <= R.drift;
}

/** Semaines d'affilée avant la proposition, selon ce que disent les charges. */
function weeksNeeded(signs: FatigueSigns | undefined): number {
  const R = DELOAD_RULES;
  if (isTiredOverall(signs)) return R.withSignsWeeks;
  // Trop peu d'exercices comparables : on ne sait pas, l'ancien repère reste.
  return signs && signs.total >= R.minExercises ? R.withoutSignsWeeks : R.afterWeeks;
}

export function deloadState(input: {
  sessions: readonly DeloadSession[];
  stored: DeloadStored;
  now: number;
  signs?: FatigueSigns | undefined;
}): DeloadState {
  const { now, stored } = input;
  const start = time(stored.startedAt);
  const end = start + DELOAD_RULES.days * DAY_MS;
  const active = Number.isFinite(start) && start <= now && now < end;
  const weeks = trainingWeeksInARow(input.sessions, now);
  const snoozed = now - time(stored.snoozedAt) < DELOAD_RULES.snoozeDays * DAY_MS;
  // Après une semaine allégée récente, rien avant `afterWeeks` semaines (compté par
  // trainingWeeksInARow, qui s'arrête à la semaine des séances allégées).
  const needed = weeksNeeded(input.signs);
  const recent = Number.isFinite(start) && now - start < needed * 7 * DAY_MS;
  const offer = !active && !snoozed && !recent && weeks >= needed;
  return {
    active,
    daysLeft: active ? Math.max(1, Math.ceil((end - now) / DAY_MS)) : 0,
    offer,
    weeks,
    left: Math.max(0, needed - weeks),
    fatigue:
      offer && input.signs && isTiredOverall(input.signs)
        ? { down: input.signs.down, total: input.signs.total }
        : null,
  };
}

/** Pourquoi la semaine allégée est proposée (sans point final). */
export function deloadReason(state: DeloadState): string {
  return state.fatigue
    ? `${state.fatigue.down} exercices sur ${state.fatigue.total} reculent en même temps`
    : `${state.weeks} semaines d'entraînement d'affilée`;
}

/**
 * Phrase « quand vient la semaine allégée » (aperçu d'un modèle, Séances) :
 * en cours, conseillée maintenant, ou dans combien de semaines d'entraînement.
 */
export function deloadOutlook(state: DeloadState): string {
  if (state.active) {
    return state.daysLeft > 1
      ? `Semaine allégée en cours : encore ${state.daysLeft} jours, mêmes charges, moins de séries.`
      : 'Semaine allégée en cours : dernier jour, mêmes charges, moins de séries.';
  }
  if (state.offer) {
    return `Semaine allégée conseillée maintenant : ${deloadReason(state)}.`;
  }
  const { left } = state;
  if (left <= 0) return 'Semaine allégée à prévoir prochainement.';
  return left === 1
    ? "Prochaine semaine allégée : après encore 1 semaine d'entraînement."
    : `Prochaine semaine allégée : après encore ${left} semaines d'entraînement.`;
}
