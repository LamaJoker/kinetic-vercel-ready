/**
 * Lecteur 3D d'une fiche : une seule carte 3D, rien ne tourne pour rien (pause, hors écran,
 * mouvement réduit), rotation au doigt, reprise quand le téléphone retire la carte 3D. Puis les
 * images fixes : la petite image d'un exercice, et la carte des muscles, de face et de dos, avec
 * le muscle touché.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MUSCLE_OPTIONS, MUSCLE_REGIONS, regionWeights, type MuscleRegion } from '@kinetic/core';
import { MUSCLES } from '../../scripts/generate-mannequin.mjs';
import type { BodyView } from '../../apps/web/src/components/muscle-map-svg';
import type { Body, Mesh } from '../../apps/web/src/lib/mannequin/body';
import type { Figure as FigureType } from '../../apps/web/src/lib/mannequin/player';

const DIR = resolve(__dirname, '../../apps/web/src/lib/mannequin');
const served = {
  bin: readFileSync(resolve(DIR, 'body.bin')),
  json: readFileSync(resolve(DIR, 'moves.json')),
};

/** Carte 3D factice : tout répond, rien n'est dessiné. */
let cards: {
  lost: boolean;
  bound: unknown[];
  sent: [string, Float32Array | number[]][];
  colors: number[][];
}[];
let refused: boolean;
function fakeCard() {
  /** `bound` : images branchées ; `sent` : os et vue envoyés ; `colors` : couleurs. Dans l'ordre. */
  const card: (typeof cards)[number] = { lost: false, bound: [], sent: [], colors: [] };
  cards.push(card);
  return new Proxy(card, {
    get: (_, name) => {
      if (name === 'isContextLost') return () => card.lost;
      if (name === 'getAttribLocation') return () => 0;
      if (name === 'bindTexture') return (_target: number, t: unknown) => void card.bound.push(t);
      if (name === 'uniform4fv')
        return (_at: unknown, v: Float32Array) => void card.sent.push(['os', v.slice()]);
      if (name === 'uniformMatrix4fv')
        return (_at: unknown, _flip: boolean, v: number[]) => void card.sent.push(['vue', v]);
      if (name === 'uniform3fv')
        return (_at: unknown, v: ArrayLike<number>) => void card.colors.push(Array.from(v));
      if (/^[A-Z_0-9]+$/.test(String(name))) return 1;
      return () => ({});
    },
  });
}
class FakeCanvas extends EventTarget {
  width = 0;
  height = 0;
  clientWidth = 100;
  clientHeight = 100;
  held = false;
  copies = 0;
  /** Dernière image retournée (l'autre côté du corps). */
  flip = false;
  getContext(kind: string) {
    if (kind === 'webgl') return refused ? null : fakeCard();
    return {
      setTransform: (...m: number[]) => void (this.flip = m[0]! < 0),
      clearRect: () => undefined,
      drawImage: () => void this.copies++,
    };
  }
  setPointerCapture = () => void (this.held = true);
  hasPointerCapture = () => this.held;
  drag(from: number, to: number) {
    const at = (type: string, clientX: number) =>
      this.dispatchEvent(Object.assign(new Event(type), { clientX, pointerId: 1 }));
    at('pointerdown', from);
    at('pointermove', to);
    this.held = false;
    at('pointermove', to + 500); // doigt levé : ne tourne plus
  }
}

let pending: FrameRequestCallback | null;
let now: number;
/** Avance de `n` images, toutes les `ms` ; renvoie celles qui ont vraiment été demandées. */
function frames(n: number, ms = 16): number {
  let drawn = 0;
  for (; n > 0 && pending; n--) {
    const run = pending;
    pending = null;
    run((now += ms));
    drawn++;
  }
  return drawn;
}
let watch: (seen: boolean) => void;
let reduced: boolean;
let fetcher: ReturnType<typeof vi.fn>;

