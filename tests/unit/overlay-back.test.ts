/**
 * Le retour ferme une feuille par un clic sur son fond (lib/overlay-back.ts) : chaque
 * `.k-backdrop` doit donc y réagir, sinon le retour resterait sans effet.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeTopOverlay, overlayIsOpen } from '../../apps/web/src/lib/overlay-back.js';

const SRC = resolve(__dirname, '../../apps/web/src');

afterEach(() => vi.unstubAllGlobals());

type Fake = { sheet: boolean; visible: boolean; dispatchEvent: ReturnType<typeof vi.fn> };
const fake = (sheet: boolean, visible = true): Fake => ({
  sheet,
  visible,
  dispatchEvent: vi.fn(),
});

function stubDom(nodes: Fake[]): { body: ReturnType<typeof vi.fn> } {
  const body = vi.fn();
  const wrap = nodes.map((n) => ({
    ...n,
    getClientRects: () => (n.visible ? [{}] : []),
    matches: () => n.sheet,
  }));
  vi.stubGlobal('document', {
    body: { dispatchEvent: body },
    querySelectorAll: (s: string) => wrap.filter((n) => n.sheet === (s === '.k-backdrop')),
  });
  vi.stubGlobal(
    'MouseEvent',
    class {
      constructor(public type: string) {}
    },
  );
  vi.stubGlobal(
    'KeyboardEvent',
    class {
      key: string;
      constructor(
        public type: string,
        init: { key: string },
      ) {
        this.key = init.key;
      }
    },
  );
  return { body };
}

describe('closeTopOverlay', () => {
  it('rien d’ouvert (ou feuille masquée) : laisse le retour quitter la page', () => {
    const hidden = fake(true, false);
    stubDom([hidden]);
    expect(overlayIsOpen()).toBe(false);
    expect(closeTopOverlay()).toBe(false);
    expect(hidden.dispatchEvent).not.toHaveBeenCalled();
  });

  it('feuilles superposées : seule celle du dessus se ferme', () => {
    const [under, over] = [fake(true), fake(true)];
    stubDom([under, over]);
    expect(closeTopOverlay()).toBe(true);
    expect(over.dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'click' }));
    expect(under.dispatchEvent).not.toHaveBeenCalled();
  });

  it('menu ou visite au-dessus d’une feuille : Échap, la feuille reste', () => {
    const sheet = fake(true);
    const { body } = stubDom([sheet, fake(false)]);
    expect(closeTopOverlay()).toBe(true);
    expect(body).toHaveBeenCalledWith(expect.objectContaining({ key: 'Escape' }));
    expect(sheet.dispatchEvent).not.toHaveBeenCalled();
  });
});

it('chaque feuille des gabarits se ferme au clic sur son fond', () => {
  const missing: string[] = [];
  let count = 0;
  for (const file of readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) =>
    f.endsWith('.html'),
  )) {
    const html = readFileSync(resolve(SRC, file), 'utf8');
    for (const [tag] of html.matchAll(/<[a-z]+\b(?:"[^"]*"|[^>"])*>/g)) {
      if (!/class="[^"]*\bk-backdrop\b/.test(tag)) continue;
      count++;
      if (!tag.includes('@click.self=')) missing.push(`${file} : ${tag.slice(0, 120)}`);
    }
  }
  expect(count).toBeGreaterThan(30);
  expect(missing).toEqual([]);
});
