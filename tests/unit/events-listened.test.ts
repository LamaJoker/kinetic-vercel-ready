/**
 * Un signal émis que rien n'écoute ne sert à rien, et l'écran reste en retard : c'est arrivé au
 * bonus de la semaine et aux défis (« +100 XP » annoncé, ancien total affiché jusqu'au
 * redémarrage). Chaque `EVENT_…` émis par l'app doit donc être écouté quelque part.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '@kinetic/core';

const ROOT = resolve(__dirname, '../..');
const files = ['apps/web/src', 'packages/core/src', 'packages/adapter-web/src'].flatMap((dir) =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(ts|html)$/.test(f) && !f.endsWith('storage-keys.ts'))
    .map((f) => readFileSync(join(ROOT, dir, f), 'utf8')),
);
const code = [...files, readFileSync(join(ROOT, 'apps/web/index.html'), 'utf8')].join('\n');

/** Émis sans écoute, exprès. */
const UNHEARD: Record<string, string> = {
  EVENT_DENSITY_CHANGED: 'l’affichage suit par l’attribut data-density (CSS)',
  EVENT_SYNC_FAILED: 'ancien adaptateur, plus utilisé par l’app',
};

describe('signaux de l’app', () => {
  const names = Object.keys(STORAGE_KEYS).filter((name) => name.startsWith('EVENT_'));
  const emitted = names.filter((name) =>
    new RegExp(`(Custom)?Event\\(\\s*STORAGE_KEYS\\.${name}\\b`).test(code),
  );

  it('chaque signal émis est écouté', () => {
    expect(emitted.length).toBeGreaterThan(8);
    const unheard = emitted.filter((name) => {
      const literal = STORAGE_KEYS[name as keyof typeof STORAGE_KEYS] as string;
      // Toute autre mention que l'émission : addEventListener, liste de types, `@kinetic:…`.
      const mentions = code
        .replace(new RegExp(`Event\\(\\s*STORAGE_KEYS\\.${name}\\b`, 'g'), '')
        .match(new RegExp(`STORAGE_KEYS\\.${name}\\b|['"@]${literal}\\b`, 'g'));
      return !mentions && !UNHEARD[name];
    });
    expect(unheard).toEqual([]);
  });

  it('les exceptions sont encore émises (sinon les retirer d’ici)', () => {
    for (const name of Object.keys(UNHEARD)) expect(code).toContain(`STORAGE_KEYS.${name}`);
  });
});