// Code préparé une fois, hors du temps accordé au premier test (machine chargée).
beforeAll(() => import('../../apps/web/src/lib/mannequin/player'), 30_000);
beforeEach(() => {
  vi.resetModules();
  [cards, refused, pending, now, reduced] = [[], false, null, 1000, false];
  const canvas = () => new FakeCanvas();
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), { createElement: canvas, documentElement: {} }),
  );
  vi.stubGlobal('window', { matchMedia: () => ({ matches: reduced }) });
  vi.stubGlobal('devicePixelRatio', 3);
  vi.stubGlobal('getComputedStyle', () => ({
    getPropertyValue: (name: string) =>
      name === '--k-ill-3d' ? ' 255 0 0 0 255 0 0 0 255 9 9 9 0.4' : '255 122 102',
  }));
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    pending = run;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => (pending = null));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(run: (e: { isIntersecting: boolean }[]) => void) {
        watch = (seen) => run([{ isIntersecting: !seen }, { isIntersecting: seen }]);
      }
      observe = () => undefined;
      disconnect = () => undefined;
    },
  );
  fetcher = vi.fn((url: string) =>
    Promise.resolve(new Response(new Uint8Array(url.includes('.bin') ? served.bin : served.json))),
  );
  vi.stubGlobal('fetch', fetcher);
});
afterEach(() => vi.unstubAllGlobals());

async function open(id = 'sq') {
  const player = await import('../../apps/web/src/lib/mannequin/player');
  const { Stage } = await import('../../apps/web/src/lib/mannequin/stage');
  const draw = vi.spyOn(Stage.prototype, 'draw').mockImplementation(() => undefined);
  const library = await player.loadFigures();
  const fail = vi.fn();
  const show = (canvas: FakeCanvas, name = id): FigureType =>
    new player.Figure(canvas as unknown as HTMLCanvasElement, library, name, fail);
  const canvas = new FakeCanvas();
  const figure = show(canvas);
  /** Dernière image demandée à la carte 3D. */
  const last = () => {
    const [scene, time, yaw, pitch, px, palette] = draw.mock.calls.at(-1)!;
    return { scene, time, yaw, pitch, px, palette };
  };
  return { player, figure, canvas, show, draw, last, fail };
}

