/**
 * Sauvegarde automatique hebdomadaire (application native uniquement).
 *
 * Au démarrage et au retour au premier plan, au plus une fois tous les 7 jours :
 * la sauvegarde complète (export JSON v2 + lib/backup.ts) est écrite sous
 * kinetic-sauvegarde-AAAA-MM-JJ.json dans `backupDirectory` ; seules les 4 dernières
 * sont gardées. Sans aucune séance, rien n'est écrit (un appareil vidé ne remplace pas
 * une bonne sauvegarde par une vide) ; pendant la démo non plus (données fictives).
 *
 *  - iPhone : Documents, visible dans Fichiers › Sur mon iPhone › Kinetic (une
 *    réinstallation ratée, AltStore, n'efface plus tout).
 *  - Android : stockage interne de l'app (Directory.Data). Depuis Android 10/11
 *    (stockage cloisonné), le dossier public Documents refuse l'écriture (EACCES) :
 *    aucune sauvegarde ne s'y faisait. Ce dossier interne ne demande aucune
 *    autorisation mais disparaît à la désinstallation, d'où « Partager » dans Profil.
 *    L'ancien emplacement (Documents) reste lu, sans jamais y écrire ni y supprimer,
 *    pour les appareils où l'écriture avait marché (Android 9 ou moins).
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  STORAGE_KEYS,
  backupFileDate,
  backupFileName,
  backupFilesToPrune,
  isAutoBackupDue,
  sortBackupFiles,
} from '@kinetic/core';
import type { StoragePort } from '@kinetic/core';
import { snapshotStorage } from './backup';
import { recordBackup } from './reminders';
import { buildJsonExport, downloadOrShare } from './training/export';
import { loadCustomExercises, loadSessions } from './training/storage';
import type { Exercise } from './training/types';

/** Dossier des sauvegardes natives : Data sur Android (stockage interne), Documents ailleurs. */
export function backupDirectory<D>(platform: string, directories: { Data: D; Documents: D }): D {
  return platform === 'android' ? directories.Data : directories.Documents;
}

/** Ancien emplacement, lu seulement (Android : Documents public, souvent refusé). */
export function legacyBackupDirectory<D>(
  platform: string,
  directories: { Data: D; Documents: D },
): D | null {
  return platform === 'android' ? directories.Documents : null;
}

/** Une sauvegarde native ; `legacy` : trouvée dans l'ancien emplacement (lecture seule). */
export interface NativeBackup {
  name: string;
  legacy: boolean;
}

const here = (): Directory => backupDirectory(Capacitor.getPlatform(), Directory);

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

/** Activée par défaut ; l'utilisateur peut la couper dans Profil. */
export function autoBackupEnabled(): boolean {
  return read(STORAGE_KEYS.AUTO_BACKUP_OFF) !== '1';
}

export function setAutoBackupEnabled(on: boolean): void {
  write(STORAGE_KEYS.AUTO_BACKUP_OFF, on ? null : '1');
}

function readDate(key: string): Date | null {
  const ms = Date.parse(read(key) ?? '');
  return Number.isFinite(ms) ? new Date(ms) : null;
}

/** Dernière sauvegarde automatique réussie. */
export function lastAutoBackupAt(): Date | null {
  return readDate(STORAGE_KEYS.AUTO_BACKUP_LAST_AT);
}

/** Dernier échec d'écriture, s'il est plus récent que la dernière réussite. */
export function lastAutoBackupFailureAt(): Date | null {
  const failed = readDate(STORAGE_KEYS.AUTO_BACKUP_FAILED_AT);
  const ok = lastAutoBackupAt();
  return failed && (!ok || failed.getTime() > ok.getTime()) ? failed : null;
}

/** Sauvegarde complète (format d'export JSON v2), identique à l'export manuel. */
export async function buildFullBackup(storage: StoragePort): Promise<string> {
  const [sessions, exercises, custom, data] = await Promise.all([
    loadSessions(storage),
    storage.get<Exercise[]>(STORAGE_KEYS.TRAINING_EXERCISES),
    loadCustomExercises(storage),
    snapshotStorage(storage),
  ]);
  return buildJsonExport(
    Array.isArray(sessions) ? sessions : [],
    [...(Array.isArray(exercises) ? exercises : []), ...custom],
    data,
  );
}

let running = false;

/**
 * Écrit la sauvegarde si elle est due (ou si `force`). Renvoie vrai si un fichier a
 * été écrit. Sans effet sur le web ou si l'utilisateur l'a désactivée.
 */
