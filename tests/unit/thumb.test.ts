/**
 * Petites images d'exercice (x-thumb) : dessinées quand elles approchent de l'écran, une par image
 * de l'écran ; exercice changé, thème, retour d'arrière-plan, case retirée, téléphone sans 3D.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Exercise } from '../../apps/web/src/lib/training/types';

/** Dessin 3D factice ; `blocked` : téléphone sans 3D ; `ready` : dessins retenus jusque-là. */
const three = vi.hoisted(() => ({
  blocked: false,
  drawn: [] as string[],
  ready: Promise.resolve(),
}));
const own = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock('../../apps/web/src/lib/mannequin/mannequin', () => ({
  drawStill: async (
    canvas: Box,
    id: string,
    musclesOf: (id: string) => Promise<string[] | undefined>,
  ) => {
    await three.ready;
    if (three.blocked) throw new Error('sans 3D');
    const muscles = id.startsWith('custom:') ? await musclesOf(id) : [];
    if (!muscles || !canvas.parent?.clientWidth) return false;
    three.drawn.push([id, ...muscles].join(' '));
    return true;
  },
}));
vi.mock('../../apps/web/src/deps', () => ({ getDeps: async () => ({ storage: {} }) }));
vi.mock('../../apps/web/src/lib/training/storage', () => ({
  loadCustomExercises: async () => own.list,
}));

/** Élément de la page : ses classes, sa taille, et ce qu'il contient. */
class Box {
  classes = new Set<string>();
  clientWidth = 48;
  canvas: Box | null = null;
  parent: Box | null = null;
  constructor(private icon: Box | null = null) {}
  set className(names: string) {
    this.classes = new Set(names.split(' '));
  }
  classList = {
    toggle: (name: string, on: boolean) => void (on ? this.classes.add(name) : this.off(name)),
    remove: (name: string) => this.off(name),
  };
  querySelector = (tag: string) => (tag === 'canvas' ? this.canvas : this.icon);
  append = (canvas: Box) => {
    this.canvas = canvas;
    canvas.parent = this;
  };
  private off = (name: string) => void this.classes.delete(name);
  /** L'image se voit. */
  get shown() {
    return this.canvas !== null && !this.canvas.classes.has('opacity-0');
  }
}

let frame: (() => void) | null;
/** Page qui lit encore ses données (classe k-wait). */
let reading: Box | null;
let watched: Set<Box>;
/** Ces cases entrent à l'écran (ou en sortent), si elles sont surveillées et pas effacées. */
let seen: (boxes: Box[], isIntersecting?: boolean) => void;
/** Une image de l'écran passe. */
async function display() {
  frame?.();
  frame = null;
  await vi.dynamicImportSettled();
}

beforeEach(() => {
  vi.resetModules();
  Object.assign(three, { blocked: false, drawn: [], ready: Promise.resolve() });
  own.list = [];
  [frame, watched, reading] = [null, new Set(), null];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(run: (entries: { target: Box; isIntersecting: boolean }[]) => void) {
        seen = (boxes, isIntersecting = true) =>
          run(
            boxes
              .filter((b) => watched.has(b) && !b.classes.has('hidden'))
              .map((target) => ({ target, isIntersecting })),
          );
      }
      observe = (box: Box) => void watched.add(box);
      unobserve = (box: Box) => void watched.delete(box);
    },
  );
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      createElement: () => new Box(),
      querySelector: (what: string) => (what === '.k-wait' ? reading : null),
    }),
  );
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
    frame = run;
    return 1;
  });
});

async function open() {
  const { showThumb, dropThumb } = await import('../../apps/web/src/components/thumb');
  const show = (id: string, box = new Box()) => {
    showThumb(box as unknown as HTMLElement, id);
    return box;
  };
  return { show, drop: (box: Box) => dropThumb(box as unknown as HTMLElement) };
}

