/**
 * Page Séances — coach transversal, « Adapter la séance ? ».
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import {
  ADAPT_CHOICES,
  ADAPT_TAGS,
  ADAPT_TAG_FIRST,
  sessionsCacheVersion,
  writeDeloadStored,
} from './shared';
import {
  type AdaptationChoix,
  type CoachSession,
  type DeloadState,
  type FatigueSigns,
  type StrengthSession,
  STORAGE_KEYS,
  deloadReason,
  deloadState,
  fatigueSigns,
} from '@kinetic/core';
import { type SessionExerciseEntry } from '../../lib/training/types';
import { getDeps } from '../../deps';
import { hapticLight } from '../../lib/haptics';
import { localDayKey } from '../../lib/derived-cache';
import { notify } from '../../lib/notify';
import { rawOf } from '../../lib/reactive-raw';

export interface CoachAdaptSlice {
  _loadCoach(this: SeancesPage): Promise<void>;
  _loadPlateauFacts(this: SeancesPage): Promise<void>;
  _coachSessions(this: SeancesPage): CoachSession[];
  showAdaptOffer(this: SeancesPage): boolean;
  adaptChoice(this: SeancesPage): AdaptationChoix;
  isLightened(this: SeancesPage): boolean;
  chooseAdapt(this: SeancesPage, choice: AdaptationChoix): void;
  applyDayChoice(this: SeancesPage, choice: string): void;
  openWhy(this: SeancesPage): void;
  closeWhy(this: SeancesPage): void;
  plannedSets(this: SeancesPage, exerciseId: string): number | null;
  _setGoal(this: SeancesPage, exerciseId: string): number | null;
  adaptedSetsLabel(this: SeancesPage, entry: SessionExerciseEntry): string;
  deload(this: SeancesPage): DeloadState;
  _fatigueSigns(this: SeancesPage): FatigueSigns;
  deloadText(this: SeancesPage): string;
  startDeload(this: SeancesPage): void;
  snoozeDeload(this: SeancesPage): void;
  stopDeload(this: SeancesPage): void;
}

export function coachAdaptSlice(): CoachAdaptSlice {
  return {
    // ─── Coach transversal : « Adapter la séance ? » ─────────────────────────

    /** Lit la synthèse du coach pour la séance en cours (lot à la demande, une fois par jour et par historique). */
    async _loadCoach(): Promise<void> {
      if (!this.currentSession) return;
      const key = `${localDayKey()}|${sessionsCacheVersion(this.sessions)}`;
      if (key === this._coachKey) return;
      this._coachKey = key;
      try {
        if (!this._coachLib) {
          this._coachLib = await import('../../lib/coach');
          // Séance reprise déjà adaptée : le pré-remplissage fait avant le chargement du lot
          // reprend le plan adapté.
          if (this.adaptChoice() !== 'normal') {
            this._draftKey = '';
            this._syncDraft();
          }
        }
        const lib = this._coachLib;
        const deps = await getDeps();
        const names = Object.fromEntries(this.exercises.map((e) => [e.id, e.name]));
        this.coach = await lib.readCoach(deps.storage, new Date(), this._coachSessions(), names);
      } catch (err) {
        this._coachKey = '';
        console.warn('[seances] coach indisponible :', err);
      }
      await this._loadPlateauFacts();
    },

    /** Sommeil, poids et séries du muscle, vérifiés avant de proposer une piste (à la demande). */
    async _loadPlateauFacts(): Promise<void> {
      try {
        const lib = await import('../../lib/plateau-facts');
        const now = new Date();
        const life = await lib.readLifeFacts((await getDeps()).storage, now);
        const muscles = lib.muscleFacts(rawOf(this.sessions), rawOf(this.exercises), now);
        this._plateauFacts = (id) => ({ ...life, ...muscles(id) });
      } catch (err) {
        console.warn('[seances] repères de stagnation indisponibles :', err);
      }
    },

    /** Séances terminées pour le coach (séance en cours exclue), avec leur type (modèle). */
    _coachSessions(): CoachSession[] {
      const types = this._typeMap();
      return this._pastSessionsSorted().map((s) => ({
        sessionId: s.id,
        startedAt: s.startedAt,
        typeKey: types.get(s.id)?.key,
        lightened: s.lightened,
        entries: s.entries,
      }));
    },

    /**
     * Carte « Adapter la séance ? » : séance en cours, synthèse au niveau `adaptation`
     * (signaux convergents ou forme basse déclarée), pas encore de choix pour cette séance.
     * Pour tout le monde (aucun niveau de récompense requis).
     */
    showAdaptOffer(): boolean {
      const s = this.currentSession;
      return !!s && this.coach?.niveau === 'adaptation' && this._adapt?.sessionId !== s.id;
    },

    /**
     * Choix de la séance en cours ('normal' : pas d'adaptation). Semaine allégée en cours :
     * même charge et moins de séries par défaut, sauf autre choix fait pour cette séance.
     */
    adaptChoice(): AdaptationChoix {
      const s = this.currentSession;
      if (!s) return 'normal';
      if (this._adapt?.sessionId === s.id) return this._adapt.choice;
      return this.deload().active ? 'moins_de_series' : 'normal';
    },

    /** Séance allégée (−10 %, ou séries réduites) : marquée `lightened`, jamais référence pour la suite. */
    isLightened(): boolean {
      return ['alleger_10', 'moins_de_series'].includes(this.adaptChoice());
    },

    /** Bouton de la carte : choix mémorisé pour cette séance, la carte se ferme. */
    chooseAdapt(choice: AdaptationChoix): void {
      const s = this.currentSession;
      if (!s || !ADAPT_CHOICES.includes(choice)) return;
      this._adapt = {
        sessionId: s.id,
        choice,
        from: this.coach?.motif === 'convergence' ? 'convergence' : 'declaration',
      };
      try {
        localStorage.setItem(STORAGE_KEYS.FORM_LIGHTEN, JSON.stringify(this._adapt));
      } catch {
        /* choix gardé pour cette visite seulement */
      }
      this._draftKey = '';
      this._syncDraft();
      hapticLight();
      if (choice !== 'normal') notify('success', 'Séance adaptée pour aujourd’hui.');
    },

    /** Choix fait sur l'accueil (coach du jour) : la question n'est pas reposée en séance. */
    applyDayChoice(choice: string): void {
      if (choice === 'semaine') this.startDeload();
      else if (ADAPT_CHOICES.includes(choice)) this.chooseAdapt(choice as AdaptationChoix);
    },

    openWhy(): void {
      this.whyOpen = true;
    },

    closeWhy(): void {
      this.whyOpen = false;
    },

    /**
     * Séries de travail prévues : l'objectif de la séance (feuille « Objectif »), sinon
     * le modèle, sinon la dernière fois.
     */
    plannedSets(exerciseId: string): number | null {
      const s = this.currentSession;
      const target = s?.entries.find((e) => e.exerciseId === exerciseId)?.target;
      if (target) return target.sets;
      const tpl = s?.templateId ? this.templates.find((t) => t.id === s.templateId) : undefined;
      const fromTpl = tpl?.exercises.find((e) => e.exerciseId === exerciseId)?.sets;
      if (fromTpl && fromTpl > 0) return fromTpl;
      const last = this._refTime(exerciseId)?.sets.length ?? 0;
      return last > 0 ? last : null;
    },

    /** Séries prévues aujourd'hui, adaptation du jour comprise (null : pas de repère). */
    _setGoal(exerciseId: string): number | null {
      const planned = this.plannedSets(exerciseId);
      const choice = this.adaptChoice();
      if (planned === null || choice === 'normal') return planned;
      return this._coachLib?.adaptSetCount(planned, choice) ?? planned;
    },

    /** « 1/2 séries · −10 % » sous le nom de l'exercice (séance adaptée), sinon vide. */
    adaptedSetsLabel(entry: SessionExerciseEntry): string {
      const choice = this.adaptChoice();
      if (choice === 'normal') return '';
      const done = this.workSetCount(entry);
      const n = this._setGoal(entry.exerciseId);
      const plan = this._adaptedPlan(entry.exerciseId);
      const from = plan?.referenceWeightKg ?? this._planFor(entry.exerciseId)?.weightKg ?? 0;
      // −10 % impossible (poids du corps, pas de charge trop gros) : seule une série saute.
      const kept = choice === 'alleger_10' && !!plan && plan.weightKg >= from;
      const tag =
        /^(?:garder|moins_de_series|alleger_10)$/.test(choice) && !this._refTime(entry.exerciseId)
          ? ADAPT_TAG_FIRST
          : ADAPT_TAGS[kept ? 'moins_une_serie' : choice];
      return `${n === null ? done : `${done}/${n}`} série${(n ?? done) > 1 ? 's' : ''} · ${tag}`;
    },

    // ─── Semaine allégée (deload.domain) ──────────────────────────────────────

    /** État de la semaine allégée (recalculé quand l'historique ou le jour change). */
    deload(): DeloadState {
      const key = `${localDayKey()}|${sessionsCacheVersion(this.sessions)}|${JSON.stringify(this._deloadStored)}`;
      if (this._deloadCache?.key === key) return this._deloadCache.state;
      const state = deloadState({
        sessions: this._pastSessionsSorted(),
        stored: this._deloadStored,
        now: Date.now(),
        signs: this._fatigueSigns(),
      });
      this._deloadCache = { key, state };
      return state;
    },

    /** Recul des charges sur l'ensemble des exercices : la raison d'une semaine allégée. */
    _fatigueSigns(): FatigueSigns {
      const lists = new Map<string, StrengthSession[]>();
      for (const s of this._pastSessionsSorted())
        for (const e of s.entries) {
          const list = lists.get(e.exerciseId) ?? [];
          list.push({ startedAt: s.startedAt, lightened: s.lightened, sets: e.sets });
          lists.set(e.exerciseId, list);
        }
      return fatigueSigns([...lists.values()], Date.now());
    },

    /** « 8 exercices sur 14 reculent en même temps : … » */
    deloadText(): string {
      const why = deloadReason(this.deload());
      return `${why} : 7 jours aux mêmes charges, avec un tiers à la moitié des séries en moins, laissent passer la fatigue.`;
    },

    startDeload(): void {
      this._deloadStored = { startedAt: new Date().toISOString() };
      writeDeloadStored(this._deloadStored);
      this._draftKey = '';
      this._syncDraft();
      hapticLight();
      notify('success', 'Semaine allégée lancée : mêmes charges, moins de séries, 7 jours.');
    },

    snoozeDeload(): void {
      this._deloadStored = { ...this._deloadStored, snoozedAt: new Date().toISOString() };
      writeDeloadStored(this._deloadStored);
    },

    /** Arrêter avant la fin : les séances reprennent normalement. */
    stopDeload(): void {
      const startedAt = this._deloadStored.startedAt;
      // Début gardé dans le passé lointain : pas de nouvelle proposition tout de suite.
      this._deloadStored = startedAt
        ? { startedAt: new Date(Date.parse(startedAt) - 7 * 86_400_000).toISOString() }
        : {};
      writeDeloadStored(this._deloadStored);
      this._draftKey = '';
      this._syncDraft();
    },
  };
}
