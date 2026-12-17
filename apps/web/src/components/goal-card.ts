/**
 * Profil › « Ton objectif » : l'objectif choisi à l'inscription, ce qu'il change
 * (séries, volume, protéines, calories : goal-guide.domain) et un choix pour en changer
 * sans refaire l'inscription. Les calories et protéines de l'onglet Nutrition suivent :
 * elles sont calculées depuis le profil (nutrition.domain).
 */
import {
  GOAL_GUIDES,
  STORAGE_KEYS,
  TRAINING_GOAL_IDS,
  goalGuide,
  goalGuideLines,
  isTrainingGoal,
  type GoalGuide,
  type TrainingGoalId,
} from '@kinetic/core';
import { getDeps } from '../deps';
import { notify } from '../lib/notify';
import { notifyWriteFailed } from '../lib/write-errors';

/** Profil complet de l'inscription (version 1) : seul celui-là porte un objectif modifiable. */
function isFullProfile(p: unknown): p is Record<string, unknown> & { version: 1 } {
  return !!p && typeof p === 'object' && (p as { version?: unknown }).version === 1;
}

export function goalCard() {
  return {
    goal: null as TrainingGoalId | null,
    /** Profil d'inscription présent (sinon : lien vers l'inscription). */
    hasProfile: false,
    sheetOpen: false,
    saving: false,

    async init(): Promise<void> {
      try {
        const deps = await getDeps();
        const profile = await deps.storage.get<unknown>(STORAGE_KEYS.USER_PROFILE);
        this.hasProfile = isFullProfile(profile);
        const goal = this.hasProfile ? (profile as { goal?: unknown }).goal : null;
        this.goal = isTrainingGoal(goal) ? goal : null;
      } catch (err) {
        console.warn('[goal] lecture du profil impossible :', err);
      }
    },

    get guide(): GoalGuide | null {
      return goalGuide(this.goal);
    },
    get lines(): string[] {
      return this.guide ? goalGuideLines(this.guide) : [];
    },
    get options(): { id: TrainingGoalId; label: string; summary: string; checked: string }[] {
      return TRAINING_GOAL_IDS.map((id) => ({
        id,
        label: GOAL_GUIDES[id].label,
        summary: GOAL_GUIDES[id].summary,
        checked: id === this.goal ? 'true' : 'false',
      }));
    },

    openSheet(): void {
      this.sheetOpen = true;
    },
    closeSheet(): void {
      this.sheetOpen = false;
    },

    /** Enregistre le nouvel objectif dans le profil (autres champs inchangés). */
    async choose(id: string): Promise<void> {
      if (!isTrainingGoal(id) || this.saving) return;
      if (id === this.goal) {
        this.sheetOpen = false;
        return;
      }
      this.saving = true;
      try {
        const deps = await getDeps();
        const profile = await deps.storage.get<unknown>(STORAGE_KEYS.USER_PROFILE);
        if (!isFullProfile(profile)) return;
        await deps.storage.set(STORAGE_KEYS.USER_PROFILE, {
          ...profile,
          goal: id,
          updatedAt: new Date().toISOString(),
        });
        this.goal = id;
        this.sheetOpen = false;
        notify(
          'success',
          `Objectif : ${GOAL_GUIDES[id].label}. Calories et protéines recalculées.`,
        );
      } catch (err) {
        notifyWriteFailed('ton objectif', err);
      } finally {
        this.saving = false;
      }
    },
  };
}
