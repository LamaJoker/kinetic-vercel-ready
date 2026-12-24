/** Saisie d'un nombre avec la touche point sur un téléphone en français (lib/number-typing.ts). */
import { describe, expect, it, vi } from 'vitest';
import { keepNumberTyping } from '../../apps/web/src/lib/number-typing';

type Handler = (e: Event) => void;

function listeners() {
  const on = new Map<string, { run: Handler; capture: unknown }>();
  keepNumberTyping({
    addEventListener: ((name: string, run: Handler, capture?: unknown) =>
      void on.set(name, { run, capture })) as Document['addEventListener'],
  });
  return on;
}

const event = (type: string, badInput: boolean, extra = {}) => ({
  target: { type, validity: { badInput }, ...extra },
  stopPropagation: vi.fn(),
});

describe('keepNumberTyping', () => {
  it('« 72. » illisible un instant : la frappe n’arrive pas au champ, qui garde son texte', () => {
    const { run, capture } = listeners().get('input')!;
    expect(capture).toBe(true); // avant x-model, posé sur le champ lui-même
    const typing = event('number', true);
    run(typing as unknown as Event);
    expect(typing.stopPropagation).toHaveBeenCalled();
  });

  it('nombre lisible, champ vidé, date ou texte : rien ne change', () => {
    const { run } = listeners().get('input')!;
    for (const e of [event('number', false), event('date', true), { ...event('text', false) }]) {
      run(e as unknown as Event);
      expect(e.stopPropagation).not.toHaveBeenCalled();
    }
  });

  it('sortie du champ : une frappe restée illisible laisse voir la valeur gardée', () => {
    const { run } = listeners().get('focusout')!;
    const update = vi.fn();
    const alpine = { _x_model: { get: () => 72 }, _x_forceModelUpdate: update };
    run(event('number', false, alpine) as unknown as Event);
    expect(update).not.toHaveBeenCalled();
    run(event('number', true, alpine) as unknown as Event);
    expect(update).toHaveBeenCalledWith(72);
    // Champ sans x-model : rien à remettre.
    expect(() => run(event('number', true) as unknown as Event)).not.toThrow();
  });
});
