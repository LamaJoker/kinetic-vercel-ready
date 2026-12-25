/**
 * Mouvement animé en 3D : le mannequin le fait en boucle, on le tourne du doigt. Chargé à la demande
 * (components/figure-box.ts), qui garde le schéma quand la 3D est impossible : carte 3D refusée,
 * fichiers absents hors ligne.
 */
import { prefersReducedMotion } from '../nav-motion';
import { readBody, type Body } from './body';
import bodyUrl from './body.bin?url';
import type { Piece } from './gear';
import { progress, unfold, type Entry, type Move } from './move';
import movesUrl from './moves.json?url';
import type { Vec } from './pose';
import { Stage, type Palette, type Scene } from './stage';

interface Library {
  body: Body;
  pieces: Piece[];
  moves: Record<string, Move>;
}

let body: Promise<Body> | null = null;
let library: Promise<Library> | null = null;
let stage: Stage | null = null;
/** Finesse de l'image (points par pixel) ; téléphone lent : moins de points, mais fluide. */
let sharpness = 2;
let slowFrames = 0;

async function file(url: string): Promise<Response> {
  const res = await fetch(url);
  // Page de repli du site (réécriture SPA) à la place d'un fichier disparu.
  if (!res.ok || /text\/html/i.test(res.headers.get('content-type') ?? ''))
    throw new Error(`3D indisponible : ${url}`);
  return res;
}

/** Le corps seul (carte des muscles, map.ts), lu une seule fois ; un échec permet un nouvel essai. */
export function loadBody(): Promise<Body> {
  body ??= file(bodyUrl)
    .then((r) => r.arrayBuffer())
    .then(readBody);
  body.catch(() => (body = null));
  return body;
}

/** Corps et mouvements, de même. */
export function loadFigures(): Promise<Library> {
  library ??= Promise.all([
    loadBody(),
    file(movesUrl).then(
      (r) => r.json() as Promise<{ pieces: Piece[]; moves: Record<string, Entry> }>,
    ),
  ]).then(([body, { pieces, moves }]) => ({ body, pieces, moves: unfold(moves) }));
  library.catch(() => (library = null));
  return library;
}

/** Une seule carte 3D pour toute l'app, refaite si le téléphone l'a reprise. */
export function sharedStage(body: Body): Stage {
  if (!stage || stage.lost) stage = new Stage(body);
  return stage;
}

/** Couleur du thème, en nombres de 0 à 255 (plusieurs à la suite pour --k-ill-3d). */
export const readColor = (el: Element, name: string): number[] =>
  getComputedStyle(el).getPropertyValue(name).trim().split(/\s+/).map(Number);
/** La même en lumière linéaire, celle des calculs du dessin. */
export const linear = (v: readonly number[]): Vec =>
  v.map((c) => (c / 255) ** 2.2) as unknown as Vec;
/** Mélange de deux couleurs : `part` de la seconde. */
export const mix = (a: Vec, b: Vec, part: number): Vec =>
  a.map((v, i) => v + (b[i]! - v) * part) as unknown as Vec;

/** Couleurs du thème (exercise-illustrations.css) : muscles secondaires, puis principaux. */
export function readPalette(el: Element): Palette {
  const c = readColor(el, '--k-ill-3d');
  const colors = [0, 3, 6, 9].map((i) => linear(c.slice(i, i + 3))) as Palette['colors'];
  const accent = linear(readColor(el, '--kinetic-neon'));
  return { colors, tones: [mix(colors[0], accent, 0.5), accent], shadow: c[12]! };
}

export class Figure {
  playing = !prefersReducedMotion();
  private move: Move;
  private stage: Stage | null = null;
  private scene!: Scene;
  private palette!: Palette;
  private time = 0;
  /** Angle montré, et celui vers lequel on tourne. */
  private yaw = 0;
  private aim = 0;
  private last = 0;
  /** Pose et vue inchangées depuis l'image précédente : seul le souffle bouge. */
  private still = false;
  private frames = 0;
  private request = 0;
  private seen = true;
  private gone = new AbortController();
  private watcher: IntersectionObserver;

