/**
 * Page Séances — supersets et mode salle.
 * Tranche de `seances()` (seances.page.ts) : méthodes seulement, l’état reste dans la page.
 */
import type { SeancesPage } from '../seances.page';
import {
  type GymView,
  STORAGE_KEYS,
  type SupersetBlock,
  canLinkWithNext,
  gymLastLabel,
  gymProgressLabel,
  gymSetTitle,
  gymView as gymViewOf,
  indexOfExercise,
  linkWithNext,
  nextGymExercise,
  supersetBlocks,
  supersetLabel,
  unlinkSuperset,
} from '@kinetic/core';
import { type SessionExerciseEntry } from '../../lib/training/types';
import { hapticLight, hapticMedium } from '../../lib/haptics';
import { prefersReducedMotion } from '../../lib/nav-motion';
import { afterShow } from '../../lib/scroll-guard';

export interface GymModeSlice {
  entryBlocks(this: SeancesPage): SupersetBlock<SessionExerciseEntry>[];
  blockKey(this: SeancesPage, block: SupersetBlock<SessionExerciseEntry>): string;
  supersetTag(this: SeancesPage, exerciseId: string): string;
  gymRepsLabel(this: SeancesPage): string;
  toggleMenu(this: SeancesPage, exerciseId: string): void;
  closeMenu(this: SeancesPage): void;
  gymOn(this: SeancesPage): boolean;
  setGymMode(this: SeancesPage, on: boolean): void;
  enterGymMode(this: SeancesPage): void;
  exitGymMode(this: SeancesPage): void;
  gymEntry(this: SeancesPage): SessionExerciseEntry | null;
  gymExerciseId(this: SeancesPage): string;
  gymExerciseName(this: SeancesPage): string;
  gymView(this: SeancesPage): GymView;
  gymIs(this: SeancesPage, view: GymView): boolean;
  gymTimed(this: SeancesPage): boolean;
  gymSetTitle(this: SeancesPage): string;
  gymProgress(this: SeancesPage): string;
  gymLastLabel(this: SeancesPage): string;
  gymDurationLabel(this: SeancesPage): string;
  gymFit(value: string | number): string;
  gymStopwatchRunning(this: SeancesPage): boolean;
  gymToggleStopwatch(this: SeancesPage): void;
  gymValidate(this: SeancesPage): void;
  gymHasNext(this: SeancesPage): boolean;
  gymNext(this: SeancesPage): void;
  openEntry(this: SeancesPage, exerciseId: string): void;
  _revealAddSet(this: SeancesPage): void;
  nextEntryId(this: SeancesPage, entry: SessionExerciseEntry): string;
  nextEntryLabel(this: SeancesPage, entry: SessionExerciseEntry): string;
  openNextEntry(this: SeancesPage, entry: SessionExerciseEntry): void;
  _entryIndex(this: SeancesPage, exerciseId: string): number;
  canLinkNext(this: SeancesPage, exerciseId: string): boolean;
  canLinkPrev(this: SeancesPage, exerciseId: string): boolean;
  linkNextLabel(this: SeancesPage, exerciseId: string): string;
  linkPrevLabel(this: SeancesPage, exerciseId: string): string;
  _setEntries(this: SeancesPage, entries: SessionExerciseEntry[]): void;
  linkNext(this: SeancesPage, exerciseId: string): void;
  linkPrev(this: SeancesPage, exerciseId: string): void;
  unlink(this: SeancesPage, exerciseId: string): void;
}

