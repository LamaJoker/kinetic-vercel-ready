import { STORAGE_KEYS, localIsoDay } from '@kinetic/core';

/**
 * Page restée ouverte jusqu'au lendemain (main.ts le signale) : `onChange(veille, aujourd'hui)`.
 * Renvoie l'arrêt de l'écoute.
 */
export function onNewDay(onChange: (from: string, to: string) => void): () => void {
  let day = localIsoDay(new Date());
  const run = (): void => {
    const from = day;
    day = localIsoDay(new Date());
    if (day !== from) onChange(from, day);
  };
  window.addEventListener(STORAGE_KEYS.EVENT_NEW_DAY, run);
  return () => window.removeEventListener(STORAGE_KEYS.EVENT_NEW_DAY, run);
}

/** « mardi 15 décembre » : date dite en entier par les lecteurs d'écran. */
export function spokenDay(day: Date): string {
  return day.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}
