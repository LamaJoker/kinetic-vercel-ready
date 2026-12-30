/**
 * Store Achievements — détecte les unlocks au démarrage et après chaque
 * session sauvegardée, persiste l'ensemble des IDs débloqués, et les annonce
 * d'un seul message.
 *
 * Logique pure dans @kinetic/core/domain/achievements.domain.
 */

import {
  sidesOf,
  STORAGE_KEYS,
  buildAchievementCatalog,
  computeUnlocked,
  detectLiftKey,
  newlyUnlocked,
  type Achievement,
  workSetsOf,
} from '@kinetic/core';
import { getDeps } from '../deps';
import { afterFirstRender } from '../lib/performance';
import { loadSessions, loadExercises } from '../lib/training/storage';
import type { Exercise, WorkoutSession } from '../lib/training/types';
import { estimateE1rmKg } from '../lib/training/rpe';
import type { AchievementMetrics } from '../lib/achievement-progress';
import { notify } from '../lib/notify';
import { syncStreak } from '../lib/streak';

export function achievementsStore() {
  return {
    catalog: buildAchievementCatalog() as Achievement[],
    unlockedIds: [] as string[],
    /** Mesures du dernier calcul (progression vers le prochain palier). */
    metrics: null as AchievementMetrics | null,
    _first: undefined as Promise<void> | undefined,
    _sessionSavedHandler: null as ((event: Event) => void) | null,
    _depsReadyHandler: null as (() => void) | null,
    _evaluating: false,
    /** Séance enregistrée pendant un calcul : il est refait, sinon elle ne compterait pas. */
    _again: false,

    get unlockedCount(): number {
      return this.unlockedIds.length;
    },

    get totalCount(): number {
      return this.catalog.length;
    },

    get progressPercent(): number {
      if (this.totalCount === 0) return 0;
      return Math.round((this.unlockedCount / this.totalCount) * 100);
    },

    isUnlocked(id: string): boolean {
      return this.unlockedIds.includes(id);
    },

    async init(): Promise<void> {
      this._sessionSavedHandler = () => {
        void this.evaluate();
      };
      this._depsReadyHandler = () => {
        void this.reload();
      };
      window.addEventListener(STORAGE_KEYS.EVENT_SESSION_SAVED, this._sessionSavedHandler);
      window.addEventListener(STORAGE_KEYS.EVENT_DEPS_READY, this._depsReadyHandler);
      // Succès déjà débloqués tout de suite (pastille de l'accueil) ; le recalcul
      // complet (toutes les séances) attend la fin du premier écran.
      try {
        const deps = await getDeps();
        const stored = await deps.storage.get<string[]>(STORAGE_KEYS.ACHIEVEMENTS_UNLOCKED);
        if (Array.isArray(stored)) this.unlockedIds = stored;
      } catch {
        /* relu par reload() ci-dessous */
      }
      afterFirstRender(() => void this.first());
    },

    /**
     * Premier calcul, une seule fois : au premier temps mort (sur iPhone, deux secondes après le
     * premier écran), ou dès que la page Succès le demande.
     */
    first(): Promise<void> {
      return (this._first ??= this.reload());
    },

    destroy(): void {
      if (this._sessionSavedHandler) {
        window.removeEventListener(STORAGE_KEYS.EVENT_SESSION_SAVED, this._sessionSavedHandler);
        this._sessionSavedHandler = null;
      }
      if (this._depsReadyHandler) {
        window.removeEventListener(STORAGE_KEYS.EVENT_DEPS_READY, this._depsReadyHandler);
        this._depsReadyHandler = null;
      }
    },

    async reload(): Promise<void> {
      try {
        const deps = await getDeps();
        const stored = await deps.storage.get<string[]>(STORAGE_KEYS.ACHIEVEMENTS_UNLOCKED);
        this.unlockedIds = Array.isArray(stored) ? stored : [];
        await this.evaluate({ silent: true });
      } catch (err) {
        console.warn('[achievements] reload failed:', err);
      }
    },

    /**
     * evaluate — recalcule l'état complet et notifie les nouveaux unlocks.
     * `silent: true` au démarrage pour ne pas spammer si l'utilisateur revient
     * et a déjà débloqué des trucs en arrière-plan.
     */
    async evaluate(opts?: { silent?: boolean }): Promise<void> {
      if (this._evaluating) {
        this._again = true;
        return;
      }
      this._evaluating = true;
      try {
        const deps = await getDeps();
        const [sessions, exercises, streak] = await Promise.all([
          loadSessions(deps.storage),
          loadExercises(deps.storage),
          syncStreak(deps.storage), // une séance fait avancer la série de jours
        ]);

        const completedSessions = (sessions as WorkoutSession[]).filter((s) => s.endedAt);

        // bestE1rmByLift : classifier chaque exercice par lift connu
        const namesById = new Map((exercises as Exercise[]).map((e) => [e.id, e.name]));
        const bestE1rmByLift: { bench?: number; squat?: number; deadlift?: number } = {};
        let totalTonnageKg = 0;
        const exerciseBestE1rm = new Map<string, number>();

        for (const s of completedSessions) {
          for (const entry of s.entries) {
            const name = namesById.get(entry.exerciseId) ?? entry.exerciseId;
            const lift = detectLiftKey(name);
            for (const set of workSetsOf(entry.sets)) {
              const e1 = estimateE1rmKg(set.weightKg, set.reps);
              totalTonnageKg += set.weightKg * set.reps * sidesOf(entry.exerciseId);
              if (lift) {
                bestE1rmByLift[lift] = Math.max(bestE1rmByLift[lift] ?? 0, e1);
              }
              const cur = exerciseBestE1rm.get(entry.exerciseId) ?? 0;
              if (e1 > cur) exerciseBestE1rm.set(entry.exerciseId, e1);
            }
          }
        }

        // totalPRs : un PR par exercice où on a au moins UN set, comptabilisé
        // une seule fois (le record actuel = 1 PR existant). Cette définition
        // est suffisante pour le pacing des badges "5/10/25 PR".
        const totalPRs = exerciseBestE1rm.size;

        const metrics: AchievementMetrics = {
          totalCompletedSessions: completedSessions.length,
          bestStreak: streak.best,
          totalPRs,
          totalTonnageKg,
          bestE1rmByLift,
        };
        this.metrics = metrics;
        const currentUnlocked = computeUnlocked(metrics);

        const newOnes = newlyUnlocked(this.unlockedIds, currentUnlocked);
        if (currentUnlocked.length !== this.unlockedIds.length || newOnes.length > 0) {
          this.unlockedIds = currentUnlocked;
          await deps.storage.set(STORAGE_KEYS.ACHIEVEMENTS_UNLOCKED, currentUnlocked);
        }

        // Une première séance en débloque une quinzaine : un seul message, avec le plus beau.
        const others = this.catalog
          .filter((a) => newOnes.includes(a.id))
          .sort((a, b) => a.tier - b.tier);
        const best = others.pop();
        if (best && !opts?.silent) {
          const what = others.length
            ? `${others.length + 1} succès débloqués, dont « ${best.title} »`
            : `Succès débloqué : ${best.title}`;
          notify('success', what);
        }
      } catch (err) {
        console.warn('[achievements] evaluate failed:', err);
      } finally {
        this._evaluating = false;
      }
      if (this._again) {
        this._again = false;
        await this.evaluate(opts);
      }
    },
  };
}
