/**
 * Carte « Tes données » de l'accueil : un seul message, seulement quand il faut agir.
 *
 * - Compte connecté : reconnexion demandée, éléments bloqués, synchro interrompue
 *   ou modifications en attente hors ligne. Rien quand tout est synchronisé.
 * - Démo en cours : ce qu'on voit est fictif, et par où en sortir.
 * - Sans compte : rappel de sauvegarde après 30 jours sans export, repoussable 7 jours.
 *
 * Module pur pour la décision (`dataSafetyNotice`) ; le report se lit dans localStorage.
 */
import { STORAGE_KEYS, type SyncStatus } from '@kinetic/core';

export const BACKUP_NUDGE_DAYS = 30;
export const BACKUP_SNOOZE_DAYS = 7;
const DAY_MS = 86_400_000;

export type SafetyAction = 'retry' | 'sync' | 'link' | 'none';

export interface SafetyNotice {
  readonly tone: 'warn' | 'info';
  readonly title: string;
  readonly detail: string;
  readonly action: SafetyAction;
  readonly actionLabel: string;
  /** Lien de l'action « link ». */
  readonly href: string;
  /** « Plus tard » proposé (rappel de sauvegarde). */
  readonly snoozable: boolean;
}

export interface SafetyInput {
  readonly status: SyncStatus;
  /** Compte connecté (hors invité) : le rappel de sauvegarde ne s'applique pas. */
  readonly signedIn: boolean;
  /** Démo en cours sur cet appareil. */
  readonly demo: boolean;
  /** Jours depuis le dernier export (ou le premier lancement sans export). */
  readonly daysSinceBackup: number;
  /** Un export a déjà été fait. */
  readonly everBackedUp: boolean;
  /** Fin du report « Plus tard » (ms), null sans report. */
  readonly snoozedUntil: number | null;
  readonly now: number;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n > 1 ? 's' : ''}`;
}

function syncNotice(s: SyncStatus): SafetyNotice | null {
  const base = { href: '', snoozable: false } as const;
  if (s.state === 'auth_required')
    return {
      ...base,
      tone: 'warn',
      title: 'Reconnecte-toi pour synchroniser',
      detail: 'Tes nouvelles données restent sur cet appareil en attendant.',
      action: 'link',
      actionLabel: 'Me reconnecter',
      href: '/profile?focus=sync',
    };
  if (s.blocked.length > 0)
    return {
      ...base,
      tone: 'warn',
      title: `${plural(s.blocked.length, 'élément')} non synchronisé${s.blocked.length > 1 ? 's' : ''}`,
      detail: 'Ils sont bien enregistrés sur cet appareil, mais pas dans le cloud.',
      action: 'retry',
      actionLabel: 'Réessayer',
    };
  if (s.pending === 0) return null;
  const waiting = `${plural(s.pending, 'modification')} en attente`;
  if (s.state === 'offline')
    return {
      ...base,
      tone: 'info',
      title: `Hors ligne : ${waiting}`,
      detail: 'Elles partiront dans le cloud dès le retour du réseau.',
      action: 'none',
      actionLabel: '',
    };
  if (s.state === 'error')
    return {
      ...base,
      tone: 'warn',
      title: 'Synchronisation interrompue',
      detail: `${waiting.charAt(0).toUpperCase()}${waiting.slice(1)}, nouvel essai bientôt.`,
      action: 'sync',
      actionLabel: 'Réessayer',
    };
  return null;
}

const DEMO_NOTICE: SafetyNotice = {
  tone: 'info',
  title: 'Tu explores la démo',
  detail: 'Ces séances et ces chiffres sont fictifs.',
  action: 'link',
  actionLabel: 'Quitter la démo',
  href: '/profile',
  snoozable: false,
};

function backupNotice(i: SafetyInput): SafetyNotice | null {
  if (i.daysSinceBackup < BACKUP_NUDGE_DAYS) return null;
  if (i.snoozedUntil !== null && i.snoozedUntil > i.now) return null;
  const since = i.everBackedUp
    ? `Dernière sauvegarde il y a ${i.daysSinceBackup} jours.`
    : `Aucune sauvegarde depuis ${i.daysSinceBackup} jours.`;
  return {
    tone: 'warn',
    title: 'Sauvegarde tes données',
    detail: `${since} Elles ne sont que sur cet appareil : exporte-les ou connecte un compte.`,
    action: 'link',
    actionLabel: 'Sauvegarder',
    href: '/profile?focus=donnees',
    snoozable: true,
  };
}

/** Message à afficher, ou null quand tout va bien. */
export function dataSafetyNotice(i: SafetyInput): SafetyNotice | null {
  if (i.status.enabled) return syncNotice(i.status);
  // Connecté mais synchro pas encore démarrée : on attend son état plutôt que d'alerter.
  if (i.signedIn) return null;
  return i.demo ? DEMO_NOTICE : backupNotice(i);
}

/** Fin du report « Plus tard » (ms), null sans report. */
export function backupSnoozedUntil(): number | null {
  try {
    const at = Number(localStorage.getItem(STORAGE_KEYS.BACKUP_NUDGE_SNOOZED_UNTIL));
    return Number.isFinite(at) && at > 0 ? at : null;
  } catch {
    return null;
  }
}

/** « Plus tard » : le rappel revient dans 7 jours. Renvoie la fin du report. */
export function snoozeBackupNudge(now: number = Date.now()): number {
  const until = now + BACKUP_SNOOZE_DAYS * DAY_MS;
  try {
    localStorage.setItem(STORAGE_KEYS.BACKUP_NUDGE_SNOOZED_UNTIL, String(until));
  } catch {
    /* ignore */
  }
  return until;
}
