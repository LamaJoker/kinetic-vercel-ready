/**
 * Page Séances — coach transversal, « Adapter la séance ? ».
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import { ADAPT_CHOICES, ADAPT_TAGS, sessionsCacheVersion } from './shared';
import { type AdaptationChoix, type CoachSession, STORAGE_KEYS } from '@kinetic/core';
import { type SessionExerciseEntry } from '../../lib/training/types';
import { getDeps } from '../../deps';
import { hapticLight } from '../../lib/haptics';
import { localDayKey } from '../../lib/derived-cache';
import { notify } from '../../lib/notify';

export interface CoachAdaptSlice {
  _loadCoach(this: SeancesPage): Promise<void>;
  _coachSessions(this: SeancesPage): CoachSession[];
  showAdaptOffer(this: SeancesPage): boolean;
  adaptChoice(this: SeancesPage): AdaptationChoix;
  isLightened(this: SeancesPage): boolean;
  chooseAdapt(this: SeancesPage, choice: AdaptationChoix): void;
  openWhy(this: SeancesPage): void;
  closeWhy(this: SeancesPage): void;
  plannedSets(this: SeancesPage, exerciseId: string): number | null;
  adaptedSetsLabel(this: SeancesPage, entry: SessionExerciseEntry): string;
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

    /** Choix de la séance en cours ('normal' : pas d'adaptation). */
    adaptChoice(): AdaptationChoix {
      const s = this.currentSession;
      return s && this._adapt?.sessionId === s.id ? this._adapt.choice : 'normal';
    },

    /** Séance allégée (−10 %) : marquée `lightened`, jamais référence pour la suite. */
    isLightened(): boolean {
      return this.adaptChoice() === 'alleger_10';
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

    /** « 1/2 séries · −10 % » sous le nom de l'exercice (séance adaptée), sinon vide. */
    adaptedSetsLabel(entry: SessionExerciseEntry): string {
      const choice = this.adaptChoice();
      if (choice === 'normal') return '';
      const done = this.workSetCount(entry);
      const planned = this.plannedSets(entry.exerciseId);
      const n =
        planned === null ? null : (this._coachLib?.adaptSetCount(planned, choice) ?? planned);
      return `${n === null ? done : `${done}/${n}`} série${(n ?? done) > 1 ? 's' : ''} · ${ADAPT_TAGS[choice]}`;
    },
  };
}
