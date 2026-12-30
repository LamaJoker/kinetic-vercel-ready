/** Fiche d'un exercice (schéma + consignes) : chargement, changement d'exercice, hors ligne. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exerciseGuide } from '../../apps/web/src/components/exercise-guide';
import { exercisePicker } from '../../apps/web/src/components/exercise-picker';
import { _resetExerciseCuesForTesting } from '../../apps/web/src/lib/exercise-cues';
import { clearIllustrationCache } from '../../apps/web/src/lib/exercise-illustrations';
import { DRAWINGS, PACKED_DRAWINGS } from '../support/drawings';

/** Lecteur 3D factice ; `blocked` : téléphone sans 3D (le schéma prend le relais). */
const three = vi.hoisted(() => ({
  blocked: true,
  /** Chargements demandés, retenus jusqu'à `ready`. */
  asked: 0,
  ready: Promise.resolve(),
  shown: [] as { id: string; stopped: boolean; turns: number; fail: () => void }[],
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
    log = { id: '', stopped: false, turns: 0, fail: () => undefined as void };
    constructor(_canvas: unknown, _library: unknown, id: string, fail: () => void) {
      Object.assign(this.log, { id, fail });
      three.shown.push(this.log);
    }
    toggle = () => (this.playing = !this.playing);
    turn = () => void this.log.turns++;
    stop = () => void (this.log.stopped = true);
  },
}));

const cue = (t: string) => ({ execution: [t], mistakes: ['Erreur'], tips: ['Conseil'] });
const CUES = { bp: cue('Allonge-toi'), sq: cue('Descends') };

const respond = (url: string) =>
  Promise.resolve(
    new Response(url === '/exercise-cues.fr.json' ? JSON.stringify(CUES) : PACKED_DRAWINGS),
  );

beforeEach(() => {
  _resetExerciseCuesForTesting();
  clearIllustrationCache();
  vi.unstubAllGlobals();
  three.blocked = true;
  three.shown = [];
  three.asked = 0;
  three.ready = Promise.resolve();
});

describe('exerciseGuide', () => {
  it('schéma et consignes, une seule lecture du fichier pour deux fiches', async () => {
    const fetcher = vi.fn(respond);
    vi.stubGlobal('fetch', fetcher);
    const a = exerciseGuide();
    a.show('bp', 'Développé couché');
    expect(a.hasDrawing).toBe(true);
    expect(a.drawingLabel).toBe('Mouvement : Développé couché');
    await vi.waitFor(() => expect(a.svg).toBe(DRAWINGS['bench-press']));
    expect(a.cues?.execution).toEqual(['Allonge-toi']);
    expect(a.drawingLabel).toBe('Schéma : Développé couché');
    const b = exerciseGuide();
    await b.load('sq');
    expect(b.svg).toBe(DRAWINGS['squat']);
    // Un fichier de consignes et un fichier de schémas, rien de plus.
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls.filter(([u]) => u === '/exercise-cues.fr.json')).toHaveLength(1);
  });

  it('exercice changé pendant le chargement : la réponse tardive est ignorée', async () => {
    vi.stubGlobal('fetch', vi.fn(respond));
    const g = exerciseGuide();
    const first = g.load('bp');
    await Promise.all([first, g.load('sq')]);
    expect(g.cues?.execution).toEqual(['Descends']);
  });

  it('hors ligne : le dit, puis réessaie à la prochaine ouverture', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline'))),
    );
    const missed = exerciseGuide();
    await missed.load('bp');
    expect(missed).toMatchObject({ failed: true, cues: null, hasDrawing: false });
    vi.stubGlobal('fetch', vi.fn(respond));
    const g = exerciseGuide(); // fiche refermée puis rouverte : refaite par la page (x-if)
    await g.load('bp');
    expect(g).toMatchObject({ failed: false, hasDrawing: true });
    expect(g.cues).not.toBeNull();
  });

  it('dit où le muscle force le plus ; rien pour un maintien', async () => {
    vi.stubGlobal('fetch', vi.fn(respond));
    const g = exerciseGuide();
    await g.load('bp');
    expect(g.tension).toMatchObject({ text: 'En étirement', state: 'étiré' });
    await g.load('latraise');
    expect(g.tension).toMatchObject({ text: 'En contraction', state: 'contracté' });
    await g.load('plank');
    expect(g.tension.text).toBe('');
  });

  it('exercice perso : ni schéma ni consignes, sans message d’erreur', async () => {
    vi.stubGlobal('fetch', vi.fn(respond));
    const g = exerciseGuide();
    await g.load('custom:x');
    expect(g).toMatchObject({ failed: false, cues: null, hasDrawing: false });
  });
});

