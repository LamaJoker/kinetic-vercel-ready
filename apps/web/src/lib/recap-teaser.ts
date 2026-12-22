/**
 * Carte d'accueil « Ton année 2026 en mouvement » (fin d'année, jusqu'à ce que l'histoire
 * soit ouverte) ou « Ton bilan de novembre est prêt » (3 premiers jours du mois) : chargée
 * par l'accueil seulement ces jours-là (le module du bilan reste hors du chargement habituel).
 */
import { STORAGE_KEYS, recapTeaser as teaser } from '@kinetic/core';

export function recapTeaser(now: Date, sessions: ReadonlyArray<{ startedAt: string }>) {
  let seen: string | null = null;
  try {
    seen = localStorage.getItem(STORAGE_KEYS.YEAR_STORY_SEEN);
  } catch {
    /* mode privé : la carte reste proposée */
  }
  return teaser(now, sessions, seen);
}

/** Histoire d'une année ouverte : la carte de l'accueil a joué son rôle. */
export function markYearStorySeen(year: string): void {
  try {
    localStorage.setItem(STORAGE_KEYS.YEAR_STORY_SEEN, year);
  } catch {
    /* mode privé */
  }
}
