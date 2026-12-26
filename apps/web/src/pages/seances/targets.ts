/**
 * Page Séances — objectifs de l’exercice (feuille « Objectif »).
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import { COACH_GOALS, type CoachGoal, nowIso } from './shared';
import { loc } from '../../lib/num';
import {
  DEFAULT_LINE_RPE,
  type ExerciseTarget,
  applyTargetToTemplate,
  exerciseKind,
  normalizeTarget,
  targetRpeFor,
  planSummary,
  targetSummary,
} from '@kinetic/core';
import { type SessionExerciseEntry } from '../../lib/training/types';
import { getDeps } from '../../deps';
import { hapticLight, hapticSuccess } from '../../lib/haptics';
import { notify } from '../../lib/notify';
import { notifyWriteFailed } from '../../lib/write-errors';
import { saveTemplates } from '../../lib/training/storage';

export interface TargetsSlice {
  targetLabel(this: SeancesPage, entry: SessionExerciseEntry): string;
  _targetRpe(this: SeancesPage, exerciseId: string, t: ExerciseTarget): number;
  targetAria(this: SeancesPage, exerciseId: string): string;
  openTarget(this: SeancesPage, exerciseId: string): void;
  closeTarget(this: SeancesPage): void;
  targetTitle(this: SeancesPage): string;
  _targetPlanned(this: SeancesPage): boolean;
  targetCanKeep(this: SeancesPage): boolean;
  targetKeepHint(this: SeancesPage): string;
  targetHint(this: SeancesPage): string;
  saveTarget(this: SeancesPage): Promise<void>;
}

export function targetsSlice(): TargetsSlice {
  return {
    // ─── Objectifs de l'exercice (feuille « Objectif ») ──────────────────────

    /**
     * « Objectif 4 × 8 · 80 kg · RPE 8 » sous le nom de l'exercice (vide sans objectif), ou
     * « Programme : 65×5 · 75×5 · 85×5+ ».
     */
    targetLabel(entry: SessionExerciseEntry): string {
      const t = entry.target;
      if (t?.plan) return `Programme : ${planSummary(t.plan)}`;
      return targetSummary(
        t && { ...t, rpe: this._targetRpe(entry.exerciseId, t) },
        this.isTimed(entry.exerciseId),
      );
    },

    /** RPE visée : celle réglée à la main, sinon celle du type d'exercice. */
    _targetRpe(exerciseId: string, t: ExerciseTarget): number {
      if (this.isTimed(exerciseId)) return t.rpe;
      const ex = this.exercises.find((e) => e.id === exerciseId);
      const goal = this.coachGoal as CoachGoal;
      const kind = exerciseKind({ ...ex, id: exerciseId });
      return targetRpeFor(t, kind, goal, COACH_GOALS[goal].targetRpe);
    },

    targetAria(exerciseId: string): string {
      return `Objectif de ${this.exerciseName(exerciseId)}`;
    },

    /** Ouvre la feuille : objectif de la séance, sinon séries prévues et cible du coach. */
    openTarget(exerciseId: string): void {
      const entry = this.currentSession?.entries.find((e) => e.exerciseId === exerciseId);
      if (!entry) return;
      const coach = this.coachAdvice(exerciseId);
      // Reps : bas de la fourchette (pas la proposition du jour, qui décalerait la
      // fourchette si la feuille est enregistrée telle quelle).
      const t: ExerciseTarget = entry.target ?? {
        sets: this.plannedSets(exerciseId) ?? 3,
        reps:
          this._planFor(exerciseId)?.minReps ?? COACH_GOALS[this.coachGoal as CoachGoal].targetReps,
        rpe: coach?.rpe ?? 8,
      };
      const rpe = this._targetRpe(exerciseId, t);
      this.targetForm = {
        exerciseId,
        sets: t.sets,
        reps: t.reps,
        weightKg: t.weightKg ?? '',
        rpe,
        rpeShown: rpe,
        keep: false,
      };
      hapticLight();
    },

    closeTarget(): void {
      this.targetForm = null;
    },

    targetTitle(): string {
      return this.targetForm ? this.targetAria(this.targetForm.exerciseId) : '';
    },

    /** Exercice de la feuille dont les séries viennent d'un programme publié. */
    _targetPlanned(): boolean {
      return !!this._entryOf(this.targetForm?.exerciseId ?? '')?.target?.plan;
    },

    /** « Garder pour les prochaines fois » : seulement si la séance vient d'un modèle. */
    targetCanKeep(): boolean {
      const id = this.currentSession?.templateId;
      return !!id && !this._targetPlanned() && this.templates.some((t) => t.id === id);
    },

    targetKeepHint(): string {
      if (this._targetPlanned()) return 'Les prochaines fois suivent ton programme.';
      if (!this.targetCanKeep()) return 'Séance sans modèle : l’objectif vaut pour cette séance.';
      const tpl = this.templates.find((t) => t.id === this.currentSession?.templateId);
      return `Met aussi à jour le modèle « ${tpl?.name ?? ''} ».`;
    },

    /** Repères à côté des champs : conseil du coach et série « Précédent ». */
    targetHint(): string {
      const id = this.targetForm?.exerciseId;
      if (!id) return '';
      if (this._targetPlanned())
        return 'Enregistrer remplace les séries du programme, aujourd’hui seulement.';
      const entry = this.currentSession?.entries.find((e) => e.exerciseId === id);
      const coach = this.coachSummary(id);
      const prev = entry ? this.draftPreviousLabel(entry) : '';
      return [
        coach === 'Voir le conseil' ? '' : `Coach : ${coach}`,
        prev ? `Précédent : ${loc(prev)}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    },

    /**
     * Enregistre l'objectif dans la séance (jamais moins de séries que celles déjà
     * faites) et, case cochée, dans le modèle d'origine. La saisie en cours n'est
     * remplacée que si elle n'a pas été touchée depuis le pré-remplissage.
     */
    async saveTarget(): Promise<void> {
      const form = this.targetForm;
      const session = this.currentSession;
      if (!form || !session) return;
      const entry = session.entries.find((e) => e.exerciseId === form.exerciseId);
      if (!entry) return;
      // RPE laissée telle quelle : elle continue de suivre le type d'exercice.
      const kept = Number(form.rpe) === form.rpeShown && entry.target?.rpeChosen !== true;
      const target = normalizeTarget(
        kept
          ? { ...form, rpe: entry.target?.rpe ?? DEFAULT_LINE_RPE }
          : { ...form, rpeChosen: true },
        this.workSetCount(entry),
      );
      this.currentSession = {
        ...session,
        entries: session.entries.map((e) =>
          e.exerciseId === form.exerciseId ? { ...e, target } : e,
        ),
      };
      this.targetForm = null;
      if (`${this.draft.weightKg}:${this.draft.reps}` === this._draftFill) {
        this._draftKey = '';
        this._syncDraft();
      }
      hapticSuccess();
      if (!form.keep || !this.targetCanKeep()) {
        notify('success', 'Objectif mis à jour pour cette séance.');
        return;
      }
      const previous = this.templates;
      this.templates = previous.map((t) =>
        t.id === session.templateId
          ? applyTargetToTemplate(t, form.exerciseId, target, nowIso())
          : t,
      );
      try {
        const deps = await getDeps();
        await saveTemplates(deps.storage, this.templates);
        notify('success', 'Objectif enregistré, modèle mis à jour.');
      } catch (err) {
        this.templates = previous;
        notifyWriteFailed('le modèle', err);
      }
    },
  };
}
