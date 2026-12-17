/**
 * Page Séances — objectifs de force, la dernière fois, précédent.
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import { nowIso, sessionsCacheVersion } from './shared';
import { type CelebrationDetail, goalCelebration } from '../../lib/celebration';
import {
  type LastAndReference,
  type LastPerformance,
  type PlateauReport,
  STORAGE_KEYS,
  detectPlateau,
  dismissPlateau,
  formatSetShort,
  formatSetsShort,
  goalLabel,
  historyDateLabel,
  isLowerBodyLift,
  isPlateauDismissed,
  lastPerformance,
  lastPerformanceIndex,
  previousSetAt,
  previousSetsFor,
  setMeetsGoal,
  workSetsOf,
} from '@kinetic/core';
import { type SessionExerciseEntry, type SetEntry } from '../../lib/training/types';
import { getDeps } from '../../deps';
import { hapticLight } from '../../lib/haptics';
import { notifyWriteFailed } from '../../lib/write-errors';
import { rawOf } from '../../lib/reactive-raw';
import type { DerivedCache } from '../../lib/derived-cache';

export interface LastTimeSlice {
  _checkGoals(
    this: SeancesPage,
    exerciseId: string,
    weightKg: number,
    reps: number,
  ): CelebrationDetail[];
  plateauFor(this: SeancesPage, exerciseId: string): PlateauReport | null;
  plateauLabel(this: SeancesPage, exerciseId: string): string;
  plateauSuggestions(this: SeancesPage, exerciseId: string): PlateauReport['suggestions'];
  togglePlateau(this: SeancesPage, exerciseId: string): void;
  hidePlateau(this: SeancesPage, exerciseId: string): Promise<void>;
  plateauVariants(this: SeancesPage, exerciseId: string): void;
  lastTime(this: SeancesPage, exerciseId: string): LastPerformance<SetEntry> | null;
  _sameTemplateLast(this: SeancesPage, exerciseId: string): LastAndReference<SetEntry> | undefined;
  lastTimeLabel(this: SeancesPage, exerciseId: string): string;
  _previousSets(this: SeancesPage, exerciseId: string): SetEntry[];
  previousLabel(this: SeancesPage, exerciseId: string, workIndex: number): string;
  previousHint(this: SeancesPage, exerciseId: string, workIndex: number): string;
  draftPreviousShown(this: SeancesPage, entry: SessionExerciseEntry): boolean;
  draftPreviousLabel(this: SeancesPage, entry: SessionExerciseEntry): string;
  usePrevious(this: SeancesPage, entry: SessionExerciseEntry): void;
  openHistory(this: SeancesPage, exerciseId: string): void;
}

export function lastTimeSlice(records: DerivedCache): LastTimeSlice {
  return {
    // ─── Objectifs de force et plateaux ──────────────────────

    /** Série de travail qui remplit un objectif : marqué atteint ; renvoie ses cartes de célébration. */
    _checkGoals(exerciseId: string, weightKg: number, reps: number): CelebrationDetail[] {
      const met = this._strengthGoals.filter(
        (g) => !g.achievedAt && g.exerciseId === exerciseId && setMeetsGoal(g, { weightKg, reps }),
      );
      if (met.length === 0) return [];
      const at = nowIso();
      this._strengthGoals = this._strengthGoals.map((g) =>
        met.includes(g) ? { ...g, achievedAt: at } : g,
      );
      void getDeps()
        .then((deps) => deps.storage.set(STORAGE_KEYS.STRENGTH_GOALS, this._strengthGoals))
        .catch((err: unknown) => notifyWriteFailed('l’objectif atteint', err));
      return met.map((g) => goalCelebration(goalLabel(g, this.exerciseName(exerciseId))));
    },

    /** Plateau sur l'exercice (séances terminées), null si aucun, masqué ou chronométré. */
    plateauFor(exerciseId: string): PlateauReport | null {
      if (!exerciseId || this.isTimed(exerciseId)) return null;
      if (isPlateauDismissed(this.plateauDismissed, exerciseId, Date.now())) return null;
      const version = sessionsCacheVersion(this.sessions);
      if (this._plateauCacheVersion !== version) {
        this._plateauCache = new Map();
        this._plateauCacheVersion = version;
      }
      if (!this._plateauCache.has(exerciseId)) {
        const ex = this.exercises.find((e) => e.id === exerciseId);
        const incrementKg = ex?.incrementKg;
        this._plateauCache.set(
          exerciseId,
          detectPlateau(this.sessions, exerciseId, {
            now: Date.now(),
            ...(incrementKg ? { incrementKg } : {}),
            equipment: ex?.equipment,
            lowerBody: isLowerBodyLift(`${exerciseId} ${ex?.name ?? ''}`),
          }),
        );
      }
      return this._plateauCache.get(exerciseId) ?? null;
    },

    /** « Plateau depuis 4 séances » (vide sans plateau). */
    plateauLabel(exerciseId: string): string {
      const p = this.plateauFor(exerciseId);
      return p ? `Plateau depuis ${p.sessions} séances` : '';
    },

    plateauSuggestions(exerciseId: string): PlateauReport['suggestions'] {
      return this.plateauFor(exerciseId)?.suggestions ?? [];
    },

    togglePlateau(exerciseId: string): void {
      this.plateauOpenFor = this.plateauOpenFor === exerciseId ? null : exerciseId;
    },

    async hidePlateau(exerciseId: string): Promise<void> {
      const previous = this.plateauDismissed;
      this.plateauDismissed = dismissPlateau(previous, exerciseId, Date.now());
      this.plateauOpenFor = null;
      hapticLight();
      try {
        const deps = await getDeps();
        await deps.storage.set(STORAGE_KEYS.PLATEAU_DISMISSED, this.plateauDismissed);
      } catch (err) {
        this.plateauDismissed = previous;
        notifyWriteFailed('le masquage de l’alerte', err);
      }
    },

    /** Piste « variante » : ouvre les alternatives (substitution existante). */
    plateauVariants(exerciseId: string): void {
      this.plateauOpenFor = null;
      if (this.substitutionFor !== exerciseId) this.openSubstitution(exerciseId);
    },

    // ─── La dernière fois ────────────────────────────────────

    /** Séries de travail de la dernière séance où l'exercice a été fait (hors séance en cours). */
    lastTime(exerciseId: string): LastPerformance<SetEntry> | null {
      const version = sessionsCacheVersion(this.sessions);
      if (this._lastCacheVersion !== version) {
        this._lastCache = new Map();
        this._lastCacheVersion = version;
      }
      const same = this._sameTemplateLast(exerciseId);
      if (same) return same.last;
      if (!this._lastCache.has(exerciseId)) {
        this._lastCache.set(
          exerciseId,
          lastPerformance(this.sessions, exerciseId, this.currentSession?.id),
        );
      }
      return this._lastCache.get(exerciseId) ?? null;
    },

    /**
     * « Dernière fois » dans le MÊME modèle que la séance en cours (retour bêta : le
     * skull crusher du Push ne reprend pas celui d'Épaules-bras). Undefined en séance
     * libre ou si l'exercice n'a jamais été fait dans ce modèle : on reprend alors la
     * dernière fois tout court. Même règle que le plan de charge (preferSessionType).
     * Index de tous les exercices en une passe, recalculé quand l'historique change.
     */
    _sameTemplateLast(exerciseId: string): LastAndReference<SetEntry> | undefined {
      const typeKey = this._planTypeKey();
      if (!typeKey) return undefined;
      const history = rawOf(this.sessions);
      const types = this._typeMap();
      const id = this.currentSession?.id;
      return records
        .get(`same:${typeKey}`, [history, types, id], () =>
          lastPerformanceIndex(history, (s) => s.id !== id && types.get(s.id)?.key === typeKey),
        )
        .get(exerciseId);
    },

    /**
     * « Dernière fois · 40×8 · 42,5×8 » ; faite dans une autre séance :
     * « Dernière fois (Push A, il y a 3 j) · 40×8 » (vide sans historique).
     */
    lastTimeLabel(exerciseId: string): string {
      const last = this.lastTime(exerciseId);
      if (!last) return '';
      const type = this._typeMap().get(last.sessionId);
      const cur = this.currentSession ? this._typeOf(this.currentSession).key : '';
      const where =
        type && cur && type.key !== cur
          ? ` (${type.label}, ${historyDateLabel(last.startedAt).toLocaleLowerCase('fr')})`
          : '';
      return `Dernière fois${where} · ${formatSetsShort(last.sets)}`;
    },

    // ─── Précédent (série n de la dernière fois) et feuille Historique ─────

    /**
     * Séries de travail de la dernière séance de l'exercice (hors séance en cours),
     * calculées une fois par exercice et par historique (séances BRUTES, cf. pr-index).
     */
    _previousSets(exerciseId: string): SetEntry[] {
      const history = rawOf(this.sessions);
      const excludeSessionId = this.currentSession?.id;
      const same = this._sameTemplateLast(exerciseId);
      if (same) return same.last.sets;
      return records.get(`prev:${exerciseId}`, [history, excludeSessionId], () =>
        previousSetsFor(history, exerciseId, { excludeSessionId }),
      );
    },

    /** « 80×8 » : série n (0 = 1re de travail) de la dernière fois ; vide s'il y en avait moins. */
    previousLabel(exerciseId: string, workIndex: number): string {
      const set = previousSetAt(this._previousSets(exerciseId), workIndex);
      return set ? formatSetShort(set) : '';
    },

    /** « Préc. 80×8 » dans la ligne de la série n déjà faite (vide sans précédent). */
    previousHint(exerciseId: string, workIndex: number): string {
      const label = this.previousLabel(exerciseId, workIndex);
      return label ? `Préc. ${label}` : '';
    },

    /** Raccourci « Précédent » de la saisie : série de travail avec un précédent. */
    draftPreviousShown(entry: SessionExerciseEntry): boolean {
      return !this.draftWarmup && this.draftPreviousLabel(entry) !== '';
    },

    /** « Précédent » de la prochaine série de travail. */
    draftPreviousLabel(entry: SessionExerciseEntry): string {
      return this.previousLabel(entry.exerciseId, workSetsOf(entry.sets).length);
    },

    /** Recopie la série correspondante de la dernière fois dans la saisie (sans valider). */
    usePrevious(entry: SessionExerciseEntry): void {
      const n = workSetsOf(entry.sets).length;
      const set = previousSetAt(this._previousSets(entry.exerciseId), n);
      if (!set) return;
      this.draftWarmup = false;
      if (this.isTimed(entry.exerciseId)) this._fillTimedDraft(entry.exerciseId, set);
      else {
        this.draft.weightKg = set.weightKg;
        this.draft.reps = set.reps;
      }
      hapticLight();
    },

    openHistory(exerciseId: string): void {
      this.exHistoryFor = exerciseId;
      this.exHistoryFilter = null;
      hapticLight();
    },
  };
}
