import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EMPTY_SYNC_STATUS, STORAGE_KEYS, type SyncStatus } from '@kinetic/core';
import {
  BACKUP_SNOOZE_DAYS,
  backupSnoozedUntil,
  dataSafetyNotice,
  snoozeBackupNudge,
  type SafetyInput,
} from '../../apps/web/src/lib/data-safety';

const NOW = Date.parse('2026-12-19T12:00:00');
const DAY = 86_400_000;

function input(patch: Partial<SafetyInput> = {}, status: Partial<SyncStatus> = {}): SafetyInput {
  return {
    status: { ...EMPTY_SYNC_STATUS, ...status },
    signedIn: false,
    demo: false,
    daysSinceBackup: 0,
    everBackedUp: false,
    snoozedUntil: null,
    now: NOW,
    ...patch,
  };
}

const ON = { enabled: true, lastPushAt: '2026-12-19T10:00:00Z' } as const;

describe('dataSafetyNotice : démo', () => {
  it('dit que tout est fictif et par où sortir, à la place du rappel de sauvegarde', () => {
    expect(dataSafetyNotice(input({ demo: true, daysSinceBackup: 400 }))).toEqual({
      tone: 'info',
      title: 'Tu explores la démo',
      detail: 'Ces séances et ces chiffres sont fictifs.',
      action: 'link',
      actionLabel: 'Quitter la démo',
      href: '/profile',
      snoozable: false,
    });
  });

  it('même « Plus tard » appuyé avant ; jamais dans un compte', () => {
    expect(dataSafetyNotice(input({ demo: true, snoozedUntil: NOW + DAY }))).not.toBeNull();
    expect(dataSafetyNotice(input({ demo: true, signedIn: true }))).toBeNull();
    expect(dataSafetyNotice(input({ demo: true, signedIn: true }, ON))).toBeNull();
  });
});

describe('dataSafetyNotice : compte connecté', () => {
  it('rien quand tout est synchronisé, même sans export depuis longtemps', () => {
    expect(dataSafetyNotice(input({ signedIn: true, daysSinceBackup: 400 }, ON))).toBeNull();
  });

  it('rien pendant un envoi en cours (en attente, en ligne)', () => {
    expect(
      dataSafetyNotice(input({ signedIn: true }, { ...ON, state: 'pending', pending: 3 })),
    ).toBeNull();
    expect(
      dataSafetyNotice(input({ signedIn: true }, { ...ON, state: 'syncing', pending: 3 })),
    ).toBeNull();
  });

  it('hors ligne avec des modifications en attente : information, sans action', () => {
    const n = dataSafetyNotice(input({ signedIn: true }, { ...ON, state: 'offline', pending: 2 }));
    expect(n).toMatchObject({
      tone: 'info',
      title: 'Hors ligne : 2 modifications en attente',
      action: 'none',
    });
    expect(
      dataSafetyNotice(input({ signedIn: true }, { ...ON, state: 'offline', pending: 0 })),
    ).toBeNull();
  });

  it('éléments bloqués : « Réessayer »', () => {
    const n = dataSafetyNotice(
      input(
        { signedIn: true },
        { ...ON, state: 'error', blocked: [{ key: 'k', reason: 'quota_bytes' }] },
      ),
    );
    expect(n).toMatchObject({ tone: 'warn', title: '1 élément non synchronisé', action: 'retry' });
  });

  it('synchro interrompue avec des modifications en attente : « Réessayer » (synchroniser)', () => {
    const n = dataSafetyNotice(input({ signedIn: true }, { ...ON, state: 'error', pending: 1 }));
    expect(n).toMatchObject({
      title: 'Synchronisation interrompue',
      detail: '1 modification en attente, nouvel essai bientôt.',
      action: 'sync',
    });
  });

  it('reconnexion demandée : lien vers Profil › synchro', () => {
    const n = dataSafetyNotice(input({ signedIn: true }, { ...ON, state: 'auth_required' }));
    expect(n).toMatchObject({ action: 'link', href: '/profile?focus=sync', snoozable: false });
  });

  it('connecté mais synchro pas encore démarrée : pas d’alerte de sauvegarde', () => {
    expect(dataSafetyNotice(input({ signedIn: true, daysSinceBackup: 90 }))).toBeNull();
  });
});

describe('dataSafetyNotice : sans compte', () => {
  it('rien avant 30 jours', () => {
    expect(dataSafetyNotice(input({ daysSinceBackup: 29 }))).toBeNull();
  });

  it('à 30 jours sans export : « Sauvegarde tes données », lien vers Profil › Données', () => {
    const n = dataSafetyNotice(input({ daysSinceBackup: 30 }));
    expect(n).toMatchObject({
      tone: 'warn',
      title: 'Sauvegarde tes données',
      action: 'link',
      href: '/profile?focus=donnees',
      snoozable: true,
    });
    expect(n?.detail).toMatch(/^Aucune sauvegarde depuis 30 jours\./);
  });

  it('avec un export ancien : « Dernière sauvegarde il y a N jours »', () => {
    const n = dataSafetyNotice(input({ daysSinceBackup: 45, everBackedUp: true }));
    expect(n?.detail).toMatch(/^Dernière sauvegarde il y a 45 jours\./);
  });

  it('« Plus tard » : masqué jusqu’à la fin du report', () => {
    expect(dataSafetyNotice(input({ daysSinceBackup: 45, snoozedUntil: NOW + DAY }))).toBeNull();
    expect(dataSafetyNotice(input({ daysSinceBackup: 45, snoozedUntil: NOW - 1 }))).not.toBeNull();
  });
});

describe('report « Plus tard »', () => {
  beforeEach(() => {
    const map = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, String(v)),
    });
  });

  it('repousse de 7 jours et se relit', () => {
    expect(backupSnoozedUntil()).toBeNull();
    const until = snoozeBackupNudge(NOW);
    expect(until).toBe(NOW + BACKUP_SNOOZE_DAYS * DAY);
    expect(backupSnoozedUntil()).toBe(until);
    expect(localStorage.getItem(STORAGE_KEYS.BACKUP_NUDGE_SNOOZED_UNTIL)).toBe(String(until));
  });

  it('valeur illisible : pas de report', () => {
    localStorage.setItem(STORAGE_KEYS.BACKUP_NUDGE_SNOOZED_UNTIL, 'n/a');
    expect(backupSnoozedUntil()).toBeNull();
  });
});
