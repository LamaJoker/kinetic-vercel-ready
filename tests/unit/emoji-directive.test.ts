/**
 * x-emoji (lib/emoji-directive.ts) : un dessin de l'app à la place de l'emoji, l'emoji lui-même si
 * l'app n'en a pas, la photo d'un ami s'il la montre.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SMALL_JPEG } from '../support/photo-account';

type Load = () => Promise<{ emojiDrawing: (emoji: string) => string }>;
const drawings: Load = async () => ({ emojiDrawing: (e) => (e === '🥑' ? '' : `<svg ${e}>`) });

let register: typeof import('../../apps/web/src/lib/emoji-directive').registerEmojiDirective;
beforeEach(async () => {
  vi.resetModules(); // les dessins déjà lus sont gardés par le module
  ({ registerEmojiDirective: register } = await import('../../apps/web/src/lib/emoji-directive'));
  vi.stubGlobal('document', { createElement: (tag: string) => ({ tag }) });
});
afterEach(() => vi.unstubAllGlobals());

/** Branche x-emoji sur des éléments réduits à leur contenu ; `set` change la valeur lue. */
function page(load: Load) {
  const reads = vi.fn(load);
  let attach: (el: { shown: unknown[] }, read: () => unknown) => () => void = () => () => undefined;
  register(
    {
      mutateDom: (cb: () => void) => cb(),
      directive: (name: string, handler: (...args: never[]) => void) => {
        expect(name).toBe('emoji');
        attach = (el, read) => {
          let rerun = (): void => undefined;
          const run = handler as unknown as (...args: unknown[]) => void;
          run(
            el,
            { expression: 'x' },
            {
              effect: (fn: () => void) => (rerun = fn),
              evaluateLater: () => (done: (v: unknown) => void) => done(read()),
            },
          );
          return () => rerun();
        };
      },
    } as never,
    reads,
    (svg) => svg, // le vrai filtre : tests/unit/emoji-art.test.ts et svg-directive.test.ts
  );
  const place = () => {
    let value: unknown;
    const el = {
      shown: [] as unknown[],
      replaceChildren(node: unknown) {
        this.shown.push(node);
      },
    };
    const rerun = attach(el, () => value);
    return {
      shown: el.shown,
      set: (v: unknown) => {
        value = v;
        rerun();
      },
    };
  };
  return { reads, place };
}
const settle = () => new Promise((done) => setTimeout(done));

describe('x-emoji', () => {
  it('garde la place le temps de lire les dessins, une seule fois pour toute l’app', async () => {
    const { reads, place } = page(drawings);
    const a = place();
    a.set('💪');
    expect(a.shown).toEqual([expect.stringMatching(/^<svg viewBox="0 0 48 48" width="1\.25em"/)]);
    await settle();
    expect(a.shown.at(-1)).toBe('<svg 💪>');
    const b = place();
    b.set('🔥');
    expect(b.shown).toEqual(['<svg 🔥>']); // aussitôt, sans place vide
    expect(reads).toHaveBeenCalledTimes(1);
  });

  it('emoji sans dessin, ou dessins introuvables (hors ligne) : l’emoji lui-même', async () => {
    const some = page(drawings);
    const a = some.place();
    a.set('🥑');
    await settle();
    expect(a.shown.at(-1)).toBe('🥑');
    vi.resetModules();
    ({ registerEmojiDirective: register } = await import('../../apps/web/src/lib/emoji-directive'));
    const none = page(() => Promise.reject(new Error('offline')));
    const b = none.place();
    b.set('💪');
    await settle();
    expect(b.shown.at(-1)).toBe('💪');
    b.set('🔥'); // retenté au suivant
    await settle();
    expect(b.shown.at(-1)).toBe('🔥');
    expect(none.reads).toHaveBeenCalledTimes(2);
  });

  it('valeur changée pendant la lecture : seule la dernière reste', async () => {
    const { place } = page(drawings);
    const a = place();
    a.set('💪');
    a.set('🔥');
    a.set('');
    await settle();
    expect(a.shown.at(-1)).toBe('');
    expect(a.shown).not.toContain('<svg 💪>');
    expect(a.shown).not.toContain('<svg 🔥>');
  });

  it('valeur inchangée : rien n’est réécrit ; valeur absente : rien n’est lu', async () => {
    const { reads, place } = page(drawings);
    const a = place();
    for (const nothing of ['', undefined, null, 12]) a.set(nothing);
    expect(a.shown).toEqual(['']);
    expect(reads).not.toHaveBeenCalled();
    a.set('💪');
    await settle();
    const count = a.shown.length;
    a.set('💪');
    expect(a.shown).toHaveLength(count);
  });

  it('photo d’un ami : elle remplit le rond, puis laisse la place à l’emoji', async () => {
    const { reads, place } = page(drawings);
    const a = place();
    a.set(SMALL_JPEG);
    expect(a.shown).toEqual([
      expect.objectContaining({
        tag: 'img',
        src: SMALL_JPEG,
        alt: '',
        className: expect.any(String),
      }),
    ]);
    expect(reads).not.toHaveBeenCalled();
    a.set('🦊');
    await settle();
    expect(a.shown.at(-1)).toBe('<svg 🦊>');
    // Une adresse n'est jamais une photo : montrée comme un texte.
    a.set('https://exemple.fr/moi.jpg');
    expect(a.shown.at(-1)).not.toMatchObject({ tag: 'img' });
  });
});
