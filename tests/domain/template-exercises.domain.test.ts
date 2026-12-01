import { describe, it, expect } from 'vitest';
import {
  IN_TEMPLATES_LABEL,
  OTHER_EXERCISES_LABEL,
  effectiveTemplateScope,
  firstPreferringTemplates,
  hasTemplateSplit,
  hiddenExercisesHint,
  parseTemplateScope,
  partitionByTemplates,
  templateExerciseIds,
  templateOptionGroups,
  templateSections,
} from '../../packages/core/src/index.js';

const idOf = (x: { id: string }): string => x.id;
const items = [{ id: 'curl' }, { id: 'bench' }, { id: 'row' }, { id: 'squat' }, { id: 'dips' }];
const ids = new Set(['bench', 'squat']);

describe('templateExerciseIds', () => {
  it('réunit les exercices de tous les modèles, sans doublon', () => {
    const set = templateExerciseIds([
      { exercises: [{ exerciseId: 'bench' }, { exerciseId: 'ohp' }] },
      { exercises: [{ exerciseId: 'bench' }, { exerciseId: 'squat' }] },
    ]);
    expect([...set].sort()).toEqual(['bench', 'ohp', 'squat']);
  });

  it('ignore les données invalides (pas de modèle, exercices absents, id non texte)', () => {
    expect(templateExerciseIds(null).size).toBe(0);
    expect(templateExerciseIds(undefined).size).toBe(0);
    expect(
      templateExerciseIds([
        { exercises: null },
        {},
        null as unknown as { exercises: [] },
        { exercises: [{ exerciseId: 42 }, { exerciseId: '' }, null as never, { exerciseId: 'x' }] },
      ]),
    ).toEqual(new Set(['x']));
  });
});

describe('partitionByTemplates', () => {
  it('partition stable : chaque groupe garde l’ordre de départ', () => {
    const { inTemplates, others } = partitionByTemplates(items, ids, idOf);
    expect(inTemplates.map(idOf)).toEqual(['bench', 'squat']);
    expect(others.map(idOf)).toEqual(['curl', 'row', 'dips']);
  });

  it('hasTemplateSplit : vrai seulement si les deux sortes sont présentes', () => {
    expect(hasTemplateSplit(items, ids, idOf)).toBe(true);
    expect(hasTemplateSplit([{ id: 'bench' }], ids, idOf)).toBe(false);
    expect(hasTemplateSplit([{ id: 'curl' }], ids, idOf)).toBe(false);
    expect(hasTemplateSplit([], ids, idOf)).toBe(false);
  });
});

describe('templateOptionGroups (<select>)', () => {
  it('deux <optgroup> quand la liste mélange les deux sortes', () => {
    const r = templateOptionGroups(items, ids, idOf);
    expect(r.flat).toEqual([]);
    expect(r.groups.map((g) => g.label)).toEqual([IN_TEMPLATES_LABEL, OTHER_EXERCISES_LABEL]);
    expect(r.groups[0]!.items.map(idOf)).toEqual(['bench', 'squat']);
    expect(r.groups[1]!.items.map(idOf)).toEqual(['curl', 'row', 'dips']);
  });

  it('aucun modèle, ou que des exercices de modèles : liste plate inchangée, aucun groupe', () => {
    expect(templateOptionGroups(items, new Set(), idOf)).toEqual({ groups: [], flat: items });
    const all = new Set(items.map(idOf));
    expect(templateOptionGroups(items, all, idOf)).toEqual({ groups: [], flat: items });
    expect(templateOptionGroups([], ids, idOf)).toEqual({ groups: [], flat: [] });
  });
});

describe('templateSections (liste filtrable)', () => {
  it('« Mes modèles » : seulement les exercices des modèles, sans intertitre', () => {
    const s = templateSections(items, ids, idOf, 'templates');
    expect(s).toHaveLength(1);
    expect(s[0]!.label).toBe('');
    expect(s[0]!.items.map(idOf)).toEqual(['bench', 'squat']);
    expect(templateSections([{ id: 'curl' }], ids, idOf, 'templates')).toEqual([]);
  });

  it('« Tous » : deux sections avec intertitre, modèles en tête', () => {
    const s = templateSections(items, ids, idOf, 'all');
    expect(s.map((x) => x.label)).toEqual([IN_TEMPLATES_LABEL, OTHER_EXERCISES_LABEL]);
    expect(s[0]!.items.map(idOf)).toEqual(['bench', 'squat']);
    expect(s[1]!.items.map(idOf)).toEqual(['curl', 'row', 'dips']);
  });

  it('« Tous » sans mélange : une section sans intertitre ; liste vide : aucune', () => {
    expect(templateSections(items, new Set(), idOf, 'all')).toEqual([{ label: '', items }]);
    expect(templateSections([], ids, idOf, 'all')).toEqual([]);
  });
});

describe('filtre mémorisé', () => {
  it('parseTemplateScope n’accepte que les deux valeurs connues', () => {
    expect(parseTemplateScope('templates')).toBe('templates');
    expect(parseTemplateScope('all')).toBe('all');
    expect(parseTemplateScope(null)).toBeNull();
    expect(parseTemplateScope('tout')).toBeNull();
    expect(parseTemplateScope(1)).toBeNull();
  });

  it('défaut « Mes modèles » si le filtre est utile, sinon « Tous » ; choix mémorisé respecté', () => {
    expect(effectiveTemplateScope(null, true)).toBe('templates');
    expect(effectiveTemplateScope('all', true)).toBe('all');
    expect(effectiveTemplateScope('templates', true)).toBe('templates');
    expect(effectiveTemplateScope('templates', false)).toBe('all');
    expect(effectiveTemplateScope(null, false)).toBe('all');
  });
});

describe('firstPreferringTemplates', () => {
  it('premier exercice des modèles, sinon le premier, sinon rien', () => {
    expect(firstPreferringTemplates(items, ids, idOf)?.id).toBe('bench');
    expect(firstPreferringTemplates(items, new Set(), idOf)?.id).toBe('curl');
    expect(firstPreferringTemplates([], ids, idOf)).toBeUndefined();
  });
});

describe('hiddenExercisesHint', () => {
  it('rien à signaler : chaîne vide', () => {
    expect(hiddenExercisesHint(0)).toBe('');
    expect(hiddenExercisesHint(-1)).toBe('');
  });
  it('singulier et pluriel, avec l’action « Tout afficher »', () => {
    expect(hiddenExercisesHint(1)).toBe('1 exercice masqué · Tout afficher');
    expect(hiddenExercisesHint(3)).toBe('3 exercices masqués · Tout afficher');
  });
});
