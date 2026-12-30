/**
 * Mouvement montré : le mannequin 3D, qu'on tourne du doigt, ou le schéma quand la 3D est
 * impossible. Le même dans la fiche d'un exercice (exercise-guide.ts), la fiche d'un geste de
 * mobilité et la routine guidée (pages/mobility.html), et pour placer le mètre ruban
 * (pages/mensurations.html) :
 * `<div x-data="figureBox" x-effect="present(…)">`, gabarit pages/shared/figure-box.html.
 */
import { loadIllustration } from '../lib/exercise-illustrations';
import type { Figure } from '../lib/mannequin/mannequin';

export interface Shown {
  /** Exercice du catalogue, geste de mobilité ou mètre ruban (`tape-…`). */
  id: string;
  name: string;
  /** Schéma de secours (lib/exercise-illustrations.ts), s'il y en a un. */
  drawing?: string | undefined;
  /** L'autre côté du corps. */
  mirror?: boolean;
  /** Mètre ruban : `name` dit tout, et aucun muscle n'est en couleur. */
  tape?: boolean;
  /** Routine guidée : en pause avec elle, position prise et gardée. */
  paused?: boolean;
  held?: boolean;
}

export function figureBox() {
  /** Hors de l'état de la page : enveloppée par Alpine, la carte 3D refuserait de dessiner. */
  let figure: Figure | null = null;
  let shown: Shown | null = null;
  /** Mouvement et côté demandés ; `turn` : combien de fois ils ont changé. */
  let key = '';
  let turn = 0;
  /** La routine mène la figure ; sur une fiche, ce sont ses boutons. */
  const follow = () => {
    if (shown?.paused !== undefined) figure?.follow(shown.paused, shown.held === true);
  };
  return {
    svg: '',
    hasDrawing: false,
    /** Le mannequin est affiché ; sinon le schéma, quand la 3D est impossible. */
    is3d: false,
    playing: false,
    tape: false,
    drawingLabel: '',

    /**
     * Ce qu'il faut montrer (null : rien). Appelée par x-effect, et souvent : ne lit aucun état
     * affiché, sinon elle se relancerait, et ne refait la figure que si le mouvement change.
     */
    async present(next: Shown | null): Promise<void> {
      shown = next;
      const wanted = next ? `${next.id}${next.mirror ? ' miroir' : ''}` : '';
      if (wanted && wanted === key) return follow();
      this._close();
      this.hasDrawing = next !== null;
      if (!next) return;
      key = wanted;
      this.tape = next.tape === true;
      this.drawingLabel = next.tape ? next.name : `Mouvement : ${next.name}`;
      // Un mouvement changé entre-temps : la réponse tardive est ignorée.
      const mine = turn;
      const current = () => mine === turn;
      const drawing = async () => {
        this.is3d = false;
        this.drawingLabel = `Schéma : ${next.name}`;
        const svg = next.drawing ? await loadIllustration(next.drawing).catch(() => '') : '';
        if (!current()) return;
        this.svg = svg;
        this.hasDrawing = svg !== '';
      };
      try {
        const mannequin = await import('../lib/mannequin/mannequin');
        const library = await mannequin.loadFigures();
        if (!current()) return;
        const { figure: canvas } = (this as unknown as { $refs: Record<string, HTMLElement> })
          .$refs;
        figure = new mannequin.Figure(
          canvas as HTMLCanvasElement,
          library,
          next.id,
          () => void drawing(),
          next.mirror,
        );
        follow();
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
      key = '';
      turn++;
      this.svg = '';
      this.is3d = false;
    },
    /** Fiche refermée (Alpine). */
    destroy(): void {
      this._close();
    },
  };
}