  /** `fail` : la carte 3D a disparu et ne revient pas ; `mirror` : l'autre côté du corps. */
  constructor(
    private canvas: HTMLCanvasElement,
    private library: Library,
    id: string,
    private fail: () => void,
    private mirror = false,
  ) {
    this.move = library.moves[id]!;
    this.prepare();
    this.aim = this.scene.yaw;
    // Arrivée de trois quarts : on voit tout de suite que la figure a du volume.
    this.yaw = this.aim - (this.playing ? 45 : 0);
    // Mouvement réduit : pose d'arrivée, immobile (« Lancer » reste possible).
    const { keys, loop, speed } = this.scene.track;
    if (!this.playing && !loop) this.time = ((keys.length - 1) * speed[0]) / 10;

    const { signal } = this.gone;
    let x = 0;
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        x = e.clientX;
        canvas.setPointerCapture(e.pointerId);
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (!canvas.hasPointerCapture(e.pointerId)) return;
        this.yaw = this.aim = this.yaw - (e.clientX - x) * (mirror ? -0.6 : 0.6);
        x = e.clientX;
        this.wake();
      },
      { signal },
    );
    // Retour d'arrière-plan : le téléphone a pu effacer l'image, même d'une figure en pause.
    document.addEventListener('visibilitychange', () => this.wake(), { signal });
    this.watcher = new IntersectionObserver((entries) => {
      this.seen = entries.at(-1)!.isIntersecting;
      this.wake();
    });
    this.watcher.observe(canvas);
    this.paint();
    this.wake();
  }

  /** Pause ou reprise ; renvoie vrai si le mouvement tourne. */
  toggle(): boolean {
    this.playing = !this.playing;
    this.wake();
    return this.playing;
  }

  /**
   * Routine guidée : en pause avec elle. `held` : une position tenue est prise puis gardée, comme
   * on doit le faire, au lieu d'y revenir en boucle.
   */
  follow(paused: boolean, held: boolean): void {
    const { track } = this.scene;
    const [go, back] = track.speed;
    const stay = this.move.s?.[2];
    if (stay && held !== (track.speed[2] === Infinity)) {
      // Depuis la pose et le souffle où il en est : aucun saut.
      const time = (progress(track, this.time) * go) / 10;
      this.scene.breath += this.time - time;
      this.time = time;
      track.speed = [go, back, held ? Infinity : stay];
    }
    const playing = !paused && !prefersReducedMotion();
    if (playing === this.playing) return;
    this.playing = playing;
    this.wake();
  }

  /** Quart de tour : même chose que le doigt, au clavier ou d'un appui. */
  turn(): void {
    this.aim = Math.round(this.aim) + 90;
    this.wake();
  }

  stop(): void {
    cancelAnimationFrame(this.request);
    this.seen = false;
    this.gone.abort();
    this.watcher.disconnect();
    this.stage?.free(this.scene);
    this.stage = null;
  }

  private prepare(): void {
    const stage = sharedStage(this.library.body);
    if (this.stage === stage) return;
    this.stage = stage;
    this.scene = stage.scene(this.move, this.library.pieces);
  }

  /** Demande une image, si la fiche est à l'écran ; sans attendre, sauf si rien n'a bougé. */
  private wake(still = false): void {
    this.still = still;
    if (this.seen && !this.request) this.request = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    this.request = 0;
    // La batterie y gagne : une image sur deux sur un écran à 120 par seconde, et 20 par seconde
    // quand la pose est tenue (l'essentiel d'une routine d'étirements).
    if (now - this.last < (this.still ? 45 : 10)) return this.wake(this.still);
    // Retour d'arrière-plan : le mouvement reprend où il en était, sans saut.
    const dt = Math.min(now - this.last, 100) / 1000;
    this.last = now;
    if (!this.still) slowFrames = dt > 0.04 ? slowFrames + 1 : 0;
    if (slowFrames > 20) sharpness = 1;
    const place = () => progress(this.scene.track, this.time);
    const before = place();
    if (this.playing) this.time += dt;
    const left = this.aim - this.yaw;
    const still = !left && place() === before;
    this.yaw =
      Math.abs(left) < 0.1 || prefersReducedMotion()
        ? this.aim
        : this.yaw + left * (1 - Math.exp(-dt / 0.16));
    try {
      this.prepare();
      this.paint();
    } catch {
      this.stop();
      this.fail();
      return;
    }
    if (this.playing || this.yaw !== this.aim) this.wake(still);
  };

  private paint(): void {
    const { canvas } = this;
    const px = Math.round(canvas.clientWidth * Math.min(devicePixelRatio, sharpness));
    if (!px) return;
    if (canvas.width !== px) canvas.width = canvas.height = px;
    if (this.frames++ % 60 === 0) this.palette = readPalette(canvas);
    const { scene } = this;
    this.stage!.draw(scene, this.time, this.yaw, scene.pitch, px, this.palette);
    const pen = canvas.getContext('2d')!;
    pen.setTransform(this.mirror ? -1 : 1, 0, 0, 1, this.mirror ? px : 0, 0);
    pen.clearRect(0, 0, px, px);
    pen.drawImage(this.stage!.canvas, 0, 0, px, px, 0, 0, px, px);
  }
}