describe('lecteur 3D', () => {
  it('fichiers lus une fois et une seule carte 3D pour toutes les fiches', async () => {
    const { player, show } = await open();
    show(new FakeCanvas(), 'bp');
    await player.loadFigures();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(cards).toHaveLength(1);
  });

  it('dessine en continu, net sans excès (2 points par pixel au plus), aux couleurs du thème', async () => {
    const { canvas, last } = await open();
    expect(frames(20)).toBe(20);
    expect(last().time).toBeGreaterThan(0.3);
    expect([canvas.width, canvas.height, last().px]).toEqual([200, 200, 200]);
    expect(canvas.copies).toBe(21);
    expect(last().palette.colors[0]).toEqual([1, 0, 0]);
    expect(last().palette.shadow).toBe(0.4);
  });

  it('téléphone lent : moins de points, pour toutes les fiches ; une pause ne compte pas', async () => {
    const { figure, show, last } = await open();
    for (let i = 0; i < 30; i++) {
      figure.toggle();
      now += 5000;
      frames(3);
    }
    expect(last().px).toBe(200);
    figure.playing = true;
    frames(20, 60);
    frames(5);
    expect(last().px).toBe(200);
    frames(25, 60);
    expect(last().px).toBe(100);
    show(new FakeCanvas(), 'bp');
    expect(last().px).toBe(100);
  });

  it('pause : la pose se fige et plus rien n’est calculé ; reprise au même endroit', async () => {
    const { figure, last } = await open();
    frames(90);
    expect(figure.toggle()).toBe(false);
    frames(2);
    const { time } = last();
    expect(frames(5)).toBe(0);
    now += 60_000; // une minute plus tard
    expect(figure.toggle()).toBe(true);
    frames(1);
    expect(last().time - time).toBeLessThanOrEqual(0.11);
    expect(frames(5)).toBe(5);
  });

  it('hors de l’écran : arrêt, puis reprise au retour', async () => {
    await open();
    frames(3);
    watch(false);
    frames(1);
    expect(frames(5)).toBe(0);
    watch(true);
    expect(frames(5)).toBe(5);
  });

  it('retour d’arrière-plan : une figure en pause est redessinée, une fois', async () => {
    const { figure } = await open();
    figure.toggle();
    frames(90);
    expect(frames(5)).toBe(0);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(frames(5)).toBe(1);
    figure.stop();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(frames(5)).toBe(0);
  });

  it('écran à 120 images par seconde : une sur deux, au même rythme', async () => {
    const { draw, last } = await open();
    frames(1);
    const [images, { time }] = [draw.mock.calls.length, last()];
    frames(120, 1000 / 120);
    expect(draw.mock.calls.length - images).toBe(60);
    expect(last().time - time).toBeCloseTo(1);
  });

  it('mouvement réduit : pose d’arrivée immobile ; on peut quand même lancer', async () => {
    reduced = true;
    const { figure, last } = await open();
    expect(figure.playing).toBe(false);
    frames(3);
    expect(frames(5)).toBe(0);
    const { keys, speed } = last().scene.track;
    expect(last().time).toBeCloseTo(((keys.length - 1) * speed[0]) / 10);
    expect(last().yaw).toBe(last().scene.yaw);
    figure.turn();
    frames(1);
    expect(last().yaw).toBe(last().scene.yaw + 90); // sans glissement
    expect(figure.toggle()).toBe(true);
    expect(frames(5)).toBe(5);
  });

  it('routine guidée : une position tenue est prise depuis la pose en cours, puis gardée', async () => {
    const { progress } = await import('../../apps/web/src/lib/mannequin/move');
    const { figure, last, draw } = await open('st-couch');
    const at = () => progress(last().scene.track, last().time);
    const breath = () => last().time + last().scene.breath;
    figure.follow(false, false); // « Prépare-toi » : il montre comment y entrer
    frames(300); // en plein retour
    const before = at();
    const breathed = breath();
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThan(1);
    figure.follow(false, true);
    frames(2);
    expect(at() - before).toBeGreaterThanOrEqual(0); // aucun saut, il y retourne
    expect(at() - before).toBeLessThan(0.05);
    expect(breath() - breathed).toBeCloseTo(0.032);
    frames(150);
    expect(at()).toBe(1);
    const images = draw.mock.calls.length;
    frames(1500);
    expect(at()).toBe(1); // 24 secondes plus tard, il tient, et respire
    // Pose tenue : une image sur trois suffit au souffle (batterie)…
    expect(draw.mock.calls.length - images).toBe(500);
    expect(last().px).toBe(200); // … ce n'est pas un téléphone lent
    figure.follow(false, false); // étape suivante, même geste
    frames(200);
    expect(at()).toBeLessThan(1);
  });

  it('position tenue : le doigt et le bouton la tournent sans saccade', async () => {
    const { figure, canvas, last, draw } = await open('st-couch');
    figure.follow(false, true);
    frames(300);
    const drawn = (n: number, each: () => void) => {
      const before = draw.mock.calls.length;
      for (let i = 0; i < n; i++) {
        each();
        frames(1);
      }
      return draw.mock.calls.length - before;
    };
    expect(drawn(30, () => undefined)).toBe(10);
    expect(drawn(30, () => canvas.drag(0, 10))).toBe(30);
    frames(3);
    const { yaw } = last();
    figure.turn();
    expect(drawn(30, () => undefined)).toBeGreaterThanOrEqual(28);
    expect(last().yaw).toBeGreaterThan(yaw + 80);
  });

  it('routine en pause : rien ne tourne ; mouvement réduit : la reprise ne lance rien', async () => {
    const { figure, last } = await open('dyn-cossack');
    figure.follow(true, false);
    frames(120);
    expect(frames(5)).toBe(0);
    const { time } = last();
    figure.follow(false, true); // boucle : rien à tenir, elle reprend
    frames(3);
    expect(last().time).toBeGreaterThan(time);
    reduced = true;
    figure.follow(true, false);
    figure.follow(false, false);
    expect(figure.playing).toBe(false);
  });

  it('autre côté du corps : image retournée, et le doigt tourne dans le bon sens', async () => {
    const { player, canvas, figure, last } = await open('st-couch');
    expect(canvas.flip).toBe(false);
    figure.stop();
    const other = new FakeCanvas();
    new player.Figure(
      other as unknown as HTMLCanvasElement,
      await player.loadFigures(),
      'st-couch',
      () => undefined,
      true,
    );
    frames(120);
    expect(other.flip).toBe(true);
    const { yaw } = last();
    other.drag(50, 80);
    frames(1);
    expect(last().yaw).toBeCloseTo(yaw + 18);
  });

  it('le doigt tourne la figure, le bouton aussi (quart de tour)', async () => {
    const { figure, canvas, last } = await open();
    frames(120);
    const { yaw } = last();
    expect(yaw).toBe(last().scene.yaw); // l'arrivée de trois quarts est finie
    canvas.drag(10, 60);
    frames(1);
    expect(last().yaw).toBeCloseTo(yaw - 30);
    figure.turn();
    frames(3);
    expect(last().yaw).toBeGreaterThan(yaw - 30);
    expect(last().yaw).toBeLessThan(yaw + 60);
    frames(120);
    expect(last().yaw).toBeCloseTo(yaw + 60);
  });

  it('carte 3D retirée par le téléphone : refaite sans rien perdre', async () => {
    const { last, fail } = await open();
    frames(30);
    const { time } = last();
    cards[0]!.lost = true;
    expect(frames(2)).toBe(2);
    expect(cards).toHaveLength(2);
    expect(last().time).toBeGreaterThan(time);
    expect(fail).not.toHaveBeenCalled();
  });

  it('carte 3D retirée pour de bon : la fiche est prévenue une fois, tout s’arrête', async () => {
    const { fail } = await open();
    cards[0]!.lost = true;
    refused = true;
    frames(5);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(frames(5)).toBe(0);
  });

  it('fiche refermée : plus d’image ni d’écoute du doigt', async () => {
    const { figure, canvas } = await open();
    figure.stop();
    canvas.drag(0, 50);
    watch(true);
    expect(frames(5)).toBe(0);
  });

  it('page de repli du site à la place d’un fichier : refusée, puis nouvel essai', async () => {
    const player = await import('../../apps/web/src/lib/mannequin/player');
    const real = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(() =>
      Promise.resolve(
        new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }),
      ),
    );
    await expect(player.loadFigures()).rejects.toThrow('3D indisponible');
    fetcher.mockImplementation(real);
    await expect(player.loadFigures()).resolves.toHaveProperty('body');
  });
});

