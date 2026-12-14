/**
 * Export — sérialise l'historique d'entraînement en JSON ou CSV.
 *
 * Sur le web : déclenche un téléchargement classique via blob + lien `<a download>`.
 * Sur Capacitor (Android/iOS) : écrit le fichier dans Documents puis ouvre la
 * feuille de partage native (le `<a download>` ne fonctionne pas en WebView).
 */

import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { WorkoutSession, Exercise } from './types';
import { LOCAL_SCHEMA_VERSION } from '../schema-version';
import { notify } from '../notify';
import { localDayKey } from '../derived-cache';

export interface ExportBundle {
  version: 1 | 2;
  exportedAt: string; // ISO
  sessions: readonly WorkoutSession[];
  exercises: readonly Exercise[];
  /** Version 2 : toutes les autres données de l'application (cf. lib/backup.ts). */
  data?: Record<string, unknown>;
  /** Version du schéma local des données (`data`) au moment de l'export. */
  schemaVersion?: number;
}

export function buildJsonExport(
  sessions: readonly WorkoutSession[],
  exercises: readonly Exercise[],
  data?: Record<string, unknown>,
): string {
  const bundle: ExportBundle = {
    version: data ? 2 : 1,
    exportedAt: new Date().toISOString(),
    sessions,
    exercises,
    ...(data ? { data, schemaVersion: LOCAL_SCHEMA_VERSION } : {}),
  };
  return JSON.stringify(bundle, null, 2);
}

/**
 * buildCsvExport — une ligne par série performée (format long, idéal pour tableur).
 * Conforme RFC 4180 :
 *  - BOM UTF-8 pour Excel (évite les problèmes d'encodage accents/emojis)
 *  - Fins de ligne CRLF
 *  - Toutes les cellules texte entre guillemets doubles
 */
export function buildCsvExport(
  sessions: readonly WorkoutSession[],
  exercises: readonly Exercise[],
): string {
  const exMap = new Map(exercises.map((e) => [e.id, e]));
  const headers = [
    'session_id',
    'session_name',
    'started_at',
    'ended_at',
    'exercise_id',
    'exercise_name',
    'muscles',
    'set_index',
    'reps',
    'weight_kg',
    'rpe',
    'e1rm_kg',
    'performed_at',
    'duration_s',
    'distance_m',
    'set_type',
  ];

  const CRLF = '\r\n';
  // BOM UTF-8 pour compatibilité Excel Windows
  const BOM = '﻿';
  const rows: string[] = [headers.map((h) => `"${h}"`).join(',')];

  for (const session of sessions) {
    for (const entry of session.entries) {
      const ex = exMap.get(entry.exerciseId);
      const exName = ex?.name ?? entry.exerciseId;
      const muscles = (ex?.muscles ?? []).join(';');
      for (const set of entry.sets) {
        // Série chronométrée (reps = 0) : pas d'e1RM, durée et distance à part.
        const timed = Number(set.durationSec) > 0 || Number(set.distanceM) > 0;
        const e1rm = timed ? '' : (set.weightKg * (1 + set.reps / 30)).toFixed(1);
        rows.push(
          [
            csvCell(session.id),
            csvCell(session.name),
            csvCell(session.startedAt),
            csvCell(session.endedAt ?? ''),
            csvCell(entry.exerciseId),
            csvCell(exName),
            csvCell(muscles),
            String(set.setIndex + 1),
            String(set.reps),
            String(set.weightKg),
            String(set.rpe),
            e1rm,
            csvCell(set.performedAt),
            Number(set.durationSec) > 0 ? String(set.durationSec) : '',
            Number(set.distanceM) > 0 ? String(set.distanceM) : '',
            set.kind === 'warmup' || set.kind === 'drop' || set.kind === 'rest-pause'
              ? set.kind
              : 'work',
          ].join(','),
        );
      }
    }
  }
  return BOM + rows.join(CRLF) + CRLF;
}

/**
 * downloadOrShare — écrit le fichier de la bonne façon selon la plateforme.
 *
 *  - Web    : Blob + <a download>
 *  - Native : Filesystem.writeFile (`exportDirectory`) + Share.share()
 *
 * Sur Android, certaines versions de WebView refusent silencieusement le
 * `<a download>` ou produisent un fichier inaccessible — d'où le fallback
 * natif obligatoire.
 */
export async function downloadOrShare(
  content: string,
  filename: string,
  mime: string,
): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await downloadNative(content, filename, mime);
  } else {
    downloadWeb(content, filename, mime);
  }
}

/**
 * Dossier du fichier partagé. iOS : Documents (Fichiers › Sur mon iPhone › Kinetic).
 * Android : cache de l'app — le dossier public Documents refuse l'écriture depuis
 * Android 10/11 (EACCES), et le cache est exposé à la feuille de partage (FileProvider).
 */
export function exportDirectory<D>(platform: string, directories: { Cache: D; Documents: D }): D {
  return platform === 'android' ? directories.Cache : directories.Documents;
}

async function downloadNative(content: string, filename: string, _mime: string): Promise<void> {
  // UTF-8 pour préserver le BOM CSV et les accents.
  const android = Capacitor.getPlatform() === 'android';
  const result = await Filesystem.writeFile({
    path: filename,
    data: content,
    directory: exportDirectory(Capacitor.getPlatform(), Directory),
    encoding: Encoding.UTF8,
    recursive: true,
  });

  // Tente d'ouvrir la feuille de partage native (l'utilisateur peut alors
  // sauvegarder vers Drive, mail, etc.). Pas bloquant si échec.
  try {
    await Share.share({
      title: 'Export Kinetic',
      text: `Export de tes données : ${filename}`,
      url: result.uri,
      dialogTitle: 'Sauvegarder ton export',
    });
  } catch {
    // L'utilisateur a annulé OU le partage n'est pas dispo.
    console.info('[export] Share cancelled or unavailable, file saved at:', result.uri);
    if (android) {
      // Le cache de l'app n'est pas visible : rien n'a été enregistré ailleurs.
      notify('info', 'Partage annulé : choisis Drive ou Fichiers pour garder le fichier.');
    } else {
      // Le fichier est déjà écrit dans Documents/, on l'informe juste.
      notify('success', `Fichier sauvegardé dans Documents/${filename}`);
    }
    return;
  }
  notify('success', `Export prêt : ${filename}`);
}

function downloadWeb(content: string, filename: string, mime: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportAsJson(
  sessions: readonly WorkoutSession[],
  exercises: readonly Exercise[],
  data?: Record<string, unknown>,
): Promise<void> {
  const content = buildJsonExport(sessions, exercises, data);
  const stamp = localDayKey();
  const name = data ? `kinetic-sauvegarde-${stamp}.json` : `kinetic-export-${stamp}.json`;
  await downloadOrShare(content, name, 'application/json');
}

export async function exportAsCsv(
  sessions: readonly WorkoutSession[],
  exercises: readonly Exercise[],
): Promise<void> {
  const content = buildCsvExport(sessions, exercises);
  const stamp = localDayKey();
  await downloadOrShare(content, `kinetic-export-${stamp}.csv`, 'text/csv;charset=utf-8;');
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Toujours entre guillemets (RFC 4180 — plus sûr pour Excel/Sheets). */
function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}
