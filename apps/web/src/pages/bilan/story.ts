/**
 * Page Bilan — « Voir en histoire » : le bilan plein écran, page par page (contenu :
 * recap-story.domain). Toucher à droite / à gauche, flèches du clavier, appui long pour
 * mettre en pause, Échap pour fermer. L'avance automatique est portée par l'animation de la
 * barre (`animationend`) : sous mouvement réduit il n'y a pas d'animation, donc pas
 * d'avance ; on tourne les pages soi-même.
 */
import { recapStory, type RecapSummary, type StorySlide } from '@kinetic/core';
import { hapticLight } from '../../lib/haptics';
import { markYearStorySeen } from '../../lib/recap-teaser';

export interface StoryHost {
  recap: RecapSummary | null;
  story: StorySlide[];
  storyIndex: number;
  storyPaused: boolean;
  _storyFrom: HTMLElement | null;
  _heldAt: number;
  name(id: string): string;
  storyGo(step: number): void;
  closeStory(): void;
  $nextTick?: (cb: () => void) => void;
}

/** Appui plus long que ça : une pause, pas une page tournée. */
const HOLD_MS = 300;

/** Méthodes et état seulement (étalés dans `bilan()` : un accesseur y serait figé). */
export function storySlice() {
  return {
    /** Pages de l'histoire ouverte ; vide : fermée. */
    story: [] as StorySlide[],
    storyIndex: 0,
    storyPaused: false,
    _storyFrom: null as HTMLElement | null,
    _heldAt: 0,

    openStory(this: StoryHost): void {
      if (!this.recap || this.recap.empty) return;
      this._storyFrom = document.activeElement as HTMLElement | null;
      this.storyIndex = 0;
      this.storyPaused = false;
      this.story = recapStory(this.recap, (id) => this.name(id));
      hapticLight();
      if (this.recap.period.kind === 'year') markYearStorySeen(this.recap.period.key);
      this.$nextTick?.(() => document.getElementById('histoire')?.focus({ preventScroll: true }));
    },
    closeStory(this: StoryHost): void {
      if (!this.story.length) return;
      this.story = [];
      this._storyFrom?.focus?.({ preventScroll: true });
      this._storyFrom = null;
    },

    /** Page affichée, en liste d'un élément : la changer rejoue l'apparition. */
    storySlides(this: StoryHost): StorySlide[] {
      const slide = this.story[this.storyIndex];
      return slide ? [slide] : [];
    },
    storyClass(this: StoryHost): string {
      const tone = this.story[this.storyIndex]?.tone ?? 'coral';
      return `k-recap-${tone}${this.storyPaused ? ' is-paused' : ''}`;
    },
    storyPosition(this: StoryHost): string {
      return `Page ${this.storyIndex + 1} sur ${this.story.length}`;
    },
    storyPauseLabel(this: StoryHost): string {
      return this.storyPaused ? 'Reprendre' : 'Mettre en pause';
    },
    storyBarClass(this: StoryHost, i: number): string {
      return i < this.storyIndex ? 'is-done' : i === this.storyIndex ? 'is-on' : '';
    },
    storyBarHeight(b: { pct: number }): string {
      return `height: ${Math.max(4, b.pct)}%`;
    },

    storyGo(this: StoryHost, step: number): void {
      const next = this.storyIndex + step;
      if (next < 0 || next >= this.story.length) return;
      this.storyIndex = next;
      this.storyPaused = false;
    },
    storyKey(this: StoryHost, e: KeyboardEvent): void {
      if (!this.story.length) return;
      if (e.key === 'ArrowRight') this.storyGo(1);
      else if (e.key === 'ArrowLeft') this.storyGo(-1);
      else if (e.key === 'Escape') this.closeStory();
    },
    /** Doigt posé : pause ; relevé vite : page suivante ou précédente. */
    storyDown(this: StoryHost): void {
      this._heldAt = Date.now();
      this.storyPaused = true;
    },
    storyUp(this: StoryHost): void {
      this.storyPaused = false;
    },
    storyTap(this: StoryHost, step: number): void {
      const held = this._heldAt > 0 && Date.now() - this._heldAt > HOLD_MS;
      this._heldAt = 0;
      if (!held) this.storyGo(step);
    },
    toggleStoryPause(this: StoryHost): void {
      this.storyPaused = !this.storyPaused;
    },
    replayStory(this: StoryHost): void {
      this.storyIndex = 0;
      this.storyPaused = false;
    },
  };
}
