/**
 * Onglet Récup › Routine : les tâches du jour (ce qui se coche) passent avant les
 * lectures (Forme sur 30 jours, Lecture croisée, cœur et activités). Avant, elles
 * arrivaient après quatre grandes cartes, à ~2 000 px du haut sur iPhone.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const html = readFileSync(resolve(__dirname, '../../apps/web/src/pages/vitalite.html'), 'utf8');

describe('Récupération : ordre de l’onglet Routine', () => {
  it('anneau du jour, actions, puis tâches, puis les lectures', () => {
    const at = (needle: string) => {
      const i = html.indexOf(needle);
      expect(i, needle).toBeGreaterThan(-1);
      return i;
    };
    const ring = at('aria-label="Progression du jour"');
    const tasks = at('x-for="task in $store.vitalite.tasks"');
    const form = at('x-data="formHistory"');
    const coach = at('x-data="coachCard"');
    const health = at('x-data="healthVitalsHost"');
    expect(ring).toBeLessThan(tasks);
    expect(tasks).toBeLessThan(form);
    expect(form).toBeLessThan(coach);
    expect(coach).toBeLessThan(health);
  });
});
