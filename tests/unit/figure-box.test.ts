/** Mouvement montré (fiches et routine guidée) : une figure par mouvement et par côté, ni plus. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { figureBox, type Shown } from '../../apps/web/src/components/figure-box';
import { clearIllustrationCache } from '../../apps/web/src/lib/exercise-illustrations';
import { DRAWINGS, PACKED_DRAWINGS } from '../support/drawings';

/** Lecteur 3D factice ; `blocked` : téléphone sans 3D. */
const three = vi.hoisted(() => ({
  blocked: false,
  asked: 0,
  ready: Promise.resolve() as Promise<void>,
  shown: [] as {
    id: string;
    mirror: boolean | undefined;
    stopped: boolean;
    follows: [boolean, boolean][];
    fail: () => void;
  }[],
}));
vi.mock('../../apps/web/src/lib/mannequin/mannequin', () => ({
  loadFigures: async () => {
    three.asked++;
    await three.ready;
    if (three.blocked) throw new Error('sans 3D');
    return {};
  },
  Figure: class {
    playing = true;
    log: (typeof three.shown)[number];
    constructor(_c: unknown, _l: unknown, id: string, fail: () => void, mirror?: boolean) {
      this.log = { id, mirror, stopped: false, follows: [], fail };
      three.shown.push(this.log);
    }
    follow(paused: boolean, held: boolean) {
      this.playing = !paused;
      this.log.follows.push([paused, held]);
    }
    toggle = () => (this.playing = !this.playing);
    turn = () => undefined;
    stop = () => void (this.log.stopped = true);
  },
}));

const box = () => Object.assign(figureBox(), { $refs: { figure: {} } });
const couch: Shown = { id: 'st-couch', name: 'Avant de cuisse', drawing: 'mob-st-couch' };
const step = (more: Partial<Shown> = {}): Shown => ({ ...couch, paused: false, ...more });

let fetcher: ReturnType<typeof vi.fn>;
beforeEach(() => {
  clearIllustrationCache();
  Object.assign(three, { blocked: false, asked: 0, ready: Promise.resolve(), shown: [] });
  fetcher = vi.fn(() => Promise.resolve(new Response(PACKED_DRAWINGS)));
  vi.stubGlobal('fetch', fetcher);
});

