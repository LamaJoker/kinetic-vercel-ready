/**
 * Reconnaître ce qui ne vient pas de la personne (core/sync/own-data) : ce que l'app écrit
 * seule, et la démo. La démo n'est proposée que dans une app vide, et rien de tout ça n'est
 * proposé à un compte.
 */
import { describe, expect, it } from 'vitest';
import { STORAGE_KEYS, demoKeyTest, isAutomaticKey } from '@kinetic/core';

describe('isAutomaticKey', () => {
  it('ce qu’une app vide écrit d’elle-même, et rien de saisi', () => {
    for (const key of [
      STORAGE_KEYS.SCHEMA_VERSION,
      STORAGE_KEYS.TRAINING_CATALOG_VERSION,
      STORAGE_KEYS.TRAINING_EXERCISES,
      STORAGE_KEYS.VITALITE_LAST_RESET,
      STORAGE_KEYS.COACH_HISTORY,
      STORAGE_KEYS.REMINDER_DATE,
    ])
      expect(isAutomaticKey(key), key).toBe(true);
    for (const key of [
      STORAGE_KEYS.USER_PROFILE,
      STORAGE_KEYS.TRAINING_SESSION('a'),
      STORAGE_KEYS.TRAINING_CUSTOM_EXERCISES,
      STORAGE_KEYS.BODYWEIGHT_ENTRIES,
      STORAGE_KEYS.NUTRITION_PREFS,
      STORAGE_KEYS.DEMO_MANIFEST,
      'kinetic:inconnue',
    ])
      expect(isAutomaticKey(key), key).toBe(false);
  });
});

describe('demoKeyTest', () => {
  const fromDemo = demoKeyTest([
    STORAGE_KEYS.XP,
    STORAGE_KEYS.TRAINING_SESSION('demo-1'),
    STORAGE_KEYS.XP_EARNED_PREFIX,
    42,
  ]);

  it('les clés de sa liste, ses familles entières, et la liste elle-même', () => {
    expect(fromDemo(STORAGE_KEYS.XP)).toBe(true);
    expect(fromDemo(STORAGE_KEYS.TRAINING_SESSION('demo-1'))).toBe(true);
    expect(fromDemo(STORAGE_KEYS.XP_EARNED('2026-12-16'))).toBe(true);
    expect(fromDemo(STORAGE_KEYS.DEMO_MANIFEST)).toBe(true);
  });

  it('jamais une clé qui commence seulement pareil', () => {
    expect(fromDemo(`${STORAGE_KEYS.XP}:autre`)).toBe(false);
    expect(fromDemo(STORAGE_KEYS.TRAINING_SESSION('demo-10'))).toBe(false);
    expect(fromDemo(STORAGE_KEYS.TRAINING_SESSION('vraie'))).toBe(false);
  });

  it('sans démo (liste absente ou illisible) : rien n’en vient', () => {
    for (const manifest of [null, undefined, 'x', { a: 1 }]) {
      expect(demoKeyTest(manifest)(STORAGE_KEYS.XP)).toBe(false);
      expect(demoKeyTest(manifest)(STORAGE_KEYS.DEMO_MANIFEST)).toBe(false);
    }
  });
});
