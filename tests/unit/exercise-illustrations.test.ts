import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  clearIllustrationCache,
  drawIllustration,
  loadIllustration,
} from '../../apps/web/src/lib/exercise-illustrations';
import {
  EXERCISE_ILLUSTRATIONS,
  hasIllustration,
  illustrationName,
} from '../../apps/web/src/lib/exercise-drawings';
import {
  rebuildSafeSvg,
  type SourceNode,
  type TargetDocument,
} from '../../apps/web/src/lib/svg-directive';
import { packDrawing } from '../../scripts/exercise-illustrations/pack.mjs';
import {
  DRAWINGS as GENERATED,
  packed as generatedFile,
} from '../../scripts/generate-exercise-illustrations.mjs';
import { DRAWINGS, PACKED_DRAWINGS } from '../support/drawings';

const ROOT = resolve(__dirname, '../..');
const catalog = JSON.parse(
  readFileSync(resolve(ROOT, 'apps/web/public/exercises.v1.json'), 'utf8'),
) as Array<{ id: string }>;
const all = Object.keys(DRAWINGS);
// Schémas de mobilité (mob-…) : servis par la page Mobilité, vérifiés plus bas et dans
// tests/domain/mobility.domain.test.ts.
const names = all.filter((name) => !name.startsWith('mob-'));
const mobility = all.filter((name) => name.startsWith('mob-'));

beforeEach(() => clearIllustrationCache());

/** Analyse XML minimale (éléments + attributs) pour rebuildSafeSvg sous Node. */
function parse(xml: string): SourceNode {
  const root: SourceNode & { childNodes: SourceNode[] } = {
    nodeType: 9,
    textContent: '',
    childNodes: [],
  };
  const stack: Array<SourceNode & { childNodes: SourceNode[] }> = [root];
  const re = /<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const parent = stack[stack.length - 1]!;
    if (m[5] !== undefined) {
      if (m[5].trim()) parent.childNodes.push({ nodeType: 3, textContent: m[5], childNodes: [] });
      continue;
    }
    if (m[1]) {
      stack.pop();
      continue;
    }
    const attributes = [...m[3]!.matchAll(/([\w:-]+)="([^"]*)"/g)].map((a) => ({
      name: a[1]!,
      value: a[2]!,
    }));
    const el = {
      nodeType: 1,
      localName: m[2]!,
      textContent: '',
      attributes,
      childNodes: [] as SourceNode[],
    };
    parent.childNodes.push(el);
    if (!m[4]) stack.push(el);
  }
  return root.childNodes[0]!;
}

/** Document cible qui compte ce qui est recréé. */
function countingDoc() {
  const made = { elements: 0, attributes: 0 };
  const doc: TargetDocument = {
    createElementNS: () => {
      made.elements++;
      return { setAttribute: () => void made.attributes++, appendChild: () => undefined };
    },
    createTextNode: () => ({}),
  };
  return { doc, made };
}

