/**
 * Store Alpine `goals` - objectifs hebdomadaires d'entrainement.
 * La logique pure vit dans `@kinetic/core/domain/goals.domain`.
 *
 * PERF FIX: l'event `kinetic:session-saved` porte désormais la session dans son
 * detail. On applique un delta en mémoire au lieu de relire toute la liste IDB.
 * Sur 200+ séances, cela évite 100-300 ko de lectures disque à chaque save.
 */
import {
  STORAGE_KEYS,
  evaluateWeeklyGoals,
  effectiveSessionTarget,
  shouldAwardWeeklyBonusXp,
  WEEKLY_GOAL_BONUS_XP,
  awardXp,
} from '@kinetic/core';
import { getDeps } from '../deps';
import { loadSessions } from '../lib/training/storage';
import { announceLevelUp, highestLevelUp } from '../lib/celebration';
import { notify } from '../lib/notify';
import { rawOf } from '../lib/reactive-raw';

const KEY_GOALS = STORAGE_KEYS.GOALS_WEEKLY;
/** Une séance supprimée ne compte plus dans la semaine. */
const SESSION_EVENTS = [STORAGE_KEYS.EVENT_SESSION_SAVED, STORAGE_KEYS.EVENT_SESSION_DELETED];
type SessionList = Awaited<ReturnType<typeof loadSessions>>;
type SessionItem = SessionList[number];

