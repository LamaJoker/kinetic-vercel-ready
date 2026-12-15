/**
 * Routine du jour (routine-tasks.domain) : surcouches de modification des tâches par défaut,
 * nettoyage à la lecture, titre fixe des tâches cochées automatiquement, régularité.
 */
import { describe, it, expect } from 'vitest';
import {
  applyRoutineTaskEdit,
  clampRoutineXp,
  cleanRoutineIcon,
  cleanRoutineTitle,
  routineEditChanges,
  routineRegularity,
  routineTaskEdit,
  sanitizeRoutineTaskEdits,
  type RoutineTaskFields,
} from '../../packages/core/src/domain/routine-tasks.domain.js';

const AT = '2026-12-15T20:00:00.000Z';
const base: RoutineTaskFields & { id: string } = {
  id: 'protein-target',
  title: 'Atteindre ton objectif de protéines',
  icon: '',
  xp: 50,
  priority: 'high',
};

describe('nettoyage des champs', () => {
  it('titre : espaces resserrés, 60 caractères, vide si ce n’est pas du texte', () => {
    expect(cleanRoutineTitle('  Boire   3 L  ')).toBe('Boire 3 L');
    expect(cleanRoutineTitle('x'.repeat(80))).toHaveLength(60);
    expect(cleanRoutineTitle(42)).toBe('');
  });

  it('XP borné à [10, 200] et arrondi ; null sans nombre', () => {
    expect(clampRoutineXp(5)).toBe(10);
    expect(clampRoutineXp(500)).toBe(200);
    expect(clampRoutineXp('45.6')).toBe(46);
    expect(clampRoutineXp('abc')).toBeNull();
    expect(clampRoutineXp(Number.NaN)).toBeNull();
  });

  it('icône : 4 unités de code au plus', () => {
    expect(cleanRoutineIcon(' 💧 ')).toBe('💧');
    expect(cleanRoutineIcon('abcdef')).toBe('abcd');
    expect(cleanRoutineIcon(null)).toBe('');
  });
});

describe('routineTaskEdit', () => {
  it('ne garde que les champs qui diffèrent de la tâche d’origine', () => {
    const edit = routineTaskEdit(
      base,
      { title: 'Manger 140 g de protéines', icon: '', xp: 50, priority: 'med' },
      AT,
    );
    expect(edit).toEqual({ at: AT, title: 'Manger 140 g de protéines', priority: 'med' });
  });

  it('sans différence : surcouche vide (remise à l’origine)', () => {
    const edit = routineTaskEdit(base, { ...base }, AT);
    expect(edit).toEqual({ at: AT });
    expect(routineEditChanges(edit)).toBe(false);
  });

  it('titre fixe pour une tâche cochée automatiquement', () => {
    const edit = routineTaskEdit(base, { title: 'Autre titre', xp: 80 }, AT, true);
    expect(edit).toEqual({ at: AT, xp: 80 });
  });

  it('titre vide ignoré (jamais de tâche sans titre)', () => {
    expect(routineTaskEdit(base, { title: '   ' }, AT)).toEqual({ at: AT });
  });
});

describe('applyRoutineTaskEdit', () => {
  it('applique la surcouche sans toucher aux autres champs (id conservé)', () => {
    const out = applyRoutineTaskEdit(base, { at: AT, title: 'Protéines', icon: '🥩', xp: 70 });
    expect(out).toEqual({ ...base, title: 'Protéines', icon: '🥩', xp: 70 });
  });

  it('titre ignoré si la tâche est cochée automatiquement', () => {
    const out = applyRoutineTaskEdit(base, { at: AT, title: 'Autre', priority: 'low' }, true);
    expect(out.title).toBe(base.title);
    expect(out.priority).toBe('low');
  });

  it('sans surcouche, ou surcouche vide : tâche d’origine', () => {
    expect(applyRoutineTaskEdit(base, undefined)).toBe(base);
    expect(applyRoutineTaskEdit(base, { at: AT })).toEqual(base);
  });

  it('une icône vide choisie remplace l’icône d’origine', () => {
    const withIcon = { ...base, icon: '⭐' };
    expect(applyRoutineTaskEdit(withIcon, { at: AT, icon: '' }).icon).toBe('');
  });
});

describe('sanitizeRoutineTaskEdits', () => {
  it('écarte les entrées invalides et nettoie les champs', () => {
    const out = sanitizeRoutineTaskEdits({
      ok: { at: AT, title: '  Boire  3 L ', xp: 999, priority: 'high', icon: '💧' },
      sansDate: { title: 'x' },
      dateInvalide: { at: 'demain', title: 'x' },
      prioriteInconnue: { at: AT, priority: 'urgent' },
      pasUnObjet: 'texte',
      ['x'.repeat(81)]: { at: AT },
    });
    expect(out).toEqual({
      ok: { at: AT, title: 'Boire 3 L', xp: 200, priority: 'high', icon: '💧' },
      prioriteInconnue: { at: AT },
    });
  });

  it('autre chose qu’un objet : aucune surcouche', () => {
    expect(sanitizeRoutineTaskEdits(null)).toEqual({});
    expect(sanitizeRoutineTaskEdits([{ at: AT }])).toEqual({});
    expect(sanitizeRoutineTaskEdits('x')).toEqual({});
  });
});

describe('routineRegularity', () => {
  it('jours cochés sur jours comptés, ordre des tâches conservé, doublons du jour comptés une fois', () => {
    const days = [
      { doneIds: ['a', 'b'] },
      { doneIds: ['a', 'a'] },
      { doneIds: [] },
      { doneIds: ['b'] },
    ];
    expect(routineRegularity(days, ['b', 'a', 'c'])).toEqual([
      { id: 'b', done: 2, days: 4, pct: 50 },
      { id: 'a', done: 2, days: 4, pct: 50 },
      { id: 'c', done: 0, days: 4, pct: 0 },
    ]);
  });

  it('période vide : 0 %', () => {
    expect(routineRegularity([], ['a'])).toEqual([{ id: 'a', done: 0, days: 0, pct: 0 }]);
  });
});
