import { plural } from '../lib/plural';
import {
  STORAGE_KEYS,
  isAutomaticKey,
  encodeProfile,
  buildProfileShareUrl,
  computeXpState,
  type SharedProfile,
  type ProfileBestLift,
  type ReportPeriodKey,
  type TextSizePref,
  type StoragePort,
  workSetsOf,
} from '@kinetic/core';
import Alpine from 'alpinejs';
// Import statique (client déjà chargé au démarrage) : un import() du point d'entrée du
// paquet garderait tous ses exports (anciens stockages compris) dans le lot de démarrage.
import { supabase, signOut } from '@kinetic/adapters-web';
import { getDeps, getSyncedStorage } from '../deps';
import { exportAsJson, exportAsCsv } from '../lib/training/export';
import { loadSessions, loadExercises, loadCustomExercises } from '../lib/training/storage';
import { estimateE1rmKg } from '../lib/training/rpe';
import { getThemeMode, setThemeMode, type ThemeMode } from '../lib/theme';
import { getDisplayDensity, setDisplayDensity, type DisplayDensity } from '../lib/display-mode';
import { getTextSizePref, setTextSizePref } from '../lib/text-size';
import { navigate } from '../router';
import { PAGE_SETTLED_EVENT } from '../lib/nav-motion';
import { isIosWeb } from '../lib/pwa-install';
import { hapticsEnabled, setHapticsEnabled, hapticTap } from '../lib/haptics';
import { wakeLockEnabled, setWakeLockEnabled, wakeLockSupported } from '../lib/wake-lock';
import {
  detectFormat,
  parseKineticJson,
  parseStrongCsv,
  parseHevyCsv,
  mergeIntoStorage,
  type ImportBundle,
  type ImportFormat,
  type ImportReport,
} from '../lib/training/import';
import { compactStorage, getStorageUsage, formatBytes } from '../lib/storage-maintenance';
import type { Exercise } from '../lib/training/types';
import { Capacitor } from '@capacitor/core';
import {
  getReminderPrefs,
  setReminderPrefs,
  requestReminderPermission,
  remindersPermitted,
  syncWeeklyRecap,
  syncSessionReminder,
  syncBackupReminder,
  hasChosenSessionDays,
  recordBackup,
  lastBackupAt,
  type ReminderPrefs,
} from '../lib/reminders';
import {
  healthAvailability,
  healthEnabled,
  enableHealth,
  disableHealth,
  openHealthSettings,
  healthPlatform,
} from '../lib/health';

/**
 * Garmin Connect (API Personal) : dans l'app seulement (Garmin bloque le navigateur par CORS).
 * Build E2E : `window.__kineticTestGarmin` simule l'app (tests/e2e/garmin.spec.ts).
 */
function garminInApp(): boolean {
  return (
    Capacitor.isNativePlatform() ||
    (import.meta.env.VITE_E2E === 'true' && '__kineticTestGarmin' in window)
  );
}

/**
 * État santé propre à l'appareil, hors StoragePort (clé Garmin, sa date, états des imports
 * Garmin et Health Connect) : effacé avec les données de l'appareil ou le compte, sinon la
 * clé survivrait et la synchro reprendrait sans l'historique.
 */
export function forgetDeviceHealth(): void {
  for (const k of [
    STORAGE_KEYS.GARMIN_KEY,
    STORAGE_KEYS.GARMIN_KEY_EXPIRES,
    STORAGE_KEYS.GARMIN_STATE,
    STORAGE_KEYS.HEALTH_HC_STATE,
  ]) {
    try {
      localStorage.removeItem(k);
    } catch {
      /* localStorage indisponible */
    }
  }
}

/**
 * iPhone : pas d'écran de réglages à ouvrir, seulement ce chemin à suivre. Par l'app
 * Santé, il vaut d'iOS 15 à iOS 18+ (« Réglages › Santé » est devenu « Réglages › Apps ›
 * Santé » en iOS 18).
 */
const IOS_HEALTH_ACCESS = 'app Santé › ta photo › Apps › Kinetic';
/** Messages Santé iPhone à lire ou retenir : plus longs que le toast habituel. */
const IOS_HEALTH_TOAST_MS = 10000;
/**
 * Android : relier une montre Garmin (Garmin Connect → Health Connect). Menus de Garmin
 * Connect à revérifier à chaque refonte de l'app Garmin.
 */
const HC_GARMIN_GUIDE =
  '1. Ouvre Garmin Connect › Plus › Paramètres › Applications connectées › Health Connect.\n' +
  '2. Active le partage et coche tout : pas, sommeil, cœur, poids, activités.\n' +
  '3. Reviens ici et touche « Importer maintenant ».\n' +
  'Body Battery, stress et variabilité cardiaque ne passent pas par Health Connect : ajoute ta clé Garmin (section Garmin Connect).';

/** Période du bilan PDF (REPORT_PERIODS, @kinetic/core). */
type PdfPeriod = ReportPeriodKey;

const WEEK_CHIPS = [
  { day: 1, label: 'L', name: 'lundi' },
  { day: 2, label: 'M', name: 'mardi' },
  { day: 3, label: 'M', name: 'mercredi' },
  { day: 4, label: 'J', name: 'jeudi' },
  { day: 5, label: 'V', name: 'vendredi' },
  { day: 6, label: 'S', name: 'samedi' },
  { day: 0, label: 'D', name: 'dimanche' },
];

function backupLabel(now: Date = new Date()): string {
  const at = lastBackupAt();
  if (!at) return 'Jamais sauvegardé';
  const days = Math.floor((now.getTime() - at.getTime()) / 86_400_000);
  if (days <= 0) return "Dernière sauvegarde aujourd'hui";
  if (days === 1) return 'Dernière sauvegarde hier';
  return `Dernière sauvegarde il y a ${days} jours`;
}

/** Vues du Profil : le sélecteur en haut de page. */
type ProfileView = 'moi' | 'reglages' | 'donnees';
const PROFILE_VIEWS: ReadonlyArray<{ id: ProfileView; label: string }> = [
  { id: 'moi', label: 'Moi' },
  { id: 'reglages', label: 'Réglages' },
  { id: 'donnees', label: 'Données' },
];

/** Vue demandée par l'adresse (?vue=…) ; les liens ?focus=… visent tous « Données ». */
function viewFromQuery(search: string): ProfileView {
  const q = new URLSearchParams(search);
  if (q.has('focus')) return 'donnees';
  return PROFILE_VIEWS.find((v) => v.id === q.get('vue'))?.id ?? 'moi';
}

/** Garde la vue dans l'adresse, sans nouvelle étape : « Retour » y ramène. */
function viewUrl(view: ProfileView): string {
  return view === 'moi' ? '/profile' : `/profile?vue=${view}`;
}

/**
 * Accueil › carte « Tes données » : /profile?focus=donnees|sync amène à la section
 * (paramètre retiré de l'adresse).
 */
