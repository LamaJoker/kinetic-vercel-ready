/**
 * Page Séances — mesure d’un exercice, chronomètre intégré.
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import {
  type ExerciseMeasure,
  type TimedBest,
  bestTimed,
  distanceInputValue,
  exerciseMeasure,
  formatDistance,
  formatDuration,
  isTimedRecord,
  isTimedSet,
  parseDistance,
  parseDuration,
} from '@kinetic/core';
import { type SessionExerciseEntry, type SetEntry } from '../../lib/training/types';
import { hapticLight, hapticMedium } from '../../lib/haptics';
import { mergeTimedBest, timedPrSetIndexes } from '../../lib/pr-index';
import { rawOf } from '../../lib/reactive-raw';
import type { DerivedCache } from '../../lib/derived-cache';

export interface MeasureTimerSlice {
  measureOf(this: SeancesPage, exerciseId: string): ExerciseMeasure;
  isTimed(this: SeancesPage, exerciseId: string): boolean;
  isDistance(this: SeancesPage, exerciseId: string): boolean;
  _bestTimed(this: SeancesPage, exerciseId: string): TimedBest | null;
  isTimedSetPr(this: SeancesPage, entry: SessionExerciseEntry, set: SetEntry): boolean;
  _pastTimed(this: SeancesPage, exerciseId: string): TimedBest | null;
  isNewTimedPr(this: SeancesPage, exerciseId: string): boolean;
  timedMain(this: SeancesPage, set: SetEntry): string;
  timedLoad(this: SeancesPage, set: SetEntry): string;
  isTimedEntrySet(this: SeancesPage, set: SetEntry): boolean;
  stopwatchRunning(this: SeancesPage, exerciseId: string): boolean;
  stopwatchLabel(this: SeancesPage): string;
  toggleStopwatch(this: SeancesPage, exerciseId: string): void;
  stopStopwatch(this: SeancesPage): void;
  bumpDuration(this: SeancesPage, delta: number): void;
  setDistUnit(this: SeancesPage, unit: 'm' | 'km'): void;
  distUnitIs(this: SeancesPage, unit: 'm' | 'km'): boolean;
}

export function measureTimerSlice(records: DerivedCache): MeasureTimerSlice {
  return {
    // ─── Mesure d'un exercice ────────────────────────────────

    /** Reps × charge, durée ou distance (enregistrée, sinon déduite du catalogue / du nom). */
    measureOf(exerciseId: string): ExerciseMeasure {
      return exerciseMeasure(this.exercises.find((e) => e.id === exerciseId) ?? { id: exerciseId });
    },

    isTimed(exerciseId: string): boolean {
      return this.measureOf(exerciseId) !== 'reps';
    },

    isDistance(exerciseId: string): boolean {
      return this.measureOf(exerciseId) === 'distance';
    },

    /** Records chronométrés (séances passées + séance en cours). */
    _bestTimed(exerciseId: string): TimedBest | null {
      const past = this._pastTimed(exerciseId);
      const current = this.currentSession ? bestTimed([this.currentSession], exerciseId) : null;
      return mergeTimedBest(past, current);
    },

    /** Comme `isSetPr`, pour la durée (ou la distance) d'une série chronométrée. */
    isTimedSetPr(entry: SessionExerciseEntry, set: SetEntry): boolean {
      const r = timedPrSetIndexes(this._pastTimed(entry.exerciseId), entry.sets);
      return r.duration === set.setIndex || r.distance === set.setIndex;
    },

    /** Records chronométrés de l'historique seul. */
    _pastTimed(exerciseId: string): TimedBest | null {
      const history = rawOf(this.sessions);
      return records.get(`timed:${exerciseId}`, [history], () => bestTimed(history, exerciseId));
    },

    /** La durée (ou distance) saisie battrait le record. */
    isNewTimedPr(exerciseId: string): boolean {
      if (this.draftWarmup) return false;
      const dist =
        this.measureOf(exerciseId) === 'distance'
          ? parseDistance(this.draft.distance, this.draftDistUnit)
          : 0;
      return isTimedRecord(
        { durationSec: parseDuration(this.draft.duration) || 0, distanceM: dist || 0 },
        this._bestTimed(exerciseId),
      );
    },

    /** « 1:30 », « 400 m en 1:45 » : valeur principale d'une série chronométrée. */
    timedMain(set: SetEntry): string {
      const dist = Number(set.distanceM) > 0 ? formatDistance(Number(set.distanceM)) : '';
      const dur = Number(set.durationSec) > 0 ? formatDuration(Number(set.durationSec)) : '';
      return dist && dur ? `${dist} en ${dur}` : dist || dur;
    },

    /** « 20 kg » (lesté) ou « — » au poids du corps. */
    timedLoad(set: SetEntry): string {
      const kg = Number(set.weightKg) || 0;
      return kg > 0 ? `${kg.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} kg` : '—';
    },

    isTimedEntrySet(set: SetEntry): boolean {
      return isTimedSet(set);
    },

    // ─── Chronomètre intégré ────────────────────────────────

    stopwatchRunning(exerciseId: string): boolean {
      return this.stopwatch?.exerciseId === exerciseId;
    },

    /** Temps écoulé du chronomètre (« 0:42 »), suit le tic de la page. */
    stopwatchLabel(): string {
      if (!this.stopwatch) return '';
      return formatDuration(Math.max(0, Math.floor((this.nowMs - this.stopwatch.startMs) / 1000)));
    },

    /** « Démarrer » / « Arrêter » : à l'arrêt, la durée mesurée remplit la saisie. */
    toggleStopwatch(exerciseId: string): void {
      if (this.stopwatch?.exerciseId === exerciseId) {
        this.stopStopwatch();
        return;
      }
      const now = Date.now();
      this.nowMs = now;
      this.stopwatch = { exerciseId, startMs: now };
      hapticMedium();
    },

    stopStopwatch(): void {
      const sw = this.stopwatch;
      if (!sw) return;
      const sec = Math.max(1, Math.round((Date.now() - sw.startMs) / 1000));
      this.stopwatch = null;
      this.draft.duration = formatDuration(sec);
      hapticMedium();
    },

    /** ±5 s / ±15 s sur la durée saisie. */
    bumpDuration(delta: number): void {
      const cur = parseDuration(this.draft.duration);
      const next = Math.max(0, (Number.isFinite(cur) ? cur : 0) + delta);
      this.draft.duration = next > 0 ? formatDuration(next) : '';
      hapticLight();
    },

    /** Change l'unité du champ distance en convertissant la valeur saisie. */
    setDistUnit(unit: 'm' | 'km'): void {
      if (unit === this.draftDistUnit) return;
      const m = parseDistance(this.draft.distance, this.draftDistUnit);
      this.draftDistUnit = unit;
      this.draft.distance = Number.isFinite(m) && m > 0 ? distanceInputValue(m, unit) : '';
    },

    distUnitIs(unit: 'm' | 'km'): boolean {
      return this.draftDistUnit === unit;
    },
  };
}