describe('petites images d’exercice', () => {
  it('rien loin de l’écran ; puis une par image de l’écran, dans l’ordre', async () => {
    const { show } = await open();
    const [a, b, c] = [show('sq'), show('bp'), show('dl')];
    await display();
    expect(three.drawn).toEqual([]);
    seen([a, b, c]);
    await display();
    expect(three.drawn).toEqual(['sq']);
    expect([a.shown, b.shown]).toEqual([true, false]);
    await display();
    await display();
    await display();
    expect(three.drawn).toEqual(['sq', 'bp', 'dl']);
    // Dessinées : plus rien à surveiller.
    expect(watched.size).toBe(0);
  });

  it('invisible jusqu’à son dessin', async () => {
    const { show } = await open();
    let arrive = () => undefined as void;
    three.ready = new Promise((done) => (arrive = done));
    const box = show('sq');
    seen([box]);
    await display();
    expect(box.canvas).not.toBeNull();
    expect(box.shown).toBe(false);
    arrive();
    await vi.waitFor(() => expect(box.shown).toBe(true));
  });

  it('page qui lit encore ses données : elles passent avant les images', async () => {
    const { show } = await open();
    const box = show('sq');
    reading = new Box();
    seen([box]);
    await display();
    await display();
    expect(three.drawn).toEqual([]);
    reading = null;
    await display();
    expect(three.drawn).toEqual(['sq']);
  });

  it('défilement rapide : une case déjà sortie de l’écran attend son retour', async () => {
    const { show } = await open();
    const [a, b, c] = [show('sq'), show('bp'), show('dl')];
    seen([a, b, c]);
    seen([a, b], false);
    await display();
    await display();
    await display();
    expect(three.drawn).toEqual(['dl']);
    seen([b]);
    await display();
    expect(three.drawn).toEqual(['dl', 'bp']);
  });

  it('case masquée à son tour (panneau refermé) : dessinée quand il se rouvre', async () => {
    const { show } = await open();
    const box = show('sq');
    seen([box]);
    box.clientWidth = 0;
    await display();
    seen([box], false);
    box.clientWidth = 48;
    seen([box]);
    await display();
    expect(three.drawn).toEqual(['sq']);
    expect(box.classes.has('hidden')).toBe(false);
  });

  it('exercice changé : la même case, redessinée ; le même exercice : rien', async () => {
    const { show } = await open();
    const box = show('sq');
    seen([box]);
    await display();
    const { canvas } = box;
    show('sq', box);
    expect(watched.size).toBe(0);
    show('bp', box);
    seen([box]);
    await display();
    expect(three.drawn).toEqual(['sq', 'bp']);
    expect(box.canvas).toBe(canvas);
  });

  it('« un côté à la fois » : l’image du geste d’origine', async () => {
    const { show } = await open();
    seen([show('curl__uni')]);
    await display();
    expect(three.drawn).toEqual(['curl']);
  });

  it('exercice perso : ses muscles ; inconnu : pas de case vide', async () => {
    own.list = [{ id: 'custom:a', muscles: ['chest', 'triceps'] } as unknown as Exercise];
    const { show } = await open();
    const [mine, gone] = [show('custom:a'), show('custom:b')];
    seen([mine, gone]);
    await display();
    await display();
    expect(three.drawn).toEqual(['custom:a chest triceps']);
    expect([mine, gone].map((b) => b.classes.has('hidden'))).toEqual([false, true]);
  });

  it('sans 3D : le bouton garde son icône, une simple image s’efface ; nouvel essai au retour', async () => {
    three.blocked = true;
    const { show } = await open();
    const icon = new Box();
    const [button, image] = [show('sq', new Box(icon)), show('bp')];
    seen([button, image]);
    await display();
    await display();
    expect(icon.classes.has('hidden')).toBe(false);
    expect([button, image].map((b) => b.classes.has('hidden'))).toEqual([false, true]);
    three.blocked = false;
    document.dispatchEvent(new Event('visibilitychange'));
    seen([button, image]);
    await display();
    await display();
    expect(three.drawn).toEqual(['sq', 'bp']);
    expect(icon.classes.has('hidden')).toBe(true);
    expect([button, image].map((b) => b.classes.has('hidden'))).toEqual([false, false]);
  });

  it('thème changé ou retour d’arrière-plan : redessinées, sans clignoter', async () => {
    const { show } = await open();
    const box = show('sq');
    seen([box]);
    await display();
    for (const change of [
      () => window.dispatchEvent(new Event('kinetic:theme-changed')),
      () => document.dispatchEvent(new Event('visibilitychange')),
    ]) {
      const before = three.drawn.length;
      change();
      seen([box]);
      expect(box.shown).toBe(true);
      await display();
      expect(three.drawn).toHaveLength(before + 1);
    }
  });

  it('case retirée de la page : ni dessinée, ni surveillée ensuite', async () => {
    const { show, drop } = await open();
    const [a, b] = [show('sq'), show('bp')];
    seen([a, b]);
    drop(a);
    await display();
    await display();
    expect(three.drawn).toEqual(['bp']);
    drop(b);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(watched.size).toBe(0);
  });
});
