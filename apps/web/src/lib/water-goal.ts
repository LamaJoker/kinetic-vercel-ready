/**
 * Objectif d'eau de la personne : son réglage (accueil, « Régler »), sinon d'après son poids
 * actuel (pesée la plus récente par date, à défaut le poids du profil). Une seule lecture pour
 * la jauge, la tâche de la routine, le raccourci « + 1 verre » et les défis.
 */
import { STORAGE_KEYS, currentBodyweightKg, waterGoal } from '@kinetic/core';
import type { StoragePort, WaterPrefs } from '@kinetic/core';

export async function readWaterGoal(
  storage: StoragePort,
): Promise<{ prefs: WaterPrefs; weightKg: number | null; ml: number }> {
  const [stored, profile, entries] = await Promise.all([
    storage.get<WaterPrefs>(STORAGE_KEYS.WELLNESS_WATER_PREFS),
    storage.get<{ weightKg?: number }>(STORAGE_KEYS.USER_PROFILE),
    storage.get<unknown>(STORAGE_KEYS.BODYWEIGHT_ENTRIES),
  ]);
  const prefs = stored && typeof stored === 'object' ? stored : {};
  const w = currentBodyweightKg(entries) ?? Number(profile?.weightKg);
  const weightKg = Number.isFinite(w) && w > 0 ? w : null;
  return { prefs, weightKg, ml: waterGoal(prefs, weightKg) };
}
