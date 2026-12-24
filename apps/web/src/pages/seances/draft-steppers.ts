/**
 * Page Séances — raccourcis +/- sur la saisie.
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import { nowIso, orderSets } from './shared';
import { type SetEntry, type WorkoutSession } from '../../lib/training/types';
import type { ExercisePick } from '../../components/exercise-picker';
import { celebrate, mergeRecordAndGoals, recordCelebration } from '../../lib/celebration';
import { estimateStrengthWorkoutCaloriesKcal } from '../../lib/training/calories';
import {
  formatSetShort,
  isTimedRecord,
  normalizeSupersets,
  parseDistance,
  parseDuration,
  supersetNextStep,
  timedSetFields,
  validateTimedSetInput,
  workSetsOf,
} from '@kinetic/core';
import { hapticLight, hapticSuccess } from '../../lib/haptics';
import { notify } from '../../lib/notify';
import { readDecimal, stepReps, stepRpe, stepWeight } from '../../lib/stepper-values';

export interface DraftSteppersSlice {
  bumpReps(this: SeancesPage, delta: number): void;
  bumpWeight(this: SeancesPage, delta: number): void;
  bumpRpe(this: SeancesPage, delta: number): void;
  avgRpeOf(this: SeancesPage, session: WorkoutSession | null): number | null;
  estimateCurrentCalories(this: SeancesPage): number | null;
  currentExerciseIds(this: SeancesPage): string[];
  addPicked(this: SeancesPage, pick: ExercisePick): void;
  addExerciseToSession(this: SeancesPage): void;
  removeExercise(this: SeancesPage, exerciseId: string): void;
  addSet(this: SeancesPage, exerciseId: string): void;
  _afterWorkSet(this: SeancesPage, exerciseId: string): void;
  _addTimedSet(this: SeancesPage, exerciseId: string): void;
}

export function draftSteppersSlice(): DraftSteppersSlice {
  return {
    // ─── Raccourcis +/- sur le draft ───────────────────────────────────────
    bumpReps(delta: number): void {
      this.draft.reps = stepReps(this.draft.reps, delta);
      hapticLight();
    },

    bumpWeight(delta: number): void {
      // Le pas dépend de l'exercice dont la saisie est ouverte
      const entry =
        this.currentEntries.find((e) => this.isActiveEntry(e.exerciseId)) ??
        this.currentSession?.entries[0];
      const ex = entry ? this.exercises.find((e) => e.id === entry.exerciseId) : null;
      // Saisie « 82,5 » ou champ vide acceptés ; pas de 2,5 kg par défaut.
      this.draft.weightKg = stepWeight(this.draft.weightKg, delta, ex?.incrementKg);
      hapticLight();
    },

    bumpRpe(delta: number): void {
      this.draft.rpe = stepRpe(this.draft.rpe, delta);
      hapticLight();
    },

    avgRpeOf(session: WorkoutSession | null): number | null {
      if (!session) return null;
      const rpes: number[] = session.entries.flatMap((e) => workSetsOf(e.sets).map((s) => s.rpe));
      if (!rpes.length) return null;
      return Math.round((rpes.reduce((a, b) => a + b, 0) / rpes.length) * 10) / 10;
    },

    estimateCurrentCalories(): number | null {
      if (!this.currentSession) return null;
      return estimateStrengthWorkoutCaloriesKcal({
        durationMin: this.elapsedSec() / 60,
        avgRpe: this.avgRpeOf(this.currentSession),
        profile: this.userProfile,
      });
    },

    currentExerciseIds(): string[] {
      return this.currentSession?.entries.map((e) => e.exerciseId) ?? [];
    },

    /** Exercice choisi, ou créé à l'instant, dans le sélecteur (components/exercise-picker). */
    addPicked({ exercise, created }: ExercisePick): void {
      if (created) this.exercises = [...this.exercises, exercise];
      this.selectedExerciseId = exercise.id;
      this.addExerciseToSession();
    },

    addExerciseToSession(): void {
      if (!this.currentSession || !this.selectedExerciseId) return;
      if (this.currentSession.entries.some((e) => e.exerciseId === this.selectedExerciseId)) return;
      this.currentSession = {
        ...this.currentSession,
        entries: [
          ...this.currentSession.entries,
          { exerciseId: this.selectedExerciseId, sets: [] },
        ],
      };
      this.setActiveEntry(this.selectedExerciseId);
      this.selectedExerciseId = '';
    },

    /** Retiré avec ses séries : « Annuler » proposé (bouton voisin du menu, vite touché). */
    removeExercise(exerciseId: string): void {
      if (!this.currentSession) return;
      const { id: sessionId, entries: before } = this.currentSession;
      this.currentSession = {
        ...this.currentSession,
        entries: normalizeSupersets(before.filter((e) => e.exerciseId !== exerciseId)),
      };
      this._offerUndoSet({ scope: 'current', sessionId, exerciseId, before });
      if (this.stopwatch?.exerciseId === exerciseId) this.stopwatch = null;
      if (this.menuFor === exerciseId) this.menuFor = null;
    },

    addSet(exerciseId: string): void {
      if (!this.currentSession) return;
      if (this.isTimed(exerciseId)) {
        this._addTimedSet(exerciseId);
        return;
      }
      // Virgule décimale acceptée (« 82,5 ») ; charge vide = 0 kg.
      const reps = readDecimal(this.draft.reps);
      const weightKg = readDecimal(this.draft.weightKg, 0);
      const rpe = readDecimal(this.draft.rpe);
      if (!Number.isFinite(reps) || reps <= 0) {
        notify('warning', 'Reps invalides (min 1).');
        return;
      }
      if (!Number.isFinite(weightKg) || weightKg < 0) {
        notify('warning', 'Charge invalide (≥ 0 kg).');
        return;
      }
      if (!Number.isFinite(rpe) || rpe < 6 || rpe > 10) {
        notify('warning', 'RPE invalide (6–10).');
        return;
      }

      const entry = this.currentSession.entries.find((e) => e.exerciseId === exerciseId);
      if (!entry) return;
      const warmup = this.draftWarmup === true;
      const intensity = warmup ? null : this.draftIntensity;

      // ── Détecter PR AVANT d'ajouter la série (jamais sur un échauffement ni une
      // mini-série dégressive / rest-pause) ──
      const isPr = !warmup && !intensity && this.isNewPr(exerciseId, weightKg, reps);
      // Pas de célébration plein écran pour la toute première série d'un
      // exercice : ce n'est pas un record battu, juste une première référence.
      const hadRecord = this.pr(exerciseId) !== null;

      const note = (this.draft.note ?? '').toString().trim().slice(0, 200);
      this.currentSession = {
        ...this.currentSession,
        entries: this.currentSession.entries.map((e) => {
          if (e.exerciseId !== exerciseId) return e;
          return {
            ...e,
            sets: orderSets([
              ...e.sets,
              {
                setIndex: e.sets.length,
                reps,
                weightKg,
                rpe,
                performedAt: nowIso(),
                ...(note ? { note } : {}),
                ...(warmup ? { kind: 'warmup' as const } : intensity ? { kind: intensity } : {}),
              },
            ]),
          };
        }),
      };
      // Vide la note après ajout (le tempo reste pour les sets suivants)
      this.draft.note = '';
      // La saisie reste ouverte sur l'exercice qu'on vient de travailler
      this.setActiveEntry(exerciseId);
      if (warmup) {
        hapticLight(); // échauffement : ni célébration ni repos automatique
        return;
      }
      if (intensity) {
        // Dégressive / rest-pause : on enchaîne, pas de repos automatique.
        hapticSuccess();
        return;
      }

      // Carte flottante de la coquille (lib/celebration.ts) : ne bloque pas la saisie
      // et vibre elle-même (impact fort, une fois). Record et objectif remplis par la
      // même série : une seule carte.
      const cards = mergeRecordAndGoals(
        isPr && hadRecord ? recordCelebration(this.exerciseName(exerciseId), weightKg, reps) : null,
        this._checkGoals(exerciseId, weightKg, reps),
      );
      if (cards.length > 0) cards.forEach(celebrate);
      else hapticSuccess(); // série validée
      this._afterWorkSet(exerciseId);
    },

    /**
     * Après une série de travail : dans un superset, la saisie passe au membre
     * suivant sans repos ; le repos (durée selon le RPE) ne se lance qu'à la fin
     * du tour, la saisie revenant au premier exercice du superset.
     */
    _afterWorkSet(exerciseId: string): void {
      const step = supersetNextStep(this.currentEntries, exerciseId);
      if (step.nextExerciseId) this.setActiveEntry(step.nextExerciseId);
      this._revealAddSet();
      if (!step.rest) return;
      this.restPresetSec = this.smartRestSec(exerciseId);
      this.startRest(true);
    },

    /** Série chronométrée ou de distance : durée (m:ss), distance, charge facultative. */
    _addTimedSet(exerciseId: string): void {
      if (!this.currentSession) return;
      const measure = this.measureOf(exerciseId);
      if (this.stopwatch?.exerciseId === exerciseId) this.stopStopwatch();
      const input = {
        durationSec: parseDuration(this.draft.duration),
        distanceM:
          measure === 'distance' ? parseDistance(this.draft.distance, this.draftDistUnit) : 0,
        weightKg: readDecimal(this.draft.weightKg, 0) || 0,
        rpe: readDecimal(this.draft.rpe, 0),
      };
      const error = validateTimedSetInput(input, measure);
      if (error) {
        notify('warning', error);
        return;
      }
      const warmup = this.draftWarmup === true;
      const previous = warmup ? null : this._bestTimed(exerciseId);
      const note = (this.draft.note ?? '').toString().trim().slice(0, 200);
      const set: SetEntry = {
        setIndex: 0,
        ...timedSetFields(input),
        performedAt: nowIso(),
        ...(note ? { note } : {}),
        ...(warmup ? { kind: 'warmup' as const } : {}),
      };
      this._updateSets(exerciseId, (sets) => [...sets, set]);
      this.draft.note = '';
      this.setActiveEntry(exerciseId);
      if (warmup) {
        hapticLight();
        return;
      }
      if (isTimedRecord(set, previous)) {
        celebrate({
          kind: 'record',
          title: 'Nouveau record !',
          subtitle: `${this.exerciseName(exerciseId)} ${formatSetShort(set)}`,
        });
      } else {
        hapticSuccess();
      }
      this._afterWorkSet(exerciseId);
    },
  };
}
