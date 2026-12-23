/** Consignes d'exécution : tout le catalogue, textes complets et courts. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { otherSidesId } from '@kinetic/core';
import { cuesFor, parseExerciseCues } from '../../apps/web/src/lib/exercise-cues';

const read = (name: string): unknown =>
  JSON.parse(readFileSync(resolve(__dirname, '../../apps/web/public', name), 'utf8'));
const ids = (read('exercises.v1.json') as Array<{ id: string }>).map((e) => e.id);
const raw = read('exercise-cues.fr.json') as Record<string, unknown>;
const file = parseExerciseCues(raw);

describe('consignes du catalogue', () => {
  it('chaque exercice a sa fiche, et chaque fiche son exercice', () => {
    expect(ids.filter((id) => !cuesFor(file, id))).toEqual([]);
    expect(Object.keys(raw).filter((id) => !ids.includes(id))).toEqual([]);
  });

  it('étapes, erreurs et conseils présents, courts, sans doublon ni espace en trop', () => {
    for (const id of ids) {
      const c = cuesFor(file, id)!;
      expect(c.execution.length, id).toBeGreaterThanOrEqual(2);
      expect(c.mistakes.length, id).toBeGreaterThanOrEqual(1);
      expect(c.tips.length, id).toBeGreaterThanOrEqual(1);
      const all = [...c.execution, ...c.mistakes, ...c.tips];
      expect(new Set(all).size, id).toBe(all.length);
      for (const line of all) {
        expect(line, id).toBe(line.trim());
        expect(line.length, `${id} : ${line}`).toBeLessThanOrEqual(130);
        expect(line, id).toMatch(/^[A-ZÀ-Ý0-9]/);
        expect(line, id).not.toMatch(/'|undefined| {2}/);
      }
    }
  });

  it('chaque fiche est propre à son exercice', () => {
    const texts = ids.map((id) => cuesFor(file, id)!.execution.join(' '));
    expect(new Set(texts).size).toBe(ids.length);
  });

  it('même fiche d’un côté ou des deux ; rien pour un exercice perso', () => {
    expect(cuesFor(file, otherSidesId('bp'))).toBe(cuesFor(file, 'bp'));
    expect(cuesFor(file, 'custom:x')).toBeNull();
    expect(cuesFor(file, 'toString')).toBeNull();
  });

  it('fichier illisible ou abîmé : jamais d’erreur, le lisible est gardé', () => {
    for (const bad of [null, 'x', [], 3]) expect(Object.keys(parseExerciseCues(bad))).toEqual([]);
    const f = parseExerciseCues({
      a: { execution: ['Pousse', 3, ' '] },
      b: { tips: ['x'] },
      c: null,
    });
    expect(f['a']).toEqual({ execution: ['Pousse'], mistakes: [], tips: [] });
    expect(Object.keys(f)).toEqual(['a']);
  });
});
