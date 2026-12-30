import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FINISHER_EXERCISE } from '@kinetic/core';
import {
  EXERCISE_NAMES_FR,
  exerciseDisplayName,
  localizeExercises,
} from '../../apps/web/src/lib/training/exercise-names-fr.js';
import { DEFAULT_EXERCISES } from '../../apps/web/src/lib/training/seed.js';
import { loadExercises } from '../../apps/web/src/lib/training/storage.js';
import { InMemoryStorage } from '../helpers/stubs.js';

const catalog = JSON.parse(
  readFileSync(resolve(__dirname, '../../apps/web/public/exercises.v1.json'), 'utf8'),
) as Array<{ id: string; name: string }>;

describe('noms d exercices en français', () => {
  // Les exercices d'origine gardent leur nom anglais dans le fichier (téléphones déjà
  // installés) ; ceux ajoutés depuis la v3 y sont écrits directement en français.
  it('chaque nom anglais du catalogue et du seed a sa traduction, sous son nom exact', () => {
    const byId = new Map([...DEFAULT_EXERCISES, ...catalog].map((e) => [e.id, e.name]));
    // Celui des minuteurs n'est pas au catalogue : l'app le crée elle-même, en français.
    const { finisher_hiit: finisher, ...names } = EXERCISE_NAMES_FR;
    for (const [id, [english]] of Object.entries(names)) expect(byId.get(id), id).toBe(english);
    expect(finisher![1]).toBe(FINISHER_EXERCISE.name);
    // Exercices embarqués (premier lancement hors ligne) : les mêmes noms que le catalogue.
    const online = new Map(catalog.map((e) => [e.id, e.name]));
    for (const ex of DEFAULT_EXERCISES) expect(ex.name, ex.id).toBe(online.get(ex.id));
  });

  it('aucun nom affiché n’est resté en anglais, aucun doublon', () => {
    const shown = catalog.map((e) => exerciseDisplayName(e.id, e.name));
    const english =
      /\b(press|row|squats|raise|fly|pulldown|extension machine|bench|lying|seated)\b/i;
    expect(
      shown.filter((n) =>
        english.test(n.replace(/leg press|jm press|push press|pallof press/i, '')),
      ),
    ).toEqual([]);
    expect(new Set(shown.map((n) => n.toLowerCase())).size).toBe(shown.length);
  });

  it('traduit un nom d origine, jamais un nom personnalisé', () => {
    expect(exerciseDisplayName('bp', 'Bench Press')).toBe('Développé couché');
    expect(exerciseDisplayName('bp', 'Mon DC pause')).toBe('Mon DC pause');
    expect(exerciseDisplayName('import-xyz', 'Bench Press (Barbell)')).toBe(
      'Bench Press (Barbell)',
    );
  });

  it('loadExercises renvoie des noms français sans réécrire le stockage', async () => {
    const storage = new InMemoryStorage();
    await storage.set('kinetic:training:exercises', [
      { id: 'dl', name: 'Deadlift', muscles: ['back'], equipment: 'barbell', incrementKg: 5 },
    ]);
    const list = await loadExercises(storage);
    expect(list[0]!.name).toBe('Soulevé de terre');
    const stored = await storage.get<Array<{ name: string }>>('kinetic:training:exercises');
    expect(stored![0]!.name).toBe('Deadlift');
  });

  it('localizeExercises conserve la référence quand rien ne change', () => {
    const custom = [
      { id: 'x', name: 'Perso', muscles: [], equipment: 'other' as const, incrementKg: 1 },
    ];
    expect(localizeExercises(custom)[0]).toBe(custom[0]);
  });
});
