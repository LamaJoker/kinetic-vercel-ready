/**
 * Fiche d'un exercice : schéma animé, étapes, erreurs, conseils. La même partout où l'on
 * choisit ou fait un exercice (gabarit pages/shared/exercise-guide.html) :
 * `<div x-data="exerciseGuide" x-effect="show(id)">`.
 */
import { cuesFor, loadExerciseCues, type ExerciseCues } from '../lib/exercise-cues';
import { illustrationName } from '../lib/exercise-drawings';
import { loadIllustration } from '../lib/exercise-illustrations';

export function exerciseGuide() {
  return {
    cues: null as ExerciseCues | null,
    svg: '',
    hasDrawing: false,
    drawingLabel: '',
    failed: false,
    _id: '',

    /** Appelée par x-effect : ne lit aucun état affiché, sinon elle se relancerait. */
    show(id: string, name = ''): void {
      this.drawingLabel = `Schéma : ${name}`;
      void this.load(id);
    },
    async load(id: string): Promise<void> {
      this._id = id;
      this.cues = null;
      this.svg = '';
      this.failed = false;
      const name = illustrationName(id);
      this.hasDrawing = name !== null;
      // Un exercice changé entre-temps : la réponse tardive est ignorée.
      const current = () => this._id === id;
      await Promise.all([
        name &&
          loadIllustration(name).then(
            (svg) => {
              if (current()) this.svg = svg;
            },
            () => {
              if (current()) this.hasDrawing = false;
            },
          ),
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
  };
}
