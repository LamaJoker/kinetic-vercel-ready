/**
 * Corps de la carte des muscles (accueil, Progression, bilan) : la 3D chargée et dessinée seulement
 * quand elle approche de l'écran, une image par changement, la silhouette à plat sans 3D.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BodyView } from '../../apps/web/src/components/muscle-map-svg';

/** Dessin 3D factice ; `blocked` : téléphone sans 3D. */
const three = vi.hoisted(() => ({
  blocked: false,
  drawn: [] as BodyView[],
  touched: [] as [number, number][],
}));
vi.mock('../../apps/web/src/lib/mannequin/mannequin', () => ({
  drawMap: async (_canvas: unknown, view: BodyView) => {
    if (three.blocked) throw new Error('sans 3D');
    three.drawn.push(view);
  },
  zoneAt: async (_canvas: unknown, x: number, y: number) => {
    three.touched.push([x, y]);
    return 'quads';
  },
}));
vi.mock('../../apps/web/src/lib/svg-directive', () => ({
  renderSvgMarkup: (svg: string) => ({ svg }),
}));

/** Boîte de la page ; `children` : ce qu'elle montre. */
class Box extends EventTarget {
  isConnected = true;
  children: { svg?: string; className?: string; label?: string }[] = [];
  replaceChildren = (...nodes: Box['children']) => void (this.children = nodes);
}
class FakeCanvas {
  className = '';
  label = '';
  classList = { add: (name: string) => void (this.className += ` ${name}`) };
  setAttribute = (name: string, value: string) => {
    if (name === 'aria-label') this.label = value;
  };
}

let frame: (() => void) | null;
let near: (yes: boolean) => void;
let resize: () => void;
let watching: number;
/** L'image demandée est dessinée. */
async function display() {
  frame?.();
  frame = null;
  await vi.dynamicImportSettled();
}

beforeEach(() => {
  vi.resetModules();
  Object.assign(three, { blocked: false, drawn: [], touched: [] });
  [frame, watching] = [null, 0];
  const observer = (start: (run: (entries: { isIntersecting: boolean }[]) => void) => void) =>
    class {
      constructor(run: (entries: { isIntersecting: boolean }[]) => void) {
        start(run);
      }
      observe = () => void watching++;
      disconnect = () => void watching--;
    };
  vi.stubGlobal(
    'IntersectionObserver',
    observer((run) => (near = (isIntersecting) => run([{ isIntersecting }]))),
  );
  vi.stubGlobal(
    'ResizeObserver',
    observer((run) => (resize = () => run([]))),
  );
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), { createElement: () => new FakeCanvas() }),
  );
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
    frame = run;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => (frame = null));
});

const view = (label: string, more: Partial<BodyView> = {}): BodyView => ({
  tones: { chest: 3 },
  label,
  ...more,
});
async function open() {
  const { showBody, touchedZone } = await import('../../apps/web/src/components/body-figure');
  const box = new Box();
  const show = (v: BodyView) => showBody(box as unknown as HTMLElement, v);
  const touch = (className = '') =>
    touchedZone({
      ...{ clientX: 12, clientY: 34, currentTarget: box },
      target: { getAttribute: () => className },
    } as unknown as MouseEvent);
  const labels = () => three.drawn.map((v) => v.label);
  return { box, show, touch, labels };
}

describe('corps coloré', () => {
  it('loin de l’écran : place gardée, rien de chargé ni de dessiné ; il approche : une image', async () => {
    const { box, show, labels } = await open();
    show(view('a'));
    near(false);
    expect(frame).toBeNull();
    expect(box.children).toHaveLength(1);
    // Pas encore dessinée, déjà décrite aux lecteurs d'écran.
    expect(box.children[0]).toMatchObject({ className: 'k-mm-3d', label: 'a' });
    near(true);
    await display();
    expect(labels()).toEqual(['a']);
    expect(box.children[0]).toMatchObject({ className: 'k-mm-3d k-mm-in', label: 'a' });
    // Encore dessiné une fois passé : il est déjà prêt.
    near(false);
    show(view('b'));
    await display();
    expect(labels()).toEqual(['a', 'b']);
    expect(box.children).toHaveLength(1);
  });

  it('plusieurs changements d’un coup : une seule image, la dernière', async () => {
    const { show, labels } = await open();
    show(view('a'));
    near(true);
    show(view('b'));
    show(view('c'));
    await display();
    await display();
    expect(labels()).toEqual(['c']);
  });

  it('redessiné si la taille ou le thème change, et au retour d’arrière-plan', async () => {
    const { show, labels } = await open();
    show(view('a'));
    near(true);
    await display();
    for (const change of [
      () => resize(),
      () => window.dispatchEvent(new Event('kinetic:theme-changed')),
      () => document.dispatchEvent(new Event('visibilitychange')),
    ]) {
      const before = labels().length;
      change();
      await display();
      expect(labels()).toHaveLength(before + 1);
    }
  });

  it('page quittée : plus rien n’est dessiné ni écouté', async () => {
    const { box, show } = await open();
    show(view('a'));
    near(true);
    await display();
    expect(watching).toBe(2);
    box.isConnected = false;
    window.dispatchEvent(new Event('kinetic:theme-changed'));
    expect(watching).toBe(0);
    box.isConnected = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await display();
    expect(three.drawn).toHaveLength(1);
  });

  it('sans 3D : la silhouette à plat, tenue à jour, et ses zones se touchent', async () => {
    three.blocked = true;
    const { box, show, touch } = await open();
    show(view('a'));
    near(true);
    await display();
    expect(box.children).toHaveLength(1);
    expect(box.children[0]!.svg).toContain('k-mm-l3 mm-r-chest');
    show(view('b', { tones: { chest: 1 }, selected: 'chest' }));
    expect(box.children[0]!.svg).toContain('k-mm-l1 mm-r-chest k-mm-on');
    expect(await touch('k-mm k-mm-l1 mm-r-chest')).toBe('chest');
    expect(await touch('k-mm-base')).toBeNull();
    expect(three.touched).toEqual([]);
  });

  it('toucher le mannequin : la zone sous le doigt ; ailleurs sur la page : rien', async () => {
    const { show, touch } = await open();
    expect(await touch()).toBeNull();
    show(view('a'));
    expect(await touch()).toBe('quads');
    expect(three.touched).toEqual([[12, 34]]);
  });
});
