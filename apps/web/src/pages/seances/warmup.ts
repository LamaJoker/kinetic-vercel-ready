/**
 * Page Séances — échauffement.
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import { nowIso, orderSets } from './shared';
import { type SessionExerciseEntry, type SetEntry } from '../../lib/training/types';
import { exportAsCsv, exportAsJson } from '../../lib/training/export';
import { hapticLight } from '../../lib/haptics';
import {
  intensityKindOf,
  intensityLabel,
  exerciseKind,
  isWarmupSet,
  nextIntensityKind,
  restSecondsFor,
  warmupRamp,
  warmupSetsOf,
  workSetsOf,
} from '@kinetic/core';
import { notify } from '../../lib/notify';

export interface WarmupSlice {
  warmupSets(this: SeancesPage, entry: SessionExerciseEntry): SetEntry[];
  workSets(this: SeancesPage, entry: SessionExerciseEntry): SetEntry[];
  workSetCount(this: SeancesPage, entry: SessionExerciseEntry): number;
  setTag(this: SeancesPage, entry: SessionExerciseEntry, set: SetEntry): string;
  draftTitle(this: SeancesPage, entry: SessionExerciseEntry): string;
  toggleDraftWarmup(this: SeancesPage): void;
  cycleDraftIntensity(this: SeancesPage): void;
  intensityTag(this: SeancesPage, set: SetEntry): string;
  canAddWarmup(this: SeancesPage, entry: SessionExerciseEntry): boolean;
  addWarmups(this: SeancesPage, exerciseId: string): void;
  editWarmup(
    this: SeancesPage,
    exerciseId: string,
    setIndex: number,
    field: 'weightKg' | 'reps',
    raw: string,
  ): void;
  removeWarmup(this: SeancesPage, exerciseId: string, setIndex: number): void;
  _updateSets(
    this: SeancesPage,
    exerciseId: string,
    fn: (sets: readonly SetEntry[]) => SetEntry[],
  ): void;
  smartRestSec(this: SeancesPage, exerciseId: string): number;
  exportJson(this: SeancesPage): Promise<void>;
  exportCsv(this: SeancesPage): Promise<void>;
}

export function warmupSlice(): WarmupSlice {
  return {
    // ─── Échauffement ────────────────────────────────────────

    warmupSets(entry: SessionExerciseEntry): SetEntry[] {
      return warmupSetsOf(entry.sets);
    },

    workSets(entry: SessionExerciseEntry): SetEntry[] {
      return workSetsOf(entry.sets);
    },

    workSetCount(entry: SessionExerciseEntry): number {
      return workSetsOf(entry.sets).length;
    },

    /** « #2 » pour une série de travail, « É » pour un échauffement (historique). */
    setTag(entry: SessionExerciseEntry, set: SetEntry): string {
      if (isWarmupSet(set)) return 'É';
      return `#${workSetsOf(entry.sets).filter((s) => s.setIndex <= set.setIndex).length}`;
    },

    /** « Série 3 », ou « Échauffement » quand la prochaine série en est un. */
    draftTitle(entry: SessionExerciseEntry): string {
      if (this.draftWarmup) return 'Échauffement';
      const n = `Série ${workSetsOf(entry.sets).length + 1}`;
      return this.draftIntensity ? `${n} · ${intensityLabel(this.draftIntensity)}` : n;
    },

    /** Bascule la prochaine série entre échauffement et travail. */
    toggleDraftWarmup(): void {
      this.draftWarmup = !this.draftWarmup;
      if (this.draftWarmup) this.draftIntensity = null;
      this._draftKey = '';
      this._syncDraft();
      hapticLight();
    },

    /** Technique de la prochaine série : aucune → dégressive → rest-pause → aucune. */
    cycleDraftIntensity(): void {
      this.draftIntensity = nextIntensityKind(this.draftIntensity);
      if (this.draftIntensity) this.draftWarmup = false;
      hapticLight();
    },

    /** « Dégr. » / « RP » à côté d'une série dégressive ou rest-pause (vide sinon). */
    intensityTag(set: SetEntry): string {
      const k = intensityKindOf(set);
      return k === 'drop' ? 'Dégr.' : k === 'rest-pause' ? 'RP' : '';
    },

    /** « Générer la montée » : avant la première série, et pas au poids du corps. */
    canAddWarmup(entry: SessionExerciseEntry): boolean {
      if (entry.sets.length > 0 || this.isTimed(entry.exerciseId)) return false;
      return this.exercises.find((e) => e.id === entry.exerciseId)?.equipment !== 'bodyweight';
    },

    /**
     * Génère l'échauffement pour la charge de travail saisie : barre seule ×10,
     * 40 % ×8, 60 % ×5, 80 % ×3, arrondis aux disques disponibles (calculateur
     * de disques) ; sans barre, au pas de charge de l'exercice.
     */
    addWarmups(exerciseId: string): void {
      if (!this.currentSession) return;
      const ex = this.exercises.find((e) => e.id === exerciseId);
      const ramp = warmupRamp({
        workKg: Number(this.draft.weightKg) || 0,
        barbell: ex?.equipment === 'barbell',
        ...(this._plates?.barKg ? { barKg: this._plates.barKg } : {}),
        ...(this._plates?.enabledPlates?.length ? { plates: this._plates.enabledPlates } : {}),
        ...(ex?.incrementKg ? { incrementKg: ex.incrementKg } : {}),
      });
      if (ramp.length === 0) {
        notify('info', 'Charge trop légère pour un échauffement.');
        return;
      }
      const at = nowIso();
      const warmups: SetEntry[] = ramp.map((w) => ({
        setIndex: 0,
        reps: w.reps,
        weightKg: w.weightKg,
        rpe: 6,
        performedAt: at,
        kind: 'warmup',
      }));
      this._updateSets(exerciseId, (sets) => [...warmups, ...workSetsOf(sets)]);
      hapticLight();
    },

    /** Corrige la charge ou les reps d'un échauffement. */
    editWarmup(
      exerciseId: string,
      setIndex: number,
      field: 'weightKg' | 'reps',
      raw: string,
    ): void {
      const v = Number(raw);
      if (!Number.isFinite(v) || v < 0 || (field === 'reps' && v < 1)) return;
      this._updateSets(exerciseId, (sets) =>
        sets.map((s) =>
          s.setIndex === setIndex && isWarmupSet(s)
            ? { ...s, [field]: field === 'reps' ? Math.round(v) : v }
            : s,
        ),
      );
    },

    removeWarmup(exerciseId: string, setIndex: number): void {
      this._updateSets(exerciseId, (sets) =>
        sets.filter((s) => !(s.setIndex === setIndex && isWarmupSet(s))),
      );
    },

    /** Seul chemin de modification des séries hors saisie : séance remplacée (donc enregistrée). */
    _updateSets(exerciseId: string, fn: (sets: readonly SetEntry[]) => SetEntry[]): void {
      if (!this.currentSession) return;
      this.currentSession = {
        ...this.currentSession,
        entries: this.currentSession.entries.map((e) =>
          e.exerciseId === exerciseId ? { ...e, sets: orderSets(fn(e.sets)) } : e,
        ),
      };
    },

    /** Durée de repos recommandée selon le dernier RPE du draft. */
    smartRestSec(exerciseId: string): number {
      const ex = this.exercises.find((e) => e.id === exerciseId);
      return restSecondsFor(Number(this.draft.rpe) || 8, exerciseKind(ex ?? {}));
    },

    async exportJson(): Promise<void> {
      try {
        await exportAsJson(this.sessions, this.exercises);
      } catch (err) {
        console.error('[seances] exportJson failed:', err);
        notify('error', 'Échec export JSON. Réessaie.');
      }
    },

    async exportCsv(): Promise<void> {
      try {
        await exportAsCsv(this.sessions, this.exercises);
      } catch (err) {
        console.error('[seances] exportCsv failed:', err);
        notify('error', 'Échec export CSV. Réessaie.');
      }
    },
  };
}
