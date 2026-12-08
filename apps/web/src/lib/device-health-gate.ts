/**
 * Garde du démarrage (quelques octets) : faut-il lancer l'import automatique des données de
 * l'appareil (Health Connect sur Android, API Garmin si une clé est enregistrée) ? Le reste
 * est chargé à la demande (lib/device-health.ts). Au plus un essai toutes les 2 h par source
 * (`lastAttempt`, écrit au début de l'import : pas de boucle même s'il échoue) ; une date
 * future (horloge reculée) ne bloque pas.
 */
import { Capacitor } from '@capacitor/core';
import { STORAGE_KEYS } from '@kinetic/core';
import { healthEnabled } from './health';

export const DEVICE_HEALTH_GAP_MS = 2 * 3600_000;

/** Dernier essai noté dans `stateKey` (localStorage) il y a au moins 2 h. */
function attemptDue(stateKey: string, now: Date): boolean {
  let gap = Number.NaN;
  try {
    gap =
      now.getTime() - Date.parse(JSON.parse(localStorage.getItem(stateKey) ?? '{}').lastAttempt);
  } catch {
    /* état illisible : dû */
  }
  return !(gap >= 0 && gap < DEVICE_HEALTH_GAP_MS);
}

export function hcDue(now: Date): boolean {
  return (
    Capacitor.getPlatform() === 'android' &&
    healthEnabled() &&
    attemptDue(STORAGE_KEYS.HEALTH_HC_STATE, now)
  );
}

/** Une clé Garmin est enregistrée sur cet appareil (sa forme est vérifiée par lib/garmin). */
export function garminKeySet(): boolean {
  try {
    return !!localStorage.getItem(STORAGE_KEYS.GARMIN_KEY);
  } catch {
    return false;
  }
}

export function garminDue(now: Date): boolean {
  return garminKeySet() && attemptDue(STORAGE_KEYS.GARMIN_STATE, now);
}

export function deviceHealthDue(now: Date): boolean {
  return Capacitor.isNativePlatform() && (hcDue(now) || garminDue(now));
}
