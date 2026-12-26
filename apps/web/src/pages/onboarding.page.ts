import Alpine from 'alpinejs';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import {
  STORAGE_KEYS,
  isAutomaticKey,
  localDay,
  parseTourState,
  tourStateAfterOnboarding,
  type StoragePort,
} from '@kinetic/core';
import { getDeps } from '../deps';
import type { ActivityLevel, UserGoal, UserProfile } from '../lib/user/types';
import { saveUserProfile, loadUserProfile } from '../lib/user/storage';
import { estimateTdeeKcal, estimateTargetCaloriesKcal } from '../lib/user/nutrition';
import { navigate, skipOnboarding } from '../router';
import { fullReload } from '../lib/full-reload';
import { notify } from '../lib/notify';

function nowIso(): string {
  return new Date().toISOString();
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

/** Visite guidée proposée une fois sur l'accueil après l'onboarding (lib/first-run-tour.ts). */
export function queueFirstRunTour(): void {
  try {
    const key = STORAGE_KEYS.FIRST_RUN_TOUR;
    const next = tourStateAfterOnboarding(parseTourState(localStorage.getItem(key)));
    if (next) localStorage.setItem(key, next);
  } catch {
    /* localStorage indisponible : pas de visite */
  }
}

/** Carte d'objectif : liseré d'accent quand elle est sélectionnée. */
export function goalCardClass(selected: boolean): string {
  return selected ? 'ring-2 ring-kinetic-neon' : '';
}

export function onboarding() {
  return {
    goalCardClass(goal: UserGoal): string {
      return goalCardClass(this.goal === goal);
    },

    saving: false,
    /** Démo en cours d'ouverture : le bouton attend jusqu'au redémarrage de l'app. */
    opening: false,
    /** « Voir la démo » proposée : app vide, sans compte ni sauvegarde sur le téléphone. */
    canDemo: false,

    // Form state
    goal: 'lose_fat' as UserGoal,
    sex: 'male' as 'male' | 'female',
    ageYears: 28,
    heightCm: 175,
    weightKg: 75,
    activity: 'moderate' as ActivityLevel,

    // Notifications permission UI state
    notifPerm: 'default' as NotificationPermission,

    async init(): Promise<void> {
      try {
        const deps = await getDeps();
        const existing = await loadUserProfile(deps.storage);
        if (existing) {
          this.goal = existing.goal;
          this.sex = existing.sex;
          this.ageYears = existing.ageYears;
          this.heightCm = existing.heightCm;
          this.weightKg = existing.weightKg;
          this.activity = existing.activity;
        }
        // App réinstallée ou nouveau téléphone : une sauvegarde est peut-être déjà là.
        else if (Capacitor.isNativePlatform())
          void import('../lib/first-launch-restore')
            .then((m) => m.offerFirstLaunchRestore(deps.storage))
            .then(async (found) => (this.canDemo = !found && (await this._isEmpty(deps.storage))))
            .catch((err: unknown) => console.warn('[onboarding] sauvegarde illisible :', err));
        else this.canDemo = await this._isEmpty(deps.storage);
      } catch (err) {
        console.warn('[onboarding] init failed:', err);
      }

      if (Capacitor.isNativePlatform()) {
        // Sur Android, vérifier l'état actuel via LocalNotifications
        try {
          const { display } = await LocalNotifications.checkPermissions();
          this.notifPerm = display === 'granted' ? 'granted' : 'default';
        } catch {
          this.notifPerm = 'default';
        }
      } else if (typeof Notification !== 'undefined') {
        this.notifPerm = Notification.permission;
      }
    },

    async enableNotifications(): Promise<void> {
      try {
        if (Capacitor.isNativePlatform()) {
          // Android native : utiliser Capacitor LocalNotifications
          const { display } = await LocalNotifications.requestPermissions();
          this.notifPerm = display === 'granted' ? 'granted' : 'denied';
        } else {
          // Web : utiliser l'API Notification standard
          if (typeof Notification === 'undefined' || this.notifPerm !== 'default') return;
          const result = await Notification.requestPermission();
          this.notifPerm = result;
        }
      } catch (err) {
        console.warn('[onboarding] notification permission failed:', err);
      }
    },

    get tdee(): number | null {
      const p = this._profileDraft();
      if (!p) return null;
      return Math.round(estimateTdeeKcal(p));
    },

    get targetCalories(): number | null {
      const p = this._profileDraft();
      if (!p) return null;
      return estimateTargetCaloriesKcal(p);
    },

    _profileDraft(): UserProfile | null {
      const ageYears = clamp(Number(this.ageYears), 12, 90);
      const heightCm = clamp(Number(this.heightCm), 120, 230);
      const weightKg = clamp(Number(this.weightKg), 30, 250);
      if (!Number.isFinite(ageYears) || !Number.isFinite(heightCm) || !Number.isFinite(weightKg))
        return null;

      const now = nowIso();
      return {
        version: 1,
        createdAt: now,
        updatedAt: now,
        sex: this.sex,
        ageYears,
        heightCm,
        weightKg,
        activity: this.activity,
        goal: this.goal,
      };
    },

    /** Rien de saisi ici, et pas de compte : la démo ne peut se mêler à aucune vraie donnée. */
    async _isEmpty(storage: StoragePort): Promise<boolean> {
      const auth = Alpine.store('auth') as
        | { isAuthenticated: boolean; isGuest: boolean }
        | undefined;
      if (auth?.isAuthenticated && !auth.isGuest) return false;
      return (await storage.keys()).every(isAutomaticKey);
    },

    /** « Plus tard » : entrer sans profil. */
    later: skipOnboarding,

    /** Charge le jeu de démo puis ouvre le tableau de bord. */
    async startDemo(): Promise<void> {
      this.saving = this.opening = true;
      try {
        const deps = await getDeps();
        const { loadDemoData } = await import('../lib/demo');
        // Vérifié au moment d'écrire : un compte ou un profil a pu arriver entre-temps.
        const count = (await this._isEmpty(deps.storage)) ? await loadDemoData(deps.storage) : 0;
        if (count > 0) {
          queueFirstRunTour();
          console.info(`[onboarding] démo chargée : ${count} séances`);
          // Rechargement complet : chaque store (XP, série, objectifs…) repart
          // des données de démo au lieu de son état vide déjà en mémoire. Écritures de la
          // démo terminées et bases fermées avant de partir (lib/full-reload.ts).
          return await fullReload('/');
        }
        this.canDemo = false;
        notify('info', 'Tes données sont déjà là : la démo ne sera pas chargée.');
      } catch (err) {
        console.error('[onboarding] demo failed:', err);
        notify('error', 'Impossible de charger la démo.');
      }
      this.saving = this.opening = false;
    },

    async save(): Promise<void> {
      const draft = this._profileDraft();
      if (!draft) return;

      this.saving = true;
      try {
        const deps = await getDeps();
        const existing = await loadUserProfile(deps.storage);
        const now = nowIso();
        const next: UserProfile = existing
          ? {
              ...draft,
              createdAt: existing.createdAt,
              updatedAt: now,
              weightAt: localDay(new Date()),
            }
          : { ...draft, createdAt: now, updatedAt: now };
        await saveUserProfile(deps.storage, next);
        queueFirstRunTour();

        notify('success', 'Profil créé');
        window.dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_ONBOARDING_COMPLETE));

        navigate('/', true);
      } catch (err) {
        console.error('[onboarding] save failed:', err);
        notify('error', 'Erreur sauvegarde profil');
      } finally {
        this.saving = false;
      }
    },
  };
}
