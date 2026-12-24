/**
 * Fiche d'un exercice : mouvement en 3D (ou schéma), étapes, erreurs, conseils. La même partout où
 * l'on choisit ou fait un exercice (gabarit pages/shared/exercise-guide.html) :
 * `<div x-data="exerciseGuide" x-effect="show(id)">`.
 */
import { cuesFor, loadExerciseCues, type ExerciseCues } from '../lib/exercise-cues';
import { illustrationName } from '../lib/exercise-drawings';
import { loadIllustration } from '../lib/exercise-illustrations';
import type { Figure } from '../lib/mannequin/player';

export function exerciseGuide() {
  /** Hors de l'état de la fiche : enveloppée par Alpine, la carte 3D refuserait de dessiner. */
  let figure: Figure | null = null;
  return {
    cues: null as ExerciseCues | null,
    svg: '',
    hasDrawing: false,
    /** Le mannequin est affiché ; sinon le schéma, quand la 3D est impossible. */
    is3d: false,
    playing: false,
    drawingLabel: '',
    failed: false,
    _id: '',

    /** Appelée par x-effect : ne lit aucun état affiché, sinon elle se relancerait. */
    show(id: string, name = ''): void {
      this.drawingLabel = `Mouvement : ${name}`;
      void this.load(id);
    },
    async load(id: string): Promise<void> {
      this._close();
      this._id = id;
      this.cues = null;
      this.failed = false;
      const name = illustrationName(id);
      this.hasDrawing = name !== null;
      // Un exercice changé entre-temps : la réponse tardive est ignorée.
      const current = () => this._id === id;
      await Promise.all([
        name && this._draw(id, name),
        loadExerciseCues().then(
          (file) => {
            if (current()) this.cues = cuesFor(file, id);
          },
          () => {
            if (current()) this.failed = true;
          },
        ),
      ]);
    },
    async _draw(id: string, name: string): Promise<void> {
      const current = () => this._id === id;
      const drawing = async () => {
        this.is3d = false;
        this.drawingLabel = this.drawingLabel.replace('Mouvement', 'Schéma');
        try {
          const svg = await loadIllustration(name);
          if (current()) this.svg = svg;
        } catch {
          if (current()) this.hasDrawing = false;
        }
      };
      try {
        const player = await import('../lib/mannequin/player');
        const library = await player.loadFigures();
        if (!current()) return;
        const { figure: canvas } = (this as unknown as { $refs: Record<string, HTMLElement> })
          .$refs;
        figure = new player.Figure(canvas as HTMLCanvasElement, library, id, () => void drawing());
        this.playing = figure.playing;
        this.is3d = true;
      } catch {
        if (current()) await drawing();
      }
    },
    togglePlay(): void {
      this.playing = figure!.toggle();
    },
    turn(): void {
      figure!.turn();
    },
    _close(): void {
      figure?.stop();
      figure = null;
      this._id = '';
      this.svg = '';
      this.is3d = false;
    },
    /** Fiche refermée (Alpine). */
    destroy(): void {
      this._close();
    },
  };
}
