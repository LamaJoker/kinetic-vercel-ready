/**
 * Streak Domain — moteur de séries de jours consécutifs.
 *
 * Règles métier :
 *   - Un jour est actif dès qu'il y a une séance, une routine de mobilité ou une tâche cochée.
 *   - Un streak s'incrémente si l'utilisateur est actif le jour suivant.
 *   - Un streak est maintenu si l'utilisateur est actif le même jour.
 *   - Un streak se réinitialise à 1 si plus d'un jour s'est écoulé.
 *   - Le best streak ne diminue jamais.
 *   - Les dates sont comparées en jours calendaires locaux (pas en ms).
 */

// ─── Types ────────────────────────────────────────────────────────────────────

export interface StreakState {
  count: number; // Streak actuel
  best: number; // Meilleur streak historique
  lastActiveDate: string | null; // "YYYY-MM-DD" en TZ locale
}

const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

// ─── Fonctions pures ──────────────────────────────────────────────────────────

/**
 * createStreak — état initial vide.
 */
export function createStreak(): StreakState {
  return { count: 0, best: 0, lastActiveDate: null };
}

/**
 * processActivity — met à jour le streak pour une date d'activité.
 *
 * @param state    État courant du streak
 * @param todayIso Date locale "YYYY-MM-DD"
 * @returns        Nouvel état (immutable)
 */
export function processActivity(state: StreakState, todayIso: string): StreakState {
  validateIsoDate(todayIso);

  const { lastActiveDate } = state;

  // Premier enregistrement
  if (!lastActiveDate) {
    return { count: 1, best: Math.max(state.best, 1), lastActiveDate: todayIso };
  }

  const diffDays = daysBetween(lastActiveDate, todayIso);

  if (diffDays < 0) {
    // Date dans le passé — ignorer (protection contre les manipulations)
    return state;
  }

  if (diffDays === 0) {
    // Même jour — streak déjà compté
    return state;
  }

  if (diffDays === 1) {
    // Jour consécutif — incrémente
    const newCount = state.count + 1;
    return {
      count: newCount,
      best: Math.max(state.best, newCount),
      lastActiveDate: todayIso,
    };
  }

  // Gap > 1 jour — streak brisé, repart à 1
  return {
    count: 1,
    best: state.best, // Best intact
    lastActiveDate: todayIso,
  };
}

/**
 * streakFromDays — série recomptée d'après les jours actifs des historiques (désordre et doublons
 * tolérés). L'acquis reste : les jours déjà comptés par `state` (gels, relevés nettoyés) s'y
 * ajoutent, et le record ne baisse jamais. Rend `state` lui-même si rien ne change.
 */
export function streakFromDays(
  state: StreakState | null | undefined,
  days: Iterable<string>,
  todayIso: string,
): StreakState {
  // Une date seule se lit en temps universel : un jour y fait toujours 24 h.
  const dayNumber = (iso: string): number => (ISO_DAY.test(iso) ? Date.parse(iso) / DAY_MS : NaN);
  const today = dayNumber(todayIso);
  const spans: Array<[from: number, to: number]> = [];
  for (const iso of days) {
    const day = dayNumber(iso);
    if (day <= today) spans.push([day, day]);
  }
  const count = Math.floor(Number(state?.count)) || 0;
  const last = dayNumber(state?.lastActiveDate ?? '');
  if (count > 0 && Number.isFinite(last)) spans.push([last - count + 1, last]);
  spans.sort((a, b) => a[0] - b[0]);

  let from = 0;
  let to = -Infinity;
  let best = Number(state?.best) || 0;
  for (const [start, end] of spans) {
    if (start > to + 1) from = start; // jour manqué : la série repart
    to = Math.max(to, end);
    best = Math.max(best, to - from + 1);
  }
  if (!spans.length) return state?.count === 0 ? state : { ...createStreak(), best };
  const next: StreakState = {
    count: to - from + 1,
    best,
    lastActiveDate: new Date(to * DAY_MS).toISOString().slice(0, 10),
  };
  return state &&
    state.count === next.count &&
    state.best === next.best &&
    state.lastActiveDate === next.lastActiveDate
    ? state
    : next;
}

/**
 * isStreakAlive — retourne true si le streak est encore actif.
 * Un streak meurt si l'utilisateur n'a pas été actif hier ou aujourd'hui.
 */
export function isStreakAlive(state: StreakState, todayIso: string): boolean {
  if (!state.lastActiveDate) return false;
  const diff = daysBetween(state.lastActiveDate, todayIso);
  return diff <= 1;
}

/** Série en cours à la date `todayIso` : 0 si elle est perdue (un jour entier sans activité). */
export function currentStreak(state: StreakState | null | undefined, todayIso: string): number {
  return state && isStreakAlive(state, todayIso) ? Math.max(0, Number(state.count) || 0) : 0;
}

/**
 * getStreakStatus — retour enrichi pour l'UI.
 */
export type StreakStatus = 'active' | 'at_risk' | 'dead' | 'none';

export function getStreakStatus(state: StreakState, todayIso: string): StreakStatus {
  if (!state.lastActiveDate || state.count === 0) return 'none';

  const diff = daysBetween(state.lastActiveDate, todayIso);

  if (diff === 0) return 'active'; // Actif aujourd'hui
  if (diff === 1) return 'at_risk'; // Pas encore actif aujourd'hui
  return 'dead'; // Streak perdu
}

// ─── Utilitaires ──────────────────────────────────────────────────────────────

/**
 * daysBetween — nombre de jours calendaires entre deux dates ISO.
 * Toujours positif ou nul si from ≤ to.
 */
export function daysBetween(fromIso: string, toIso: string): number {
  const from = parseIsoDate(fromIso);
  const to = parseIsoDate(toIso);
  return Math.round((to - from) / DAY_MS);
}

function parseIsoDate(iso: string): number {
  // Date(YYYY-MM-DD) est interprété en UTC → ajouter T00:00 force le local
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d!).getTime();
}

function validateIsoDate(iso: string): void {
  if (!ISO_DAY.test(iso)) {
    throw new TypeError(`Format de date invalide : "${iso}". Attendu "YYYY-MM-DD".`);
  }
}