/** Points de la sculpture à l'écran, de −1 à 1 : un sur 7. Mêmes calculs que VERTEX (stage.ts). */
function* onScreen(
  mesh: Mesh,
  bones: ArrayLike<number>,
  flip: number,
  view: ArrayLike<number>,
  keep: (vertex: number) => boolean = () => true,
) {
  for (let v = 0; v < mesh.shape.length / 6; v += 7) {
    if (!keep(v)) continue;
    const p = [mesh.shape[v * 6]! * flip, mesh.shape[v * 6 + 1]!, mesh.shape[v * 6 + 2]!, 1];
    const w = [0, 0, 0, 1];
    for (let i = 0; i < 3; i++)
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 4; c++)
          w[r]! +=
            (mesh.skin[v * 8 + 4 + i]! / 255) *
            bones[mesh.skin[v * 8 + i]! * 12 + r * 4 + c]! *
            p[c]!;
    const [x, y, , depth] = [0, 1, 2, 3].map((r) =>
      w.reduce((sum, k, c) => sum + k * view[c * 4 + r]!, 0),
    );
    yield [x! / depth!, y! / depth!] as const;
  }
}
/** Point le plus loin du centre : 1 est le bord. */
const reach = (...of: Parameters<typeof onScreen>) => {
  let far = 0;
  for (const [x, y] of onScreen(...of)) far = Math.max(far, Math.abs(x), Math.abs(y));
  return far;
};
/** Moitiés du corps et mains de la dernière image envoyée à la carte 3D : leur point le plus loin. */
function farthest(body: Body, open: boolean, sent: (typeof cards)[number]['sent']): number {
  // Après l'ombre : la vue, puis moitié gauche, sa main, moitié droite, sa main.
  const from = sent.map(([kind]) => kind).lastIndexOf('vue');
  const [view, ...parts] = sent.slice(from, from + 5).map(([, v]) => v);
  const hand = open ? body.flat : body.fist;
  return Math.max(
    ...parts.map((bones, n) => reach(n % 2 ? hand : body.half, bones, n < 2 ? 1 : -1, view!)),
  );
}

/** Mètre ruban de la dernière image (après le corps et les mains) : son point le plus loin. */
function tapeReach(mesh: Mesh, sent: (typeof cards)[number]['sent']): number {
  const from = sent.map(([kind]) => kind).lastIndexOf('vue');
  return reach(mesh, sent[from + 5]![1], 1, sent[from]![1]);
}

