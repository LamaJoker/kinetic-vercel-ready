/**
 * Page Séances — charge proposée (plan de progression).
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import { COACH_GOALS, type CoachGoal, sessionsCacheVersion } from './shared';
import { loc } from '../../lib/num';
import {
  HISTORY_FREE,
  type LoadPlan,
  isLowerBodyLift,
  loadSetsOf,
  planForSetIndex,
  planNextLoad,
  repRangeFor,
} from '@kinetic/core';
import { type WorkoutSession } from '../../lib/training/types';
import { rawOf } from '../../lib/reactive-raw';

export interface LoadPlanSlice {
  _pastSessionsSorted(this: SeancesPage): WorkoutSession[];
  _planTypeKey(this: SeancesPage): string;
  _planFor(this: SeancesPage, exerciseId: string): LoadPlan | null;
  _adaptedPlan(this: SeancesPage, exerciseId: string): LoadPlan | null;
  _planNow(
    this: SeancesPage,
    exerciseId: string,
  ): { weightKg: number; reps: number; rpe: number } | null;
  hasPlan(this: SeancesPage, exerciseId: string): boolean;
  planLabel(this: SeancesPage, exerciseId: string): string;
  planTarget(this: SeancesPage, exerciseId: string): string;
  planReason(this: SeancesPage, exerciseId: string): string;
  planDetails(this: SeancesPage, exerciseId: string): string[];
  planRef(this: SeancesPage, exerciseId: string): string;
}

export function loadPlanSlice(): LoadPlanSlice {
  return {
    _pastSessionsSorted(): WorkoutSession[] {
      const id = this.currentSession?.id;
      return this.sessions
        .filter((s) => s.id !== id)
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    },

    /** Type de la séance en cours pour le plan de charge ('' : séance libre ou aucune). */
    _planTypeKey(): string {
      const key = this.currentSession ? this._typeOf(this.currentSession).key : '';
      return key === HISTORY_FREE ? '' : key;
    },

    /**
     * Plan de charge de l'exercice (seule source du pré-remplissage, du coach et de la
     * « Cible ») : séances terminées, fourchette du modèle ou de l'objectif du coach,
     * poids visé comme point de départ. Null : exercice chronométré.
     */
    _planFor(exerciseId: string): LoadPlan | null {
      if (!exerciseId || this.isTimed(exerciseId)) return null;
      const version = sessionsCacheVersion(this.sessions);
      const types = this._typeMap();
      if (this._suggestionCacheVersion !== version || rawOf(this._planTypes) !== types) {
        this._planCache = new Map();
        this._suggestionCacheVersion = version;
        this._planTypes = types;
      }
      const entry = this.currentEntries.find((e) => e.exerciseId === exerciseId);
      const t = entry?.target;
      const key = `${exerciseId}|${this.currentSession?.id}|${this.coachGoal}|${t?.reps}|${t?.rpe}|${t?.weightKg}`;
      if (this._planCache.has(key)) return this._planCache.get(key) ?? null;
      const ex = this.exercises.find((e) => e.id === exerciseId);
      // Nom ACTUEL du modèle (comme l'historique) ; type : référence du même modèle.
      const lastSessions = this._pastSessionsSorted().flatMap((s) => {
        const sets = s.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets);
        const type = types.get(s.id);
        return sets.length
          ? [
              {
                sessionId: s.id,
                startedAt: s.startedAt,
                name: type?.label ?? s.name,
                typeKey: type?.key,
                lightened: s.lightened,
                sets,
              },
            ]
          : [];
      });
      const preset = COACH_GOALS[this.coachGoal as CoachGoal];
      const plan = planNextLoad({
        lastSessions,
        range: repRangeFor(t?.reps, this.coachGoal as CoachGoal),
        targetRpe: t?.rpe ?? preset.targetRpe,
        equipment: ex?.equipment,
        incrementKg: ex?.incrementKg,
        plannedWeightKg: t?.weightKg,
        bodyweight: ex?.equipment === 'bodyweight',
        lowerBody: isLowerBodyLift(`${exerciseId} ${ex?.name ?? ''}`),
        typeKey: this._planTypeKey(),
        // Reprise après une pause : mesurée au début de la séance en cours (stable).
        now: this.currentSession?.startedAt ?? Date.now(),
      });
      this._planCache.set(key, plan);
      return plan;
    },

    /**
     * Plan du jour : celui de planNextLoad, adapté PAR-DESSUS au choix « Adapter la
     * séance ? » (adaptPlan : même charge, RPE −1, −10 %…). Null : exercice chronométré.
     */
    _adaptedPlan(exerciseId: string): LoadPlan | null {
      const plan = this._planFor(exerciseId);
      const choice = this.adaptChoice();
      const lib = this._coachLib;
      if (!plan || choice === 'normal' || !lib) return plan;
      const ref = lib.headSetOf(this._refTime(exerciseId)?.sets ?? []);
      return lib.adaptPlan(plan, choice, {
        incrementKg: this.exercises.find((e) => e.id === exerciseId)?.incrementKg ?? 2.5,
        referenceReps: ref?.weightKg === plan.referenceWeightKg ? ref?.reps : undefined,
      });
    },

    /**
     * Charge et reps proposées pour la prochaine série de travail (plan adapté).
     * Null sans référence ni poids visé : rien à proposer.
     */
    _planNow(exerciseId: string): { weightKg: number; reps: number; rpe: number } | null {
      const plan = this._adaptedPlan(exerciseId);
      if (!plan || plan.action === 'first') return null;
      const entry = this.currentEntries.find((e) => e.exerciseId === exerciseId);
      const today = loadSetsOf(entry?.sets ?? []);
      // Adapté AVANT de reprendre la charge d'une série du jour : jamais deux fois −10 %.
      const next = planForSetIndex(plan, today, today.length);
      return { weightKg: next.weightKg, reps: next.reps, rpe: plan.rpe };
    },

    /** Ligne « Proposé : … · Pourquoi ? » : exercice en charge avec référence ou poids visé. */
    hasPlan(exerciseId: string): boolean {
      return (this._planNow(exerciseId)?.weightKg ?? 0) > 0;
    },

    /** « 30 kg × 12 » (vide sans proposition). */
    planLabel(exerciseId: string): string {
      const p = this._planNow(exerciseId);
      return p ? `${loc(p.weightKg)} kg × ${p.reps}` : '';
    },

    /** « Cible : 30 kg × 12 @ RPE 8 » (encart avancé). */
    planTarget(exerciseId: string): string {
      const p = this._planNow(exerciseId);
      return p ? `Cible : ${loc(p.weightKg)} kg × ${p.reps} @ RPE ${loc(p.rpe)}` : '';
    },

    planReason(exerciseId: string): string {
      return this._planFor(exerciseId)?.reason ?? '';
    },

    planDetails(exerciseId: string): string[] {
      const plan = this._adaptedPlan(exerciseId);
      const details = [...(plan?.details ?? [])];
      const now = this._planNow(exerciseId);
      if (plan && now && now.weightKg !== plan.weightKg)
        details.push(`Série précédente du jour : on garde sa charge (${loc(now.weightKg)} kg).`);
      return details;
    },

    /** « Dernière fois : 26 × 17 · 26 × 17 (Pull B, 1 déc.) » (vide sans historique). */
    planRef(exerciseId: string): string {
      const ref = this._planFor(exerciseId)?.referenceLabel;
      return ref ? `Dernière fois : ${ref}` : '';
    },
  };
}