export function gymModeSlice(): GymModeSlice {
  return {
    // ─── Supersets ───────────────────────────────────────────

    /** Exercices de la séance en blocs : un superset = un cadre, un exercice seul = un bloc. */
    entryBlocks(): SupersetBlock<SessionExerciseEntry>[] {
      return supersetBlocks(this.currentEntries);
    },

    /** Clé stable d'un bloc pour x-for. */
    blockKey(block: SupersetBlock<SessionExerciseEntry>): string {
      return block.group ? `g:${block.group}` : `e:${block.items[0]?.exerciseId ?? ''}`;
    },

    /** « A1 », « A2 »… (vide hors superset). */
    supersetTag(exerciseId: string): string {
      return supersetLabel(this.currentEntries, exerciseId);
    },

    toggleMenu(exerciseId: string): void {
      this.menuFor = this.menuFor === exerciseId ? null : exerciseId;
    },

    closeMenu(): void {
      this.menuFor = null;
    },

    /** Le mode salle s'affiche (seulement pendant une séance en cours). */
    gymOn(): boolean {
      return this.gymMode && !!this.currentSession;
    },

    setGymMode(on: boolean): void {
      this.gymMode = on;
      this.menuFor = null;
      try {
        localStorage.setItem(STORAGE_KEYS.GYM_MODE, on ? '1' : '0');
      } catch {
        /* localStorage indisponible : le mode vaut pour cette visite */
      }
      hapticMedium();
    },

    enterGymMode(): void {
      this.setGymMode(true);
    },

    exitGymMode(): void {
      this.setGymMode(false);
    },

    /** Exercice ouvert à la saisie (celui du mode salle). */
    gymEntry(): SessionExerciseEntry | null {
      return this.currentEntries.find((e) => this.isActiveEntry(e.exerciseId)) ?? null;
    },

    gymExerciseId(): string {
      return this.gymEntry()?.exerciseId ?? '';
    },

    gymExerciseName(): string {
      const id = this.gymExerciseId();
      return id ? this.exerciseName(id) : '';
    },

    /** « Reps », ou « Reps : 5 ou plus » pour la série au maximum d'un programme. */
    gymRepsLabel(): string {
      const id = this.gymExerciseId();
      const p = id && !this.draftWarmup ? this._planNow(id) : null;
      return p?.max ? `Reps : ${p.reps} ou plus` : this.repsLabel(id);
    },

    /** 'rest' (minuteur géant), 'reps', 'time', 'distance' ou 'empty'. */
    gymView(): GymView {
      const id = this.gymExerciseId();
      return gymViewOf({
        hasEntry: !!id,
        restRemainingSec: this.restRemainingSec(),
        measure: id ? this.measureOf(id) : 'reps',
      });
    },

    gymIs(view: GymView): boolean {
      return this.gymView() === view;
    },

    /** Saisie chronométrée (durée ou distance). */
    gymTimed(): boolean {
      const v = this.gymView();
      return v === 'time' || v === 'distance';
    },

    /** « Série 3 · A1 », « Échauffement 1 ». */
    gymSetTitle(): string {
      const entry = this.gymEntry();
      return entry
        ? gymSetTitle(entry.sets, this.draftWarmup === true, this.supersetTag(entry.exerciseId))
        : '';
    },

    /** « Exercice 2/5 ». */
    gymProgress(): string {
      return gymProgressLabel(this.currentEntries, this.gymExerciseId() || null);
    },

    /** « Dernière : 80 kg × 8 » (vide avant la première série). */
    gymLastLabel(): string {
      return gymLastLabel(this.gymEntry()?.sets ?? []);
    },

    /** Durée affichée en grand : chronomètre en marche, sinon la durée saisie. */
    gymDurationLabel(): string {
      const id = this.gymExerciseId();
      if (id && this.stopwatchRunning(id)) return this.stopwatchLabel();
      return this.draft.duration || '0:00';
    },

    /** Place d'un nombre géant, en chiffres (« , » et « : » comptent pour un demi). */
    gymFit(value): string {
      const text = String(value);
      return `--n:${Math.max(1, (text.length + text.replace(/\D/g, '').length) / 2)}`;
    },

    gymStopwatchRunning(): boolean {
      const id = this.gymExerciseId();
      return !!id && this.stopwatchRunning(id);
    },

    gymToggleStopwatch(): void {
      const id = this.gymExerciseId();
      if (id) this.toggleStopwatch(id);
    },

    /** « Valider la série » : même chemin que « + Série » (records, repos, supersets). */
    gymValidate(): void {
      const id = this.gymExerciseId();
      if (id) this.addSet(id);
    },

    gymHasNext(): boolean {
      return nextGymExercise(this.currentEntries, this.gymExerciseId() || null) !== null;
    },

    /** « Exercice suivant » : le prochain sans série, sinon le suivant dans l'ordre. */
    gymNext(): void {
      const next = nextGymExercise(this.currentEntries, this.gymExerciseId() || null);
      if (!next) return;
      this.setActiveEntry(next);
      hapticLight();
    },

    /** Ouvre la saisie sur un exercice, « + Série » amené à l'écran : rien à faire défiler. */
    openEntry(exerciseId: string): void {
      if (this.isActiveEntry(exerciseId)) return;
      this.setActiveEntry(exerciseId);
      this._revealAddSet();
    },

    /**
     * « + Série » (et « Suivant » dessous) au-dessus de la barre d'onglets, et du minuteur s'il
     * tourne : même endroit après chaque série, alors que la liste s'allonge au-dessus.
     * La marge est posée sur la page le temps de l'appel : sur le bouton, les WebView d'avant 2022
     * la rognent au bord de la carte (overflow: hidden), et il restait caché sous le minuteur.
     */
    _revealAddSet(): void {
      if (this.gymOn()) return;
      afterShow(() => {
        const box = document.getElementById('seances-add-set')?.parentElement;
        if (!box) return;
        const { style } = document.documentElement;
        style.scrollPaddingBottom = this.restRemainingSec() > 0 ? '13.5rem' : '7rem';
        box.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'end' });
        style.scrollPaddingBottom = '';
      });
    },

    /** Séries prévues faites (3 sans repère) : prochain exercice encore vide, sinon ''. */
    nextEntryId(entry: SessionExerciseEntry): string {
      if (this.workSetCount(entry) < (this._setGoal(entry.exerciseId) ?? 3)) return '';
      const id = nextGymExercise(this.currentEntries, entry.exerciseId);
      const next = this.currentEntries.find((e) => e.exerciseId === id);
      return next && this.workSetCount(next) === 0 ? next.exerciseId : '';
    },

    nextEntryLabel(entry: SessionExerciseEntry): string {
      const id = this.nextEntryId(entry);
      return id ? `Suivant : ${this.exerciseName(id)}` : '';
    },

    openNextEntry(entry: SessionExerciseEntry): void {
      const id = this.nextEntryId(entry);
      if (!id) return;
      this.openEntry(id);
      hapticLight();
    },

    _entryIndex(exerciseId: string): number {
      return indexOfExercise(this.currentEntries, exerciseId);
    },

    canLinkNext(exerciseId: string): boolean {
      return canLinkWithNext(this.currentEntries, this._entryIndex(exerciseId));
    },

    canLinkPrev(exerciseId: string): boolean {
      const i = this._entryIndex(exerciseId);
      return i > 0 && canLinkWithNext(this.currentEntries, i - 1);
    },

    /** « Lier en superset avec Tractions » (exercice suivant). */
    linkNextLabel(exerciseId: string): string {
      const next = this.currentEntries[this._entryIndex(exerciseId) + 1];
      return next ? `Lier en superset avec ${this.exerciseName(next.exerciseId)}` : '';
    },

    linkPrevLabel(exerciseId: string): string {
      const i = this._entryIndex(exerciseId);
      const prev = i > 0 ? this.currentEntries[i - 1] : undefined;
      return prev ? `Lier en superset avec ${this.exerciseName(prev.exerciseId)}` : '';
    },

    _setEntries(entries: SessionExerciseEntry[]): void {
      if (!this.currentSession) return;
      this.currentSession = { ...this.currentSession, entries };
    },

    linkNext(exerciseId: string): void {
      this._setEntries(linkWithNext(this.currentEntries, this._entryIndex(exerciseId)));
      this.menuFor = null;
      hapticLight();
    },

    linkPrev(exerciseId: string): void {
      this._setEntries(linkWithNext(this.currentEntries, this._entryIndex(exerciseId) - 1));
      this.menuFor = null;
      hapticLight();
    },

    unlink(exerciseId: string): void {
      this._setEntries(unlinkSuperset(this.currentEntries, this._entryIndex(exerciseId)));
      this.menuFor = null;
      hapticLight();
    },
  };
}