function focusFromQuery(): void {
  const focus = new URLSearchParams(window.location.search).get('focus');
  if (focus !== 'donnees' && focus !== 'sync') return;
  try {
    window.history.replaceState(window.history.state, '', viewUrl('donnees'));
  } catch {
    /* ignore */
  }
  const scroll = (): void => {
    document
      .querySelector<HTMLElement>(`[data-profile-focus="${focus}"]`)
      ?.scrollIntoView({ block: 'start' });
  };
  requestAnimationFrame(scroll);
  // Le routeur remet la page en haut en tâche de fond (après le rendu) : si cela
  // arrive après nous, on redescend à la section.
  const onSettled = (): void => {
    window.removeEventListener(PAGE_SETTLED_EVENT, onSettled);
    requestAnimationFrame(scroll);
  };
  window.addEventListener(PAGE_SETTLED_EVENT, onSettled);
  setTimeout(() => window.removeEventListener(PAGE_SETTLED_EVENT, onSettled), 3000);
}

/** Données réellement sauvegardées dans le cloud (rien en attente ni bloqué), F6. */
function isCloudSynced(): boolean {
  return (Alpine.store('sync') as { cloudBackedUp: boolean }).cloudBackedUp;
}

const RECOVERY_REASONS: Record<string, string> = {
  resync: 'Absent du cloud',
  reconcile: 'Version de cet appareil',
  conflict: 'Version remplacée',
};

function recoveryReason(reason: string): string {
  return RECOVERY_REASONS[reason] ?? 'Mis de côté';
}

/** Libellé lisible d'une clé mise de côté (séance, pesées…). */
function recoveryTitle(key: string): string {
  if (key.startsWith(STORAGE_KEYS.TRAINING_SESSION_PREFIX)) return 'Séance';
  const last = key.split(':').filter(Boolean).slice(1).join(' › ');
  return last || key;
}

async function programTrainingDays(): Promise<number[] | null> {
  const deps = await getDeps();
  const program = await deps.storage.get<{ schedule?: { dayOfWeek: number; restDay: boolean }[] }>(
    STORAGE_KEYS.PROGRAM_ACTIVE,
  );
  const days = program?.schedule?.filter((d) => !d.restDay).map((d) => d.dayOfWeek) ?? [];
  return days.length > 0 ? days : null;
}
import { canPinWidget, requestPinWidget } from '../lib/widget';
import {
  snapshotStorage,
  previewRestore,
  restoreBackup,
  lastRestoreUndo,
  undoLastRestore,
  forgetRestoreUndo,
  type BackupPreview,
} from '../lib/backup';
import {
  autoBackupEnabled,
  backupFileLabel,
  lastAutoBackupAt,
  lastAutoBackupFailureAt,
  deleteNativeBackups,
  listNativeBackups,
  readBackupFile,
  runAutoBackup,
  setAutoBackupEnabled,
  shareBackupFile,
} from '../lib/auto-backup';
import { fullReload } from '../lib/full-reload';
import { forgetDeviceAccount } from '../lib/device-account';
import { notify } from '../lib/notify';
import { healthShortcutsAvailable } from '../lib/health-shortcut-gate';
import { loadLazyComponent } from '../lib/lazy-component';

/** Images des photos de progrès du compte (base d'images locale). Faux si l'effacement a échoué. */
async function wipeLocalPhotos(storage: StoragePort): Promise<boolean> {
  try {
    const { clearAllPhotoBlobs } = await import('../lib/photos');
    await clearAllPhotoBlobs(storage);
    return true;
  } catch (err) {
    console.error('[profile] effacement des photos impossible :', err);
    return false;
  }
}

interface BackupFile {
  name: string;
  label: string;
  legacy: boolean;
  /** Clé de liste : un même nom peut exister dans les deux dossiers (Android). */
  key: string;
}

const shortDate = (at: Date): string =>
  at.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * Sous-titre « Dernière sauvegarde automatique : … » (app native), précédé de l'échec
 * d'écriture le plus récent s'il est postérieur à la dernière réussite.
 */
export function autoBackupLabel(at: Date | null, failedAt: Date | null = null): string {
  const ok = at
    ? `Dernière sauvegarde automatique : ${shortDate(at)}`
    : 'Aucune sauvegarde automatique pour l’instant';
  return failedAt ? `Échec de la sauvegarde du ${shortDate(failedAt)}. ${ok}` : ok;
}

/** Ligne de la liste des sauvegardes natives (ancien emplacement signalé). */
export function backupFileItem(name: string, legacy: boolean): BackupFile {
  const label = backupFileLabel(name);
  return {
    name,
    legacy,
    key: legacy ? `legacy:${name}` : name,
    label: legacy ? `${label} (ancien emplacement, Documents)` : label,
  };
}

interface ProfileShape {
  displayName?: string;
}

interface StatsShape {
  tasksCompleted?: number;
}

/** Style de l'anneau d'avatar : progression dans le niveau, bornée 0–100. */
export function levelRingStyle(percent: number | null | undefined): string {
  const p = typeof percent === 'number' && Number.isFinite(percent) ? percent : 0;
  return `--p: ${Math.round(Math.max(0, Math.min(100, p)))}`;
}

/** Pastille de niveau d'une récompense : teintée par l'accent si débloquée. */
export function rewardBadgeClass(unlocked: boolean): string {
  return unlocked
    ? 'bg-kinetic-neon/15 text-kinetic-neon ring-1 ring-kinetic-neon/30'
    : 'bg-kinetic-elevated text-gray-500';
}

/**
 * Récompenses repliées : « 5 / 8 débloquées », et la prochaine à venir (la seule montrée
 * tant que la liste complète n'est pas dépliée). Toutes débloquées : pas de prochaine.
 */
export function rewardsDigest<R extends { level: number; title: string }>(
  rewards: readonly R[],
  isUnlocked: (level: number) => boolean,
): { unlocked: number; total: number; next: R | null; summary: string } {
  const unlocked = rewards.filter((r) => isUnlocked(r.level)).length;
  const next = rewards.find((r) => !isUnlocked(r.level)) ?? null;
  const total = rewards.length;
  const summary =
    unlocked >= total
      ? `Les ${total} récompenses sont débloquées`
      : `${unlocked} / ${total} débloquées`;
  return { unlocked, total, next, summary };
}

// Section « Amis et partage » : composant imbriqué, enregistré avec la page (page-components.ts).
export { friendsSharing } from '../components/friends-sharing';

