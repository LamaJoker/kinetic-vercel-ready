/**
 * Objectifs d'exercice (packages/core/src/domain/exercise-target.domain.ts) et poids
 * visé facultatif des modèles (template-editor.domain, workout-share.domain).
 */
import { describe, it, expect } from 'vitest';
import {
  applyTargetToTemplate,
  normalizeTarget,
  remainingSets,
  targetFromLine,
  targetSummary,
} from '../../packages/core/src/domain/exercise-target.domain.js';
import {
  planNextLoad,
  repRangeFor,
} from '../../packages/core/src/domain/load-progression.domain.js';
import {
  clampTemplateLine,
  parseTargetWeight,
} from '../../packages/core/src/domain/template-editor.domain.js';
import {
  decodeWorkout,
  encodeWorkout,
} from '../../packages/core/src/domain/workout-share.domain.js';

const NOW = '2026-11-29T10:00:00.000Z';

describe('poids visé : saisie', () => {
  it('kg ≥ 0 par pas de 0,5, virgule acceptée ; vide ou illisible = aucun objectif', () => {
    expect(parseTargetWeight(80)).toBe(80);
    expect(parseTargetWeight('82,5')).toBe(82.5);
    expect(parseTargetWeight('82.3')).toBe(82.5);
    expect(parseTargetWeight(0)).toBe(0);
    expect(parseTargetWeight(5000)).toBe(1000);
    for (const v of ['', '  ', null, undefined, 'abc', -5, Number.NaN]) {
      expect(parseTargetWeight(v)).toBeUndefined();
    }
  });

  it('ligne de modèle : poids conservé et borné, absent quand vide (anciens modèles inchangés)', () => {
    const base = { exerciseId: 'bp', sets: 4, targetReps: 8, targetRpe: 8 };
    expect(clampTemplateLine(base)).toEqual(base);
    expect(clampTemplateLine({ ...base, targetWeightKg: 80.2 })).toEqual({
      ...base,
      targetWeightKg: 80,
    });
    // Champ vidé dans l'éditeur (x-model.number : chaîne vide).
    const emptied = { ...base, targetWeightKg: '' as unknown as number };
    expect(clampTemplateLine(emptied)).toEqual(base);
    expect(clampTemplateLine({ ...base, targetWeightKg: 60, group: 'g1' })).toEqual({
      ...base,
      targetWeightKg: 60,
      group: 'g1',
    });
  });
});

describe('objectif de séance', () => {
  it('initialisé depuis une ligne de modèle (poids seulement s’il existe)', () => {
    expect(targetFromLine({ exerciseId: 'bp', sets: 4, targetReps: 8, targetRpe: 8 })).toEqual({
      sets: 4,
      reps: 8,
      rpe: 8,
    });
    expect(
      targetFromLine({
        exerciseId: 'bp',
        sets: 4,
        targetReps: 8,
        targetRpe: 8,
        targetWeightKg: 80,
      }),
    ).toEqual({ sets: 4, reps: 8, rpe: 8, weightKg: 80 });
  });

  it('saisie bornée comme un modèle ; poids vide = aucun objectif', () => {
    expect(normalizeTarget({ sets: 4, reps: 8, rpe: 8.3, weightKg: '' })).toEqual({
      sets: 4,
      reps: 8,
      rpe: 8.5,
    });
    expect(normalizeTarget({ sets: 99, reps: 0, rpe: 12, weightKg: 82.5 })).toEqual({
      sets: 10,
      reps: 1,
      rpe: 10,
      weightKg: 82.5,
    });
    expect(normalizeTarget({ sets: '', reps: '', rpe: '' })).toEqual({ sets: 1, reps: 1, rpe: 5 });
  });

  it('moins de séries que celles déjà faites : jamais en dessous (aucune série perdue)', () => {
    const t = normalizeTarget({ sets: 2, reps: 8, rpe: 8 }, 3);
    expect(t.sets).toBe(3);
    expect(remainingSets(t, 3)).toBe(0);
    const more = normalizeTarget({ sets: 5, reps: 8, rpe: 8 }, 3);
    expect(more.sets).toBe(5);
    expect(remainingSets(more, 3)).toBe(2);
    expect(remainingSets(more, 7)).toBe(0);
  });

  it('résumé : « Objectif 4 × 8 · 80 kg · RPE 8 »', () => {
    expect(targetSummary({ sets: 4, reps: 8, rpe: 8, weightKg: 80 })).toBe(
      'Objectif 4 × 8 · 80 kg · RPE 8',
    );
    expect(targetSummary({ sets: 3, reps: 10, rpe: 7.5, weightKg: 62.5 })).toBe(
      'Objectif 3 × 10 · 62,5 kg · RPE 7,5',
    );
    expect(targetSummary({ sets: 3, reps: 10, rpe: 8 })).toBe('Objectif 3 × 10 · RPE 8');
    expect(targetSummary({ sets: 1, reps: 0, rpe: 8 }, true)).toBe('Objectif 1 série · RPE 8');
    expect(targetSummary(undefined)).toBe('');
  });

  // targetPrefill (poids visé prioritaire sur tout l'historique) remplacé par
  // planNextLoad (v9.29.0) : le poids visé n'est plus qu'un point de départ.
  it('poids visé : point de départ, ou plancher plus lourd ; ignoré sous l’historique', () => {
    const target = { sets: 4, reps: 8, rpe: 8, weightKg: 80 };
    const ctx = (weightKg: number) => ({
      lastSessions: [
        { sessionId: 'a', startedAt: '2026-11-10T10:00:00Z', sets: [{ weightKg, reps: 9 }] },
      ],
      range: repRangeFor(target.reps, 'hypertrophie'),
      targetRpe: target.rpe,
      equipment: 'barbell',
      plannedWeightKg: target.weightKg,
    });
    expect(planNextLoad(ctx(75))).toMatchObject({ weightKg: 80, reps: 8 });
    expect(planNextLoad(ctx(90))).toMatchObject({ weightKg: 90, reps: 10 });
    expect(planNextLoad({ ...ctx(0), lastSessions: [] })).toMatchObject({ weightKg: 80, reps: 8 });
    expect(planNextLoad({ ...ctx(0), lastSessions: [], plannedWeightKg: undefined }).weightKg).toBe(
      0,
    );
  });
});