describe('dessin', () => {
  it('un seul côté travaille : l’autre garde la couleur du corps', async () => {
    const { loadFigures } = await import('../../apps/web/src/lib/mannequin/player');
    const { Stage } = await import('../../apps/web/src/lib/mannequin/stage');
    const { body, moves, pieces } = await loadFigures();
    const stage = new Stage(body);
    const render = vi.spyOn(stage as unknown as { render(...a: unknown[]): void }, 'render');
    const grey = [0.5, 0.5, 0.5] as const;
    /** Moitiés du corps en couleur : la gauche, puis la droite. */
    const colored = (id: string) => {
      const scene = stage.scene(moves[id]!, pieces);
      render.mockClear();
      const palette = { tones: [grey, grey], shadow: 0.4 };
      stage.draw(scene, 0, 0, 0, 100, { ...palette, colors: [grey, grey, grey, grey] });
      // Seules les moitiés du corps reçoivent des couleurs de muscles.
      return render.mock.calls
        .filter((args) => args.length === 4)
        .slice(-2)
        .map(([, , , colors]) => colors === scene.hot);
    };
    expect(colored('sq')).toEqual([true, true]);
    expect(colored('pistol')).toEqual([true, false]);
    expect(colored('side_bend')).toEqual([false, true]);
  });

  it('le corps entier (ou le mètre ruban) tient dans l’image, tout au long du geste et sous tous les angles', async () => {
    const { loadFigures } = await import('../../apps/web/src/lib/mannequin/player');
    const { Stage } = await import('../../apps/web/src/lib/mannequin/stage');
    const { body, moves, pieces } = await loadFigures();
    const stage = new Stage(body);
    const { sent } = cards.at(-1)!;
    const grey = [0.5, 0.5, 0.5] as const;
    const cut: string[] = [];
    for (const [id, move] of Object.entries(moves)) {
      const scene = stage.scene(move, pieces);
      let far = 0;
      for (const turn of [0, 90, 135, 270])
        for (let key = 0; key < scene.track.keys.length; key++) {
          sent.length = 0;
          const time = (key * scene.track.speed[0]) / 10;
          stage.draw(scene, time, scene.yaw + turn, scene.pitch, 100, {
            colors: [grey, grey, grey, grey],
            tones: [grey, grey],
            shadow: 0.4,
          });
          const { tape, mesh } = scene.gear;
          far = Math.max(
            far,
            tape ? tapeReach(mesh, sent) : farthest(body, scene.track.open, sent),
          );
        }
      if (far > 1) cut.push(`${id} ${far.toFixed(2)}`);
    }
    expect(cut).toEqual([]);
  }, 60_000);

  it('mètre ruban : il se déroule avec le temps, de la couleur de l’accent, traits noirs', async () => {
    const { loadFigures } = await import('../../apps/web/src/lib/mannequin/player');
    const { Stage } = await import('../../apps/web/src/lib/mannequin/stage');
    const { body, moves, pieces } = await loadFigures();
    const stage = new Stage(body);
    const render = vi.spyOn(stage as unknown as { render(...a: unknown[]): void }, 'render');
    const [grey, red] = [[0.5, 0.5, 0.5] as const, [1, 0.25, 0.125] as const];
    /** Part du ruban dessinée à cet instant (secondes). */
    const drawn = (id: string, time: number) => {
      const scene = stage.scene(moves[id]!, pieces, undefined, true);
      stage.draw(scene, time, 0, 0, 100, {
        ...{ tones: [grey, red], colors: [grey, grey, grey, grey], shadow: 0 },
      });
      const [{ count: full }, , , , count] = render.mock.lastCall as [
        { count: number },
        ...[unknown, unknown, unknown, number],
      ];
      expect(count % 6, 'triangles entiers').toBe(0);
      return count / full;
    };
    const { s, i = 1 } = moves['tape-waist']!;
    const go = s![0] / 10;
    expect(i).toBe(1); // image fixe : le tour complet
    expect(drawn('tape-waist', 0)).toBe(0);
    expect(drawn('tape-waist', go / 2)).toBeCloseTo(0.5, 2);
    expect(drawn('tape-waist', go)).toBe(1);
    expect(drawn('tape-waist', go + 5)).toBe(1);
    const [colors] = cards.at(-1)!.colors.slice(-3);
    expect(colors!.slice(12)).toEqual([...red, 0, 0, 0]);
    // Le matériel d'un exercice, lui, est toujours entier.
    expect(drawn('bp', 0)).toBe(1);
  });

  it('ombre : jamais lue pendant qu’elle est dessinée, et jamais rien de débranché', async () => {
    const { last } = await open();
    const { scene, time, yaw, pitch, px, palette } = last();
    vi.restoreAllMocks();
    const { Stage } = await import('../../apps/web/src/lib/mannequin/stage');
    const { loadFigures } = await import('../../apps/web/src/lib/mannequin/player');
    const stage = new Stage((await loadFigures()).body);
    const { bound } = cards.at(-1)!;
    const shadow = bound.at(-1);
    bound.length = 0;
    stage.draw(scene, time, yaw, pitch, px, palette);
    expect(bound).toHaveLength(2);
    expect(bound[0]).toBeTruthy();
    expect(bound[0]).not.toBe(shadow);
    expect(bound[1]).toBe(shadow);
  });
});

