/**
 * Page Séances — charge proposée (plan de progression).
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import { COACH_GOALS, type CoachGoal, sessionsCacheVersion } from './shared';
import { loc } from '../../lib/num';
import { getDeps } from '../../deps';
import { hapticLight } from '../../lib/haptics';
import { notifyWriteFailed } from '../../lib/write-errors';
import {
  HISTORY_FREE,
  STORAGE_KEYS,
  decideExercise,
  deloadOutlook,
  exerciseKind,
  keptLoad,
  plannedLoad,
  targetFromLine,
  targetRpeFor,
  type ExerciseTarget,
  type ExerciseDecision,
  type LoadPlan,
  isLowerBodyLift,
  isPlateauDismissed,
  loadSetsOf,
  nextSetDraft,
  planForSetIndex,
  repRangeFor,
} from '@kinetic/core';
import { type SessionExerciseEntry, type WorkoutSession } from '../../lib/training/types';
import { rawOf } from '../../lib/reactive-raw';

export interface LoadPlanSlice {
  _pastSessionsSorted(this: SeancesPage): WorkoutSession[];
  _planTypeKey(this: SeancesPage): string;
  _decisionFor(this: SeancesPage, exerciseId: string): ExerciseDecision | null;
  _planFor(this: SeancesPage, exerciseId: string): LoadPlan | null;
  _decideWith(
    this: SeancesPage,
    exerciseId: string,
    opts: { target: ExerciseTarget | undefined; typeKey: string; now: number | string },
  ): ExerciseDecision;
  openPreview(this: SeancesPage, templateId: string): void;
  closePreview(this: SeancesPage): void;
  previewTitle(this: SeancesPage): string;
  previewRows(this: SeancesPage): PreviewRow[];
  previewOutlook(this: SeancesPage): string;
  startPreview(this: SeancesPage): void;
  _adaptedPlan(this: SeancesPage, exerciseId: string): LoadPlan | null;
  _planNow(
    this: SeancesPage,
    exerciseId: string,
  ): { weightKg: number; reps: number; rpe: number; max?: true } | null;
  _draftNow(this: SeancesPage, exerciseId: string): { weightKg: number; reps: number } | null;
  hasPlan(this: SeancesPage, exerciseId: string): boolean;
  planLabel(this: SeancesPage, exerciseId: string): string;
  planReserve(this: SeancesPage, exerciseId: string): string;
  planTarget(this: SeancesPage, exerciseId: string): string;
  planReason(this: SeancesPage, exerciseId: string): string;
  planDetails(this: SeancesPage, exerciseId: string): string[];
  planRef(this: SeancesPage, exerciseId: string): string;
  _entryOf(this: SeancesPage, exerciseId: string): SessionExerciseEntry | undefined;
  loadCapLabel(this: SeancesPage, exerciseId: string): string;
  hasLoadCap(this: SeancesPage, exerciseId: string): boolean;
  setLoadCap(this: SeancesPage, exerciseId: string): Promise<void>;
  stepLoadCap(this: SeancesPage, exerciseId: string, dir: number): Promise<void>;
  clearLoadCap(this: SeancesPage, exerciseId: string): Promise<void>;
  _saveLoadCap(this: SeancesPage, exerciseId: string, kg: number): Promise<void>;
}

/** Ligne de l'aperçu d'un modèle : exercice, proposition du coach, référence. */
export interface PreviewRow {
  id: string;
  name: string;
  /** « 82,5 kg × 8 », « Première fois : à toi de choisir », « Chronométré ». */
  target: string;
  /** « Dernière fois : 80 × 8 · 80 × 8 (Push A, 9 déc.) » ou explication. */
  detail: string;
}

/** Charges max lues du stockage : exercice → kg (> 0 et fini), le reste écarté. */
export function normalizeLoadCaps(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const kg = Number(v);
    if (id && Number.isFinite(kg) && kg > 0 && kg <= 1000) out[id] = Math.round(kg * 100) / 100;
  }
  return out;
}

