/**
 * Comptage anonyme des écrans ouverts (opt-in, Profil › Préférences) : écran → nombre
 * d'ouvertures, gardé dans ce navigateur (localStorage). Jamais envoyé : joint au
 * message « Une idée / un souci ? » seulement si l'utilisateur le coche.
 *
 * Chargé à la demande (main.ts ne l'importe que si le comptage est activé).
 */
import { STORAGE_KEYS, parseUsageStats, recordScreen, type UsageStats } from '@kinetic/core';
import { readDevice, readDeviceJson, writeDevice } from './device-store';

export function usageEnabled(): boolean {
  return readDevice(STORAGE_KEYS.USAGE_OPT_IN) === '1';
}

export function readUsage(): UsageStats | null {
  return parseUsageStats(readDeviceJson(STORAGE_KEYS.USAGE_SCREENS));
}

function countScreen(path: string): void {
  if (!usageEnabled()) return;
  const next = recordScreen(readUsage(), path, new Date().toISOString());
  writeDevice(STORAGE_KEYS.USAGE_SCREENS, JSON.stringify(next));
}

let started = false;

/** Écoute les changements d'écran (idempotent) et compte l'écran affiché. */
export function startUsageStats(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener(STORAGE_KEYS.EVENT_ROUTE_CHANGED, (e: Event) => {
    const path = (e as CustomEvent<{ path?: string }>).detail?.path ?? location.pathname;
    countScreen(path);
  });
}

/** Active ou coupe le comptage ; le couper efface ce qui a été compté. */
export function setUsageEnabled(on: boolean): void {
  writeDevice(STORAGE_KEYS.USAGE_OPT_IN, on ? '1' : null);
  if (on) startUsageStats();
  else writeDevice(STORAGE_KEYS.USAGE_SCREENS, null);
}