describe('petite image d’un exercice', () => {
  /** Case de 48 px, sur un écran à trois points par pixel. */
  async function thumb() {
    const { drawStill } = await import('../../apps/web/src/lib/mannequin/still');
    const { Stage } = await import('../../apps/web/src/lib/mannequin/stage');
    const draw = vi.spyOn(Stage.prototype, 'draw').mockImplementation(() => undefined);
    const canvas = Object.assign(new FakeCanvas(), { clientWidth: 48 });
    const muscles: Record<string, string[]> = {};
    const show = (id: string) =>
      drawStill(canvas as unknown as HTMLCanvasElement, id, async (name) => muscles[name]);
    return { show, draw, canvas, muscles, Stage };
  }

  it('un instant du mouvement, sans ombre, dessiné deux fois plus grand que la case', async () => {
    const { show, draw, canvas } = await thumb();
    expect(await show('sq')).toBe(true);
    const [scene, time, yaw, pitch, px, palette] = draw.mock.lastCall!;
    // Squat : assis en bas (arrivée du geste), vu comme sur la fiche.
    expect(time).toBeCloseTo(scene.track.speed[0] / 10);
    expect([yaw, pitch]).toEqual([scene.yaw, scene.pitch]);
    expect(palette.shadow).toBe(0);
    expect([px, canvas.width, canvas.height, canvas.copies]).toEqual([288, 144, 144, 1]);
    await show('bp');
    expect(cards).toHaveLength(1);
  });

  it('exercice perso : le corps debout, tourné vers son muscle principal, coupé au bassin', async () => {
    const { show, draw, muscles, Stage } = await thumb();
    const scene = vi.spyOn(Stage.prototype, 'scene');
    Object.assign(muscles, {
      push: ['chest', 'triceps'],
      pull: ['back', 'biceps'],
      legs: ['quads', 'glutes'],
    });
    const seen = async (id: string) => {
      expect(await show(id)).toBe(true);
      const [{ cloud, yaw }] = draw.mock.lastCall!;
      const [main, others] = scene.mock.lastCall![0].w.map((g) => g.map((m) => MUSCLES[m]));
      return {
        main,
        others,
        yaw,
        y: [Math.min, Math.max].map((f) => f(...cloud.map((c) => c[1]))),
      };
    };
    const push = await seen('push');
    expect(push).toMatchObject({ main: ['chest'], others: ['triceps'], yaw: 25 });
    // Hauteurs depuis le bassin : de la taille au sommet de la tête.
    expect(push.y[0]).toBeGreaterThan(-10);
    expect(push.y[0]).toBeLessThan(10);
    expect(push.y[1]).toBeGreaterThan(80);
    const pull = await seen('pull');
    expect(pull).toMatchObject({ others: ['biceps'], yaw: 205 });
    expect(pull.main).toEqual(expect.arrayContaining(['lats']));
    const legs = await seen('legs');
    expect(legs).toMatchObject({ yaw: 25 });
    expect(legs.y[0]).toBeLessThan(-90);
    expect(legs.y[1]).toBeLessThan(10);
  });

  it('exercice perso : chaque muscle du formulaire est dans le cadre, et en grand', async () => {
    const { drawStill } = await import('../../apps/web/src/lib/mannequin/still');
    const { loadFigures } = await import('../../apps/web/src/lib/mannequin/player');
    const { ZONES } = await import('../../apps/web/src/lib/mannequin/map');
    const { body } = await loadFigures();
    const canvas = Object.assign(new FakeCanvas(), { clientWidth: 48 });
    const faults: string[] = [];
    for (const { key } of MUSCLE_OPTIONS) {
      const main = regionWeights([key]);
      await drawStill(canvas as unknown as HTMLCanvasElement, 'perso', async () => [key]);
      const { sent } = cards.at(-1)!;
      const from = sent.map(([kind]) => kind).lastIndexOf('vue');
      const [view, left, , right] = sent.slice(from).map(([, v]) => v);
      // Cardio, corps entier : aucun muscle en particulier, donc tout le corps.
      const keep = (v: number) => !main.size || main.has(ZONES[body.half.muscles[v]!.a]!);
      const points = [
        ...onScreen(body.half, left!, 1, view!, keep),
        ...onScreen(body.half, right!, -1, view!, keep),
      ];
      const far = Math.max(...points.flat().map(Math.abs));
      // En grand : le reste du corps dépasse du cadre.
      const all = farthest(body, false, sent);
      if (!(far <= 1 && (main.size ? all > 1.2 : all > 0.6)))
        faults.push(`${key} ${far.toFixed(2)} ${all.toFixed(2)}`);
    }
    expect(faults).toEqual([]);
  });

  it('rien à montrer, ou case masquée : l’appelant le sait ; 3D refusée aussi', async () => {
    const { show, draw, canvas } = await thumb();
    expect(await show('inconnu')).toBe(false);
    canvas.clientWidth = 0;
    expect(await show('sq')).toBe(false);
    expect(draw).not.toHaveBeenCalled();
    Object.assign(canvas, { clientWidth: 48 });
    await show('sq');
    cards[0]!.lost = true;
    refused = true;
    await expect(show('sq')).rejects.toThrow('3D indisponible');
  });

  it('le corps entier (ou le mètre ruban) y tient, et il l’occupe : le grand matériel est coupé', async () => {
    const { loadFigures } = await import('../../apps/web/src/lib/mannequin/player');
    const { Stage } = await import('../../apps/web/src/lib/mannequin/stage');
    const { body, moves, pieces } = await loadFigures();
    const stage = new Stage(body);
    const { sent } = cards.at(-1)!;
    const grey = [0.5, 0.5, 0.5] as const;
    const faults: string[] = [];
    for (const [id, move] of Object.entries(moves)) {
      const scene = stage.scene(move, pieces, undefined, true);
      sent.length = 0;
      stage.draw(scene, scene.still, scene.yaw, scene.pitch, 288, {
        colors: [grey, grey, grey, grey],
        tones: [grey, grey],
        shadow: 0,
      });
      // Une seule vue : pas de passe pour l'ombre.
      if (sent.filter(([kind]) => kind === 'vue').length !== 1) faults.push(`${id} ombre`);
      const { tape, mesh } = scene.gear;
      const far = tape ? tapeReach(mesh, sent) : farthest(body, scene.track.open, sent);
      // Un ruban laisse voir autour de lui à quel endroit du corps il est.
      const [least, most] = tape ? [0.2, 0.85] : [0.6, 1];
      if (far > most || far < least) faults.push(`${id} ${far.toFixed(2)}`);
    }
    expect(faults).toEqual([]);
  }, 60_000);
});