describe('objectif reporté dans le modèle', () => {
  const tpl = {
    id: 't1',
    name: 'Haut',
    createdAt: '2026-01-01T00:00:00Z',
    exercises: [
      { exerciseId: 'bp', sets: 4, targetReps: 8, targetRpe: 8, targetWeightKg: 70, group: 'g' },
      { exerciseId: 'row', sets: 3, targetReps: 10, targetRpe: 8, group: 'g' },
      { exerciseId: 'curl', sets: 3, targetReps: 12, targetRpe: 8 },
    ],
  };

  it('met à jour la ligne de l’exercice, le reste du modèle intact, daté', () => {
    const out = applyTargetToTemplate(tpl, 'row', { sets: 5, reps: 6, rpe: 9, weightKg: 60 }, NOW);
    expect(out.exercises).toEqual([
      tpl.exercises[0],
      { exerciseId: 'row', sets: 5, targetReps: 6, targetRpe: 9, targetWeightKg: 60, group: 'g' },
      tpl.exercises[2],
    ]);
    expect(out).toMatchObject({ id: 't1', name: 'Haut', createdAt: tpl.createdAt, updatedAt: NOW });
    expect(tpl.exercises[1]).not.toHaveProperty('targetWeightKg'); // pas de mutation
  });

  it('objectif sans poids : le poids visé du modèle est retiré', () => {
    const out = applyTargetToTemplate(tpl, 'bp', { sets: 4, reps: 8, rpe: 8 }, NOW);
    expect(out.exercises[0]).toEqual({
      exerciseId: 'bp',
      sets: 4,
      targetReps: 8,
      targetRpe: 8,
      group: 'g',
    });
  });

  it('exercice ajouté pendant la séance : ajouté en fin de modèle', () => {
    const out = applyTargetToTemplate(tpl, 'dips', { sets: 3, reps: 10, rpe: 8, weightKg: 0 }, NOW);
    expect(out.exercises).toHaveLength(4);
    expect(out.exercises[3]).toEqual({
      exerciseId: 'dips',
      sets: 3,
      targetReps: 10,
      targetRpe: 8,
      targetWeightKg: 0,
    });
  });
});

describe('partage de modèle : poids visé', () => {
  it('transmis par le lien, absent des anciens liens', () => {
    const token = encodeWorkout({
      name: 'Haut',
      exercises: [
        { exerciseId: 'bp', sets: 4, targetReps: 8, targetRpe: 8, targetWeightKg: 82.5 },
        { exerciseId: 'row', sets: 3, targetReps: 10, targetRpe: 8 },
      ],
    });
    const back = decodeWorkout(token)!;
    expect(back.exercises[0]).toEqual({
      exerciseId: 'bp',
      sets: 4,
      targetReps: 8,
      targetRpe: 8,
      targetWeightKg: 82.5,
    });
    expect(back.exercises[1]).not.toHaveProperty('targetWeightKg');
  });

  it('poids invalide dans le lien : ignoré', () => {
    const wire = {
      n: 'X',
      e: [
        { i: 'bp', s: 3, r: 8, p: 8, w: -4 },
        { i: 'sq', s: 3, r: 5, p: 8, w: 'x' },
      ],
    };
    const b64 = btoa(JSON.stringify(wire))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const back = decodeWorkout(`v1.${b64}`)!;
    expect(back.exercises.every((e) => !('targetWeightKg' in e))).toBe(true);
  });
});