export function profile() {
  return {
    /** Rapport d'import : d'où viennent les séances. */
    get importSourceLabel(): string {
      const src = this.lastImportReport?.source;
      if (src === 'strong-csv') return 'Import depuis Strong';
      if (src === 'hevy-csv') return 'Import depuis Hevy';
      return 'Import d’une sauvegarde Kinetic';
    },
    /** Rapport d'import : exercices Strong / Hevy rattachés au catalogue. */
    get importMatchedLabel(): string {
      const n = this.lastImportReport?.matchedExercises ?? 0;
      return n > 1
        ? `${n} exercices reconnus et rattachés à ceux de Kinetic`
        : `${n} exercice reconnu et rattaché à ceux de Kinetic`;
    },
    get levelRingStyle(): string {
      const xp = Alpine.store('xp') as { progressPercent?: number } | undefined;
      return levelRingStyle(xp?.progressPercent);
    },

    rewardBadgeClass(level: number): string {
      const rewards = Alpine.store('rewards') as { isUnlocked(level: number): boolean } | undefined;
      return rewardBadgeClass(!!rewards?.isUnlocked(level));
    },

    /** Liste complète des récompenses dépliée (repliée : la prochaine seulement). */
    rewardsOpen: false,
    _rewardsStore() {
      return Alpine.store('rewards') as
        | {
            allRewards: readonly { level: number; title: string; description: string }[];
            isUnlocked(level: number): boolean;
          }
        | undefined;
    },
    get rewardsSummary(): string {
      const store = this._rewardsStore();
      if (!store) return '';
      return rewardsDigest(store.allRewards, (l) => store.isUnlocked(l)).summary;
    },
    get shownRewards(): readonly { level: number; title: string; description: string }[] {
      const store = this._rewardsStore();
      if (!store) return [];
      if (this.rewardsOpen) return store.allRewards;
      const { next } = rewardsDigest(store.allRewards, (l) => store.isUnlocked(l));
      return next ? [next] : [];
    },
    get rewardsToggleLabel(): string {
      const store = this._rewardsStore();
      const total = store?.allRewards.length ?? 0;
      return this.rewardsOpen ? 'Replier' : `Voir les ${total} récompenses`;
    },
    toggleRewards(): void {
      this.rewardsOpen = !this.rewardsOpen;
    },

    displayName: '',
    displayNameInput: '',
    tasksCompleted: 0,
    /** De quoi montrer la page est lu (page-components.ts). */
    ready: false,
    savedAt: '',
    views: PROFILE_VIEWS,
    view: 'moi' as ProfileView,
    showResetModal: false,
    exportLoading: false,
    showPdfSheet: false,
    pdfPeriod: '3m' as PdfPeriod,
    pdfLoading: false,
    importing: false,
    lastImportReport: null as ImportReport | null,
    restoring: false,
    compacting: false,
    storagePercent: null as number | null,
    storageLabel: '—',
    profilePseudo: '',
    profileShareUrl: '',
    sharingProfile: false,
    nativeApp: false,
    /** Pied de page : utile pour savoir si l'app installée est à jour. */
    appVersion: `Kinetic ${import.meta.env.VITE_APP_VERSION ?? ''}`.trim(),
    /** iPhone / iPad dans le navigateur : pas de rappel possible app fermée. */
    iosWeb: false,
    androidApp: false,
    reminderRoutine: true,
    reminderTime: '20:00',
    reminderWeekly: true,
    widgetPinSupported: false,
    reminderSession: true,
    reminderSessionTime: '18:00',
    reminderSessionDays: [] as number[],
    reminderBackup: true,
    weekChips: WEEK_CHIPS,
    lastBackupLabel: '',
    autoBackupOn: true,
    autoBackupLabel: '',
    autoBackupWhere: '',
    showBackupSheet: false,
    backupFiles: [] as BackupFile[],
    backupChoice: null as BackupFile | null,
    sharingBackup: '',
    restoringBackup: false,
    // ─── Restauration d'une sauvegarde complète : aperçu + confirmation (audit F5) ───
    showRestoreSheet: false,
    restorePreview: null as BackupPreview | null,
    _restoreBundle: null as ImportBundle | null,
    /** Dernière restauration annulable sur cet appareil (« 3 mars »), sinon ''. */
    restoreUndoLabel: '',
    cloudSynced: false,
    // ─── Synchronisation (sync.md § 4.1, 4.4, 4.7) ───
    /** Modifications non envoyées au moment d'ouvrir « Effacer les données de cet appareil ». */
    resetPendingCount: 0,
    showCloudDeleteModal: false,
    cloudDeleteState: 'idle' as 'idle' | 'pending' | 'done' | 'error',
    cloudDeleteError: '',
    showRecovery: false,
    recoveryItems: [] as Array<{ id: string; title: string; detail: string }>,
    guestDataCount: 0,
    guestDataDecision: null as 'linked' | 'declined' | null,
    guestBusy: false,
    healthState: 'unsupported' as 'unsupported' | 'not-installed' | 'available',
    healthOn: false,
    /** Android : nouvelles permissions Health Connect manquantes, demande déjà faite, import en cours. */
    hcMissing: 0,
    hcAsked: false,
    hcBusy: false,
    hcLastLabel: '',
    hcGuide: HC_GARMIN_GUIDE,
    _onHcImport: null as (() => void) | null,
    /** Section « Apple Santé (via Raccourcis) » chargée (iPhone seulement). */
    shortcutsReady: false,
    /** Garmin Connect (clé API) : dans l'app seulement ; section chargée à la demande. */
    garminApp: garminInApp(),
    garminWebText: 'Disponible dans l’app Kinetic (Android ou iPhone).',
    garminReady: false,
    themeMode: 'dark' as ThemeMode,
    density: 'simple' as DisplayDensity,
    /** Réglage « Taille du texte » (lib/text-size.ts). */
    textSize: 'system' as TextSizePref,
    /** Réglage « Vibrations » (app native seulement, voir lib/haptics.ts). */
    hapticsOn: true,
    /** Réglage « Garder l'écran allumé en séance » (lib/wake-lock.ts). */
    wakeLockOn: true,
    wakeLockAvailable: false,

    setTheme(mode: ThemeMode): void {
      this.themeMode = mode;
      setThemeMode(mode);
    },

    /** Tirer pour rafraîchir (lib/native-gestures.ts) : relit tout sans perdre un prénom en cours de saisie. */
    async refresh(): Promise<void> {
      const draft = this.displayNameInput;
      const editing = draft !== this.displayName;
      await this.init();
      if (editing) this.displayNameInput = draft;
    },

    toggleWakeLock(): void {
      this.wakeLockOn = !this.wakeLockOn;
      setWakeLockEnabled(this.wakeLockOn);
    },

    toggleHaptics(): void {
      this.hapticsOn = !this.hapticsOn;
      setHapticsEnabled(this.hapticsOn);
      hapticTap(); // confirme l'activation (ne fait rien si on vient de couper)
    },

    setDensity(density: DisplayDensity): void {
      this.density = density;
      setDisplayDensity(density);
    },

    setTextSize(pref: TextSizePref): void {
      this.textSize = pref;
      setTextSizePref(pref);
    },

    /** « Revoir la visite » : relancée sur l'accueil (lib/first-run-tour.ts). */
    replayTour(): void {
      try {
        localStorage.setItem(STORAGE_KEYS.FIRST_RUN_TOUR, 'replay');
      } catch {
        /* localStorage indisponible : pas de visite */
      }
      navigate('/');
    },

    showDeleteAccount: false,
    deleteConfirmText: '',
    deletingAccount: false,
    deleteAccountError: '',
    /** Serveur : connexion trop ancienne (SEC-11) → bouton « Me reconnecter ». */
    deleteNeedsReauth: false,
    /** Retour de reconnexion : feuille rouverte avec une explication. */
    deleteResumed: false,

    openDeleteAccount(): void {
      this.showDeleteAccount = true;
      this.deleteConfirmText = '';
      this.deleteAccountError = '';
      this.deleteNeedsReauth = false;
    },

    /** « Me reconnecter » : déconnexion (avertit si des changements attendent), puis connexion. */
    async reauthForDelete(): Promise<void> {
      const { rememberDeleteResume } = await import('../lib/account');
      rememberDeleteResume();
      const auth = (this as unknown as { $store?: { auth?: { logout(): Promise<void> } } }).$store
        ?.auth;
      this.showDeleteAccount = false;
      await auth?.logout();
    },

    /** Suppression définitive : serveur (cascade) puis appareil, puis déconnexion. */
    async confirmDeleteAccount(): Promise<void> {
      if (this.deleteConfirmText.trim().toUpperCase() !== 'SUPPRIMER') return;
      this.deletingAccount = true;
      this.deleteAccountError = '';
      try {
        const env = (import.meta as ImportMeta & { env: Record<string, string | undefined> }).env;
        const { deleteAccount, ACCOUNT_DELETED_FLAG } = await import('../lib/account');
        await deleteAccount({
          supabaseUrl: env['VITE_SUPABASE_URL'] ?? '',
          anonKey: env['VITE_SUPABASE_ANON_KEY'] ?? '',
          client: supabase as never,
        });
        // Compte supprimé côté serveur (cascade) : la base locale du compte est supprimée,
        // photos de progrès comprises (audit F7).
        await wipeLocalPhotos((await getDeps()).storage);
        const synced = await getSyncedStorage();
        if (synced) await synced.destroyLocalDatabase().catch(() => undefined);
        else await (await getDeps()).storage.clear().catch(() => undefined);
        await deleteNativeBackups();
        // Compte supprimé : l'appareil n'a plus de compte (pas de « session expirée »).
        forgetDeviceAccount();
        forgetDeviceHealth();
        await signOut().catch(() => undefined);
        try {
          sessionStorage.setItem(ACCOUNT_DELETED_FLAG, '1');
        } catch {
          /* ignore */
        }
        await fullReload('/login');
      } catch (err) {
        this.deleteNeedsReauth = err instanceof Error && err.name === 'ReauthRequiredError';
        this.deleteAccountError = err instanceof Error ? err.message : 'La suppression a échoué.';
        this.deletingAccount = false;
      }
    },

    demoActive: false,
    /** Des saisies faites pendant la démo resteront après elle. */
    demoKeeps: false,

    /** Retire le jeu de démo puis relance l'onboarding (rechargement complet). */
    async exitDemo(everything = false): Promise<void> {
      try {
        const deps = await getDeps();
        const { clearDemoData } = await import('../lib/demo');
        await clearDemoData(deps.storage, everything);
        await fullReload('/onboarding');
      } catch (err) {
        console.error('[profile] exitDemo failed:', err);
        notify('error', "Impossible d'effacer la démo.");
      }
    },

    setView(this: { view: ProfileView }, view: ProfileView): void {
      if (view === this.view) return;
      hapticTap();
      this.view = view;
      window.history.replaceState(window.history.state, '', viewUrl(view));
    },

    async init(): Promise<void> {
      this.view = viewFromQuery(globalThis.window?.location?.search ?? '');
      // Apple Santé via Raccourcis (iPhone) : sans attendre le reste du Profil.
      if (healthShortcutsAvailable())
        void loadLazyComponent('healthShortcuts').then(
          () => (this.shortcutsReady = true),
          () => undefined,
        );
      if (this.garminApp)
        void loadLazyComponent('garminConnect').then(
          () => (this.garminReady = true),
          () => undefined,
        );
      // Retour de la reconnexion demandée pour supprimer le compte (SEC-11).
      if (supabase)
        void import('../lib/account').then(({ takeDeleteResume }) => {
          if (!takeDeleteResume()) return;
          this.openDeleteAccount();
          this.deleteResumed = true;
        });
      try {
        const deps = await getDeps();
        this.demoActive = (await deps.storage.get(STORAGE_KEYS.DEMO_MANIFEST)) !== null;
        if (this.demoActive)
          void import('../lib/demo')
            .then((m) => m.demoExit(deps.storage))
            .then(async ({ storage }) => {
              this.demoKeeps = !(await storage.keys()).every(isAutomaticKey);
            })
            .catch(() => undefined);

        // Lectures parallèles : 2 round-trips IDB → 1 batch
        const [profileData, stats] = await Promise.all([
          deps.storage.get<ProfileShape>(STORAGE_KEYS.PROFILE),
          deps.storage.get<StatsShape>(STORAGE_KEYS.STATS),
        ]);

        if (profileData && typeof profileData === 'object') {
          this.displayName = profileData.displayName ?? '';
          this.displayNameInput = this.displayName;
        }
        this._syncAvatarName();
        if (stats && typeof stats === 'object') {
          this.tasksCompleted = stats.tasksCompleted ?? 0;
        }
        this.nativeApp = Capacitor.isNativePlatform();
        this.iosWeb = !this.nativeApp && isIosWeb();
        this.androidApp = this.nativeApp && Capacitor.getPlatform() === 'android';
        this.themeMode = getThemeMode();
        this.density = getDisplayDensity();
        this.textSize = getTextSizePref();
        this.hapticsOn = hapticsEnabled();
        this.wakeLockOn = wakeLockEnabled();
        this.wakeLockAvailable = wakeLockSupported();
        // La page se montre ; la suite interroge le téléphone (autorisations, santé, widget).
        this.ready = true;

        await this._refreshStorageUsage();
        void this._refreshSyncExtras();
        void this._refreshRestoreUndo().catch(() => undefined);
        const reminders = getReminderPrefs();
        const permitted = await remindersPermitted();
        this.reminderRoutine = permitted && reminders.routine;
        this.reminderTime = reminders.routineTime;
        this.reminderWeekly = permitted && reminders.weekly;
        // Jamais les jours du programme de la démo : le réglage resterait après elle.
        if (!this.demoActive && !hasChosenSessionDays()) {
          const fromProgram = await programTrainingDays();
          if (fromProgram)
            reminders.sessionDays = setReminderPrefs({ sessionDays: fromProgram }).sessionDays;
        }
        this.reminderSession = permitted && reminders.session;
        this.reminderSessionTime = reminders.sessionTime;
        this.reminderSessionDays = reminders.sessionDays;
        this.reminderBackup = permitted && reminders.backup;
        this.lastBackupLabel = backupLabel();
        this._refreshAutoBackup();
        this.cloudSynced = isCloudSynced();
        this.widgetPinSupported = await canPinWidget();
        this.healthState = await healthAvailability();
        this.healthOn = this.healthState === 'available' && healthEnabled();
        void this._loadHc();
        this._watchHc();
      } catch (err) {
        console.error('[profile] init failed:', err);
      }
      focusFromQuery();
    },

    /** Applique un réglage de rappel ; demande l'autorisation système à l'activation. */
    async _saveReminders(patch: Partial<ReminderPrefs>): Promise<void> {
      const enabling =
        patch.routine === true ||
        patch.weekly === true ||
        patch.session === true ||
        patch.backup === true;
      if (enabling && !(await requestReminderPermission())) {
        patch = { ...patch, routine: false, weekly: false, session: false, backup: false };
        notify('error', 'Notifications refusées. Autorise-les dans les réglages du téléphone.');
      }
      const prefs = setReminderPrefs(patch);
      this.reminderRoutine = prefs.routine;
      this.reminderTime = prefs.routineTime;
      this.reminderWeekly = prefs.weekly;
      this.reminderSession = prefs.session;
      this.reminderSessionTime = prefs.sessionTime;
      this.reminderSessionDays = prefs.sessionDays;
      this.reminderBackup = prefs.backup;
      (Alpine.store('vitalite') as { _syncNative(): void })._syncNative();
      void syncWeeklyRecap();
      void syncSessionReminder();
      void syncBackupReminder(isCloudSynced());
    },

    toggleRoutineReminder(): Promise<void> {
      return this._saveReminders({ routine: !this.reminderRoutine });
    },

    toggleWeeklyRecap(): Promise<void> {
      return this._saveReminders({ weekly: !this.reminderWeekly });
    },

    setReminderTime(event: Event): Promise<void> {
      return this._saveReminders({ routineTime: (event.target as HTMLInputElement).value });
    },

    toggleSessionReminder(): Promise<void> {
      return this._saveReminders({ session: !this.reminderSession });
    },

    setSessionTime(event: Event): Promise<void> {
      return this._saveReminders({ sessionTime: (event.target as HTMLInputElement).value });
    },

    isSessionDay(day: number): boolean {
      return this.reminderSessionDays.includes(day);
    },

    toggleSessionDay(day: number): Promise<void> {
      const days = this.isSessionDay(day)
        ? this.reminderSessionDays.filter((d) => d !== day)
        : [...this.reminderSessionDays, day];
      return this._saveReminders({ sessionDays: days });
    },

    toggleBackupReminder(): Promise<void> {
      return this._saveReminders({ backup: !this.reminderBackup });
    },

    /** « Apple Santé » dans l'IPA d'essai iPhone, « Health Connect » sur Android. */
    get healthLabel(): string {
      return healthPlatform() === 'ios' ? 'Apple Santé' : 'Health Connect';
    },

    /** Sous-titre de l'interrupteur (l'IPA d'essai iPhone ne lit que les pas et le sommeil). */
    get healthHint(): string {
      return healthPlatform() === 'android'
        ? 'Enregistre tes pesées, lit tes pas, ton sommeil, ton cœur et tes activités (montre Garmin comprise)'
        : 'Enregistre tes pesées, lit tes pas et ton sommeil pour cocher la routine';
    },

    /** Android, Health Connect activé : import et nouvelles permissions. */
    get hcExtra(): boolean {
      return this.healthOn && healthPlatform() === 'android';
    },
    get hcNeedsPerms(): boolean {
      return this.hcExtra && this.hcMissing > 0;
    },
    /** Après un refus, Android ne montre plus la feuille : la ligne ouvre Health Connect. */
    get hcPermsTitle(): string {
      return this.hcAsked ? 'Ouvrir Health Connect' : 'Autoriser les nouvelles données';
    },
    get hcPermsHint(): string {
      return this.hcAsked
        ? 'Ouvre Health Connect › Autorisations des applis › Kinetic et active tout'
        : 'Ton cœur au repos, tes activités, tes pesées Garmin et tes calories';
    },
    get hcImportHint(): string {
      return this.hcBusy ? 'Import en cours…' : this.hcLastLabel;
    },

    /** Android : un import automatique (ouverture de l'app) met à jour « Dernier import ». */
    _watchHc(): void {
      if (healthPlatform() !== 'android' || this._onHcImport) return;
      this._onHcImport = () => void this._loadHc();
      window.addEventListener(STORAGE_KEYS.EVENT_HEALTH_IMPORTED, this._onHcImport);
    },

    destroy(): void {
      if (this._onHcImport)
        window.removeEventListener(STORAGE_KEYS.EVENT_HEALTH_IMPORTED, this._onHcImport);
      this._onHcImport = null;
    },

    /** Permissions manquantes (sans feuille) et dernier import, chargés à la demande. */
    async _loadHc(): Promise<void> {
      if (!this.hcExtra) return;
      try {
        const st = await (await import('../lib/device-health')).hcProfileState();
        this.hcMissing = st.missing;
        this.hcLastLabel = st.label;
      } catch {
        /* module indisponible : lignes masquées */
      }
    },

    /**
     * « Autoriser les nouvelles données » : la feuille Health Connect, sur un toucher seulement.
     * Encore refusé : Android ne la montre plus, on ouvre les réglages de Health Connect.
     */
    async askHcPerms(): Promise<void> {
      if (this.hcAsked) {
        await openHealthSettings();
        return;
      }
      const missing = await (await import('../lib/device-health')).requestHcPermissions();
      this.hcMissing = missing.length;
      if (missing.length === 0) {
        await this.importHc();
        return;
      }
      this.hcAsked = true;
      notify('info', `${this.hcPermsHint}.`);
    },

    /**
     * « Importer maintenant » (sans délai minimal) ; bouton inactif pendant l'import.
     * `manual = false` : juste après l'activation, attend le premier import (lancé par la
     * routine, même verrou) pour mettre à jour « Dernier import » sans recharger la page.
     */
    async importHc(manual = true): Promise<void> {
      if (this.hcBusy) return;
      this.hcBusy = true;
      try {
        await (await import('../lib/device-health')).deviceHealthSync({ manual, only: 'hc' });
        await this._loadHc();
      } catch {
        /* message déjà affiché par l'import */
      } finally {
        this.hcBusy = false;
      }
    },

    /** `event` : le `change` de la case, recalée sur l'état réel en fin d'appel. */
    async toggleHealth(event?: Event): Promise<void> {
      await this._toggleHealth();
      // Accès refusé : healthOn reste false → false, Alpine ne décoche pas la case.
      const box = event?.target as HTMLInputElement | null | undefined;
      if (box) box.checked = this.healthOn;
    },

    async _toggleHealth(): Promise<void> {
      if (this.healthState === 'not-installed') {
        await openHealthSettings();
        return;
      }
      if (this.healthOn) {
        disableHealth();
        this.healthOn = false;
        return;
      }
      this.healthOn = await enableHealth();
      const ios = healthPlatform() === 'ios';
      if (this.healthOn) {
        // Android : premier import Health Connect lancé par la routine (lib/device-health).
        void (Alpine.store('vitalite') as { syncHealth(): Promise<void> }).syncHealth();
        if (healthPlatform() === 'android') void this._loadHc().then(() => this.importHc(false));
        // HealthKit ne dit jamais si la lecture est permise : chemin pour vérifier.
        if (ios)
          notify(
            'success',
            `Apple Santé relié. Accès à vérifier dans l’${IOS_HEALTH_ACCESS}.`,
            IOS_HEALTH_TOAST_MS,
          );
      } else if (ios) {
        // Échec = entitlement HealthKit absent (signature sans l'autorisation), en général.
        notify(
          'error',
          'Apple Santé refuse Kinetic : cette installation n’a pas l’accès HealthKit. Réinstalle l’app normale, tes données restent.',
          IOS_HEALTH_TOAST_MS,
        );
      } else {
        notify('error', 'Accès refusé. Tu peux l’autoriser dans Health Connect.');
      }
    },

    async addWidget(): Promise<void> {
      if (await requestPinWidget()) return;
      notify('info', "Appui long sur l'écran d'accueil, puis Widgets, puis Kinetic.");
    },

    async _refreshStorageUsage(): Promise<void> {
      const usage = await getStorageUsage();
      this.storagePercent = usage.percent;
      this.storageLabel =
        usage.usedBytes !== null
          ? `${formatBytes(usage.usedBytes)} / ${formatBytes(usage.quotaBytes)}`
          : 'Indisponible sur ce navigateur';
    },

    async compactNow(): Promise<void> {
      if (this.compacting) return;
      this.compacting = true;
      try {
        const deps = await getDeps();
        const report = await compactStorage(deps.storage);
        await this._refreshStorageUsage();
        notify(
          'success',
          report.removedKeys > 0
            ? `${plural(report.removedKeys, 'entrée journalière supprimée', 'entrées journalières supprimées')} (avant ${report.cutoffDate}).`
            : 'Stockage déjà optimal — aucune entrée à purger.',
        );
      } catch (err) {
        console.error('[profile] compact failed:', err);
        notify('error', 'Échec du compactage. Réessaie.');
      } finally {
        this.compacting = false;
      }
    },

    /** Partage le prénom local avec le store auth (initiale de l'avatar, accueil compris). */
    _syncAvatarName(): void {
      const auth = Alpine.store('auth') as
        | { setProfileName?: (name: string | undefined) => void }
        | undefined;
      auth?.setProfileName?.(this.displayName);
    },

    async saveName(): Promise<void> {
      const name = this.displayNameInput.trim().slice(0, 40);
      try {
        const deps = await getDeps();
        const profileData = (await deps.storage.get<ProfileShape>(STORAGE_KEYS.PROFILE)) ?? {};
        await deps.storage.set(STORAGE_KEYS.PROFILE, { ...profileData, displayName: name });
        this.displayName = name;
        this._syncAvatarName();
        const now = new Date();
        this.savedAt = `Sauvegardé à ${now.getHours()}h${String(now.getMinutes()).padStart(2, '0')}`;
        setTimeout(() => {
          this.savedAt = '';
        }, 3000);
      } catch (err) {
        console.error('[profile] saveName failed:', err);
        notify('error', 'Échec sauvegarde du nom. Réessaie.');
      }
    },

    /**
     * Construit un profil partagé compact (3 best lifts par e1RM) et
     * encode-le dans une URL. Tente l'API Web Share native, fallback clipboard.
     */
    async shareProfile(): Promise<void> {
      if (this.sharingProfile) return;
      this.sharingProfile = true;
      try {
        const deps = await getDeps();
        const [sessions, exercises, xpTotal] = await Promise.all([
          loadSessions(deps.storage),
          loadExercises(deps.storage),
          deps.storage.get<{ xp: number } | number>(STORAGE_KEYS.XP),
        ]);

        // Best lift par exercice (par e1RM Epley, sets et séances confondus)
        const bestByEx = new Map<string, ProfileBestLift>();
        for (const s of sessions) {
          for (const entry of s.entries) {
            for (const set of workSetsOf(entry.sets)) {
              const e1 = estimateE1rmKg(set.weightKg, set.reps);
              if (!(e1 > 0)) continue; // série chronométrée / distance : pas de « meilleure charge »
              const prev = bestByEx.get(entry.exerciseId);
              if (!prev || e1 > prev.e1rmKg) {
                bestByEx.set(entry.exerciseId, {
                  exerciseId: entry.exerciseId,
                  weightKg: set.weightKg,
                  reps: set.reps,
                  e1rmKg: Math.round(e1 * 10) / 10,
                });
              }
            }
          }
        }
        const bestLifts = [...bestByEx.values()].sort((a, b) => b.e1rmKg - a.e1rmKg).slice(0, 3);

        // Niveau XP (recalcule depuis totalXp pour rester fiable)
        // Format stocké : { xp } (xp store, use cases) — nombre brut toléré (ancien format).
        const rawXp = typeof xpTotal === 'number' ? xpTotal : xpTotal?.xp;
        const totalXp = typeof rawXp === 'number' && Number.isFinite(rawXp) ? rawXp : 0;
        const xp = computeXpState(Math.max(0, totalXp));

        const pseudo = (this.profilePseudo || this.displayName || 'Athlète Kinetic')
          .trim()
          .slice(0, 32);

        const payload: SharedProfile = {
          pseudo,
          level: xp.currentLevel,
          streak: (Alpine.store('xp') as { streak: number }).streak,
          totalSessions: sessions.length,
          bestLifts: bestLifts.map((b) => ({
            // remplace l'id par un libellé court lisible (chez le destinataire,
            // si l'exercice n'existe pas dans son catalogue, on garde le label brut)
            exerciseId:
              exercises.find((e) => e.id === b.exerciseId)?.name?.slice(0, 32) ?? b.exerciseId,
            weightKg: b.weightKg,
            reps: b.reps,
            e1rmKg: b.e1rmKg,
          })),
        };
        const token = encodeProfile(payload);
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        const url = buildProfileShareUrl(origin, token);
        this.profileShareUrl = url;

        const nav = navigator as Navigator & {
          share?: (data: { title?: string; url?: string }) => Promise<void>;
        };
        try {
          if (typeof nav.share === 'function') {
            await nav.share({ title: `${pseudo} — Profil Kinetic`, url });
            return;
          }
        } catch {
          /* annulé ou non supporté → fallback clipboard */
        }
        try {
          await navigator.clipboard.writeText(url);
          notify('success', 'Lien profil copié ✓');
        } catch {
          /* le lien est de toute façon affiché dans l'UI */
        }
      } catch (err) {
        console.error('[profile] shareProfile failed:', err);
        notify('error', 'Impossible de générer le lien — réessaie.');
      } finally {
        this.sharingProfile = false;
      }
    },

    // ─── Sauvegarde automatique (app native, lib/auto-backup.ts) ─────────────

    _refreshAutoBackup(): void {
      this.autoBackupOn = autoBackupEnabled();
      this.autoBackupLabel = autoBackupLabel(lastAutoBackupAt(), lastAutoBackupFailureAt());
      this.autoBackupWhere = this.autoBackupOn
        ? this.androidApp
          ? 'Chaque semaine dans l’app (effacée si tu la désinstalles)'
          : 'Chaque semaine dans Fichiers › Sur mon iPhone › Kinetic'
        : 'Désactivée';
      this.lastBackupLabel = backupLabel();
    },

    async toggleAutoBackup(): Promise<void> {
      setAutoBackupEnabled(!this.autoBackupOn);
      this._refreshAutoBackup();
      if (this.autoBackupOn) {
        const deps = await getDeps();
        await runAutoBackup(deps.storage);
        this._refreshAutoBackup(); // réussite ou échec : la date affichée suit
      }
    },

    async openBackupList(): Promise<void> {
      const backups = await listNativeBackups();
      this.backupFiles = backups.map((b) => backupFileItem(b.name, b.legacy));
      this.backupChoice = null;
      this.showBackupSheet = true;
    },

    /** « Partager / enregistrer ailleurs » : la sauvegarde part vers Drive, Fichiers… */
    async shareBackup(file: BackupFile): Promise<void> {
      if (this.sharingBackup) return;
      this.sharingBackup = file.name;
      try {
        await shareBackupFile(file.name, file.legacy);
      } catch (err) {
        console.error('[profile] share backup failed:', err);
        notify('error', 'Partage impossible. Réessaie.');
      } finally {
        this.sharingBackup = '';
      }
    },

    /** Sauvegarde choisie : lue puis montrée dans l'aperçu (rien n'est écrit avant confirmation). */
    async pickBackup(file: BackupFile): Promise<void> {
      this.backupChoice = file;
      try {
        const bundle = parseKineticJson(await readBackupFile(file.name, file.legacy));
        if (!bundle.data || Object.keys(bundle.data).length === 0) {
          throw new Error('not a full backup');
        }
        this.showBackupSheet = false;
        this.backupChoice = null;
        await this._askRestore(bundle);
      } catch (err) {
        console.error('[profile] read backup failed:', err);
        this.backupChoice = null;
        notify('error', 'Sauvegarde illisible. Choisis-en une autre.');
      }
    },

    closeBackupSheet(): void {
      this.showBackupSheet = false;
      this.backupChoice = null;
    },

    /** Aperçu de ce que la sauvegarde remplacera ; la restauration attend la confirmation. */
    async _askRestore(bundle: ImportBundle): Promise<void> {
      const deps = await getDeps();
      this._restoreBundle = bundle;
      this.restorePreview = await previewRestore(deps.storage, bundle);
      this.showRestoreSheet = true;
    },

    get restoreDateLabel(): string {
      const at = this.restorePreview?.exportedAt;
      const ms = at ? Date.parse(at) : NaN;
      return Number.isFinite(ms)
        ? new Date(ms).toLocaleDateString('fr-FR', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })
        : 'date inconnue';
    },

    restoreLineText(line: { label: string; inBackup: number; onDevice: number }): string {
      return `${line.label} : ${line.inBackup} dans la sauvegarde, ${line.onDevice} sur cet appareil`;
    },

    closeRestoreSheet(): void {
      if (this.restoringBackup) return;
      this.showRestoreSheet = false;
      this.restorePreview = null;
      this._restoreBundle = null;
    },

    /**
     * Restauration confirmée : les valeurs remplacées sont gardées sur l'appareil
     * (« Annuler la restauration » dans Profil › Données), puis l'app redémarre.
     */
    async confirmRestore(): Promise<void> {
      const bundle = this._restoreBundle;
      if (!bundle || this.restoringBackup || this.restorePreview?.tooNew) return;
      this.restoringBackup = true;
      try {
        const deps = await getDeps();
        await restoreBackup(deps.storage, bundle, (journaled) =>
          mergeIntoStorage(journaled, bundle, 'kinetic-json'),
        );
        notify('success', 'Sauvegarde restaurée. Redémarrage…');
        setTimeout(() => void fullReload(), 1200);
      } catch (err) {
        console.error('[profile] restore backup failed:', err);
        this.restoringBackup = false;
        notify('error', 'Restauration impossible : tes données n’ont pas été modifiées.');
      }
    },

    async _refreshRestoreUndo(): Promise<void> {
      const undo = await lastRestoreUndo((await getDeps()).storage);
      this.restoreUndoLabel = undo
        ? new Date(undo.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })
        : '';
    },

    /** « Annuler la restauration » : remet les données d'avant la dernière restauration. */
    async undoRestore(): Promise<void> {
      try {
        await undoLastRestore((await getDeps()).storage);
        notify('success', 'Restauration annulée. Redémarrage…');
        setTimeout(() => void fullReload(), 1200);
      } catch (err) {
        console.error('[profile] undo restore failed:', err);
        notify('error', 'Annulation impossible. Réessaie.');
      }
    },

    /** Garde les données restaurées et libère la copie de secours. */
    async keepRestore(): Promise<void> {
      try {
        await forgetRestoreUndo((await getDeps()).storage);
        this.restoreUndoLabel = '';
      } catch (err) {
        console.error('[profile] forget restore undo failed:', err);
        notify('error', 'Impossible de libérer la copie de secours. Réessaie.');
      }
    },

    // ─── Bilan PDF (module chargé à la demande) ─────────────

    openPdfSheet(): void {
      this.showPdfSheet = true;
    },

    closePdfSheet(): void {
      if (!this.pdfLoading) this.showPdfSheet = false;
    },

    setPdfPeriod(key: PdfPeriod): void {
      this.pdfPeriod = key;
      hapticTap();
    },

    pdfPressed(key: PdfPeriod): boolean {
      return this.pdfPeriod === key;
    },

    async exportPdf(): Promise<void> {
      if (this.pdfLoading) return;
      this.pdfLoading = true;
      try {
        const { exportProgressPdf } = await import('../lib/progress-pdf');
        await exportProgressPdf(this.pdfPeriod);
        this.pdfLoading = false;
        this.showPdfSheet = false;
        if (!this.nativeApp) notify('success', 'Bilan PDF téléchargé.');
      } catch (err) {
        console.error('[profile] exportPdf failed:', err);
        notify('error', 'Impossible de créer le bilan PDF. Réessaie.');
      } finally {
        this.pdfLoading = false;
      }
    },

    async exportJson(): Promise<void> {
      this.exportLoading = true;
      try {
        const deps = await getDeps();
        const [sessions, exercises, custom] = await Promise.all([
          loadSessions(deps.storage),
          deps.storage.get<Exercise[]>(STORAGE_KEYS.TRAINING_EXERCISES),
          loadCustomExercises(deps.storage),
        ]);
        const s = Array.isArray(sessions) ? sessions : [];
        const e = [...(Array.isArray(exercises) ? exercises : []), ...custom];
        await exportAsJson(s, e, await snapshotStorage(deps.storage));
        recordBackup();
        this.lastBackupLabel = backupLabel();
      } catch (err) {
        console.error('[profile] exportJson failed:', err);
        notify('error', 'Échec export JSON. Réessaie.');
      } finally {
        this.exportLoading = false;
      }
    },

    async exportCsv(): Promise<void> {
      this.exportLoading = true;
      try {
        const deps = await getDeps();
        const [sessions, exercises, custom] = await Promise.all([
          loadSessions(deps.storage),
          deps.storage.get<Exercise[]>(STORAGE_KEYS.TRAINING_EXERCISES),
          loadCustomExercises(deps.storage),
        ]);
        const s = Array.isArray(sessions) ? sessions : [];
        const e = [...(Array.isArray(exercises) ? exercises : []), ...custom];
        if (s.length === 0) {
          notify('info', 'Aucune séance à exporter pour le moment.');
        }
        await exportAsCsv(s, e);
      } catch (err) {
        console.error('[profile] exportCsv failed:', err);
        notify('error', 'Échec export CSV. Réessaie.');
      } finally {
        this.exportLoading = false;
      }
    },

    /**
     * importFile — lit le fichier choisi par l'utilisateur et fusionne dans le
     * storage. Détecte automatiquement Kinetic JSON / Strong CSV / Hevy CSV.
     */
    async importFile(event: Event): Promise<void> {
      const input = event.target as HTMLInputElement | null;
      const file = input?.files?.[0];
      if (!file) return;
      if (this.importing) return;
      this.importing = true;
      this.lastImportReport = null;
      try {
        const content = await file.text();
        const format: ImportFormat = detectFormat(content);

        let bundle;
        let csvSkipped = 0;
        if (format === 'kinetic-json') {
          bundle = parseKineticJson(content);
        } else if (format === 'hevy-csv') {
          const r = parseHevyCsv(content);
          bundle = r.bundle;
          csvSkipped = r.skipped;
        } else {
          const r = parseStrongCsv(content);
          bundle = r.bundle;
          csvSkipped = r.skipped;
        }

        if (bundle.data && Object.keys(bundle.data).length > 0) {
          // Sauvegarde complète : aperçu et confirmation explicite avant tout remplacement.
          await this._askRestore(bundle);
          return;
        }
        const deps = await getDeps();

        if (bundle.sessions.length === 0) {
          notify('warning', 'Aucune séance détectée dans le fichier. Vérifie le format.');
          return;
        }

        const report = await mergeIntoStorage(deps.storage, bundle, format);
        this.lastImportReport = { ...report, skippedRows: csvSkipped };

        const label =
          report.importedSessions > 0
            ? plural(report.importedSessions, 'séance importée', 'séances importées') +
              (report.duplicateSessions > 0
                ? ` (${plural(report.duplicateSessions, 'doublon ignoré', 'doublons ignorés')})`
                : '')
            : `Aucune nouvelle séance (${plural(report.duplicateSessions, 'doublon')})`;
        notify('success', label);
      } catch (err) {
        console.error('[profile] import failed:', err);
        notify('error', "Échec de l'import — fichier illisible ou format inconnu.");
      } finally {
        this.importing = false;
        // Reset l'input pour permettre de re-sélectionner le même fichier
        if (input) input.value = '';
      }
    },

    async restoreFromCloud(): Promise<void> {
      if (this.restoring) return;
      this.restoring = true;
      try {
        const deps = await getDeps();
        const storage = deps.storage as typeof deps.storage & {
          syncFromRemote?: (opts?: { force?: boolean }) => Promise<void>;
        };
        if (typeof storage.syncFromRemote !== 'function') {
          notify('info', 'Cloud non configuré sur cet appareil.');
          return;
        }
        await storage.syncFromRemote({ force: true });
        notify('success', 'Restauration cloud terminée. Recharge la page pour voir les données.');
      } catch (err) {
        console.error('[profile] restoreFromCloud failed:', err);
        notify('error', 'Échec de restauration. Vérifie ta connexion.');
      } finally {
        this.restoring = false;
      }
    },

    // ─── Synchronisation ───────────────────────────────────────────────────

    /** Données invité à rattacher, éléments mis de côté. */
    async _refreshSyncExtras(): Promise<void> {
      const storage = await getSyncedStorage();
      if (!storage) return;
      try {
        if (storage.syncEnabled) {
          const guest = await storage.guestDataSummary();
          this.guestDataCount = guest.count;
          this.guestDataDecision = guest.decision;
        }
        const items = await storage.listRecovery();
        this.recoveryItems = items.map((it) => ({
          id: it.id,
          title: recoveryTitle(it.key),
          detail: `${recoveryReason(it.reason)} · ${new Date(it.at).toLocaleDateString('fr-FR')}`,
        }));
      } catch (err) {
        console.warn('[profile] état de synchro :', err);
      }
    },

    get showGuestImport(): boolean {
      return this.guestDataCount > 0 && this.guestDataDecision !== 'linked';
    },

    get guestDataLabel(): string {
      return `${plural(this.guestDataCount, 'élément')} enregistré${this.guestDataCount > 1 ? 's' : ''} en mode invité sur cet appareil`;
    },

    /** « Ajouter les données de cet appareil à votre compte » (fusion par domaine). */
    async importGuestData(): Promise<void> {
      if (this.guestBusy) return;
      this.guestBusy = true;
      try {
        const storage = await getSyncedStorage();
        if (!storage) return;
        const { written } = await storage.importGuestData();
        await storage.flushPendingWrites({ ignoreBackoff: true });
        notify(
          'success',
          `Données de cet appareil ajoutées à votre compte (${plural(written, 'élément')}).`,
        );
        await this._refreshSyncExtras();
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Ajout impossible pour le moment.');
      } finally {
        this.guestBusy = false;
      }
    },

    /** « Ne pas les ajouter » : la base invité reste intacte, l'offre reste dans le profil. */
    async declineGuestData(): Promise<void> {
      const storage = await getSyncedStorage();
      await storage?.declineGuestData().catch(() => undefined);
      this.guestDataDecision = 'declined';
    },

    openRecovery(): void {
      this.showRecovery = true;
      void this._refreshSyncExtras();
    },

    async restoreRecoveryItem(id: string): Promise<void> {
      const storage = await getSyncedStorage();
      try {
        await storage?.restoreRecovery(id);
        notify('success', 'Élément restauré.');
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Restauration impossible.');
      }
      await this._refreshSyncExtras();
      await storage?.publishStatus();
    },

    async discardRecoveryItem(id: string): Promise<void> {
      const storage = await getSyncedStorage();
      await storage?.discardRecovery(id).catch(() => undefined);
      await this._refreshSyncExtras();
      await storage?.publishStatus();
    },

    /** « Effacer les données de cet appareil » : avertit s'il reste des envois en attente. */
    async openResetModal(): Promise<void> {
      const storage = await getSyncedStorage();
      this.resetPendingCount = storage ? await storage.pendingCount().catch(() => 0) : 0;
      this.showResetModal = true;
    },

    get resetWarning(): string {
      const n = this.resetPendingCount;
      if (n === 0) return '';
      return `${plural(n, 'modification')} pas encore ${n > 1 ? 'envoyées' : 'envoyée'} au cloud ${n > 1 ? 'seront perdues' : 'sera perdue'}. Attends la synchronisation pour les garder.`;
    },

    openCloudDelete(): void {
      this.cloudDeleteState = 'idle';
      this.cloudDeleteError = '';
      this.showCloudDeleteModal = true;
    },

    /**
     * « Supprimer toutes mes données (cloud compris) » : la demande est persistée ;
     * le succès n'est affiché qu'après la réponse du serveur.
     */
    async confirmCloudDelete(): Promise<void> {
      if (this.cloudDeleteState === 'pending') return;
      this.cloudDeleteState = 'pending';
      this.cloudDeleteError = '';
      try {
        const storage = await getSyncedStorage();
        if (!storage || !storage.syncEnabled)
          throw new Error('Aucun compte cloud sur cet appareil.');
        await storage.deleteAllCloudData();
        this.cloudDeleteState = 'done';
        setTimeout(() => void fullReload(), 1500);
      } catch (err) {
        this.cloudDeleteState = 'error';
        this.cloudDeleteError =
          err instanceof Error ? err.message : 'La suppression a échoué. Réessaie plus tard.';
      }
    },

    async doReset(): Promise<void> {
      this.showResetModal = false;
      try {
        const deps = await getDeps();
        // Données de CET appareil seulement (le cloud n'est pas touché) ; les stores
        // Alpine se rechargent proprement au reload. Photos d'abord (leur liste est dans
        // les données effacées ensuite).
        const photosWiped = await wipeLocalPhotos(deps.storage);
        await deps.storage.clear();
        forgetDeviceHealth();
        const backupsWiped = await deleteNativeBackups();
        const left = photosWiped ? 'sauvegardes' : 'photos';
        if (photosWiped && backupsWiped) notify('success', 'Données de cet appareil effacées ✓');
        else
          notify(
            'warning',
            `Données effacées, mais certaines ${left} sont restées sur l’appareil.`,
          );
        // Reload complet pour repartir de zéro
        setTimeout(() => void fullReload(), 1200);
      } catch (err) {
        console.error('[profile] doReset failed:', err);
        notify('error', 'Échec de la réinitialisation. Recharge la page et réessaie.');
      }
    },
  };
}