export function loadPlanSlice(): LoadPlanSlice {
  return {
    _pastSessionsSorted(): WorkoutSession[] {
      const id = this.currentSession?.id;
      return rawOf(this.sessions)
        .filter((s) => s.id !== id)
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    },

    /** Type de la séance en cours pour le plan de charge ('' : séance libre ou aucune). */
    _planTypeKey(): string {
      const key = this.currentSession ? this._typeOf(this.currentSession).key : '';
      return key === HISTORY_FREE ? '' : key;
    },

    _entryOf(exerciseId: string): SessionExerciseEntry | undefined {
      return this.currentEntries.find((e) => e.exerciseId === exerciseId);
    },

    /**
     * Charge du jour : celle que le programme publié écrit pour la série à faire, sinon celle
     * de la décision unique du coach (_decisionFor).
     */
    _planFor(exerciseId: string): LoadPlan | null {
      const entry = this._entryOf(exerciseId);
      const done = loadSetsOf(entry?.sets ?? []);
      return (
        plannedLoad(entry?.target, done, this.loadCaps[exerciseId]) ??
        this._decisionFor(exerciseId)?.plan ??
        null
      );
    },

    /**
     * Décision du coach pour l'exercice : charge ET alerte de stagnation ensemble (seule
     * source du pré-remplissage, du coach et de la « Cible ») : séances terminées, fourchette du modèle ou de l'objectif du coach,
     * poids visé comme point de départ. Null : exercice chronométré, ou charges d'un programme.
     */
    _decisionFor(exerciseId: string): ExerciseDecision | null {
      const t = this._entryOf(exerciseId)?.target;
      if (!exerciseId || t?.plan || this.isTimed(exerciseId)) return null;
      const version = sessionsCacheVersion(this.sessions);
      const types = this._typeMap();
      if (this._suggestionCacheVersion !== version || rawOf(this._planTypes) !== types) {
        this._planCache = new Map();
        this._suggestionCacheVersion = version;
        this._planTypes = types;
      }
      const cap = this.loadCaps[exerciseId];
      const key = `${exerciseId}|${this.currentSession?.id}|${this.coachGoal}|${t?.reps}|${t?.rpe}|${t?.rpeChosen}|${t?.weightKg}|${cap}|${isPlateauDismissed(this.plateauDismissed, exerciseId, Date.now())}`;
      if (this._planCache.has(key)) return this._planCache.get(key) ?? null;
      const decision = this._decideWith(exerciseId, {
        target: t,
        typeKey: this._planTypeKey(),
        // Reprise après une pause : mesurée au début de la séance en cours (stable).
        now: this.currentSession?.startedAt ?? Date.now(),
      });
      this._planCache.set(key, decision);
      return decision;
    },

    /** Décision pour un objectif, un type de séance et un instant donnés. */
    _decideWith(exerciseId, opts): ExerciseDecision {
      const types = this._typeMap();
      const ex = rawOf(this.exercises).find((e) => e.id === exerciseId);
      const t = opts.target;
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
      const goal = this.coachGoal as CoachGoal;
      const kind = exerciseKind({ ...ex, id: exerciseId });
      const ctx = {
        lastSessions,
        range: repRangeFor(t?.reps, goal, kind),
        targetRpe: targetRpeFor(t, kind, goal, COACH_GOALS[goal].targetRpe),
        kind,
        equipment: ex?.equipment,
        incrementKg: ex?.incrementKg,
        plannedWeightKg: t?.weightKg,
        bodyweight: ex?.equipment === 'bodyweight',
        lowerBody: isLowerBodyLift(`${exerciseId} ${ex?.name ?? ''}`),
        typeKey: opts.typeKey,
        now: opts.now,
        maxKg: this.loadCaps[exerciseId],
      };
      return decideExercise(ctx, {
        plateauMuted: isPlateauDismissed(this.plateauDismissed, exerciseId, Date.now()),
      });
    },

    // ─── Aperçu d'un modèle : la prochaine séance avant de la lancer ─────────

    openPreview(templateId: string): void {
      if (this.templates.some((t) => t.id === templateId)) this.previewId = templateId;
    },
    closePreview(): void {
      this.previewId = null;
    },
    previewTitle(): string {
      const t = this.templates.find((x) => x.id === this.previewId);
      return t ? `Prochaine séance : ${t.name}` : '';
    },
    /** Ce que le coach proposera pour chaque exercice (même calcul qu'en séance). */
    previewRows(): PreviewRow[] {
      const tpl = this.templates.find((x) => x.id === this.previewId);
      if (!tpl) return [];
      const probe = {
        id: '__preview__',
        name: tpl.name,
        templateId: tpl.id,
        startedAt: new Date().toISOString(),
        entries: [],
      } as WorkoutSession;
      const key = this._typeOf(probe).key;
      const typeKey = key === HISTORY_FREE ? '' : key;
      const now = Date.now();
      return tpl.exercises.map((line) => {
        const ex = this.exercises.find((e) => e.id === line.exerciseId);
        const name = this.exerciseName(line.exerciseId);
        if (this.isTimed(line.exerciseId)) {
          return { id: line.exerciseId, name, target: 'Chronométré', detail: '' };
        }
        const { plan } = this._decideWith(line.exerciseId, {
          target: targetFromLine(line),
          typeKey,
          now,
        });
        if (plan.action === 'first' || plan.weightKg <= 0) {
          const bw = ex?.equipment === 'bodyweight';
          return {
            id: line.exerciseId,
            name,
            target: bw ? `Poids du corps × ${plan.reps}` : 'Première fois : à toi de choisir',
            detail: bw ? plan.reason : '',
          };
        }
        return {
          id: line.exerciseId,
          name,
          target: `${loc(plan.weightKg)} kg × ${plan.reps}`,
          detail: plan.referenceLabel ? `Dernière fois : ${plan.referenceLabel}` : plan.reason,
        };
      });
    },
    previewOutlook(): string {
      return deloadOutlook(this.deload());
    },
    /** « Commencer » depuis l'aperçu. */
    startPreview(): void {
      const id = this.previewId;
      this.previewId = null;
      if (id) this.startFromTemplate(id, true);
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
    _planNow(
      exerciseId: string,
    ): { weightKg: number; reps: number; rpe: number; max?: true } | null {
      const plan = this._adaptedPlan(exerciseId);
      const entry = this._entryOf(exerciseId);
      const today = loadSetsOf(entry?.sets ?? []);
      if (plan && entry?.target?.plan) {
        const weightKg = keptLoad(entry.target.plan, today) ?? plan.weightKg;
        const { reps, rpe, max } = plan;
        return weightKg > 0 ? { weightKg, reps, rpe, ...(max && { max }) } : null;
      }
      if (!plan || plan.action === 'first') return null;
      // Adapté AVANT de reprendre la charge d'une série du jour : jamais deux fois −10 %.
      const next = planForSetIndex(plan, today, today.length);
      return { weightKg: next.weightKg, reps: next.reps, rpe: plan.rpe };
    },

    /** Pré-remplissage de la prochaine série : la série précédente du jour, sinon le plan. */
    _draftNow(exerciseId: string): { weightKg: number; reps: number } | null {
      const plan = this._adaptedPlan(exerciseId);
      const entry = this._entryOf(exerciseId);
      if (entry?.target?.plan) return this._planNow(exerciseId);
      return nextSetDraft(plan?.action === 'first' ? null : plan, loadSetsOf(entry?.sets ?? []));
    },

    /** Ligne « Proposé : … · Pourquoi ? » : exercice en charge avec référence ou poids visé. */
    hasPlan(exerciseId: string): boolean {
      return (this._planNow(exerciseId)?.weightKg ?? 0) > 0;
    },

    /** « 30 kg × 12 » (vide sans proposition) ; « 85 kg × 5+ » : 5 au moins. */
    planLabel(exerciseId: string): string {
      const p = this._planNow(exerciseId);
      return p ? `${loc(p.weightKg)} kg × ${p.reps}${p.max ? '+' : ''}` : '';
    },

    /** « Cible : 30 kg × 12 @ RPE 8 » (encart avancé). */
    planTarget(exerciseId: string): string {
      const p = this._planNow(exerciseId);
      return p ? `Cible : ${this.planLabel(exerciseId)} @ RPE ${loc(p.rpe)}` : '';
    },

    /**
     * « Garde 1 à 2 reps en réserve… » pour qui va toujours à l'échec, « Série au maximum… »
     * pour celle d'un programme ; vide sinon.
     */
    planReserve(exerciseId: string): string {
      return this.draftWarmup ? '' : (this._adaptedPlan(exerciseId)?.reserve ?? '');
    },

    /** Raison de la charge proposée, adaptation du jour comprise. */
    planReason(exerciseId: string): string {
      return this._adaptedPlan(exerciseId)?.reason ?? '';
    },

    planDetails(exerciseId: string): string[] {
      const plan = this._adaptedPlan(exerciseId);
      const details = [...(plan?.details ?? [])];
      const now = this._planNow(exerciseId);
      if (plan && now && now.weightKg !== plan.weightKg)
        details.push(`Série précédente du jour : on garde sa charge (${loc(now.weightKg)} kg).`);
      const until = this.adaptChoice() === 'normal' && this._decisionFor(exerciseId)?.until;
      if (until) details.push(until);
      return details;
    },

    /** « Dernière fois : 26 × 17 · 26 × 17 (Pull B, 1er déc.) » (vide sans historique). */
    planRef(exerciseId: string): string {
      const ref = this._planFor(exerciseId)?.referenceLabel;
      return ref ? `Dernière fois : ${ref}` : '';
    },

    /** « Charge max dispo : 64 kg » ou « Charge max dispo : aucune ». */
    loadCapLabel(exerciseId: string): string {
      const kg = this.loadCaps[exerciseId];
      return `Charge max dispo : ${kg ? `${loc(kg)} kg` : 'aucune'}`;
    },

    hasLoadCap(exerciseId: string): boolean {
      return (this.loadCaps[exerciseId] ?? 0) > 0;
    },

    /** « Je n'ai pas plus lourd » : la charge la plus lourde déjà notée sur l'exercice. */
    async setLoadCap(exerciseId: string): Promise<void> {
      const heaviest = Math.max(
        0,
        ...this.sessions.flatMap((s) =>
          s.entries
            .filter((e) => e.exerciseId === exerciseId)
            .flatMap((e) => loadSetsOf(e.sets).map((x) => x.weightKg)),
        ),
      );
      const kg = heaviest > 0 ? heaviest : (this._planNow(exerciseId)?.weightKg ?? 0);
      if (kg > 0) await this._saveLoadCap(exerciseId, kg);
    },

    /** ± un pas de charge de l'exercice (jamais sous le pas). */
    async stepLoadCap(exerciseId: string, dir: number): Promise<void> {
      const step = this.exercises.find((e) => e.id === exerciseId)?.incrementKg || 2.5;
      const next =
        Math.round(((this.loadCaps[exerciseId] ?? 0) + Math.sign(dir) * step) * 100) / 100;
      if (next >= step) await this._saveLoadCap(exerciseId, next);
    },

    async clearLoadCap(exerciseId: string): Promise<void> {
      await this._saveLoadCap(exerciseId, 0);
    },

    /** 0 = retirée (gardée à 0 pour la synchro champ par champ). */
    async _saveLoadCap(exerciseId: string, kg: number): Promise<void> {
      const previous = this.loadCaps;
      const next = { ...previous };
      if (kg > 0) next[exerciseId] = kg;
      else delete next[exerciseId];
      this.loadCaps = next;
      hapticLight();
      try {
        const deps = await getDeps();
        const stored = normalizeLoadCaps(await deps.storage.get(STORAGE_KEYS.LOAD_CAPS));
        await deps.storage.set(STORAGE_KEYS.LOAD_CAPS, { ...stored, [exerciseId]: kg });
      } catch (err) {
        this.loadCaps = previous;
        notifyWriteFailed('la charge max', err);
      }
    },
  };
}
