/** Fiche d'un exercice (schéma + consignes) : chargement, changement d'exercice, hors ligne. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exerciseGuide } from '../../apps/web/src/components/exercise-guide';
import { exercisePicker } from '../../apps/web/src/components/exercise-picker';
import { _resetExerciseCuesForTesting } from '../../apps/web/src/lib/exercise-cues';
import { clearIllustrationCache } from '../../apps/web/src/lib/exercise-illustrations';

const cue = (t: string) => ({ execution: [t], mistakes: ['Erreur'], tips: ['Conseil'] });
const CUES = { bp: cue('Allonge-toi'), sq: cue('Descends') };
const svg = (url: string) => `<svg viewBox="0 0 1 1"><title>${url}</title></svg>`;

const respond = (url: string) =>
  Promise.resolve(
    url.endsWith('.json')
      ? new Response(JSON.stringify(CUES))
      : new Response(svg(url), { headers: { 'content-type': 'image/svg+xml' } }),
  );

beforeEach(() => {
  _resetExerciseCuesForTesting();
  clearIllustrationCache();
  vi.unstubAllGlobals();
});

describe('exerciseGuide', () => {
  it('schéma et consignes, une seule lecture du fichier pour deux fiches', async () => {
    const fetcher = vi.fn(respond);
    vi.stubGlobal('fetch', fetcher);
    const a = exerciseGuide();
    a.show('bp', 'Développé couché');
    expect(a.hasDrawing).toBe(true);
    expect(a.drawingLabel).toBe('Schéma : Développé couché');
    await a.load('bp');
    expect(a.cues?.execution).toEqual(['Allonge-toi']);
    expect(a.svg).toMatch(/^<svg/);
    await exerciseGuide().load('sq');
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
    const g = exerciseGuide();
    await g.load('bp');
    expect(g).toMatchObject({ failed: true, cues: null, hasDrawing: false });
    vi.stubGlobal('fetch', vi.fn(respond));
    await g.load('bp');
    expect(g).toMatchObject({ failed: false, hasDrawing: true });
    expect(g.cues).not.toBeNull();
  });

  it('exercice perso : ni schéma ni consignes, sans message d’erreur', async () => {
    vi.stubGlobal('fetch', vi.fn(respond));
    const g = exerciseGuide();
    await g.load('custom:x');
    expect(g).toMatchObject({ failed: false, cues: null, hasDrawing: false });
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