describe('carte des muscles', () => {
  /** Boîte de 250 × 244, comme la silhouette à plat : la face à gauche, le dos à droite. */
  async function map() {
    const { drawMap, zoneAt, ZONES } = await import('../../apps/web/src/lib/mannequin/map');
    const { Stage } = await import('../../apps/web/src/lib/mannequin/stage');
    const draw = vi.spyOn(Stage.prototype, 'draw').mockImplementation(() => undefined);
    const canvas = Object.assign(new FakeCanvas(), {
      clientWidth: 250,
      clientHeight: 244,
      getBoundingClientRect: () => ({ left: 20, top: 100, width: 250, height: 244 }),
    });
    const element = canvas as unknown as HTMLCanvasElement;
    const show = (view: Partial<BodyView>) => drawMap(element, { tones: {}, label: '', ...view });
    const touch = (x: number, y: number) => zoneAt(element, 20 + x, 100 + y);
    return { show, touch, draw, canvas, ZONES };
  }

  it('chaque muscle du corps a sa zone, et les 16 zones y sont', async () => {
    const { ZONES } = await map();
    const keys = MUSCLE_REGIONS.map((r) => r.key as string);
    expect(new Set(ZONES.filter(Boolean))).toEqual(new Set(keys));
    expect(ZONES).toHaveLength(MUSCLES.length);
    // Un muscle qui porte le nom d'une zone est dans cette zone.
    MUSCLES.forEach((name, i) => {
      if (keys.includes(name)) expect(ZONES[i], name).toBe(name);
    });
    expect(MUSCLES.filter((_, i) => !ZONES[i])).toEqual(['none', 'tibialis']);
  });

  it('toucher : chaque zone répond là où elle se voit, à gauche comme à droite', async () => {
    const { touch } = await map();
    const places: [MuscleRegion, number, number][] = [
      ['traps', 51, 39],
      ['shoulders', 28, 54],
      ['chest', 50, 58],
      ['biceps', 26, 78],
      ['core', 58, 95],
      ['forearms', 26, 100],
      ['adductors', 59, 129],
      ['quads', 38, 139],
      ['calves', 43, 178],
      ['traps', 182, 34],
      ['rear_delts', 158, 58],
      ['upper_back', 182, 58],
      ['triceps', 156, 73],
      ['lats', 171, 83],
      ['lower_back', 186, 90],
      ['forearms', 151, 100],
      ['glutes', 176, 115],
      ['hamstrings', 181, 149],
      ['calves', 176, 183],
    ];
    for (const [zone, x, y] of places) {
      const middle = x < 125 ? 62.5 : 187.5;
      expect(await touch(x, y), `${zone} ${x}`).toBe(zone);
      expect(await touch(2 * middle - x, y), `${zone}, de l’autre côté`).toBe(zone);
    }
    // Toutes les zones, sur chacune des vues où la carte les annonce.
    const seen = new Set(places.map(([zone, x]) => `${zone} ${x < 125 ? 'front' : 'back'}`));
    const wanted = MUSCLE_REGIONS.flatMap((r) => r.views.map((v) => `${r.key} ${v}`));
    expect(seen).toEqual(new Set(wanted));
  });

  it('toucher à côté du corps, la tête ou les pieds : aucune zone', async () => {
    const { touch } = await map();
    for (const [x, y] of [
      [3, 3],
      [125, 20],
      [62, 12],
      [45, 232],
      [247, 240],
    ] as const)
      expect(await touch(x, y), `${x}, ${y}`).toBeNull();
  });

  it('une image de face, une de dos, à la même échelle ; nette sans excès', async () => {
    const { show, draw, canvas } = await map();
    await show({ tones: { chest: 3 } });
    expect(draw.mock.calls.map(([, time, yaw]) => [time, yaw])).toEqual([
      [0, 0],
      [0, 180],
    ]);
    expect(canvas.copies).toBe(2);
    expect([canvas.width, canvas.height]).toEqual([750, 732]);
    // 900 points au plus ; petite carte de l'accueil : deux fois plus fine que l'écran.
    expect(draw.mock.lastCall![4]).toBe(900);
    Object.assign(canvas, { clientWidth: 144, clientHeight: 140 });
    await show({});
    expect(draw.mock.lastCall![4]).toBe(840);
    // Cadre symétrique d'avant en arrière.
    const depth = draw.mock.lastCall![0].cloud.map(([, , z]) => z);
    expect(Math.max(...depth)).toBeCloseTo(-Math.min(...depth));
    expect(cards).toHaveLength(1);
  });

  it('une couleur par palier ; zone touchée : elle garde la sienne, les autres s’effacent', async () => {
    const { show, draw } = await map();
    const { Stage } = await import('../../apps/web/src/lib/mannequin/stage');
    const scene = vi.spyOn(Stage.prototype, 'scene');
    const names = () =>
      scene.mock.lastCall![2]!.map((group) => group.map((m) => MUSCLES[m]).join(' '));
    vi.stubGlobal('getComputedStyle', () => ({
      getPropertyValue: (name: string) =>
        ({ '--k-mm-body': '0 0 0', '--tx2-rgb': '99 99 99' })[name] ?? '255 255 255',
    }));
    const tones = { chest: 3, core: 1, quads: 1, glutes: 4, lats: 2, calves: 0 } as const;
    await show({ tones });
    expect(names()).toEqual([
      'abs obliques quads hip_flexors',
      'lats',
      'chest',
      'glutes abductors',
      '',
    ]);
    const colors = () => draw.mock.lastCall![5].tones.map(([red]) => red);
    expect(colors().slice(0, 4)).toEqual([1, 1, 1, 1]);
    await show({ tones, selected: 'chest' });
    expect(names()).toEqual([
      'abs obliques quads hip_flexors',
      'lats',
      '',
      'glutes abductors',
      'chest',
    ]);
    expect(colors()).toEqual([0.3, 0.3, 0.3, 0.3, 1]);
    // Pas travaillée : elle s'éclaire quand même.
    await show({ tones, selected: 'calves' });
    expect(names()[4]).toBe('calves');
    expect(colors()[4]).toBeCloseTo((99 / 255) ** 2.2);
  });

  it('boîte pas encore à l’écran : rien n’est dessiné ; 3D refusée : l’appelant le sait', async () => {
    const { show, draw, canvas } = await map();
    canvas.clientWidth = 0;
    await show({});
    expect(draw).not.toHaveBeenCalled();
    cards[0]!.lost = true;
    refused = true;
    await expect(show({})).rejects.toThrow('3D indisponible');
  });
});
