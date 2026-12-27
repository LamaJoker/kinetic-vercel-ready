/**
 * Petite image d'un exercice ou d'un geste de mobilité, en 3D (lib/mannequin/still.ts) :
 * `<span class="k-thumb" x-thumb="ex.id" aria-hidden="true">`. Dessinée une fois, quand elle
 * approche de l'écran, et une à la fois : la liste défile sans à-coup. 3D impossible : la case
 * montre l'icône qu'elle contient, ou disparaît si elle n'en a pas.
 */
import { STORAGE_KEYS, bothSidesId } from '@kinetic/core';
import { getDeps } from '../deps';
// Couleurs du mannequin.
import '../lib/exercise-illustrations.css';

/** Cases de la page, et l'exercice que chacune montre. */
const boxes = new Map<HTMLElement, string>();
/** Muscles d'exercices que l'appareil n'a pas encore (séance reçue par un lien). */
const received = new Map<string, readonly string[]>();
/** Cases à l'écran qui attendent leur image. */
const waiting = new Set<HTMLElement>();
let drawing = false;

const watcher = new IntersectionObserver(
  (entries) => {
    for (const { target, isIntersecting } of entries)
      if (isIntersecting) waiting.add(target as HTMLElement);
      else waiting.delete(target as HTMLElement);
    void drawAll();
  },
  { rootMargin: '200px' },
);

/** Thème changé, ou retour d'arrière-plan (le téléphone a pu effacer les images) : à redessiner. */
function refresh(): void {
  for (const box of boxes.keys()) {
    box.classList.remove('hidden');
    watcher.observe(box);
  }
}
window.addEventListener(STORAGE_KEYS.EVENT_THEME_CHANGED, refresh);
document.addEventListener('visibilitychange', refresh);

/** Une case par image de l'écran, dans l'ordre d'arrivée ; celles qui en sont sorties attendent. */
async function drawAll(): Promise<void> {
  if (drawing) return;
  drawing = true;
  for (const box of waiting) {
    // Page qui lit encore ses données (.k-wait) : elles passent avant les images.
    do await new Promise(requestAnimationFrame);
    while (document.querySelector('.k-wait'));
    if (waiting.delete(box)) await draw(box);
  }
  drawing = false;
}

async function draw(box: HTMLElement): Promise<void> {
  // Masquée entre-temps : dessinée à son retour à l'écran.
  if (!box.clientWidth) return;
  watcher.unobserve(box);
  let canvas = box.querySelector('canvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 h-full w-full opacity-0 transition-opacity duration-300';
    box.append(canvas);
  }
  let drawn = false;
  try {
    const { drawStill } = await import('../lib/mannequin/mannequin');
    drawn = await drawStill(canvas, boxes.get(box) ?? '', musclesOf);
  } catch {
    /* 3D impossible */
  }
  canvas.classList.toggle('opacity-0', !drawn);
  const icon = box.querySelector('svg');
  (icon ?? box).classList.toggle('hidden', icon ? drawn : !drawn);
}

/** Muscles d'un exercice créé par l'utilisateur, qui n'a pas de mouvement. */
async function musclesOf(id: string): Promise<readonly string[] | undefined> {
  const given = received.get(id);
  if (given) return given;
  const [{ storage }, { loadCustomExercises }] = await Promise.all([
    getDeps(),
    import('../lib/training/storage'),
  ]);
  return (await loadCustomExercises(storage)).find((e) => e.id === id)?.muscles;
}

/** Montre l'exercice `id` dans la case ; rappelée quand elle en change. */
export function showThumb(box: HTMLElement, id: string, muscles?: readonly string[]): void {
  const shown = bothSidesId(id);
  if (muscles) received.set(shown, muscles);
  if (boxes.get(box) === shown) return;
  boxes.set(box, shown);
  watcher.observe(box);
}

/** Case retirée de la page. */
export function dropThumb(box: HTMLElement): void {
  boxes.delete(box);
  waiting.delete(box);
  watcher.unobserve(box);
}
