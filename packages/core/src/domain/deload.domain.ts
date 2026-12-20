/**
 * Semaine allégée (deload, périodisation simple) : après plusieurs semaines
 * d'entraînement d'affilée, une semaine à charge −10 % et moins de séries laisse
 * passer la fatigue (Bell et al. 2023, consensus sur le deload : 1 semaine toutes
 * les 4 à 8 semaines, volume et/ou intensité réduits).
 *
 * Kinetic la propose ; l'utilisateur la lance. Pendant 7 jours, chaque séance est
 * « allégée » comme le choix « Alléger » du coach (charges −10 %, une série de moins
 * par exercice), marquée `lightened` et jamais prise comme référence pour la suite.
 *
 * Pur — aucune dépendance d'E/S.
 */
import { toIsoWeek } from './analytics.domain.js';

export const DELOAD_RULES = {
  /** Durée de la semaine allégée. */
  days: 7,
  /** Semaines d'entraînement d'affilée avant de la proposer. */
  afterWeeks: 6,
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

export interface DeloadState {
  /** Semaine allégée en cours. */
  active: boolean;
  /** Jours restants (semaine en cours), 0 sinon. */
  daysLeft: number;
  /** Proposer de la lancer. */
  offer: boolean;
  /** Semaines d'entraînement d'affilée (semaine ISO en cours exclue). */
  weeks: number;
}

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

export function deloadState(input: {
  sessions: readonly DeloadSession[];
  stored: DeloadStored;
  now: number;
}): DeloadState {
  const { now, stored } = input;
  const start = time(stored.startedAt);
  const end = start + DELOAD_RULES.days * DAY_MS;
  const active = Number.isFinite(start) && start <= now && now < end;
  const weeks = trainingWeeksInARow(input.sessions, now);
  const snoozed = now - time(stored.snoozedAt) < DELOAD_RULES.snoozeDays * DAY_MS;
  // Après une semaine allégée récente, rien avant `afterWeeks` semaines (compté par
  // trainingWeeksInARow, qui s'arrête à la semaine des séances allégées).
  const recent = Number.isFinite(start) && now - start < DELOAD_RULES.afterWeeks * 7 * DAY_MS;
  return {
    active,
    daysLeft: active ? Math.max(1, Math.ceil((end - now) / DAY_MS)) : 0,
    offer: !active && !snoozed && !recent && weeks >= DELOAD_RULES.afterWeeks,
    weeks,
  };
}

/**
 * Phrase « quand vient la semaine allégée » (aperçu d'un modèle, Séances) :
 * en cours, conseillée maintenant, ou dans combien de semaines d'entraînement.
 */
export function deloadOutlook(state: DeloadState): string {
  if (state.active) {
    return state.daysLeft > 1
      ? `Semaine allégée en cours : encore ${state.daysLeft} jours, charges −10 % et une série de moins.`
      : 'Semaine allégée en cours : dernier jour, charges −10 % et une série de moins.';
  }
  if (state.offer) {
    return `Semaine allégée conseillée maintenant : ${state.weeks} semaines d'entraînement d'affilée.`;
  }
  const left = DELOAD_RULES.afterWeeks - state.weeks;
  if (left <= 0) return 'Semaine allégée à prévoir prochainement.';
  return left === 1
    ? "Prochaine semaine allégée : après encore 1 semaine d'entraînement."
    : `Prochaine semaine allégée : après encore ${left} semaines d'entraînement.`;
}
