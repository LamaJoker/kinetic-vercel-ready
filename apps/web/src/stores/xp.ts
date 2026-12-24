/**
 * Store Alpine `xp` — miroir UI du total XP persisté et de la série de jours.
 *
 * Ne contient PAS de logique métier :
 *   - Les règles de niveau vivent dans @kinetic/core/domain/xp.domain
 *   - La persistance est faite par les use-cases (completeTask_usecase, awardXp)
 *
 * Ce store se contente de :
 *   - Lire le total XP et la série depuis storage à l'init
 *   - Exposer l'état dérivé (currentLevel, progressPercent, etc.)
 *   - Fournir `reload()` pour que d'autres stores demandent un refresh après un use-case
 */
import { STORAGE_KEYS, computeXpState, currentStreak } from '@kinetic/core';
import type { StreakState, XpState } from '@kinetic/core';
import { getDeps } from '../deps';
import { localIsoDate } from '../lib/widget';

const KEY_XP = STORAGE_KEYS.XP;

export function xpStore() {
  const empty = computeXpState(0);
  return {
    xp: empty.xp,
    currentLevel: empty.currentLevel,
    title: empty.title,
    progressPercent: empty.progressPercent,
    remaining: empty.remaining,
    isMaxLevel: empty.isMaxLevel,
    /** Jours d'affilée avec une tâche faite ; 0 dès que la série est perdue. */
    streak: 0,
    bestStreak: 0,
    loading: true,

    async init(): Promise<void> {
      await this.reload();
    },

    async reload(): Promise<void> {
      try {
        const { storage } = await getDeps();
        const [raw, streak] = await Promise.all([
          storage.get<{ xp: number }>(KEY_XP),
          storage.get<StreakState>(STORAGE_KEYS.STREAK),
        ]);
        this._applyState(computeXpState(raw?.xp ?? 0));
        this.streak = currentStreak(streak, localIsoDate());
        this.bestStreak = streak?.best ?? 0;
      } catch (err) {
        console.error('[xp] reload failed:', err);
      } finally {
        this.loading = false;
      }
    },

    _applyState(state: XpState): void {
      this.xp = state.xp;
      this.currentLevel = state.currentLevel;
      this.title = state.title;
      this.progressPercent = state.progressPercent;
      this.remaining = state.remaining;
      this.isMaxLevel = state.isMaxLevel;
    },
  };
}
