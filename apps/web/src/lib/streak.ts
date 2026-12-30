/**
 * Série de jours : un jour compte dès qu'il y a une séance terminée, une routine de mobilité ou
 * une tâche cochée. La tâche l'avance tout de suite (completeTask_usecase) ; le reste passe par
 * ici, d'après les historiques : séance du jour, séance oubliée ajoutée après coup, import,
 * synchro, mise à jour depuis une version où seules les tâches comptaient.
 */
import { STORAGE_KEYS, isoLocalDay, localIsoDay, readMany, streakFromDays } from '@kinetic/core';
import type { StoragePort, StreakState } from '@kinetic/core';
import { loadSessions } from './training/storage';

const DONE_PREFIX = STORAGE_KEYS.VITALITE_DONE_PREFIX;

/** Jours où quelque chose a été fait (relevés de tâches : gardés 90 jours). */
async function activeDays(storage: StoragePort): Promise<string[]> {
  const keys = (await storage.keys()).filter((k) => k.startsWith(DONE_PREFIX));
  const [sessions, mobility, done] = await Promise.all([
    loadSessions(storage),
    storage.get<Array<{ doneAt?: unknown }>>(STORAGE_KEYS.MOBILITY_LOG),
    readMany<string[]>(storage, keys),
  ]);
  return [
    ...sessions.filter((s) => s.endedAt).map((s) => isoLocalDay(s.startedAt)),
    ...(Array.isArray(mobility) ? mobility : []).map((e) => isoLocalDay(String(e?.doneAt))),
    ...keys.filter((_, i) => done[i]?.length).map((k) => k.slice(DONE_PREFIX.length)),
  ];
}

/** Recompte la série, l'enregistre et l'annonce si elle change ; rend l'état à jour. */
export async function syncStreak(storage: StoragePort): Promise<StreakState> {
  const days = await activeDays(storage);
  // Lue en dernier : une tâche a pu être cochée pendant la lecture des historiques.
  const before = await storage.get<StreakState>(STORAGE_KEYS.STREAK);
  const after = streakFromDays(before, days, localIsoDay());
  if (after !== before && after.count > 0) {
    await storage.set(STORAGE_KEYS.STREAK, after);
    window.dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_STREAK_UPDATED));
  }
  return after;
}
