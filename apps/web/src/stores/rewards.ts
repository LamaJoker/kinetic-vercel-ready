/**
 * Store Alpine `rewards` — système de récompenses par niveau.
 *
 * Responsabilités :
 *  - (La récompense d'un niveau gagné est présentée par la carte de
 *    célébration, lib/celebration.ts : une seule expérience, pas de modale.)
 *  - Gérer les jetons de Gel de Streak (1 par semaine à partir du niveau 6)
 *  - Exposer des getters dérivés du niveau courant :
 *      historyDays, hasXpBonus, hasLegendBadge
 *
 * Les effets "bonus XP" et "historique étendu" sont lus
 * par vitaliteStore via `Alpine.store('rewards')`.
 */

import { STORAGE_KEYS, REWARDS, processActivity, localIsoDay } from '@kinetic/core';
import type { StreakState } from '@kinetic/core';
import { getDeps } from '../deps';
import { notify } from '../lib/notify';

// ─── Clés storage ────────────────────────────────────────────────────────────
const KEY_FREEZE_TOKENS = STORAGE_KEYS.REWARDS_FREEZE_TOKENS;
const KEY_FREEZE_WEEK = STORAGE_KEYS.REWARDS_FREEZE_WEEK;
const KEY_STREAK = STORAGE_KEYS.STREAK;
const KEY_THEME = STORAGE_KEYS.REWARDS_THEME;

// ─── Thèmes ───────────────────────────────────────────────────────────────────
export interface Theme {
  id: string;
  label: string;
  emoji: string;
  neon: string; // couleur hex de prévisualisation
  accent: string;
  /** Niveau qui débloque la palette (Électrique : par défaut ; Cyber : 3 ; les autres : 7). */
  level: number;
}

