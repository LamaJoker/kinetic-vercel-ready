/**
 * Écriture commune d'un import santé (raccourci Apple Santé, Health Connect, puis Garmin) :
 * lit les 5 clés, applique les règles de priorité (applyHealthImport, health-import.domain)
 * et écrit en UNE fois les clés modifiées, puis prévient la page Poids, Récupération et la
 * routine (EVENT_HEALTH_IMPORTED). Chargé à la demande avec ses appelants.
 */
import {
  STORAGE_KEYS,
  applyHealthImport,
  type HealthImportResult,
  type HealthPayload,
  type HealthSource,
  type StorageWrite,
} from '@kinetic/core';
import { getDeps } from '../deps';
import { loadSessions } from './training/storage';

export async function storeHealthImport(
  data: HealthPayload,
  source: HealthSource,
  now: Date,
): Promise<HealthImportResult<{ date: string }>> {
  const deps = await getDeps();
  const K = STORAGE_KEYS;
  const [days, weights, dismissed, metrics, activities, sessions] = await Promise.all([
    deps.storage.get<unknown>(K.HEALTH_DAYS),
    deps.storage.get<unknown>(K.BODYWEIGHT_ENTRIES),
    deps.storage.get<unknown>(K.HEALTH_DISMISSED_WEIGHTS),
    deps.storage.get<unknown>(K.HEALTH_SESSION_METRICS),
    deps.storage.get<unknown>(K.HEALTH_ACTIVITIES),
    loadSessions(deps.storage),
  ]);
  const result = applyHealthImport(
    {
      days,
      weights: Array.isArray(weights)
        ? (weights as Array<{ date: string }>).filter(
            (w) => !!w && typeof w === 'object' && typeof w.date === 'string',
          )
        : [],
      dismissed,
      metrics,
      activities,
      sessions,
    },
    data,
    now,
    source,
  );
  const writes: StorageWrite[] = [];
  if (result.changed.days) writes.push({ key: K.HEALTH_DAYS, value: result.days });
  if (result.changed.weights) writes.push({ key: K.BODYWEIGHT_ENTRIES, value: result.weights });
  if (result.changed.metrics) writes.push({ key: K.HEALTH_SESSION_METRICS, value: result.metrics });
  if (result.changed.activities)
    writes.push({ key: K.HEALTH_ACTIVITIES, value: result.activities });
  if (writes.length > 0) await deps.storage.setMany(writes);
  return result;
}

/** Page Poids et Récupération ouvertes : données relues (bodyweight.page.ts, health-vitals.ts). */
export function healthImported(changes: number): void {
  window.dispatchEvent(
    new CustomEvent(STORAGE_KEYS.EVENT_HEALTH_IMPORTED, { detail: { changes } }),
  );
}

export const plural = (n: number, word: string): string => `${n} ${word}${n > 1 ? 's' : ''}`;

/** « 14 jours, 2 pesées, 1 séance, 2 activités » (seulement ce qui a changé), '' sinon. */
export function importParts(s: {
  days: number;
  weights: number;
  sessions: number;
  activities: number;
}): string {
  return [
    s.days > 0 ? plural(s.days, 'jour') : '',
    s.weights > 0 ? plural(s.weights, 'pesée') : '',
    s.sessions > 0 ? plural(s.sessions, 'séance') : '',
    s.activities > 0 ? plural(s.activities, 'activité') : '',
  ]
    .filter((p) => p !== '')
    .join(', ');
}
