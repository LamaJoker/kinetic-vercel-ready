/**
 * Store Alpine `sync` — état de synchronisation (docs/architecture/sync.md § 4.9).
 * Alimenté par l'événement `kinetic:sync-status` publié par SyncedStorage.
 * Usage : <span x-text="$store.sync.label"></span>
 */
import Alpine from 'alpinejs';
import {
  STORAGE_KEYS,
  EMPTY_SYNC_STATUS,
  isCloudBackedUp,
  syncReasonLabel,
  syncStatusLabel,
  type SyncStatus,
} from '@kinetic/core';
import { getDeps, getSyncedStorage } from '../deps';
import {
  backupSnoozedUntil,
  dataSafetyNotice,
  snoozeBackupNudge,
  type SafetyNotice,
} from '../lib/data-safety';
import { daysSinceBackup, lastBackupAt } from '../lib/reminders';

const TIME_FMT: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
const DAY_FMT: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };

/** « aujourd'hui 14:32 » / « 3 nov. 14:32 » (français). */
export function formatSyncTime(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('fr-FR', TIME_FMT);
  return d.toDateString() === now.toDateString()
    ? `aujourd’hui ${time}`
    : `${d.toLocaleDateString('fr-FR', DAY_FMT)} ${time}`;
}

export function syncStore() {
  return {
    status: EMPTY_SYNC_STATUS as SyncStatus,
    busy: false,
    /** Fin du report « Plus tard » de la carte de sauvegarde (réactif). */
    snoozedUntil: null as number | null,
    /** Démo en cours dans la base ouverte (y entrer ou en sortir recharge l'app). */
    demo: false,
    _onStatus: null as ((ev: Event) => void) | null,
    _onDepsReady: null as (() => void) | null,

    init(): void {
      this.snoozedUntil = backupSnoozedUntil();
      this._onStatus = (ev: Event) => {
        const detail = (ev as CustomEvent<SyncStatus>).detail;
        if (detail && typeof detail === 'object') this.status = detail;
      };
      window.addEventListener(STORAGE_KEYS.EVENT_SYNC_STATUS, this._onStatus);
      this._onDepsReady = () =>
        void getDeps()
          .then(({ storage }) => storage.get(STORAGE_KEYS.DEMO_MANIFEST))
          .then((manifest) => (this.demo = manifest !== null))
          .catch(() => undefined);
      this._onDepsReady();
      window.addEventListener(STORAGE_KEYS.EVENT_DEPS_READY, this._onDepsReady);
    },

    destroy(): void {
      if (this._onStatus)
        window.removeEventListener(STORAGE_KEYS.EVENT_SYNC_STATUS, this._onStatus);
      if (this._onDepsReady)
        window.removeEventListener(STORAGE_KEYS.EVENT_DEPS_READY, this._onDepsReady);
      this._onStatus = null;
      this._onDepsReady = null;
    },

    get enabled(): boolean {
      return this.status.enabled;
    },

    get label(): string {
      return syncStatusLabel(this.status);
    },

    get pending(): number {
      return this.status.pending;
    },

    get hasBlocked(): boolean {
      return this.status.blocked.length > 0;
    },

    /** Entrées bloquées, avec un libellé français par raison. */
    get blockedItems(): Array<{ key: string; label: string }> {
      return this.status.blocked.map((b) => ({ key: b.key, label: syncReasonLabel(b.reason) }));
    },

    get recoveryCount(): number {
      return this.status.recovery;
    },

    get isError(): boolean {
      return this.status.state === 'error' || this.status.state === 'auth_required';
    },

    get lastSyncLabel(): string {
      const last = [this.status.lastPushAt, this.status.lastPullAt]
        .filter((x): x is string => typeof x === 'string')
        .sort()
        .pop();
      const when = formatSyncTime(last ?? null);
      return when ? `Dernière synchronisation : ${when}` : 'Pas encore synchronisé';
    },

    /** Données réellement sauvegardées dans le cloud (rappel de sauvegarde, F6). */
    get cloudBackedUp(): boolean {
      return isCloudBackedUp(this.status);
    },

    /** Carte « Tes données » de l'accueil (null : rien à signaler). */
    get notice(): SafetyNotice | null {
      const auth = Alpine.store('auth') as
        | { isAuthenticated: boolean; isGuest: boolean }
        | undefined;
      return dataSafetyNotice({
        status: this.status,
        signedIn: !!auth && auth.isAuthenticated && !auth.isGuest,
        demo: this.demo,
        daysSinceBackup: daysSinceBackup(),
        everBackedUp: lastBackupAt() !== null,
        snoozedUntil: this.snoozedUntil,
        now: Date.now(),
      });
    },

    /** Action principale de la carte (réessayer / synchroniser). */
    async noticeAct(): Promise<void> {
      const action = this.notice?.action;
      if (action === 'retry') await this.retryBlocked();
      else if (action === 'sync') await this.syncNow();
    },

    /** « Plus tard » : la carte de sauvegarde revient dans 7 jours. */
    snoozeNotice(): void {
      this.snoozedUntil = snoozeBackupNudge();
    },

    /** « Synchroniser maintenant ». */
    async syncNow(): Promise<void> {
      if (this.busy) return;
      this.busy = true;
      try {
        const storage = await getSyncedStorage();
        await storage?.sync({ ignoreBackoff: true });
        await storage?.publishStatus();
      } catch (err) {
        console.warn('[sync] synchronisation manuelle :', err);
      } finally {
        this.busy = false;
      }
    },

    /** « Réessayer » les éléments bloqués. */
    async retryBlocked(): Promise<void> {
      if (this.busy) return;
      this.busy = true;
      try {
        const storage = await getSyncedStorage();
        await storage?.retryBlocked();
        await storage?.publishStatus();
      } catch (err) {
        console.warn('[sync] nouvel essai :', err);
      } finally {
        this.busy = false;
      }
    },
  };
}
