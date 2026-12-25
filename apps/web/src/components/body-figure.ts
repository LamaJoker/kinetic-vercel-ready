/**
 * Corps vu de face et de dos, chaque muscle à sa couleur : accueil, Séances, Progression, bilan.
 * Le mannequin 3D (lib/mannequin/map.ts), chargé et dessiné seulement quand il approche de l'écran ;
 * la silhouette à plat quand la 3D est impossible (carte 3D refusée, fichiers absents hors ligne).
 *
 *   <div x-effect="paint($el)"></div>   où paint(el) appelle showBody(el, …)
 */
import { STORAGE_KEYS, plannedRegions, type MuscleRegion } from '@kinetic/core';
import { renderSvgMarkup } from '../lib/svg-directive';
import { muscleMapSvg, regionFromClass, type BodyView } from './muscle-map-svg';
import './visual-views.css';

const engine = () => import('../lib/mannequin/mannequin');
const figures = new WeakMap<Element, BodyFigure>();

class BodyFigure {
  private view!: BodyView;
  /** Image 3D ; null : la silhouette à plat. */
  private canvas: HTMLCanvasElement | null = document.createElement('canvas');
  private near = false;
  private request = 0;

  constructor(private box: HTMLElement) {
    const canvas = this.canvas!;
    canvas.className = 'k-mm-3d';
    canvas.setAttribute('role', 'img');
    box.replaceChildren(canvas);
    const gone = new AbortController();
    const { signal } = gone;
    /** Page ou onglet quitté : plus rien à dessiner. */
    const paint = () => (box.isConnected ? this.paint() : gone.abort());
    const watcher = new IntersectionObserver(
      (entries) => {
        this.near ||= entries.some((e) => e.isIntersecting);
        paint();
      },
      { rootMargin: '400px' },
    );
    const size = new ResizeObserver(paint);
    watcher.observe(box);
    size.observe(box);
    signal.addEventListener('abort', () => {
      watcher.disconnect();
      size.disconnect();
    });
    window.addEventListener(STORAGE_KEYS.EVENT_THEME_CHANGED, paint, { signal });
    // Retour d'arrière-plan : le téléphone a pu effacer l'image.
    document.addEventListener('visibilitychange', paint, { signal });
  }

  /** Décrite tout de suite, avant même d'être dessinée. */
  show(view: BodyView): void {
    this.view = view;
    this.canvas?.setAttribute('aria-label', view.label);
    this.paint();
  }

  /** Une image au plus à la fois, une fois la page en place. */
  private paint(): void {
    cancelAnimationFrame(this.request);
    if (!this.canvas) this.flat();
    else if (this.near) this.request = requestAnimationFrame(() => void this.draw(this.canvas!));
  }

  private async draw(canvas: HTMLCanvasElement): Promise<void> {
    try {
      await (await engine()).drawMap(canvas, this.view);
      canvas.classList.add('k-mm-in');
    } catch {
      this.canvas = null;
      this.flat();
    }
  }

  private flat(): void {
    const svg = renderSvgMarkup(muscleMapSvg(this.view));
    if (svg) this.box.replaceChildren(svg as unknown as Node);
  }

  async zone({ clientX, clientY, target }: MouseEvent): Promise<MuscleRegion | null> {
    if (!this.canvas) return regionFromClass((target as Element).getAttribute('class'));
    return (await engine()).zoneAt(this.canvas, clientX, clientY);
  }
}

/** Montre `view` dans `box` ; rappelée à chaque changement, elle garde la même image. */
export function showBody(box: HTMLElement, view: BodyView): void {
  let figure = figures.get(box);
  if (!figure) figures.set(box, (figure = new BodyFigure(box)));
  figure.show(view);
}

/** Ce qu'une séance prévue va travailler : en corail surtout, en jaune le reste. */
export function showSession(
  box: HTMLElement,
  lines: ReadonlyArray<{ exerciseId: string; sets: number }>,
  exercises: ReadonlyArray<{ id: string; muscles: readonly string[] }>,
): void {
  const muscles = new Map(exercises.map((e) => [e.id, e.muscles]));
  const regions = plannedRegions(lines, (id) => muscles.get(id) ?? []);
  const named = (main: boolean) =>
    regions.flatMap((r) => (r.main === main ? [r.label.toLowerCase()] : [])).join(', ');
  showBody(box, {
    tones: Object.fromEntries(regions.map((r) => [r.key, r.main ? 4 : 3])),
    label: `Muscles de la séance : ${named(true)}${named(false) && ` ; aussi ${named(false)}`}`,
  });
}

/** Zone touchée (`@click` sur la boîte) ; null : à côté. */
export async function touchedZone(e: MouseEvent): Promise<MuscleRegion | null> {
  return (await figures.get(e.currentTarget as Element)?.zone(e)) ?? null;
}
