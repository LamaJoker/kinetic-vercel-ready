/**
 * Garde du démarrage (quelques octets) : faut-il lancer l'import automatique des données de
 * l'appareil (Health Connect sur Android) ? Le reste est chargé à la demande
 * (lib/device-health.ts). Au plus un essai toutes les 2 h (`lastAttempt`, écrit au début de
 * l'import : pas de boucle même s'il échoue) ; une date future (horloge reculée) ne bloque pas.
 */
import { Capacitor } from '@capacitor/core';
import { STORAGE_KEYS } from '@kinetic/core';
import { healthEnabled } from './health';

export const DEVICE_HEALTH_GAP_MS = 2 * 3600_000;

export function deviceHealthDue(now: Date): boolean {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android' || !healthEnabled())
    return false;
  let gap = Number.NaN;
  try {
    gap =
      now.getTime() -
      Date.parse(
        JSON.parse(localStorage.getItem(STORAGE_KEYS.HEALTH_HC_STATE) ?? '{}').lastAttempt,
      );
  } catch {
    /* état illisible : dû */
  }
  return !(gap >= 0 && gap < DEVICE_HEALTH_GAP_MS);
}
