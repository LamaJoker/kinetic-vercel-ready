/** x-text : rien à écrire si le texte n'a pas changé, sinon sur place (lib/text-directive.ts). */
import { describe, expect, it, vi } from 'vitest';
import { registerTextDirective } from '../../apps/web/src/lib/text-directive.js';

interface FakeText {
  nodeType: number;
  nodeValue: string | null;
}
/** Élément réduit à ce que la directive lit : ses nœuds texte et leur contenu. */
function element(...texts: string[]) {
  const nodes: FakeText[] = texts.map((t) => ({ nodeType: 3, nodeValue: t }));
  const el = {
    nodes,
    replaced: 0,
    /** Classe de l'élément : `k-stat`, un grand chiffre dans sa tuile. */
    name: '',
    classList: { contains: (name: string): boolean => name === el.name },
    get firstChild() {
      return this.nodes[0] ?? null;
    },
    get lastChild() {
      return this.nodes.at(-1) ?? null;
    },
    get textContent(): string {
      return this.nodes.map((n) => n.nodeValue ?? '').join('');
    },
    set textContent(v: string) {
      this.replaced++;
      this.nodes = v ? [{ nodeType: 3, nodeValue: v }] : [];
    },
  };
  return el;
}

/** Branche x-text sur `el` ; la fonction rendue rejoue l'effet avec une nouvelle valeur. */
function bind(el: ReturnType<typeof element>) {
  let value: unknown;
  let rerun = (): void => undefined;
  const mutateDom = vi.fn((cb: () => void) => cb());
  registerTextDirective({
    mutateDom,
    directive: (name, cb) => {
      expect(name).toBe('text');
      cb(
        el as unknown as Element,
        { expression: 'x' },
        {
          effect: (fn) => {
            rerun = fn;
          },
          evaluateLater: () => (done) => done(value),
        },
      );
    },
  });
  return {
    mutateDom,
    set: (v: unknown) => {
      value = v;
      rerun();
    },
  };
}

describe('x-text', () => {
  it('écrit la valeur, comme Alpine : vide si elle manque, zéro compris', () => {
    const el = element();
    const x = bind(el);
    x.set('Suivant');
    expect(el.textContent).toBe('Suivant');
    expect(x.mutateDom).toHaveBeenCalledTimes(1);
    for (const [v, shown] of [
      [0, '0'],
      [null, ''],
      [false, 'false'],
      [undefined, ''],
      ['', ''],
      [12.5, '12.5'],
    ] as const) {
      x.set(v);
      expect(el.textContent).toBe(shown);
    }
  });

  it('un texte changé garde le même nœud : un clic en cours n’est pas perdu', () => {
    const el = element('Démarrer');
    const x = bind(el);
    const node = el.firstChild;
    x.set('Démarrer');
    x.set('Suivant');
    x.set('');
    x.set('Démarrer');
    expect(el.firstChild).toBe(node);
    expect(el.textContent).toBe('Démarrer');
    expect(el.replaced).toBe(0);
  });

  it('unité jamais seule en début de ligne, sauf sous un grand chiffre à l’étroit', () => {
    const [line, tile] = [element(), element()];
    tile.name = 'k-stat';
    for (const el of [line, tile]) bind(el).set('Volume : 2310 kg');
    expect(line.textContent).toBe('Volume\u00a0: 2310\u00a0kg');
    expect(tile.textContent).toBe('Volume : 2310 kg');
  });

  it('un texte inchangé n’est pas réécrit', () => {
    const el = element();
    const x = bind(el);
    x.set('0:36');
    const node = el.firstChild as FakeText;
    const write = vi.fn();
    let shown = node.nodeValue;
    Object.defineProperty(node, 'nodeValue', {
      get: () => shown,
      set: (v: string) => {
        write(v);
        shown = v;
      },
    });
    x.set('0:36');
    x.set('0:36');
    expect(write).not.toHaveBeenCalled();
    x.set('0:35');
    expect(write.mock.calls).toEqual([['0:35']]);
  });

  it('chiffre animé (x-count) : une valeur neuve est écrite même si l’écran l’affiche déjà', () => {
    const el = element();
    const x = bind(el);
    x.set(12);
    const node = el.firstChild as FakeText;
    const write = vi.fn();
    let shown: string | null = '0'; // x-count affiche son point de départ
    Object.defineProperty(node, 'nodeValue', {
      get: () => shown,
      set: (v: string) => {
        write(v);
        shown = v;
      },
    });
    x.set(0);
    expect(write).toHaveBeenLastCalledWith('0');
    // Même valeur pendant l'animation : redonnée à x-count, qui affiche autre chose.
    shown = '7';
    x.set(0);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('plusieurs nœuds (contenu écrit à la main) : tout est remplacé', () => {
    const el = element('a', 'b');
    bind(el).set('c');
    expect(el.textContent).toBe('c');
    expect(el.nodes).toHaveLength(1);
  });
});
