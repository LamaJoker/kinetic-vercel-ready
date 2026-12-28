/**
 * Réglages gardés sur l'appareil (lib/device-store.ts) : la même règle partout. Stockage refusé
 * (navigation privée, réglages du navigateur) ou plein : rien n'est gardé, et rien ne casse.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readDevice, readDeviceJson, writeDevice } from '../../apps/web/src/lib/device-store.js';

afterEach(() => vi.unstubAllGlobals());

function device(): Map<string, string> {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  });
  return kept;
}

describe('device-store', () => {
  it('écrit, relit ; `null` efface, un texte vide se garde', () => {
    const kept = device();
    writeDevice('a', '1');
    writeDevice('b', '');
    expect([readDevice('a'), readDevice('b'), readDevice('c')]).toEqual(['1', '', null]);
    writeDevice('a', null);
    expect([...kept.keys()]).toEqual(['b']);
  });

  it('valeur en JSON : `null` si elle manque, est vide ou abîmée', () => {
    const kept = device();
    kept.set('bon', '{"n":1}').set('abîmé', '{"n":').set('vide', '');
    expect(['bon', 'abîmé', 'vide', 'absent'].map(readDeviceJson)).toEqual([
      { n: 1 },
      null,
      null,
      null,
    ]);
  });

  it('stockage refusé, plein ou absent : ni erreur, ni valeur inventée', () => {
    const refuse = (): never => {
      throw new DOMException('refusé', 'SecurityError');
    };
    const calm = (): void => {
      expect(() => writeDevice('a', '1')).not.toThrow();
      expect(() => writeDevice('a', null)).not.toThrow();
      expect([readDevice('a'), readDeviceJson('a')]).toEqual([null, null]);
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse, removeItem: refuse });
    calm();
    vi.stubGlobal('localStorage', undefined);
    calm();
  });
});