describe('exerciseGuide en 3D', () => {
  const guide = () => Object.assign(exerciseGuide(), { $refs: { figure: {} } });
  beforeEach(() => {
    three.blocked = false;
    vi.stubGlobal('fetch', vi.fn(respond));
  });

  it('le mannequin remplace le schéma, qui n’est même pas téléchargé', async () => {
    const g = guide();
    await g.load('bp');
    expect(g).toMatchObject({ is3d: true, playing: true, svg: '', hasDrawing: true });
    expect(vi.mocked(fetch).mock.calls.map(([u]) => u)).toEqual(['/exercise-cues.fr.json']);
    g.togglePlay();
    expect(g.playing).toBe(false);
    g.turn();
    expect(three.shown).toEqual([
      { id: 'bp', stopped: false, turns: 1, fail: expect.any(Function) },
    ]);
  });

  it('exercice changé ou fiche refermée : l’ancienne figure s’arrête', async () => {
    const g = guide();
    await g.load('bp');
    await g.load('sq');
    expect(three.shown.map((f) => [f.id, f.stopped])).toEqual([
      ['bp', true],
      ['sq', false],
    ]);
    g.destroy();
    expect(three.shown[1]!.stopped).toBe(true);
    expect(g.is3d).toBe(false);
  });

  it('exercice changé ou fiche refermée pendant le chargement : rien ne démarre', async () => {
    const g = guide();
    let arrive = () => undefined as void;
    three.ready = new Promise((done) => (arrive = done));
    const loads: Promise<void>[] = [];
    for (const id of ['bp', 'sq', 'dl']) {
      loads.push(g.load(id));
      await vi.waitFor(() => expect(three.asked).toBe(loads.length));
    }
    arrive();
    await Promise.all(loads);
    expect(three.shown.map((f) => f.id)).toEqual(['dl']);
    const late = g.load('bp');
    g.destroy();
    await late;
    expect(three.shown).toHaveLength(1);
  });

  it('3D perdue en route : le schéma prend sa place', async () => {
    const g = guide();
    await g.load('bp');
    three.shown[0]!.fail();
    await vi.waitFor(() => expect(g.svg).toMatch(/^<svg/));
    expect(g).toMatchObject({ is3d: false, hasDrawing: true });
  });

  it('« un côté à la fois » : le mouvement de l’exercice d’origine', async () => {
    const g = guide();
    await g.load('bp__uni');
    expect(three.shown.map((f) => f.id)).toEqual(['bp']);
    expect(g.is3d).toBe(true);
  });

  it('exercice perso : pas de figure', async () => {
    const g = guide();
    await g.load('custom:x');
    expect(three.shown).toEqual([]);
    expect(g.hasDrawing).toBe(false);
  });
});

describe('sélecteur : voir le geste avant d’ajouter', () => {
  it('une fiche à la fois, refermée par une nouvelle recherche, absente des exercices perso', () => {
    const p = exercisePicker();
    const ex = (id: string) =>
      ({ id, name: id, muscles: ['chest'], equipment: 'barbell', incrementKg: 2.5 }) as const;
    p.sync([ex('bp'), ex('sq'), ex('custom:x')], [], []);
    p.openList();
    expect(Object.fromEntries(p.rows.map((r) => [r.id, r.guide]))).toEqual({
      bp: true,
      sq: true,
      'custom:x': false,
    });
    p.toggleGuide('bp');
    p.toggleGuide('sq');
    expect([p.isGuide('bp'), p.isGuide('sq')]).toEqual([false, true]);
    p.toggleGuide('sq');
    expect(p.isGuide('sq')).toBe(false);
    p.toggleGuide('bp');
    p.typed();
    expect(p.isGuide('bp')).toBe(false);
  });
});