export function goalsStore() {
  return {
    targetSessions: 3,
    targetTonnageKg: 0,
    /**
     * Séances prévues cette semaine par le programme suivi (0 = aucun programme). Fixé par
     * l'accueil (planning du programme) et gardé avec les objectifs : l'objectif de séances
     * et le bonus de la semaine suivent le programme, même au démarrage sur une autre page.
     */
    planTarget: 0,
    doneSessions: 0,
    doneTonnageKg: 0,
    sessionsPercent: 0,
    tonnagePercent: 100,
    sessionsOk: false,
    tonnageOk: true,
    allOk: false,
    weekKey: '',
    xpAwardedWeek: '',
    loading: true,
    /** Réglages lus dans la base ouverte (voir `_ready`). */
    _read: false,

    // ── Cache sessions ──────────────────────────────────────────────────────
    // Chargé une seule fois depuis IDB au init/reload.
    // Mis à jour en delta via l'event `kinetic:session-saved` pour éviter les
    // re-lectures disque inutiles à chaque sauvegarde de séance.
    _sessionsCache: [] as SessionList,

    // Handlers stockés pour cleanup dans destroy()
    _sessionSavedHandler: null as ((event: Event) => void) | null,
    _depsReadyHandler: null as (() => void) | null,
    // Mutex pour éviter le double-crédit du bonus (deux sessions rapides)
    _awardingBonus: false,

    async init(): Promise<void> {
      // Un seul handler gère les deux cas :
      //  - detail.session présent  → delta (path rapide, 0 IDB)
      //  - detail.session absent   → reload complet (fallback sûr)
      this._sessionSavedHandler = (event: Event) => {
        const detail = (event as CustomEvent<{ session?: SessionItem }>).detail;
        const session = detail?.session;
        if (session) {
          // FIX #1 — delta en mémoire, pas de re-lecture IDB.
          // On dédoublonne par id : si la session existe déjà (édition),
          // on la remplace ; sinon on append. Évite la double comptabilisation
          // du tonnage / nombre de séances en cas de re-save.
          this._sessionsCache = this._upsertSession(this._sessionsCache, session);
          this._applyState(this._sessionsCache);
          // Le bonus XP éventuel est traité en async sans bloquer l'event loop
          void this._maybeAwardBonus();
        } else {
          // Séance supprimée, ou événement sans payload → reload complet
          void this.reload();
        }
      };

      for (const type of SESSION_EVENTS) window.addEventListener(type, this._sessionSavedHandler);

      // Recharger depuis IDB quand les deps sont reconstruits (reset profil,
      // changement de compte) — évite un cache de sessions devenu fantôme.
      this._depsReadyHandler = () => {
        this._read = false;
        void this.reload();
      };
      window.addEventListener(STORAGE_KEYS.EVENT_DEPS_READY, this._depsReadyHandler);

      await this.reload();
    },

    destroy(): void {
      if (this._sessionSavedHandler) {
        for (const type of SESSION_EVENTS)
          window.removeEventListener(type, this._sessionSavedHandler);
        this._sessionSavedHandler = null;
      }
      if (this._depsReadyHandler) {
        window.removeEventListener(STORAGE_KEYS.EVENT_DEPS_READY, this._depsReadyHandler);
        this._depsReadyHandler = null;
      }
    },

    /** Objectif de séances de la semaine : celui du programme suivi, sinon le réglage. */
    get sessionTarget(): number {
      return effectiveSessionTarget(this.targetSessions, this.planTarget);
    },

    /** L'objectif de séances vient-il du programme suivi ? */
    get fromProgram(): boolean {
      return this.planTarget > 0;
    },

    /**
     * Programme suivi : `total` séances prévues cette semaine (0 = plus de programme).
     * Recalcule et enregistre seulement si la valeur change.
     */
    async usePlanTarget(total: number): Promise<void> {
      const next = Number.isFinite(total) && total > 0 ? Math.round(total) : 0;
      if (!(await this._ready()) || next === this.planTarget) return;
      this.planTarget = next;
      this._applyState(this._sessionsCache);
      await this.save();
      void this._maybeAwardBonus();
    },

    /** Objectif modifié : enregistré puis relu (progression recalculée). */
    async commit(): Promise<void> {
      if (!(await this._ready())) {
        notify('error', 'Échec de la sauvegarde des objectifs. Réessaie.');
        return;
      }
      await this.save();
      await this.reload();
    },

    /**
     * Réglages lus ? Sinon les relit. Les enregistrer sans les avoir lus remplacerait ceux
     * de la personne par les valeurs par défaut.
     */
    async _ready(): Promise<boolean> {
      if (!this._read) await this.reload();
      return this._read;
    },

    async reload(): Promise<void> {
      this.loading = true;
      try {
        const deps = await getDeps();
        const saved = await deps.storage.get<{
          targetSessions: number;
          targetTonnageKg: number;
          xpAwardedWeek: string;
          planTarget?: number;
        }>(KEY_GOALS);

        if (saved) {
          this.targetSessions = saved.targetSessions ?? 3;
          this.targetTonnageKg = saved.targetTonnageKg ?? 0;
          this.xpAwardedWeek = saved.xpAwardedWeek ?? '';
          this.planTarget = Number(saved.planTarget) > 0 ? Number(saved.planTarget) : 0;
        }

        this._read = true;

        this._sessionsCache = await loadSessions(deps.storage);
        const state = this._applyState(this._sessionsCache);

        if (shouldAwardWeeklyBonusXp(state, this.xpAwardedWeek)) {
          await this._awardBonus(deps);
        }
      } catch (err) {
        console.error('[goals] reload failed:', err);
      } finally {
        this.loading = false;
      }
    },

    async save(): Promise<void> {
      try {
        const deps = await getDeps();
        await deps.storage.set(KEY_GOALS, {
          targetSessions: this.targetSessions,
          targetTonnageKg: this.targetTonnageKg,
          xpAwardedWeek: this.xpAwardedWeek,
          planTarget: this.planTarget,
        });
      } catch (err) {
        console.error('[goals] save failed:', err);
        notify('error', 'Échec de la sauvegarde des objectifs. Réessaie.');
      }
    },

    /** Vérifie et crédite le bonus si nécessaire — utilisé après un delta. */
    async _maybeAwardBonus(): Promise<void> {
      // Mutex synchrone : deux sessions rapides ne peuvent pas créer un double-crédit.
      if (this._awardingBonus) return;
      const state = { allOk: this.allOk, weekKey: this.weekKey };
      if (!shouldAwardWeeklyBonusXp(state, this.xpAwardedWeek)) return;
      this._awardingBonus = true;
      try {
        const deps = await getDeps();
        await this._awardBonus(deps);
      } catch (err) {
        console.warn('[goals] _maybeAwardBonus failed:', err);
      } finally {
        this._awardingBonus = false;
      }
    },

    async _awardBonus(deps: Awaited<ReturnType<typeof getDeps>>): Promise<void> {
      const result = await awardXp(
        { storage: deps.storage, notifier: deps.notifier },
        {
          amount: WEEKLY_GOAL_BONUS_XP,
          idempotencyKey: `goals:weekly-bonus:${this.weekKey}`,
          silent: true,
        },
      );
      this.xpAwardedWeek = this.weekKey;
      await this.save();

      notify('success', `Objectifs semaine atteints - +${WEEKLY_GOAL_BONUS_XP} XP !`);
      window.dispatchEvent(new CustomEvent(STORAGE_KEYS.EVENT_XP_UPDATED));
      // Le bonus de la semaine peut faire gagner un niveau : on le célèbre.
      announceLevelUp(highestLevelUp([result]));
    },

    /**
     * Insère ou remplace une session dans le cache, en se basant sur l'id si
     * disponible. Si la session n'a pas d'id (cas dégénéré), on retombe sur
     * une comparaison par (startedAt + endedAt) qui est suffisamment unique
     * pour éviter les duplicatas issus d'un re-save de la même séance.
     */
    _upsertSession(list: SessionList, session: SessionItem): SessionList {
      const sessionWithId = session as SessionItem & { id?: string };
      const matchById = sessionWithId.id != null;

      const idx = list.findIndex((s) => {
        const sWithId = s as SessionItem & { id?: string };
        if (matchById && sWithId.id != null) return sWithId.id === sessionWithId.id;
        return s.startedAt === session.startedAt && s.endedAt === session.endedAt;
      });

      if (idx >= 0) {
        const next = list.slice();
        next[idx] = session;
        return next;
      }
      return [...list, session];
    },

    _applyState(sessions: SessionList) {
      const state = evaluateWeeklyGoals(rawOf(sessions), {
        targetSessions: this.sessionTarget,
        targetTonnageKg: this.targetTonnageKg,
      });

      this.weekKey = state.weekKey;
      this.doneSessions = state.doneSessions;
      this.doneTonnageKg = state.doneTonnageKg;
      this.sessionsPercent = state.sessionsPercent;
      this.tonnagePercent = state.tonnagePercent;
      this.sessionsOk = state.sessionsOk;
      this.tonnageOk = state.tonnageOk;
      this.allOk = state.allOk;

      return state;
    },
  };
}
