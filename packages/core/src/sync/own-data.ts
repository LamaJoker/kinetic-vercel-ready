/**
 * Ce qui, dans le stockage, ne vient pas de la personne : ce que l'app écrit d'elle-même dès
 * l'ouverture, et la démo. Sert à ne proposer la démo qu'à une app vide, et à ne jamais
 * proposer d'ajouter à un compte des données que personne n'a saisies.
 */
import { STORAGE_KEYS as K } from '../constants/storage-keys.js';

/** Écrit sans aucune saisie, même en ouvrant toutes les pages d'une app vide. */
const AUTOMATIC: readonly string[] = [
  K.SCHEMA_VERSION,
  K.SCHEMA_MIGRATION_LOCK,
  K.TRAINING_CATALOG_VERSION,
  K.TRAINING_EXERCISES, // le catalogue ; les exercices créés ont leur propre clé
  K.VITALITE_LAST_RESET,
  K.COACH_HISTORY, // « données insuffisantes » tant qu'il n'y a rien
  K.REMINDER_DATE, // rappel du soir déjà montré (site)
];

export function isAutomaticKey(key: string): boolean {
  return AUTOMATIC.includes(key);
}

/**
 * Reconnaît les clés de la démo d'après sa liste (`DEMO_MANIFEST`) : chaque entrée est une clé,
 * ou toute une famille si elle finit par « : ». Sans démo, aucune clé n'en vient.
 */
export function demoKeyTest(manifest: unknown): (key: string) => boolean {
  if (!Array.isArray(manifest)) return () => false;
  const entries = manifest.filter((m): m is string => typeof m === 'string');
  return (key) =>
    key === K.DEMO_MANIFEST ||
    entries.some((m) => (m.endsWith(':') ? key.startsWith(m) : key === m));
}