export async function runAutoBackup(
  storage: StoragePort,
  now: Date = new Date(),
  force = false,
): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || !autoBackupEnabled() || running) return false;
  if (!force && !isAutoBackupDue(lastAutoBackupAt()?.getTime() ?? null, now.getTime())) {
    return false;
  }
  running = true;
  try {
    if ((await storage.get<unknown>(STORAGE_KEYS.DEMO_MANIFEST)) !== null) return false;
    // Aucune séance (appareil vidé, réinstallation) : rien à protéger, et surtout
    // pas question d'écraser ou de faire tomber une bonne sauvegarde par une vide.
    if ((await loadSessions(storage)).length === 0) return false;
    const directory = here();
    await Filesystem.writeFile({
      path: backupFileName(now),
      data: await buildFullBackup(storage),
      directory,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    write(STORAGE_KEYS.AUTO_BACKUP_LAST_AT, now.toISOString());
    write(STORAGE_KEYS.AUTO_BACKUP_FAILED_AT, null);
    // iOS : Documents survit à la désinstallation, le rappel d'export est repoussé à 30 jours.
    // Android : le dossier interne disparaît avec l'app :
    // il ne remplace pas un export, le rappel reste actif.
    if (legacyBackupDirectory(Capacitor.getPlatform(), Directory) === null) recordBackup(now);
    // Rotation dans le dossier courant seulement : l'ancien emplacement n'est jamais touché.
    for (const path of backupFilesToPrune(await listBackupFiles())) {
      await Filesystem.deleteFile({ path, directory }).catch(() => undefined);
    }
    return true;
  } catch (err) {
    // Discret : journalisé, daté (signalé dans Profil), jamais propagé.
    console.warn('[auto-backup] failed:', err);
    write(STORAGE_KEYS.AUTO_BACKUP_FAILED_AT, now.toISOString());
    return false;
  } finally {
    running = false;
  }
}

async function listIn(directory: Directory): Promise<string[]> {
  try {
    const { files } = await Filesystem.readdir({ path: '', directory });
    return sortBackupFiles(files.map((f) => f.name));
  } catch {
    return []; // dossier absent ou lecture refusée (Documents sur Android récent)
  }
}

/** Fichiers de sauvegarde du dossier courant, du plus récent au plus ancien. */
export async function listBackupFiles(): Promise<string[]> {
  if (!Capacitor.isNativePlatform()) return [];
  return listIn(here());
}

/**
 * Toutes les sauvegardes proposées à la restauration : dossier courant, puis (Android)
 * toutes celles de l'ancien emplacement.
 */
export async function listNativeBackups(): Promise<NativeBackup[]> {
  if (!Capacitor.isNativePlatform()) return [];
  const current = await listIn(here());
  const legacyDir = legacyBackupDirectory(Capacitor.getPlatform(), Directory);
  const legacy = legacyDir === null ? [] : await listIn(legacyDir);
  // Même nom dans les deux dossiers : contenus distincts, les deux restent proposés.
  return [
    ...current.map((name) => ({ name, legacy: false })),
    ...legacy.map((name) => ({ name, legacy: true })),
  ];
}

/**
 * « Effacer les données de cet appareil » ou compte supprimé : les sauvegardes automatiques
 * contiennent tout l'historique, elles partent aussi. L'ancien emplacement (Documents public
 * d'Android 9 ou moins) reste à l'utilisateur. Faux si un fichier n'a pas pu être effacé.
 */
export async function deleteNativeBackups(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true;
  const directory = here();
  for (const path of await listBackupFiles()) {
    await Filesystem.deleteFile({ path, directory }).catch(() => undefined);
  }
  write(STORAGE_KEYS.AUTO_BACKUP_LAST_AT, null);
  return (await listBackupFiles()).length === 0;
}

export async function readBackupFile(name: string, legacy = false): Promise<string> {
  const legacyDir = legacy ? legacyBackupDirectory(Capacitor.getPlatform(), Directory) : null;
  const { data } = await Filesystem.readFile({
    path: name,
    directory: legacyDir ?? here(),
    encoding: Encoding.UTF8,
  });
  return typeof data === 'string' ? data : await data.text();
}

/** Ouvre la feuille de partage avec cette sauvegarde (Drive, Fichiers, mail…). */
export async function shareBackupFile(name: string, legacy = false): Promise<void> {
  if (Capacitor.getPlatform() === 'android') {
    // Data et Documents ne sont pas exposés au partage : copie dans le cache (exportDirectory).
    await downloadOrShare(await readBackupFile(name, legacy), name, 'application/json');
    return;
  }
  // iOS : le fichier de Documents est partagé tel quel, jamais réécrit.
  const { uri } = await Filesystem.getUri({ path: name, directory: here() });
  try {
    await Share.share({ title: 'Sauvegarde Kinetic', url: uri, dialogTitle: name });
  } catch {
    console.info('[auto-backup] share cancelled or unavailable:', name);
  }
}

/** « 18 novembre 2026 » à partir d'un nom de fichier de sauvegarde. */
export function backupFileLabel(name: string): string {
  const iso = backupFileDate(name);
  if (!iso) return name;
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}
