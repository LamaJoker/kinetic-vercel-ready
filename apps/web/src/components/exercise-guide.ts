/**
 * Fiche d'un exercice : mouvement en 3D (figure-box.ts), étapes, erreurs, conseils. La même partout
 * où l'on choisit ou fait un exercice (gabarit pages/shared/exercise-guide.html) :
 * `<div x-data="exerciseGuide" x-effect="show(id)">`.
 */
import { bothSidesId } from '@kinetic/core';
import { cuesFor, loadExerciseCues, type ExerciseCues } from '../lib/exercise-cues';
import { illustrationName } from '../lib/exercise-drawings';
import { tensionTag, type TensionTag } from '../lib/tension-tag';
import { figureBox } from './figure-box';

export function exerciseGuide() {
  return {
    ...figureBox(),
    cues: null as ExerciseCues | null,
    failed: false,
    tension: { text: '', cls: '', state: '' } as TensionTag,
    _id: '',

    /** Appelée par x-effect : ne lit aucun état affiché, sinon elle se relancerait. */
    show(id: string, name = ''): void {
      void this.load(id, name);
    },
    async load(id: string, name = ''): Promise<void> {
      this._id = id;
      this.cues = null;
      this.failed = false;
      this.tension = tensionTag({ id, name });
      const drawing = illustrationName(id);
      // Un exercice changé entre-temps : la réponse tardive est ignorée.
      const current = () => this._id === id;
      await Promise.all([
        // « Un côté à la fois » : le même geste.
        this.present(drawing === null ? null : { id: bothSidesId(id), name, drawing }),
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
