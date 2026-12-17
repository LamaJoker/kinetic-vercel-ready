/**
 * Stockage plein pendant une séance (audit F9q) : ce qui occupe l'appareil, ce qui peut
 * être libéré sans risque, et le nettoyage lui-même.
 *
 * - Sans risque (bouton) : les clés journalières de plus de 90 jours (compactStorage).
 * - À décider par l'utilisateur (indiqué, jamais supprimé ici) : les photos de progression,
 *   de loin le plus gros poste. Elles se gèrent dans Photos, après la séance : quitter la page
 *   Séances pendant que l'appareil refuse d'écrire ferait perdre la séance en cours.
 */
import { STORAGE_KEYS, type StoragePort } from '@kinetic/core';
import { compactStorage, formatBytes, getStorageUsage } from './storage-maintenance';

export interface SpaceReport {
  usedBytes: number | null;
  quotaBytes: number | null;
  percent: number | null;
  photoCount: number;
  /** Taille connue des photos (somme des `sizeBytes`) ; null si aucune n'est connue. */
  photoBytes: number | null;
}

/** Échec d'écriture dû à un stockage plein (IndexedDB, localStorage, Safari). */
export function isQuotaError(err: unknown): boolean {
  const e = err as { name?: unknown; message?: unknown } | null;
  if (!e) return false;
  if (typeof e.name === 'string' && /quota/i.test(e.name)) return true;
  return typeof e.message === 'string' && /quota|disk is full|no space/i.test(e.message);
}

/** Photos de progression (métadonnées seulement : les images ne sont pas lues). */
async function photoFootprint(
  storage: StoragePort,
): Promise<{ count: number; bytes: number | null }> {
  try {
    const raw = await storage.get<unknown[]>(STORAGE_KEYS.PROGRESS_PHOTOS);
    const list = Array.isArray(raw) ? raw : [];
    let bytes = 0;
    let known = 0;
    for (const p of list) {
      const size = (p as { sizeBytes?: unknown } | null)?.sizeBytes;
      if (typeof size === 'number' && Number.isFinite(size) && size > 0) {
        bytes += size;
        known++;
      }
    }
    return { count: list.length, bytes: known > 0 ? bytes : null };
  } catch {
    return { count: 0, bytes: null };
  }
}

export async function spaceReport(storage: StoragePort): Promise<SpaceReport> {
  const [usage, photos] = await Promise.all([getStorageUsage(), photoFootprint(storage)]);
  return { ...usage, photoCount: photos.count, photoBytes: photos.bytes };
}

/** Lignes affichées dans la page Séances (français, sans jargon). */
export function spaceLines(r: SpaceReport): string[] {
  const lines: string[] = [];
  if (r.usedBytes !== null && r.quotaBytes !== null) {
    const pct = r.percent !== null ? ` (${r.percent} %)` : '';
    lines.push(
      `Kinetic occupe ${formatBytes(r.usedBytes)} sur ${formatBytes(r.quotaBytes)} autorisés${pct}.`,
    );
  } else {
    lines.push('Le téléphone refuse d’enregistrer de nouvelles données.');
  }
  if (r.photoCount > 0) {
    const size = r.photoBytes !== null ? ` (≈ ${formatBytes(r.photoBytes)})` : '';
    const n = r.photoCount;
    lines.push(
      `${n} photo${n > 1 ? 's' : ''} de progression${size} : après la séance, tu peux en exporter puis en supprimer dans Photos.`,
    );
  }
  lines.push('Libérer de l’espace sur le téléphone (photos, vidéos, apps) aide aussi.');
  return lines;
}

/**
 * Nettoyage sans risque : les clés journalières de plus de 90 jours. Aucune séance,
 * pesée, photo ni réglage n'est touché. Rend le nombre d'éléments retirés.
 */
export async function freeSafeSpace(storage: StoragePort): Promise<number> {
  const { removedKeys } = await compactStorage(storage);
  return removedKeys;
}