export const THEMES: readonly Theme[] = [
  {
    id: 'electrique',
    label: 'Électrique',
    emoji: '',
    neon: '#FF7A66',
    accent: '#FF5C8A',
    level: 1,
  },
  { id: 'cyber', label: 'Cyber', emoji: '', neon: '#00E0FF', accent: '#0070FF', level: 3 },
  { id: 'violet', label: 'Violet', emoji: '', neon: '#C060FF', accent: '#FF40A0', level: 7 },
  { id: 'phoenix', label: 'Phoenix', emoji: '', neon: '#FFD200', accent: '#FF3C32', level: 7 },
  { id: 'fantome', label: 'Fantôme', emoji: '', neon: '#E5E5EA', accent: '#8E96B4', level: 7 },
] as const;

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Numéro de semaine ISO-8601. */
function isoWeekKey(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const jan1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - jan1.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

// ─── Store ───────────────────────────────────────────────────────────────────
export function rewardsStore() {
  return {
    // ── Gel de streak ──
    freezeTokens: 0,
    freezeLoading: false,

    // ── Thème de couleur ──
    currentTheme: 'electrique',
    allThemes: THEMES,

    /** Libellé du thème actif (évite une fonction fléchée dans le template). */
    get currentThemeLabel(): string {
      return THEMES.find((t) => t.id === this.currentTheme)?.label ?? '—';
    },

    // Référence statique pour les templates
    allRewards: REWARDS,

    // ─────────────────────────────────────────────────────────────────────────
    init(): void {
      // Charger / renouveler les jetons de gel
      void this._initFreezeTokens();

      // Appliquer le thème sauvegardé
      void this._loadTheme();
    },

    destroy(): void {
      /* rien à libérer : plus d'écouteur global (voir en-tête) */
    },

    // ─── Jetons de gel ───────────────────────────────────────────────────────
    async _initFreezeTokens(): Promise<void> {
      try {
        const deps = await getDeps();
        const weekKey = isoWeekKey();
        const lastWeek = await deps.storage.get<string>(KEY_FREEZE_WEEK);

        // Nouveau renouvellement hebdomadaire (1 jeton max 2)
        if (lastWeek !== weekKey) {
          const level = this._currentLevel();
          if (level >= 6) {
            const current = (await deps.storage.get<number>(KEY_FREEZE_TOKENS)) ?? 0;
            const renewed = Math.min(current + 1, 2);
            await deps.storage.set(KEY_FREEZE_TOKENS, renewed);
            await deps.storage.set(KEY_FREEZE_WEEK, weekKey);
          }
        }

        this.freezeTokens = (await deps.storage.get<number>(KEY_FREEZE_TOKENS)) ?? 0;
      } catch (err) {
        console.error('[rewards] _initFreezeTokens failed:', err);
      }
    },

    /**
     * useStreakFreeze — consomme un jeton pour marquer aujourd'hui comme actif
     * dans le streak, sans séance, mobilité ni tâche. Jour déjà compté : jeton gardé.
     */
    async useStreakFreeze(): Promise<void> {
      if (this.freezeTokens <= 0 || this.freezeLoading) return;
      this._assertLevel(6);

      this.freezeLoading = true;
      try {
        const deps = await getDeps();
        const today = localIsoDay();

        // Lire le streak courant
        const streakData = (await deps.storage.get<StreakState>(KEY_STREAK)) ?? {
          count: 0,
          best: 0,
          lastActiveDate: null,
        };

        if (streakData.lastActiveDate === today) {
          notify('info', 'Ta série est déjà assurée aujourd’hui : jeton gardé.');
          return;
        }

        // Appliquer l'activité du jour (même logique que compléter une tâche)
        const updated = processActivity(streakData, today);
        await deps.storage.set(KEY_STREAK, updated);

        // Décrémenter le jeton
        const newCount = this.freezeTokens - 1;
        await deps.storage.set(KEY_FREEZE_TOKENS, newCount);
        this.freezeTokens = newCount;

        // Rafraîchir le dashboard streak si visible
        window.dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_STREAK_UPDATED));

        notify(
          'success',
          `Série protégée ! Il te reste ${newCount} jeton${newCount > 1 ? 's' : ''}.`,
        );
      } catch (err) {
        console.error('[rewards] useStreakFreeze failed:', err);
        notify('error', "Impossible d'utiliser le gel. Réessaie.");
      } finally {
        this.freezeLoading = false;
      }
    },

    // ─── Thème de couleur ────────────────────────────────────────────────────

    /** Applique un thème visuellement + le persiste. */
    async applyTheme(themeId: string): Promise<void> {
      if (!THEMES.find((t) => t.id === themeId)) return;
      this._setThemeDom(themeId);
      this.currentTheme = themeId;
      try {
        const deps = await getDeps();
        await deps.storage.set(KEY_THEME, themeId);
      } catch (err) {
        console.error('[rewards] applyTheme save failed:', err);
      }
    },

    async _loadTheme(): Promise<void> {
      try {
        const deps = await getDeps();
        const saved = (await deps.storage.get<string>(KEY_THEME)) ?? 'electrique';
        this.currentTheme = saved;
        this._setThemeDom(saved);
      } catch {
        /* pas bloquant */
      }
    },

    _setThemeDom(themeId: string): void {
      if (typeof document !== 'undefined') {
        document.documentElement.dataset['theme'] = themeId;
      }
    },

    // ─── Getters dérivés du niveau ────────────────────────────────────────────

    /** Nombre de jours d'historique disponibles dans Vitalité. */
    get historyDays(): number {
      const lv = this._currentLevel();
      if (lv >= 4) return 30;
      if (lv >= 2) return 14;
      return 7;
    },

    /** Vrai si le bonus XP +20 % est actif (niveau ≥ 5). */
    get hasXpBonus(): boolean {
      return this._currentLevel() >= 5;
    },

    /** Vrai si le gel de streak est disponible (niveau ≥ 6). */
    get hasStreakFreeze(): boolean {
      return this._currentLevel() >= 6;
    },

    /**
     * Vrai si le choix de couleur est ouvert : niveau 3 (Cyber, en plus de l'Électrique
     * par défaut), puis Violet, Phoenix et Fantôme au niveau 7.
     */
    get hasColorThemes(): boolean {
      return this._currentLevel() >= 3;
    },

    /** Palettes proposées dans Profil : celles que le niveau actuel débloque. */
    get availableThemes(): readonly Theme[] {
      const lv = this._currentLevel();
      return THEMES.filter((t) => t.level <= lv);
    },

    /** Vrai si le badge Légende est obtenu (niveau 8). */
    get hasLegendBadge(): boolean {
      return this._currentLevel() >= 8;
    },

    /** Retourne true si le niveau requis est atteint (utilisé dans templates). */
    isUnlocked(minLevel: number): boolean {
      return this._currentLevel() >= minLevel;
    },

    // ─── Helpers internes ────────────────────────────────────────────────────

    _currentLevel(): number {
      try {
        const Alpine = (
          window as unknown as { Alpine: { store: (n: string) => { currentLevel?: number } } }
        ).Alpine;
        return Alpine?.store('xp')?.currentLevel ?? 1;
      } catch {
        return 1;
      }
    },

    _assertLevel(min: number): void {
      if (this._currentLevel() < min) {
        throw new Error(`Cette fonctionnalité nécessite le niveau ${min}.`);
      }
    },
  };
}