describe('schémas : un seul fichier, écriture courte', () => {
  it('à jour (node scripts/generate-exercise-illustrations.mjs)', () => {
    expect(PACKED_DRAWINGS === generatedFile()).toBe(true);
  });

  it('l’app remet chaque dessin du générateur, au caractère près', () => {
    expect(all.length).toBeGreaterThan(200);
    expect(all).toEqual(Object.keys(GENERATED));
    for (const [name, svg] of Object.entries(GENERATED)) expect(DRAWINGS[name], name).toBe(svg);
  });

  it('chaque forme, avec et sans ce qui est facultatif', () => {
    const root = GENERATED['squat']!.slice(0, GENERATED['squat']!.indexOf('<title>'));
    const body = [
      '<path class="b" d="M1 2h3"/>',
      '<path class="gr" d="M1 2h3" stroke-width="2.5"/>',
      '<circle class="b" cx="1" cy="-2.5" r="8"/>',
      '<circle class="gr" cx="1" cy="2" r="10" stroke-width="2"/>',
      '<ellipse class="m" cx="1" cy="2" rx="9.5" ry="3.8"/>',
      '<ellipse class="m" cx="1" cy="2" rx="9.5" ry="3.8" transform="rotate(-12.5 1 2)"/>',
      '<rect class="g" x="1" y="2" width="30" height="7" rx="3.5"/>',
      '<g transform="translate(8 14.6) scale(0.9)"><g opacity="0.45"><g class="k-fa">',
      '<path class="s" d="M0 0v1"/></g></g></g>',
    ].join('');
    const svg = `${root}<title>L’essai</title>${body}</svg>`;
    expect(packDrawing(svg)).toBe(
      'L’essai;b M1 2h3;gr2.5 M1 2h3;b O1 -2.5 8;gr2 O1 2 10;m E1 2 9.5 3.8;' +
        'm E1 2 9.5 3.8 -12.5;g R1 2 30 7 3.5;{translate(8 14.6) scale(0.9);{0.45;{a;s M0 0v1;};};}',
    );
    expect(drawIllustration(packDrawing(svg))).toBe(svg);
  });

  it('une forme que l’écriture courte ne sait pas dire : refusée à la génération', () => {
    const drawing = (shape: string) => `<svg viewBox="0 0 160 160"><title>x</title>${shape}</svg>`;
    for (const shape of [
      '<line class="b" x1="0" y1="0" x2="1" y2="1"/>',
      '<path class="m" d="M0 0" stroke="#FF7A66"/>',
      '<ellipse class="m" cx="1" cy="2" rx="3" ry="4" transform="rotate(5 9 9)"/>',
      '<g id="x">',
    ])
      expect(() => packDrawing(drawing(shape)), shape).toThrow('Forme inconnue');
    expect(() => packDrawing('<svg></svg>')).toThrow('illisible');
  });
});

describe('schémas d’exercices : dessins', () => {
  it('tout le catalogue a un schéma', () => {
    expect(catalog.length).toBeGreaterThanOrEqual(244);
    expect(catalog.map((e) => e.id).filter((id) => !hasIllustration(id))).toEqual([]);
  });

  it('chaque identifiant existe dans le catalogue', () => {
    const ids = new Set(catalog.map((e) => e.id));
    const unknown = Object.keys(EXERCISE_ILLUSTRATIONS).filter((id) => !ids.has(id));
    expect(unknown).toEqual([]);
  });

  it('chaque schéma référencé existe, et chaque dessin sert', () => {
    const used = new Set(Object.values(EXERCISE_ILLUSTRATIONS));
    for (const name of used) expect(all).toContain(name);
    for (const name of names) expect(used.has(name), name).toBe(true);
  });

  it.each(names)('%s : SVG sûr, titré, au style commun, recréé en entier par x-svg', (name) => {
    const text = DRAWINGS[name]!;
    expect(text).toMatch(/^<svg [^>]*viewBox="0 0 160 160"/);
    expect(text).toMatch(/<title>[^<]+<\/title>/);
    expect(text).toContain('class="m"'); // muscle principal en accent
    expect(text).not.toMatch(/<script|<style|href=|on\w+=|<foreignObject/i);
    // Deux poses par dessin.
    expect(text.length).toBeLessThan(5000);
    // Départ et arrivée ; une position tenue n'a que la seconde.
    const held = ['plank', 'side-plank', 'l-sit', 'hollow-hold', 'wall-sit'].includes(name);
    expect(text.split('class="k-fa"').length - 1).toBe(held ? 0 : 1);
    expect(text.split('class="k-fb"').length - 1).toBe(1);
    if (!held) {
      const [a, b] = text.split('<g class="k-fa">')[1]!.split('<g class="k-fb">');
      expect(b!.startsWith(a!.replace(/<\/g>$/, ''))).toBe(false); // le mouvement se voit
    }
    expect(text).not.toMatch(/NaN|undefined|Infinity/);

    const tree = parse(text);
    const { doc, made } = countingDoc();
    expect(rebuildSafeSvg(tree, doc)).not.toBeNull();
    const elements = (text.match(/<[a-zA-Z]+/g) ?? []).length;
    expect(made.elements).toBe(elements); // aucun élément écarté par la liste fermée
  });
});

