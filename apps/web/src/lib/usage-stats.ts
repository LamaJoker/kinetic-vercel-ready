/**
 * Comptage anonyme des écrans ouverts (opt-in, Profil › Préférences) : écran → nombre
 * d'ouvertures, gardé dans ce navigateur (localStorage). Jamais envoyé : joint au
 * message « Une idée / un souci ? » seulement si l'utilisateur le coche.
 *
 * Chargé à la demande (main.ts ne l'importe que si le comptage est activé).
 */
import { STORAGE_KEYS, parseUsageStats, recordScreen, type UsageStats } from '@kinetic/core';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function usageEnabled(): boolean {
  return read(STORAGE_KEYS.USAGE_OPT_IN) === '1';
}

export function readUsage(): UsageStats | null {
  try {
    return parseUsageStats(JSON.parse(read(STORAGE_KEYS.USAGE_SCREENS) ?? 'null'));
  } catch {
    return null;
  }
}

function countScreen(path: string): void {
  if (!usageEnabled()) return;
  try {
    const next = recordScreen(readUsage(), path, new Date().toISOString());
    localStorage.setItem(STORAGE_KEYS.USAGE_SCREENS, JSON.stringify(next));
  } catch {
    /* stockage plein ou bloqué : le comptage est facultatif */
  }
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
  try {
    if (on) {
      localStorage.setItem(STORAGE_KEYS.USAGE_OPT_IN, '1');
      startUsageStats();
    } else {
      localStorage.removeItem(STORAGE_KEYS.USAGE_OPT_IN);
      localStorage.removeItem(STORAGE_KEYS.USAGE_SCREENS);
    }
  } catch {
    /* noop */
  }
}