describe('figureBox', () => {
  it('fiche : le mannequin, sans télécharger le schéma ni le faire obéir à une routine', async () => {
    const b = box();
    await b.present(couch);
    expect(b).toMatchObject({ is3d: true, playing: true, hasDrawing: true, svg: '' });
    expect(b.drawingLabel).toBe('Mouvement : Avant de cuisse');
    expect(fetcher).not.toHaveBeenCalled();
    expect(three.shown[0]!.follows).toEqual([]);
  });

  it('mètre ruban : la figure dit où il se place, sans parler de muscles ; sans 3D, rien', async () => {
    const b = box();
    const waist = { id: 'tape-waist', name: 'Où placer le ruban : Taille', tape: true };
    await b.present(waist);
    expect(b).toMatchObject({ is3d: true, tape: true, drawingLabel: waist.name });
    // La même boîte peut ensuite montrer un exercice.
    await b.present(couch);
    expect(b).toMatchObject({ tape: false, drawingLabel: 'Mouvement : Avant de cuisse' });
    await b.present(null);
    three.blocked = true;
    await b.present(waist);
    expect(b).toMatchObject({ is3d: false, hasDrawing: false, svg: '' });
  });

  it('routine : rappelée à chaque instant, une seule figure, qui suit pause et maintien', async () => {
    const b = box();
    await b.present(step());
    await b.present(step({ held: true }));
    await b.present(step({ held: true, paused: true }));
    expect(three.shown).toHaveLength(1);
    expect(three.shown[0]!.follows).toEqual([
      [false, false],
      [false, true],
      [true, true],
    ]);
  });

  it('pause demandée pendant le chargement : la figure arrive en pause', async () => {
    const b = box();
    let arrive = () => undefined as void;
    three.ready = new Promise((done) => (arrive = done));
    const loading = b.present(step());
    await vi.waitFor(() => expect(three.asked).toBe(1));
    await b.present(step({ paused: true }));
    arrive();
    await loading;
    expect(three.shown.map((f) => f.follows)).toEqual([[[true, false]]]);
    expect(b.playing).toBe(false);
  });

  it('changement de côté : une autre figure, retournée ; la première s’arrête', async () => {
    const b = box();
    await b.present(step());
    await b.present(step({ mirror: true }));
    expect(three.shown.map((f) => [f.id, f.mirror, f.stopped])).toEqual([
      ['st-couch', undefined, true],
      ['st-couch', true, false],
    ]);
    // Fin de la routine : plus rien ne tourne.
    await b.present(null);
    expect(three.shown[1]!.stopped).toBe(true);
    expect(b).toMatchObject({ hasDrawing: false, is3d: false });
  });

  it('sans 3D : le schéma s’il existe, sinon rien, sans réessayer à chaque instant', async () => {
    three.blocked = true;
    const b = box();
    await b.present(couch);
    expect(b.svg).toBe(DRAWINGS['mob-st-couch']);
    expect(b.drawingLabel).toBe('Schéma : Avant de cuisse');
    await b.present(couch);
    expect(three.asked).toBe(1);
    // Aucun schéma : place libre pour les chiffres de la routine, sans clignoter à chaque tic.
    const calm = { id: 'calme-respiration-sol', name: 'Respiration', paused: false };
    await b.present(calm);
    expect(b).toMatchObject({ hasDrawing: false, svg: '' });
    await b.present({ ...calm, held: true });
    await b.present({ ...calm, paused: true });
    expect(three.asked).toBe(2);
    expect(b.hasDrawing).toBe(false);
  });

  it('« Suivant » puis « Précédent » avant la fin du chargement : une seule figure', async () => {
    const b = box();
    let arrive = () => undefined as void;
    three.ready = new Promise((done) => (arrive = done));
    const loading: Promise<void>[] = [];
    for (const s of [step(), step({ id: 'dyn-chat-vache' }), step()]) {
      loading.push(b.present(s));
      await vi.waitFor(() => expect(three.asked).toBe(loading.length));
    }
    arrive();
    await Promise.all(loading);
    expect(three.shown.map((f) => f.id)).toEqual(['st-couch']);
  });

  it('3D perdue en route : le schéma prend sa place', async () => {
    const b = box();
    await b.present(couch);
    three.shown[0]!.fail();
    await vi.waitFor(() => expect(b.svg).toMatch(/^<svg/));
    expect(b).toMatchObject({ is3d: false, hasDrawing: true });
  });

  it('mouvement changé pendant le chargement du schéma : le tardif est ignoré', async () => {
    three.blocked = true;
    const b = box();
    let arrive = (_: Response) => undefined as void;
    fetcher.mockImplementationOnce(() => new Promise((done) => (arrive = done)));
    const late = b.present(couch);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    const shown: string[] = [];
    let svg = b.svg;
    Object.defineProperty(b, 'svg', {
      get: () => svg,
      set: (next: string) => {
        shown.push((svg = next));
      },
    });
    const next = b.present({
      id: 'dyn-chat-vache',
      name: 'Dos rond',
      drawing: 'mob-dyn-chat-vache',
    });
    await vi.waitFor(() => expect(three.asked).toBe(2));
    arrive(new Response(PACKED_DRAWINGS));
    await Promise.all([late, next]);
    expect(b.svg).toBe(DRAWINGS['mob-dyn-chat-vache']);
    // Le premier n'est jamais passé à l'écran, et le fichier n'a été lu qu'une fois.
    expect(shown.filter(Boolean)).toEqual([DRAWINGS['mob-dyn-chat-vache']]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