describe('schémas de mobilité : dessins', () => {
  it('la vague 1 existe', () => {
    expect(mobility.length).toBeGreaterThanOrEqual(25);
  });

  it.each(mobility)('%s : recréé en entier par x-svg (deux poses comprises)', (name) => {
    const text = DRAWINGS[name]!;
    const tree = parse(text);
    const { doc, made } = countingDoc();
    expect(rebuildSafeSvg(tree, doc)).not.toBeNull();
    const elements = (text.match(/<[a-zA-Z]+/g) ?? []).length;
    expect(made.elements).toBe(elements); // aucun élément écarté par la liste fermée
    // xmlns n'est pas recopié (l'élément est créé dans l'espace de noms SVG).
    const attrs = (text.match(/\s(?!xmlns=)[\w:-]+="/g) ?? []).length;
    expect(made.attributes).toBe(attrs); // ni attribut (class des poses comprise)
  });
});

describe('schémas d’exercices : chargement', () => {
  const ok = (body: string, type = 'application/json') =>
    Promise.resolve(new Response(body, { headers: { 'content-type': type } }));

  it('identifiants sans schéma : rien', () => {
    expect(illustrationName('inconnu')).toBeNull();
    expect(illustrationName(undefined)).toBeNull();
    expect(illustrationName('toString')).toBeNull();
    expect(hasIllustration('sq')).toBe(true);
  });

  it('télécharge une seule fois, pour tous les schémas', async () => {
    const fetcher = vi.fn((_url: string) => ok(PACKED_DRAWINGS));
    await expect(loadIllustration('squat', fetcher)).resolves.toBe(GENERATED['squat']);
    await expect(loadIllustration('squat', fetcher)).resolves.toBe(GENERATED['squat']);
    await expect(loadIllustration('mob-st-couch', fetcher)).resolves.toBe(
      GENERATED['mob-st-couch'],
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]![0]).toContain('exercise-illustrations.json');
  });

  it('refuse la page HTML de repli, puis réessaie', async () => {
    const fetcher = vi
      .fn()
      .mockImplementationOnce(() => ok('<!doctype html>', 'text/html'))
      .mockImplementationOnce(() => ok(PACKED_DRAWINGS));
    await expect(loadIllustration('curl', fetcher)).rejects.toThrow(/indisponible/);
    await expect(loadIllustration('curl', fetcher)).resolves.toMatch(/^<svg /);
  });

  it('réponse illisible ou en erreur : refusée, puis réessaie', async () => {
    const fetcher = vi
      .fn()
      .mockImplementationOnce(() => ok('bonjour', 'text/plain'))
      .mockImplementationOnce(() => Promise.resolve(new Response('panne', { status: 500 })))
      .mockImplementationOnce(() => Promise.reject(new TypeError('hors ligne')))
      .mockImplementationOnce(() => ok(PACKED_DRAWINGS));
    for (let n = 0; n < 3; n++) await expect(loadIllustration('dips', fetcher)).rejects.toThrow();
    await expect(loadIllustration('dips', fetcher)).resolves.toMatch(/^<svg /);
  });

  it('schéma inconnu : le dit, sans relire le fichier', async () => {
    const fetcher = vi.fn(() => ok(PACKED_DRAWINGS));
    await expect(loadIllustration('inconnu', fetcher)).rejects.toThrow('inconnu');
    await expect(loadIllustration('dips', fetcher)).resolves.toMatch(/^<svg /);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
